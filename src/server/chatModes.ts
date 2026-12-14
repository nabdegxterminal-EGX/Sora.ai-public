// Task modes the UI can switch on for one message. The text is added in front of
// the user's message so every provider follows it, not only the ones with a system slot.

export type ChatMode = 'code-review' | 'image-read';

export function normalizeChatMode(raw: unknown): ChatMode | null {
  return raw === 'code-review' || raw === 'image-read' ? raw : null;
}

const CODE_REVIEW = `[Task: security code review]
Review the code below the way a careful application security engineer would. Reply in this order:
1. Summary: what the code does and its overall risk, in two or three lines.
2. Findings: for each problem give a short title, severity (Critical, High, Medium or Low), the CWE id when one applies, the line or function, why it is a problem, and how an attacker could abuse it in a sentence. If there are no real problems, say so plainly instead of inventing some.
3. Fixed code: the full corrected code in one fenced block with the language tag, with a short comment at each change.
4. Notes: anything that needs a decision from the developer, such as secrets that must be rotated or behaviour that changes.
Be specific and accurate. Do not pad. The goal is defence: fix the code, do not write exploits.`;

const IMAGE_READ = `[Task: read the attached image]
First, copy every piece of readable text in the image exactly as written, in a fenced block (keep the line breaks and the original language). If there is no text, write "No text found".
Then explain what the image shows in plain words: what the screen, error, log, diagram or document is, what matters in it, and what the user should do next. If it shows secrets such as passwords, tokens or keys, say so and advise rotating them. Answer in the language the user writes in.`;

export function modePrefix(mode: ChatMode | null): string {
  if (mode === 'code-review') return CODE_REVIEW + '\n\n';
  if (mode === 'image-read') return IMAGE_READ + '\n\n';
  return '';
}

// ---------- model modes ----------
// The composer's model sheet picks how a message is answered, not which company answers it. Each mode
// resolves to a provider the worker actually has a key for, and says so plainly when it does not.

export type ModelMode = 'fast' | 'expert' | 'heavy' | 'build' | 'auto';

export const MODEL_MODES: ModelMode[] = ['build', 'heavy', 'expert', 'fast', 'auto'];

export function normalizeModelMode(raw: unknown): ModelMode | null {
  return typeof raw === 'string' && (MODEL_MODES as string[]).includes(raw) ? (raw as ModelMode) : null;
}

export const BUILD_PREFIX = `[Task: build it]
You are in Build mode: the user wants a working app or site, not advice about one.
Reply with the complete, runnable result: every file in full, in one fenced block per file with its path as the first line, then a short "How to run it" section.
Keep it to a single self-contained page or project unless the user asks for more. No placeholders, no "add your code here".
`;

export function modelModePrefix(mode: ModelMode | null): string {
  return mode === 'build' ? BUILD_PREFIX + '\n\n' : '';
}

export type ModeResolution = {
  /** Which provider key to use. */
  provider: 'groq' | 'gemini' | 'agent' | 'pollinations';
  /** Set when the mode's own provider is not connected, so the answer can say what happened. */
  notice?: 'heavy-unavailable';
};

/**
 * Resolves a mode against the providers that actually have keys. Heavy needs the agent provider;
 * without it the message still gets answered, by the expert engine, and the reply says so.
 */
const DEEP_WORDS = ['اشرح', 'حلل', 'قارن', 'صمم', 'خطط', 'لماذا', 'فسر', 'صحح', 'راجع', 'debug', 'refactor', 'architect', 'design', 'explain why', 'compare', 'analy'];

export function resolveModelMode(
  mode: ModelMode | null,
  ready: { groq: boolean; gemini: boolean; agent: boolean; pollinations: boolean },
  text: string,
  /** Whether the thinking engine has answered recently. Auto will not pick an engine that is not. */
  geminiTrusted = true
): ModeResolution | null {
  if (!mode) return null;
  if (mode === 'heavy') {
    if (ready.agent) return { provider: 'agent' };
    return { provider: ready.gemini ? 'gemini' : ready.groq ? 'groq' : 'pollinations', notice: 'heavy-unavailable' };
  }
  if (mode === 'build') return { provider: ready.gemini ? 'gemini' : ready.groq ? 'groq' : 'pollinations' };
  if (mode === 'expert') return { provider: ready.gemini ? 'gemini' : ready.groq ? 'groq' : 'pollinations' };
  if (mode === 'fast') return { provider: ready.groq ? 'groq' : ready.gemini ? 'gemini' : 'pollinations' };
  // auto: a long, code-shaped or analytical ask goes to the thinking engine; everything else stays fast.
  const deep = text.length > 280 || text.includes('```') || DEEP_WORDS.some(w => text.toLowerCase().includes(w));
  // Auto only picks the thinking engine when it has answered recently: choosing a dead one costs
  // the user the wait and then a weaker answer from whatever answers second.
  if (deep && ready.gemini && geminiTrusted) return { provider: 'gemini' };
  if (ready.groq) return { provider: 'groq' };
  return { provider: ready.gemini ? 'gemini' : 'pollinations' };
}
