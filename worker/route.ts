// Which model should answer this message. Until now the only lever was the mode: fast walked the
// providers by speed, expert and auto by rank. Neither looked at the message, so a two-word Arabic
// greeting was sent to whichever model was quickest and a code question went to the same one.
//
// The split is deliberately small and explainable, no model call: what is the job, and which of the
// engines we have is best at that job.

export type Task = 'arabic_short' | 'code' | 'reasoning' | 'general';

const ARABIC = /[\u0600-\u06FF]/;

const CODE_SIGNALS = [
  'function', 'const ', 'let ', 'var ', 'def ', 'class ', 'import ', 'export ', 'return ',
  'async', 'await', 'try {', 'catch', 'null', 'undefined', 'stack trace', 'traceback',
  'error:', 'exception', 'regex', 'sql', 'select ', 'docker', 'kubernetes', 'git ', 'npm ',
  'gradle', 'kotlin', 'python', 'typescript', 'javascript', 'java ', 'c++', 'api ', 'http ',
  'json', 'yaml', 'bash', 'curl ', '```',
];

const CODE_SIGNALS_AR = ['كود', 'برمجه', 'برمجة', 'خطأ', 'ايرور', 'إيرور', 'ديبج', 'دالة', 'فانكشن'];

const REASONING_SIGNALS = [
  'why', 'explain', 'compare', 'analyse', 'analyze', 'plan', 'step by step', 'tradeoff',
  'trade-off', 'prove', 'derive', 'estimate', 'design a', 'architecture', 'strategy',
];
const REASONING_SIGNALS_AR = ['ليه', 'لماذا', 'اشرح', 'فسر', 'حلل', 'قارن', 'خطط', 'خطة', 'الفرق بين'];

/**
 * Short casual Arabic: the case that started this. A couple of words, a greeting, an insult, a
 * throwaway line. It needs one quick model that writes Arabic like a person, not a reasoning chain.
 */
export function classifyTask(text: string): Task {
  const t = (text || '').trim();
  if (!t) return 'general';
  const lower = t.toLowerCase();
  const words = t.split(/\s+/).filter(Boolean);
  const arabic = ARABIC.test(t);

  const codeHit =
    CODE_SIGNALS.some(s => lower.includes(s)) || (arabic && CODE_SIGNALS_AR.some(s => t.includes(s)));
  if (codeHit) return 'code';

  const reasoningHit =
    words.length > 60 ||
    t.length > 600 ||
    REASONING_SIGNALS.some(s => lower.includes(s)) ||
    (arabic && REASONING_SIGNALS_AR.some(s => t.includes(s)));
  if (reasoningHit) return 'reasoning';

  if (arabic && words.length <= 12 && t.length <= 120) return 'arabic_short';
  return 'general';
}

/** The built-in engines, in the order that suits each task. */
export type BuiltInEngine = 'groq' | 'agent' | 'pollinations' | 'gemini';

const BUILT_IN_ORDER: Record<Task, BuiltInEngine[]> = {
  // Arabic casual talk: Gemini's flash models write Egyptian Arabic best of the four, Groq's
  // llama-3.3 is the one that degenerated on it.
  arabic_short: ['gemini', 'agent', 'pollinations', 'groq'],
  code: ['agent', 'gemini', 'groq', 'pollinations'],
  reasoning: ['gemini', 'agent', 'pollinations', 'groq'],
  general: ['groq', 'agent', 'pollinations', 'gemini'],
};

/** Orders the engines that actually have a key for this task, best first. */
export function orderBuiltInEngines(
  task: Task,
  ready: Record<BuiltInEngine, boolean>,
  mode: 'fast' | 'expert' | 'auto',
): BuiltInEngine[] {
  const preferred = BUILT_IN_ORDER[task];
  // In expert and auto the task order stands. In fast, a casual chat stays on the quick engines but
  // still keeps the task's own first choice, so a short Arabic line is not handed to a model that
  // cannot write it.
  const base = mode === 'fast' && task === 'general' ? (['groq', 'gemini', 'agent', 'pollinations'] as BuiltInEngine[]) : preferred;
  const available = base.filter(p => ready[p]);
  // Nothing ready from the task list: fall back to every configured engine, so a reply still comes.
  return available.length ? available : (Object.keys(ready) as BuiltInEngine[]).filter(p => ready[p]);
}

/** External providers (his own keys, when he connects any), best first for this task. */
const PRESET_ORDER: Record<Task, string[]> = {
  arabic_short: ['google', 'qwen', 'groq', 'kilo', 'openrouter'],
  code: ['nvidia', 'qwen', 'groq', 'google', 'openrouter'],
  reasoning: ['google', 'openrouter', 'nvidia', 'qwen', 'groq'],
  general: ['google', 'openrouter', 'nvidia', 'qwen', 'groq', 'kilo'],
};

export function presetRank(task: Task, provider: string): number {
  const list = PRESET_ORDER[task];
  const i = list.indexOf(provider);
  return i === -1 ? list.length : i;
}
