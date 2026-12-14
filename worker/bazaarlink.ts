// BazaarLink as a last-resort provider: it answers only after Google and Groq have both failed.
//
// Two rules are built in, because this account is free-only and has no card:
//   1. only the free model ids below can ever be named, so no paid model can be picked by mistake;
//   2. every request carries X-Free-Fallback: false, which stops BazaarLink from quietly continuing
//      on a paid price when the free quota is spent. A spent quota comes back as 429 instead, and the
//      provider goes into a cooldown like any other that failed.
export const BAZAARLINK_BASE = 'https://api.bazaarlink.ai/v1';

/** The free models on the account's list that are not the uncensored ("abliterated") variants. */
export const BAZAARLINK_FREE_MODELS = [
  'deepseek/deepseek-flash-free',
  'qwen/qwen3.7-flash',
  'nvidia/nemotron-3.5-lightning-free',
  'deepseek/deepseek-v4-flash-0731free',
];

export const BAZAARLINK_LIMITS = { perMinute: 10, perDay: 60 };

export interface BazaarReply {
  ok: boolean;
  reply: string;
  model: string;
  status: number;
  error?: string;
  /** True when the free quota is spent: the caller must not try again today. */
  spent: boolean;
}

/** Only a model on the free list is ever sent, whatever the caller asks for. */
export function freeModel(requested?: string): string {
  const asked = String(requested || '').trim();
  return BAZAARLINK_FREE_MODELS.includes(asked) ? asked : BAZAARLINK_FREE_MODELS[0];
}

/**
 * One chat completion, free models only. A 429 means the free quota is gone: it is reported as spent
 * and never retried with a paid fallback.
 */
export async function bazaarChat(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  apiKey: string,
  opts: { model?: string; maxTokens?: number; timeoutMs?: number } = {},
): Promise<BazaarReply> {
  const key = String(apiKey || '').trim();
  const model = freeModel(opts.model);
  if (!key) return { ok: false, reply: '', model, status: 0, error: 'no key', spent: false };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 30000);
  try {
    const res = await fetch(BAZAARLINK_BASE + '/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        authorization: 'Bearer ' + key,
        // The whole point: never continue on a paid price when the free quota runs out.
        'X-Free-Fallback': 'false',
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: opts.maxTokens || 1200,
        temperature: 0.6,
      }),
    });
    const raw = await res.text();
    if (res.status === 429) {
      // Keep the site's own words: a per-account cap and a site-wide capacity cap read differently.
      const why = raw.replace(/\s+/g, ' ').slice(0, 160);
      return { ok: false, reply: '', model, status: 429, error: why || 'free quota spent', spent: true };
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

/**
 * The same call, trying each free model in turn. A 429 or a 5xx moves to the next free model rather
 * than giving up, which is what a shared free pool needs. An auth failure stops at once: retrying a
 * bad key just burns attempts.
 */
export async function bazaarChatAny(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  apiKey: string,
  opts: { maxTokens?: number; timeoutMs?: number } = {},
): Promise<BazaarReply> {
  let last: BazaarReply = { ok: false, reply: '', model: BAZAARLINK_FREE_MODELS[0], status: 0, error: 'not tried', spent: false };
  for (const model of BAZAARLINK_FREE_MODELS) {
    const r = await bazaarChat(messages, apiKey, { ...opts, model });
    if (r.ok) return r;
    last = r;
    if (r.status === 401 || r.status === 403) return r;
    // A 429 is the pool or the address being told to slow down, not one model being busy: stop, do not
    // hammer the other three. Only a 5xx or a network error moves on to the next free model.
    if (r.spent) return { ...r, spent: true };
  }
  return last;
}
