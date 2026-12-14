// FreeModel as another last-resort provider, the same shape as BazaarLink: it only answers after
// Google and Groq have both failed, it can only ever name a free model, and it is dormant until its
// secret exists.
//
// Its free plan fails closed on its own: when the monthly tokens are gone the API answers 402 and
// stops. There is no overage and no balance to draw on, so a spent allowance is a refusal here too.
export const FREEMODEL_BASE = 'https://freemodel.in/v1';

/**
 * The free models, in the order they are tried. The first five are the ones this key's own /v1/models
 * reports; the pricing page also names glm-5.3-flash, which the key does not list, so it goes last and
 * a 403 on it is skipped rather than treated as a bad key.
 */
export const FREEMODEL_FREE_MODELS = [
  'gpt-6.2-astra',
  'gpt-6-luna',
  'grok-4.7',
  'claude-haiku-5.5',
  'deepseek-v4.1-flash-1017',
  'glm-5.3-flash',
];

export const FREEMODEL_LIMITS = { perMinute: 30, tokensPerMonth: 1_000_000 };

export interface FreeModelReply {
  ok: boolean;
  reply: string;
  model: string;
  status: number;
  error?: string;
  /** True when the allowance is gone (429 or 402): the caller must not try again. */
  spent: boolean;
}

/** Only a model on the free list is ever sent, whatever the caller asks for. */
export function freeModelId(requested?: string): string {
  const asked = String(requested || '').trim();
  return FREEMODEL_FREE_MODELS.includes(asked) ? asked : FREEMODEL_FREE_MODELS[0];
}

export async function freemodelChat(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  apiKey: string,
  opts: { model?: string; maxTokens?: number; timeoutMs?: number } = {},
): Promise<FreeModelReply> {
  const key = String(apiKey || '').trim();
  const model = freeModelId(opts.model);
  if (!key) return { ok: false, reply: '', model, status: 0, error: 'no key', spent: false };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 30000);
  try {
    const res = await fetch(FREEMODEL_BASE + '/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', accept: 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model, messages, max_tokens: opts.maxTokens || 1200, temperature: 0.6 }),
    });
    const raw = await res.text();
    if (res.status === 429 || res.status === 402) {
      const why = raw.replace(/\s+/g, ' ').slice(0, 160);
      return { ok: false, reply: '', model, status: res.status, error: why || (res.status === 402 ? 'free tokens used up' : 'rate limited'), spent: true };
    }
    if (!res.ok) {
      return { ok: false, reply: '', model, status: res.status, error: raw.replace(/\s+/g, ' ').slice(0, 200), spent: false };
    }
    let reply = '';
    let used = model;
    try {
      const data = JSON.parse(raw) as any;
      reply = String(data?.choices?.[0]?.message?.content ?? '').trim();
      used = String(data?.model || model);
    } catch {
      reply = raw.slice(0, 4000);
    }
    return { ok: !!reply, reply, model: used, status: res.status, spent: false, error: reply ? undefined : 'empty reply' };
  } catch (err) {
    return { ok: false, reply: '', model, status: 0, error: err instanceof Error ? err.message : 'unknown error', spent: false };
  } finally {
    clearTimeout(timer);
  }
}

/** Each free model in turn on a server error; a 429 or 402 stops at once, it is the account talking. */
export async function freemodelChatAny(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  apiKey: string,
  opts: { maxTokens?: number; timeoutMs?: number } = {},
): Promise<FreeModelReply> {
  let last: FreeModelReply = { ok: false, reply: '', model: FREEMODEL_FREE_MODELS[0], status: 0, error: 'not tried', spent: false };
  for (const model of FREEMODEL_FREE_MODELS) {
    const r = await freemodelChat(messages, apiKey, { ...opts, model });
    if (r.ok) return r;
    last = r;
    // A 401 is the key being wrong: stop. A 403 is one model not being on this plan: try the next.
    if (r.status === 401 || r.spent) return r;
  }
  return last;
}
