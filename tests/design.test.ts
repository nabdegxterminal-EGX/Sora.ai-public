import { readFileSync } from 'fs';
import { normaliseHex, contrastRatio, readable, parsePalette, previewHtml, designNotes, buildDesignMessages } from '../worker/design';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. colours are read the way people write them
check('#abc becomes #aabbcc', normaliseHex('#abc') === '#aabbcc', normaliseHex('#abc'));
check('uppercase is lowered', normaliseHex('AABBCC') === '#aabbcc', normaliseHex('AABBCC'));
check('a word is not a colour', normaliseHex('emerald') === null, normaliseHex('emerald'));

// 2. contrast is the real WCAG number
check('black on white is 21', contrastRatio('#000000', '#ffffff') === 21, contrastRatio('#000000', '#ffffff'));
check('a colour against itself is 1', contrastRatio('#123456', '#123456') === 1, contrastRatio('#123456', '#123456'));
check('mid grey on white fails normal text', !readable('#999999', '#ffffff'), contrastRatio('#999999', '#ffffff'));
check('dark on light passes', readable('#111111', '#ffffff'), contrastRatio('#111111', '#ffffff'));

// 3. a palette is read and a bad pair is called out
const good = JSON.stringify({ palette: [{ name: 'ink', hex: '#111111' }, { name: 'paper', hex: '#ffffff' }], html: '<h1>hi</h1>', type: { heading: 'Inter 700', body: 'Inter 400' }, notes: 'calm' });
const goodParsed = parsePalette(good);
check('two colours are read', goodParsed.swatches.length === 2, goodParsed.swatches.length);
check('a readable pair raises no warning', goodParsed.warnings.length === 0, goodParsed.warnings);
const bad = JSON.stringify({ palette: [{ name: 'paper', hex: '#ffffff' }, { name: 'faint', hex: '#eeeeee' }] });
const badParsed = parsePalette(bad);
check('an unreadable pair is called out', badParsed.warnings.length === 1, badParsed.warnings[0]);
check('the warning gives the number', /\d/.test(badParsed.warnings[0] || ''), badParsed.warnings[0]);

// 4. a palette with no JSON still gets the colours out
const loose = parsePalette('try #0b3d2e with #f7f3e8 and #c9a227');
check('colours are found in plain text', loose.swatches.length === 3, loose.swatches.map((s) => s.hex));

// 5. the preview cannot run anything
const nasty = JSON.stringify({ html: '<h1>ok</h1><script>alert(1)</script><img src=x onerror="alert(2)">' });
const cleaned = previewHtml(nasty);
check('scripts are removed', !/<script/i.test(cleaned), cleaned);
check('inline handlers are removed', !/onerror/i.test(cleaned), cleaned);
check('the real markup survives', cleaned.includes('<h1>ok</h1>'), cleaned);
check('an html fence is accepted too', previewHtml('```html\n<p>x</p>\n```') === '<p>x</p>', previewHtml('```html\n<p>x</p>\n```'));

// 6. type and notes come out on their own
const parsed = designNotes(good);
check('the type pairing is read', parsed.type.heading === 'Inter 700', parsed.type);
check('the notes are read', parsed.notes === 'calm', parsed.notes);

// 7. the prompt asks for the JSON shape and forbids claiming it shipped
const prompt = buildDesignMessages('a coffee brand', 'Arabic').map((m) => m.content).join('\n');
check('the JSON shape is described', /"palette"/.test(prompt) && /"html"/.test(prompt), 'shape');
check('the contrast rule is in the prompt', /4\.5:1/.test(prompt), 'contrast');
check('it must not claim it published', /Never claim it was published/.test(prompt), 'honest');
check('the route is wired', /pathname\.startsWith\('\/api\/design'\)/.test(readFileSync('worker/index.ts', 'utf8')), 'route');

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
if (failed.length) process.exit(1);
