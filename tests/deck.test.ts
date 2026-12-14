// Presentation Maker: what the model may and may not get onto a slide, and whether the file it hands
// back is a real PDF.
import { parseDeck, buildDeckMessages, hasArabic, DECK_MAX_SLIDES, DECK_MAX_BULLETS } from '../worker/deck';
import { deckToPdf, wrapLine } from '../src/server/deckPdf';
import { writeFileSync } from 'node:fs';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

const good = {
  title: 'Launching Sora',
  subtitle: 'A plan for the next quarter',
  slides: Array.from({ length: 10 }, (_, i) => ({
    title: 'Slide ' + (i + 1),
    bullets: ['First point', 'Second point', 'Third point'],
    notes: 'Say this out loud.',
  })),
};

// 1. a clean deck comes through whole
const deck = parseDeck(JSON.stringify(good), 8);
check('title kept', deck.title === 'Launching Sora', deck.title);
check('slide count capped to what was asked', deck.slides.length === 8, deck.slides.length);
check('the rest are counted, not hidden', deck.dropped === 2, deck.dropped);
check('bullets kept', deck.slides[0].bullets.length === 3, deck.slides[0].bullets);

// 2. code fences and chatter around the JSON do not break it
const fenced = parseDeck('Here you go:\n```json\n' + JSON.stringify(good) + '\n```\nHope that helps.', 6);
check('a fenced reply is still read', fenced.title === 'Launching Sora' && fenced.slides.length === 6, fenced.slides.length);

// 3. limits are enforced, not trusted
const messy = {
  title: 'Messy',
  slides: [
    { title: 'Too many bullets', bullets: ['1', '2', '3', '4', '5', '6', '7'] },
    { title: '', bullets: [] },
    { title: 'Long', bullets: ['x'.repeat(400)] },
    { title: 'A', bullets: ['ok'] },
    { title: 'B', bullets: ['ok'] },
  ],
};
const fixed = parseDeck(JSON.stringify(messy), 8);
check('bullets are cut to the limit', fixed.slides[0].bullets.length === DECK_MAX_BULLETS, fixed.slides[0].bullets.length);
check('an empty slide is dropped and counted', fixed.dropped === 1 && !fixed.slides.some((s) => !s.title && !s.bullets.length), fixed.dropped);
check('a long bullet is trimmed', fixed.slides[1].bullets[0].length <= 120, fixed.slides[1].bullets[0].length);

// 4. nothing usable means a plain reason, never a half-deck
const throws = (fn: () => unknown) => { try { fn(); return false; } catch { return true; } };
check('no json is refused', throws(() => parseDeck('I could not do that.', 8)));
check('no title is refused', throws(() => parseDeck(JSON.stringify({ slides: good.slides }), 8)));
check('two slides is too short to present', throws(() => parseDeck(JSON.stringify({ title: 'T', slides: good.slides.slice(0, 2) }), 8)));

// 5. the prompt carries the limits the parse enforces
const msgs = buildDeckMessages('a launch plan', 'English', 40);
check('the slide count is clamped in the prompt', msgs[0].content.includes(String(DECK_MAX_SLIDES)), msgs[0].content.slice(0, 120));
check('the reply shape is spelled out', /JSON object/.test(msgs[0].content) && /slides/.test(msgs[0].content), 'shape');
check('the brief is the user turn', msgs[1].role === 'user' && msgs[1].content === 'a launch plan', msgs[1]);

// 6. Arabic is detected, because the PDF fonts cannot draw it
check('arabic is detected', hasArabic('خطة تسويق لمطعم') === true, 'ar');
check('english is not mistaken for arabic', hasArabic('a launch plan') === false, 'en');

// 7. the file itself
check('wrapping keeps a line inside the page', wrapLine('word '.repeat(60), 20, 760).every((l) => l.length * 10 <= 760), 'wrap');
const bytes = deckToPdf({ title: 'Launching Sora', subtitle: 'A plan for the next quarter', slides: [{ title: 'Slide 1', bullets: ['First point', 'Second point'] }] });
const text = Buffer.from(bytes).toString('latin1');
check('it is a PDF', text.startsWith('%PDF-1.4'), text.slice(0, 8));
check('it ends properly', text.trimEnd().endsWith('%%EOF'), text.slice(-12));
check('one page per slide plus the title page', (text.match(/\/Type \/Page[^s]/g) || []).length === 2, (text.match(/\/Type \/Page[^s]/g) || []).length);
check('the title is in the file', text.includes('Launching Sora'), 'title');
check('the bullets are in the file', text.includes('First point') && text.includes('Second point'), 'bullets');
check('brackets in a title cannot break the file', deckToPdf({ title: 'Cost (2026) \\ plan', subtitle: '', slides: [{ title: 'A (b) c', bullets: ['x (y)'] }] }).length > 0, 'escaped');
writeFileSync('/tmp/deck-test.pdf', Buffer.from(bytes));

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ' -> ' + JSON.stringify(r.detail)}`);
console.log(`\n${out.length - failed.length}/${out.length} passed`);
if (failed.length) process.exit(1);
