// Shared intent classifier for Sora: one place, used by the site and the app, that decides whether a
// message is asking for a picture (and what the picture is of) or is just a chat message.
//
// It is deliberately narrow and explainable: a request verb plus an image noun in English or Arabic,
// with the meta questions ("who are you", "can you make images", "how do I generate an image") and the
// code requests sent to chat. No model call, so it is free and the same answer every time.

export type Intent = 'image' | 'video' | 'chat';

export interface IntentResult {
  intent: Intent;
  prompt: string;
  confidence: number;
  reason: string;
}

const AR_VERBS = [
  'ارسم', 'ارسملي', 'ارسم لى', 'ارسم لي', 'إرسم', 'اعمل', 'اعملي', 'اعمل لي', 'اعمل لى', 'إعمل',
  'صمم', 'صممي', 'صمم لي', 'انشئ', 'أنشئ', 'انشي', 'هات', 'هاتلي', 'عايز', 'عاوز', 'محتاج', 'محتاجه',
  'ولد', 'صورلي', 'صور لي', 'سوي', 'سويل',
];

const AR_NOUNS = [
  'صورة', 'صوره', 'لوجو', 'لوغو', 'شعار', 'بوستر', 'رسمة', 'رسمه', 'ايقونة', 'أيقونة', 'ايقونه',
  'خلفية', 'خلفيه', 'غلاف', 'بانر', 'افتار', 'أفاتار', 'افاتار', 'كارت', 'تصميم',
  'مونوجرام', 'هوية', 'علامة', 'فيكتور', 'براند',
];

const AR_VIDEO = ['فيديو', 'مقطع', 'مقاطع', 'انيميشن', 'أنيميشن'];

const EN_VERBS = ['draw', 'generate', 'create', 'make', 'render', 'design', 'paint', 'sketch', 'imagine'];

const EN_NOUNS = [
  'image', 'picture', 'photo', 'logo', 'poster', 'illustration', 'drawing', 'icon',
  'wallpaper', 'banner', 'avatar', 'artwork', 'monogram', 'wordmark', 'emblem',
  'badge', 'brandmark', 'favicon', 'brand identity', 'brand', 'crest', 'seal', 'mark',
];

const EN_VIDEO = ['video', 'clip', 'animation'];

