// Presentation Maker: a brief in, a slide deck out. The model writes the outline, and every part of it
// is checked here before it reaches a screen: a deck with forty slides, six bullets of a paragraph
// each, or a slide with no title is not a deck, whatever the model says.
import { queryGroqChat } from '../src/server/groqClient.ts';
import type { GroqChatMessage } from '../src/server/groqClient.ts';
import { deckToPdf } from '../src/server/deckPdf.ts';
export { deckToPdf };

export const DECK_MIN_SLIDES = 4;
export const DECK_MAX_SLIDES = 14;
export const DECK_MAX_BULLETS = 5;
export const DECK_MAX_BULLET_CHARS = 120;
export const DECK_MAX_TITLE_CHARS = 70;
export const DECK_MAX_NOTE_CHARS = 400;
export const DECK_MAX_BRIEF_CHARS = 600;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export interface Slide {
  title: string;
  bullets: string[];
  notes: string;
}

export interface Deck {
  title: string;
  subtitle: string;
  slides: Slide[];
  dropped: number;
}

/** Arabic in the deck means the PDF export cannot carry it: base PDF fonts have no Arabic glyphs. */
export function hasArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

const clean = (value: unknown, max: number): string =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/**
 * Turn whatever the model wrote into a deck that can be shown. Throws with a plain reason when there
 * is no usable deck in it, rather than passing a half-deck to the screen.
 */
export function parseDeck(raw: string, wanted = 8): Deck {
  const text = String(raw || '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no deck in the reply');
  let data: any;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error('the reply was not readable as a deck');
  }
  const title = clean(data?.title, DECK_MAX_TITLE_CHARS);
  if (!title) throw new Error('the deck came back without a title');
  const subtitle = clean(data?.subtitle, DECK_MAX_TITLE_CHARS);
  const rawSlides = Array.isArray(data?.slides) ? data.slides : [];
  let dropped = 0;
  const slides: Slide[] = [];
  for (const item of rawSlides) {
    const slideTitle = clean(item?.title, DECK_MAX_TITLE_CHARS);
    const bullets = (Array.isArray(item?.bullets) ? item.bullets : [])
      .map((b: unknown) => clean(b, DECK_MAX_BULLET_CHARS))
      .filter(Boolean)
      .slice(0, DECK_MAX_BULLETS);
    // A slide with no title and nothing to say is not worth a page; it is dropped and counted.
    if (!slideTitle && bullets.length === 0) {
      dropped += 1;
      continue;
    }
    slides.push({ title: slideTitle, bullets, notes: clean(item?.notes, DECK_MAX_NOTE_CHARS) });
  }
  const capped = slides.slice(0, Math.min(Math.max(wanted, DECK_MIN_SLIDES), DECK_MAX_SLIDES));
  dropped += slides.length - capped.length;
  if (capped.length < DECK_MIN_SLIDES) throw new Error('the deck came back too short to present');
  return { title, subtitle, slides: capped, dropped };
}

/** What the model is asked for: shape, limits and the speaker notes, in the language he wrote in. */
export function buildDeckMessages(brief: string, language: 'Arabic' | 'English', slideCount: number): GroqChatMessage[] {
  const count = Math.min(Math.max(slideCount, DECK_MIN_SLIDES), DECK_MAX_SLIDES);
  return [
    {
      role: 'system',
      content:
        'You build slide decks. Reply with one JSON object and nothing else, no code fences, no commentary. ' +
        'Shape: {"title":"...","subtitle":"...","slides":[{"title":"...","bullets":["...","..."],"notes":"..."}]}. ' +
        `Write ${count} slides in ${language}. Every slide has a short title, 2 to ${DECK_MAX_BULLETS} bullets of at most ${DECK_MAX_BULLET_CHARS} characters, and one or two sentences of speaker notes. ` +
        'Bullets are statements, not sentences that trail off. No slide repeats another. The first slide is the opening, the last is the close.',
    },
    { role: 'user', content: brief.slice(0, DECK_MAX_BRIEF_CHARS) },
  ];
}

// ---------- route ----------
export async function handleDeckApi(
  req: Request,
  env: { DB: unknown; GROQ_API_KEY?: string },
  session: { uid: string },
  url: URL,
): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/deck')) return null;
  // The app cannot build the PDF itself, so the same bytes are also served here for it.
  if (url.pathname === '/api/deck/pdf' && req.method === 'POST') {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return json({ error: 'Send a deck.' }, 400);
    }
    const deck = body?.deck;
    if (!deck || !Array.isArray(deck?.slides) || !deck.slides.length) return json({ error: 'That is not a deck.' }, 400);
    if (hasArabic(JSON.stringify(deck))) return json({ error: 'Arabic decks cannot be exported as PDF yet.' }, 400);
    const bytes = deckToPdf(deck as Deck);
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="deck.pdf"', 'Cache-Control': 'no-store' },
    });
  }
  if (url.pathname !== '/api/deck/make' || req.method !== 'POST') return json({ error: 'Not found' }, 404);
  if (!env.GROQ_API_KEY) return json({ error: 'The deck engine is not configured yet.' }, 503);
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send a brief.' }, 400);
  }
  const brief = clean(body?.brief, DECK_MAX_BRIEF_CHARS);
  if (brief.length < 6) return json({ error: 'Give me a topic to build the deck from.' }, 400);
  const language: 'Arabic' | 'English' = hasArabic(brief) ? 'Arabic' : 'English';
  const wanted = Number(body?.slides) || 8;
  try {
    // A model that answers with prose instead of JSON is common enough to plan for: one stricter retry,
    // and only then a plain reason. Anything that survives the parse is still checked by parseDeck.
    let deck: Deck | null = null;
    let lastError = '';
    for (let attempt = 0; attempt < 2 && !deck; attempt += 1) {
      const messages = buildDeckMessages(brief, language, wanted);
      if (attempt > 0) {
        messages.push({ role: 'system', content: 'Your previous reply could not be read as JSON. Reply with the JSON object only: no prose, no code fences.' });
      }
      const result = await queryGroqChat(messages, env.GROQ_API_KEY, 40000, undefined, 3200);
      const reply = String(result?.reply || '').trim();
      if (!reply) {
        lastError = 'The deck engine did not answer.';
        continue;
      }
      try {
        deck = parseDeck(reply, wanted);
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'the reply was not a deck';
      }
    }
    if (!deck) return json({ error: lastError || 'Could not build that deck. Try again.' }, 502);
    return json({ deck, language, canExportPdf: !hasArabic(JSON.stringify(deck)) });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Could not build that deck.' }, 502);
  }
}
