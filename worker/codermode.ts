// Coder: the strongest coding model we have, answering in code with no padding.
//
// The order follows the tests, not the label. The same two coding tasks were sent to every free model
// we have and the answers were run, not read: a top-k function and an O(1) LRU cache, each with its own
// self-tests. claude-haiku-5.5, gpt-6-luna and deepseek-v4.1-flash-1017 passed all of both; gpt-6.2-astra
// failed one of its own tests; grok-4.7 failed both tasks. So the three that passed lead, astra follows,
// and grok is last. When a model's allowance runs out the next one answers, and when all of them are out
// the caller falls back to the site's normal chain, so a question never comes back empty.
import { freemodelChat } from './freemodel.ts';

export const CODER_ORDER = [
  'claude-haiku-5.5',
  'gpt-6-luna',
  'deepseek-v4.1-flash-1017',
  'gpt-6.2-astra',
  'grok-4.7',
];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

/**
 * What the model is told. The point is the shape of the answer: code, and only the words needed to
 * use it. No praise, no restating the question, no summary of what was written.
 */
export function coderSystemPrompt(arabic: boolean): string {
  const lines = [
    'You are a coding engine. Answer with code and the fewest words needed to use it.',
    'Rules: no greeting, no praise, no restating the question, no summary of the code, no alternatives unless asked.',
    'If you write a file, write the whole file. If you fix a bug, show the changed lines and say where they go.',
    'If something is genuinely ambiguous, ask one short question instead of guessing.',
    'Prefer working code over explanation. Comment only where the code is not obvious.',
  ];
  if (arabic) lines.push('If the question is in Arabic, answer in Arabic, but keep code identifiers in English.');
  return lines.join('\n');
}

/**
 * A model that wraps the whole answer in one fence would show its backticks on screen, since the panel
 * already prints the answer as code. One fence around everything is removed; fences inside a longer
 * answer are left alone.
 */
export function stripOuterFence(text: string): string {
  const t = String(text || '').trim();
  const m = t.match(/^```[a-zA-Z0-9+#-]*\n([\s\S]*?)\n```$/);
  return m ? m[1].trim() : t;
}

export interface CoderAnswer {
  ok: boolean;
  reply: string;
  model: string;
  provider: 'FreeModel' | 'none';
  tried: Array<{ model: string; status: number; error?: string }>;
  /** True when every model in the order was out: the caller should fall back to the normal chain. */
  exhausted: boolean;
}

/** One question, the models in order, the first real answer wins. */
export async function askCoder(
  message: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  apiKey: string,
  opts: { arabic?: boolean; maxTokens?: number; timeoutMs?: number } = {},
): Promise<CoderAnswer> {
  const tried: CoderAnswer['tried'] = [];
  const messages = [
    { role: 'system' as const, content: coderSystemPrompt(!!opts.arabic) },
    ...history.slice(-10).map((m) => ({ role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant', content: String(m.content || '').slice(0, 8000) })),
    { role: 'user' as const, content: String(message || '').slice(0, 20000) },
  ];
  if (!String(apiKey || '').trim()) {
    return { ok: false, reply: '', model: '', provider: 'none', tried, exhausted: true };
  }
  for (const model of CODER_ORDER) {
    const r = await freemodelChat(messages, apiKey, { model, maxTokens: opts.maxTokens || 2600, timeoutMs: opts.timeoutMs || 45000 });
    tried.push({ model, status: r.status, error: r.error });
    if (r.ok) return { ok: true, reply: stripOuterFence(r.reply), model: r.model || model, provider: 'FreeModel', tried, exhausted: false };
  }
  return { ok: false, reply: '', model: '', provider: 'none', tried, exhausted: true };
}

export async function handleCoderApi(
  req: Request,
  env: { FREEMODEL_API_KEY?: string },
  session: { uid: string },
  url: URL,
): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/coder')) return null;
  if (url.pathname !== '/api/coder/ask' || req.method !== 'POST') return json({ error: 'Not found' }, 404);
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send a question.' }, 400);
  }
  const message = String(body?.message || '').trim();
  if (!message) return json({ error: 'Send a question.' }, 400);
  const history = Array.isArray(body?.history) ? body.history : [];
  const answer = await askCoder(message, history, String(env.FREEMODEL_API_KEY || ''), {
    arabic: /[\u0600-\u06FF]/.test(message),
  });
  if (!answer.ok) {
    return json({ error: 'The coding models are out of allowance. Falling back.', exhausted: true, tried: answer.tried, fallback: true }, 503);
  }
  return json({ reply: answer.reply, model: answer.model, provider: answer.provider, tried: answer.tried });
}