const META_EN = [
  /\bwho are you\b/i,
  /\bwhat(?:'s| is) your name\b/i,
  /\byour name\b/i,
  /\bcan you (?:make|create|generate|draw)\s+(?:images?|pictures?|photos?)\b/i,
  /\bdo you (?:make|create|generate|draw)\s+(?:images?|pictures?|photos?)\b/i,
  /\bhow (?:do|can) i\b[^.!?]{0,40}\b(?:image|picture|photo|logo)\b/i,
  /\bhow to\b[^.!?]{0,40}\b(?:image|picture|photo|logo)\b/i,
  /\bwhat (?:is|are) you\b/i,
];

const META_AR = [
  /مين\s+انت/,
  /اسمك\s+(?:ايه|إيه|ايه؟)/,
  /انت\s+مين/,
  /بتعرف\s+(?:تعمل|ترسم)\s+(?:صور|صوره|صورة)/,
  /ازاي\s+(?:اعمل|ارسم)\s+(?:صوره|صورة|لوجو)/,
  /كيف\s+(?:اعمل|ارسم)\s+(?:صوره|صورة|لوجو)/,
  /(?:اشرح|اشرحلي|اشرح لي)/,
  /(?:ليه|لماذا|ايه\s+معنى|إيه\s+معنى)/,
];

const CODE_EN = /\b(function|class|python|javascript|typescript|sql|react|api|bug|error|stack\s?trace|code|regex|html|css)\b/i;

const stripDiacritics = (s: string) => s.replace(/[\u064B-\u0652\u0670\u0640]/g, '');

function clean(text: string): string {
  return stripDiacritics(String(text || ''))
    .replace(/[أإآ]/g, 'ا')
    .replace(/[’'`"]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function has(list: string[], text: string): boolean {
  return list.some((word) => text.includes(word));
}

const EN_ASK = new RegExp(
  `\\b(?:${EN_VERBS.join('|')})\\b[^.!?]{0,60}\\b(?:${EN_NOUNS.join('|')})\\b`,
  'i',
);
const EN_OF = new RegExp(`\\b(?:${EN_NOUNS.join('|')})\\s+of\\b`, 'i');
const EN_LEAD_NOUN = new RegExp(`^(?:a|an|the)?\\s*(?:${EN_NOUNS.join('|')})\\b`, 'i');

const ART_VERB_LEAD = /^(?:please\s+)?(?:draw|paint|sketch|imagine)\b/i;
const AR_ART_LEAD = /^(?:لو سمحت\s+)?(?:ارسم|ارسملي|ارسم لى|ارسم لي|إرسم|صورلي|صور لي|سوي)\s/;

const SLASH_IMAGE = /^\/(?:img|image|imagine)\s+([\s\S]+)$/i;
const SLASH_VIDEO = /^\/(?:vid|video)\s+([\s\S]+)$/i;

/** Cuts the command off the front so what is left is the subject to draw. */
function extractPrompt(text: string): string {
  const t = text.trim();
  const en = new RegExp(
    `^(?:please\\s+)?(?:can you\\s+)?(?:${EN_VERBS.join('|')})(?:\\s+me)?(?:\\s+an?)?\\s*(?:${EN_NOUNS.join('|')})(?:\\s+(?:of|for|with|about))?\\s*:?\\s*`,
    'i',
  );
  const enOf = new RegExp(`^(?:a|an|the)?\\s*(?:${EN_NOUNS.join('|')})\\s+of\\s+`, 'i');
  const ar = /^(?:لو سمحت\s+)?(?:ارسم|ارسملي|ارسم لى|ارسم لي|اعمل|اعملي|اعمل لي|اعمل لى|صمم|صممي|صمم لي|انشئ|انشي|هات|هاتلي|عايز|عاوز|محتاج|محتاجه|ولد|صورلي|صور لي|سوي|سويل)\s*(?:لي|لى)?\s*(?:صورة|صوره|لوجو|شعار|بوستر|رسمة|رسمه|ايقونة|ايقونه|خلفية|خلفيه|غلاف|بانر|افتار|افاتار|كارت|تصميم)?\s*(?:عن|ل|لـ|بتاعة|بتاعه|من)?\s*/;
  const stripped = t.replace(en, '').replace(enOf, '').replace(ar, '').trim();
  if (stripped.length >= 2) return stripped;
  // "ارسملي لوجو" on its own: keep whatever noun was there.
  const noun = AR_NOUNS.find((n) => clean(t).includes(clean(n))) || EN_NOUNS.find((n) => t.toLowerCase().includes(n));
  return noun ? t.slice(t.toLowerCase().indexOf(noun.toLowerCase()) >= 0 ? t.toLowerCase().indexOf(noun.toLowerCase()) : 0).trim() : t;
}

// A message that corrects the previous answer ("make it image not code", "صورة مش كود") is a picture
// request whose subject lives in the turn before it. It carries no subject of its own, so the prompt
// comes back empty and the caller fills it from the conversation.
const META_IMAGE_EN = /\b(?:image|picture|photo)\s+not\s+(?:code|text|script)\b|\bas\s+an?\s+(?:image|picture)\b|\bturn\s+(?:it|that|this)\s+into\s+an?\s+(?:image|picture)\b|\bmake\s+(?:it|that|this)\s+an?\s+(?:image|picture|logo)\b/i;
const META_IMAGE_AR = /(?:صورة|صوره)\s+مش\s+(?:كود|نص)|(?:حولها|حوّلها|خليها|اعملها)\s+(?:صورة|صوره)|مش\s+كود/;

// A bare yes to an offer to draw something. Only the turn before it can say what "it" is.
const AFFIRM_EN = /^(?:(?:ye(?:a|s|ah)|yep|ok(?:ay)?|sure|alright|fine|please)[,\s]+)?(?:make(?:\s+it)?|generate(?:\s+it)?|render(?:\s+it)?|do\s+it|go\s*ahead|try\s+it|run\s+it|go|bet)[\s.!]*$/i;
const AFFIRM_AR = /^(?:ايوة|أيوة|ايوه|أيوه|تمام|ماشي|طيب|يلا|يلّا|اعملها|اعمله|نفذها|نفذ|هاتها|طلعها|جربها|وريني|اوك|أوك|اوكي)[\s.!]*$/;

/** Whether the message is a follow-up whose subject is in the previous turn, not in its own words. */
export function needsReferent(input: string): boolean {
  const raw = String(input || '').trim();
  const text = clean(raw);
  if (!text) return false;
  if (META_IMAGE_EN.test(raw) || META_IMAGE_AR.test(text)) return true;
  return AFFIRM_EN.test(raw) || AFFIRM_AR.test(text);
}

/** Takes the "for the name X" style instructions out, so the picture never gets words to bake in. */
export function stripBakedText(prompt: string): string {
  return String(prompt || '')
    .replace(/\b(?:for|with)\s+(?:the\s+)?(?:name|word|text|title|label|caption)\s+(?:of\s+)?["'“”]?[^,.;]{1,40}["'“”]?/gi, '')
    .replace(/\b(?:that|which)\s+(?:says|reads|spells|shows)\s+["'“”]?[^,.;]{1,40}["'“”]?/gi, '')
    .replace(/\b(?:reading|labelled|labeled|spelled|titled)\s+["'“”]?[A-Za-z\u0600-\u06FF][^,.;]{0,30}["'“”]?/gi, '')
    .replace(/\btext\s*:\s*["'“”]?[^,.;]{1,40}["'“”]?/gi, '')
    .replace(/\b(?:باسم|بأسم|اسم|كلمة|نص|مكتوب)\s+[^,.;]{1,30}/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;])/g, '$1')
    .replace(/^[\s,.;]+|[\s,.;]+$/g, '');
}

export function classifyIntent(input: string): IntentResult {
  const raw = String(input || '').trim();
  const text = clean(raw);
  const lower = text.toLowerCase();

  const slashImage = raw.match(SLASH_IMAGE);
  if (slashImage && slashImage[1].trim()) {
    return { intent: 'image', prompt: slashImage[1].trim(), confidence: 0.99, reason: 'slash command' };
  }
  const slashVideo = raw.match(SLASH_VIDEO);
  if (slashVideo && slashVideo[1].trim()) {
    return { intent: 'video', prompt: slashVideo[1].trim(), confidence: 0.99, reason: 'slash command' };
  }
  if (!text) return { intent: 'chat', prompt: raw, confidence: 0.2, reason: 'empty message' };

  const hasEnVerb = new RegExp(`\\b(?:${EN_VERBS.join('|')})\\b`, 'i').test(text);
  const hasEnNoun = new RegExp(`\\b(?:${EN_NOUNS.join('|')})\\b`, 'i').test(text);
  const hasArVerb = has(AR_VERBS, text);
  const hasArNoun = has(AR_NOUNS, text);
  const wantsVideo = (hasEnVerb || hasArVerb) && (has(EN_VIDEO, lower) || has(AR_VIDEO, text));

  // A correction or a bare yes to a picture offer: the subject is in the previous turn.
  if (META_IMAGE_EN.test(raw) || META_IMAGE_AR.test(text) || AFFIRM_EN.test(raw) || AFFIRM_AR.test(text)) {
    return { intent: 'image', prompt: '', confidence: 0.8, reason: 'follow-up to a picture offer' };
  }

  // Questions about Sora itself, and how-to questions, are never picture requests.
  if (META_EN.some((re) => re.test(raw)) || META_AR.some((re) => re.test(text))) {
    return { intent: 'chat', prompt: raw, confidence: 0.85, reason: 'question about the assistant or how-to' };
  }

  if (wantsVideo) {
    return { intent: 'video', prompt: extractPrompt(raw), confidence: 0.8, reason: 'request verb with a video noun' };
  }

  // "make spider in a forest": an explicit make/create/draw verb opening a short message is a picture
  // request even without an image noun. Long messages, code and questions are left to the rules below.
  const LEAD_VISUAL = /^(?:please\s+|hey\s+|ok(?:ay)?\s+)?(?:make|create|draw|generate|render|design|paint|sketch|imagine|ارسم|ارسملي|اعمل|اعمللي|صمم|انشئ|ولد|سوي)\b/i;
  if (LEAD_VISUAL.test(text) && text.split(/\s+/).length <= 16 && !CODE_EN.test(text)) {
    const subject = text.replace(LEAD_VISUAL, '').replace(/^(?:me|لي|لى|an?|a|the)\s+/i, '').trim();
    if (subject.length >= 2) {
      return { intent: 'image', prompt: subject, confidence: 0.82, reason: 'visual verb opens the message' };
    }
  }

  const enAsk = EN_ASK.test(text) || EN_OF.test(text);
  const arAsk = hasArVerb && hasArNoun;

  if (enAsk || arAsk) {
    // A code request that happens to mention a logo ("why does my logo component throw") stays chat.
    if (CODE_EN.test(text) && !(hasEnVerb && hasEnNoun && /^(?:draw|generate|create|make|render|design|paint|sketch|imagine)\b/i.test(text))) {
      return { intent: 'chat', prompt: raw, confidence: 0.6, reason: 'code question' };
    }
    return { intent: 'image', prompt: extractPrompt(raw), confidence: 0.92, reason: 'request verb with an image noun' };
  }

  // "draw a red fox in the snow": an art verb on its own is a picture request, unless it is code.
  if ((ART_VERB_LEAD.test(raw) || AR_ART_LEAD.test(text)) && !CODE_EN.test(text)) {
    return { intent: 'image', prompt: extractPrompt(raw), confidence: 0.7, reason: 'opens with a drawing verb' };
  }

  // A short noun phrase that opens with an image noun is still a picture ("لوجو لشركة قهوة").
  const words = text.split(' ').length;
  if (words <= 8 && (EN_LEAD_NOUN.test(text) || (hasArNoun && /^(?:صورة|صوره|لوجو|شعار|بوستر|رسمة|رسمه|ايقونة|ايقونه|خلفية|خلفيه|غلاف|بانر|افتار|افاتار|كارت|تصميم)(?:\s|$)/.test(text)))) {
    return { intent: 'image', prompt: extractPrompt(raw), confidence: 0.6, reason: 'short phrase naming an image' };
  }

  return { intent: 'chat', prompt: raw, confidence: 0.75, reason: 'no image request found' };
}

export async function handleIntentApi(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { text?: string } | null;
  const text = String(body?.text ?? '');
  const result = classifyIntent(text);
  return new Response(JSON.stringify(result), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
