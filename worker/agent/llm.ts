// Small provider wrapper for the planner. Free tiers only: Groq first, Gemini as fallback.
// Self-contained (no imports from the rest of the app) so the agent never breaks when the
// chat pipeline changes.

interface Msg {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'llama-3.1-8b-instant',
  'gemma2-9b-it',
];

const GEMINI_MODELS = ['gemini-2.0-flash', 'gemini-1.5-flash'];

function keyOf(env: any, name: string): string {
  const v = env?.[name];
  return typeof v === 'string' ? v.trim() : '';
}

async function withTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function groq(env: any, messages: Msg[], json: boolean, maxTokens: number): Promise<string> {
  const key = keyOf(env, 'GROQ_API_KEY');
  if (!key) throw new Error('GROQ_API_KEY is not set on the Worker');
  const preferred = keyOf(env, 'AGENT_MODEL');
  const models = preferred ? [preferred, ...GROQ_MODELS] : GROQ_MODELS;
  let lastError = '';
  for (const model of models) {
    const res = await withTimeout(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.2,
          max_tokens: maxTokens,
          ...(json ? { response_format: { type: 'json_object' } } : {}),
        }),
      },
      30_000,
    ).catch((err: any) => {
      lastError = `groq ${model}: ${err?.message || 'request failed'}`;
      return null;
    });
    if (!res) continue;
    if (!res.ok) {
      lastError = `groq ${model}: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`;
      continue;
    }
    const data: any = await res.json().catch(() => null);
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text === 'string' && text.trim()) return text.trim();
    lastError = `groq ${model}: empty reply`;
  }
  throw new Error(lastError || 'Groq returned no answer');
}

async function gemini(env: any, messages: Msg[], maxTokens: number): Promise<string> {
  const key = keyOf(env, 'GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY is not set on the Worker');
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const preferred = keyOf(env, 'GEMINI_CHAT_MODEL');
  const models = preferred ? [preferred, ...GEMINI_MODELS] : GEMINI_MODELS;
  let lastError = '';
  for (const model of models) {
    const res = await withTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          contents,
          generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens },
        }),
      },
      30_000,
    ).catch((err: any) => {
      lastError = `gemini ${model}: ${err?.message || 'request failed'}`;
      return null;
    });
    if (!res) continue;
    if (!res.ok) {
      lastError = `gemini ${model}: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`;
      continue;
    }
    const data: any = await res.json().catch(() => null);
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('').trim();
    if (text) return text;
    lastError = `gemini ${model}: empty reply`;
  }
  throw new Error(lastError || 'Gemini returned no answer');
}

/** One chat completion. Groq first, Gemini if Groq fails. Returns plain text. */
export async function complete(env: any, messages: Msg[], opts: { json?: boolean; maxTokens?: number } = {}): Promise<string> {
  const json = opts.json !== false;
  const maxTokens = opts.maxTokens ?? 1200;
  try {
    return await groq(env, messages, json, maxTokens);
  } catch (first: any) {
    try {
      return await gemini(env, messages, maxTokens);
    } catch (second: any) {
      throw new Error(`${first?.message || first} | ${second?.message || second}`);
    }
  }
}

/** Pull the first JSON object out of a model reply that may be wrapped in prose or fences. */
export function extractJson(text: string): any | null {
  const raw = String(text || '').trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1].trim() : raw;
  try {
    return JSON.parse(body);
  } catch {
    /* fall through */
  }
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(body.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  return null;
}
