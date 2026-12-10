// A model that starts repeating itself does not stop on its own: one short Arabic message got the
// same two sentences back dozens of times, filling several screens. A stop sequence cannot be relied
// on (the provider may ignore it, and we do not always control the request), so the reply is checked
// here, on the accumulated text, and cut at the second time the loop appears.
//
// The repetition is never an exact string match: the model varies a word per copy ("مجالات تقنية
// متعددة" / "مختلفة" / "متنوعة"). So sentences are compared by how much of their words they share,
// and a run of near-identical sentences is what counts as a loop.

/** Below this many characters there is nothing to loop. */
const MIN_LENGTH = 180;

/** Two sentences this similar (shared words over total distinct words) are copies of each other. */
const SIMILAR = 0.8;

/** Sentences shorter than this many words are too common to call a copy ("تمام.", "شكرًا."). */
const MIN_SENTENCE_WORDS = 6;

/** A cluster must appear this many times before we call it a loop. */
const MIN_COPIES = 3;

/** One very long sentence repeated twice is already a wall. */
const LONG_SENTENCE = 220;

const AR_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

function normalizeWord(w: string): string {
  return w
    .replace(AR_DIACRITICS, '')
    .replace(/[\u0623\u0625\u0622]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/[\u200C-\u200F\uFEFF]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
}

function wordsOf(s: string): string[] {
  return s
    .split(/\s+/)
    .map(normalizeWord)
    .filter(Boolean);
}

/** Shared distinct words over the union of both sets. */
function similarity(a: string[], b: string[]): number {
  const A = new Set(a);
  const B = new Set(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / (A.size + B.size - shared);
}

interface Sentence {
  start: number;
  text: string;
  words: string[];
}

/** Splits on sentence enders and paragraph breaks, keeping each sentence's offset in the original. */
function sentencesOf(text: string): Sentence[] {
  const out: Sentence[] = [];
  const re = /[^.!?\u061F\u3002\n]+[.!?\u061F\u3002]*|\n+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[0];
    if (!raw.trim() || /^\n+$/.test(raw)) continue;
    out.push({ start: m.index, text: raw, words: wordsOf(raw) });
  }
  return out;
}

export interface RepeatCut {
  text: string;
  cut: boolean;
  /** Characters removed from the end, 0 when the text was left alone. */
  removed: number;
}

/**
 * Cuts a reply where it starts repeating itself. Everything before the second appearance of the loop
 * is kept whole; the loop and everything after it is dropped. Idempotent.
 */
export function cutRepetition(input: string): RepeatCut {
  const text = input ?? '';
  if (text.length < MIN_LENGTH) return { text, cut: false, removed: 0 };

  const sentences = sentencesOf(text).filter(s => s.words.length >= MIN_SENTENCE_WORDS);
  if (sentences.length < 2) return { text, cut: false, removed: 0 };

  // cluster[i] is the index of the first sentence this one is a copy of, or -1.
  const cluster: number[] = new Array(sentences.length).fill(-1);
  const copies = new Map<number, number>();
  for (let i = 0; i < sentences.length; i++) {
    for (let j = 0; j < i; j++) {
      if (similarity(sentences[i].words, sentences[j].words) >= SIMILAR) {
        const root = cluster[j] === -1 ? j : cluster[j];
        cluster[i] = root;
        copies.set(root, (copies.get(root) || 1) + 1);
        break;
      }
    }
  }

  // The first loop that is long enough to be a wall, cut at its second appearance.
  let cutAt = -1;
  for (let i = 1; i < sentences.length; i++) {
    const root = cluster[i];
    if (root === -1) continue;
    const count = copies.get(root) || 0;
    const long = sentences[root].text.length >= LONG_SENTENCE;
    if (count >= MIN_COPIES || (long && count >= 2)) {
      cutAt = sentences[i].start;
      break;
    }
  }
  if (cutAt <= 0) return { text, cut: false, removed: 0 };

  const kept = trimEnd(text.slice(0, cutAt));
  if (!kept) return { text, cut: false, removed: 0 };
  return { text: kept, cut: true, removed: text.length - kept.length };
}

function trimEnd(s: string): string {
  return s.replace(/[\s\u060C,;:\-\u2013]+$/, '').replace(/\s+$/, '');
}
