// One model surface over many OpenAI-compatible providers. The user sees three
// modes (fast, expert, auto) and never which provider answered. Keys are stored
// encrypted per account, one row per provider, and only that account's keys are
// ever used. Routing and failover happen here.
import type { D1Db } from './db.ts';
import { open, seal, type ConnEnv } from './connections.ts';
import { presetRank, type Task } from './route.ts';

export type ExtEnv = ConnEnv;
export type Mode = 'fast' | 'expert' | 'auto';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

let ready: Promise<void> | null = null;
function ensureExternal(db: D1Db): Promise<void> {
  if (!ready) {
    ready = db
      .batch([
        db.prepare(
          `CREATE TABLE IF NOT EXISTS external_providers (
             user_id TEXT NOT NULL,
             provider TEXT NOT NULL,
             base_url TEXT NOT NULL,
             model_id TEXT NOT NULL,
             secret_iv TEXT NOT NULL,
             secret_ct TEXT NOT NULL,
             key_optional INTEGER NOT NULL DEFAULT 0,
             status TEXT NOT NULL DEFAULT 'active',
             failures INTEGER NOT NULL DEFAULT 0,
             cooldown_until INTEGER,
             created_at INTEGER NOT NULL,
             updated_at INTEGER NOT NULL,
             last_ok_at INTEGER,
             last_error TEXT,
             PRIMARY KEY (user_id, provider)
           )`,
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS external_mode (
             user_id TEXT PRIMARY KEY,
             mode TEXT NOT NULL DEFAULT 'auto',
             updated_at INTEGER NOT NULL
           )`,
        ),
      ])
      .then(() => undefined)
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
}

// Strongest first: this is the order the chain walks in expert and auto.
export const PRESETS = [
  { id: 'google', name: 'Google AI Studio', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', modelId: 'gemini-2.5-flash', keyUrl: 'https://aistudio.google.com/apikey', rank: 1, speed: 3 },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', modelId: 'nvidia/nemotron-3-ultra-550b-a55b:free', keyUrl: 'https://openrouter.ai/keys', rank: 2, speed: 6 },
  { id: 'nvidia', name: 'NVIDIA Build', baseUrl: 'https://integrate.api.nvidia.com/v1', modelId: 'deepseek-ai/deepseek-v3.1', keyUrl: 'https://build.nvidia.com', rank: 3, speed: 5 },
  { id: 'qwen', name: 'Qwen (Alibaba Model Studio)', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', modelId: 'qwen-plus', keyUrl: 'https://modelstudio.console.alibabacloud.com', rank: 4, speed: 5 },
  { id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', modelId: 'llama-3.3-70b-versatile', keyUrl: 'https://console.groq.com/keys', rank: 5, speed: 1 },
  { id: 'kilo', name: 'Kilo Gateway', baseUrl: 'https://ai-gateway.kilo.ai/api/v1', modelId: 'kilo-auto/free', keyUrl: 'https://kilo.ai', keyOptional: true, rank: 6, speed: 2 },
  { id: 'tokenharbor', name: 'Token Harbor', baseUrl: 'https://tokenharbor.ai/v1', modelId: 'deepseek/deepseek-chat:free', keyUrl: 'https://tokenharbor.ai', rank: 7, speed: 4 },
  { id: 'bytez', name: 'Bytez', baseUrl: 'https://api.bytez.com/models/v2/openai/v1', modelId: 'meta-llama/Llama-3.1-8B-Instruct', keyUrl: 'https://bytez.com', rank: 8, speed: 5 },
  { id: 'llmflux', name: 'LLMFlux', baseUrl: 'https://api.llmflux.dev/v1', modelId: 'gpt-4o-mini', keyUrl: 'https://llmflux.dev', rank: 9, speed: 5 },
  { id: 'unorouter', name: 'UnoRouter', baseUrl: 'https://api.unorouter.com/v1', modelId: 'openai/gpt-4o-mini', keyUrl: 'https://unorouter.com', rank: 10, speed: 5 },
  { id: 'apinex', name: 'APInex', baseUrl: 'https://api.apinex.bond/v1', modelId: 'gpt-4o-mini', keyUrl: 'https://api.apinex.bond', rank: 11, speed: 5 },
  { id: 'gonka', name: 'Gonka Broker', baseUrl: 'https://proxy.gonkabroker.com/v1', modelId: 'zai-org/GLM-5.3-Flash', keyUrl: 'https://gonkabroker.com', kind: 'reseller', rank: 12, speed: 6 },
  { id: 'opus', name: 'Opus Proxy (AbhiBots)', baseUrl: 'https://opus.abhibots.com/v1', modelId: 'claude-sonnet-4', keyUrl: 'https://opus.abhibots.com', kind: 'reseller', rank: 13, speed: 6 },
  { id: 'apmix', name: 'apmix', baseUrl: 'https://api.apmix.ai/v1', modelId: 'gpt-6-luna-free', keyUrl: 'https://apmix.ai', kind: 'paid-limited-free', rank: 14, speed: 6 },
] as const;

const META = new Map<string, any>(PRESETS.map((p) => [p.id as string, p as any]));

type Row = {
  provider: string;
  base_url: string;
  model_id: string;
  secret_iv: string;
  secret_ct: string;
  key_optional: number;
  status: string;
  failures: number;
  cooldown_until: number | null;
  last_ok_at: number | null;
  last_error: string | null;
  updated_at: number;
};

async function rowsFor(env: ExtEnv, uid: string): Promise<Row[]> {
  const res = await env.DB.prepare(
    'SELECT provider, base_url, model_id, secret_iv, secret_ct, key_optional, status, failures, cooldown_until, last_ok_at, last_error, updated_at FROM external_providers WHERE user_id = ?1',
  )
    .bind(uid)
    .all<Row>();
  return res.results || [];
}

async function modeFor(env: ExtEnv, uid: string): Promise<Mode> {
  const row = await env.DB.prepare('SELECT mode FROM external_mode WHERE user_id = ?1').bind(uid).first<{ mode: string }>();
  const m = String(row?.mode || 'auto');
  return m === 'fast' || m === 'expert' ? m : 'auto';
}

function order(rows: Row[], mode: Mode, task?: Task): Row[] {
  const rank = (r: Row) => META.get(r.provider as any)?.rank ?? 99;
  const speed = (r: Row) => META.get(r.provider as any)?.speed ?? 99;
  // The task comes first: the provider best at this kind of message leads, and the mode only breaks
  // ties among providers that are equally suited. Without a task the old ordering stands.
  const taskRank = (r: Row) => (task ? presetRank(task, r.provider) : 0);
  const list = [...rows];
  if (mode === 'fast') list.sort((a, b) => taskRank(a) - taskRank(b) || speed(a) - speed(b) || rank(a) - rank(b));
  else list.sort((a, b) => taskRank(a) - taskRank(b) || rank(a) - rank(b));
  return list;
}

// ---------- the chain ----------

type Msg = { role: 'system' | 'user' | 'assistant'; content: string };
export type ChainResult =
  | { ok: true; reply: string; model: string; provider: string; attempts: number; ms: number }
  | { ok: false; error: string; attempts: number; tried: string[] };

export async function runChain(env: ExtEnv, uid: string, messages: Msg[], opts: { mode?: Mode; maxTokens?: number; task?: Task } = {}): Promise<ChainResult> {
  await ensureExternal(env.DB);
  const rows = await rowsFor(env, uid);
  if (!rows.length) return { ok: false, error: 'No external provider is saved.', attempts: 0, tried: [] };
  const mode = opts.mode || (await modeFor(env, uid));
  const now = Date.now();
  const ordered = order(rows, mode, opts.task);
  const cooling = ordered.filter((r) => r.cooldown_until && r.cooldown_until > now);
  const chain = ordered.filter((r) => !(r.cooldown_until && r.cooldown_until > now));
  // Everything is cooling: still try, because a stale cooldown must not leave the user with nothing.
  const attemptOrder = chain.length ? chain : ordered;

  const tried: string[] = [];
  let attempts = 0;
  const started = Date.now();
  for (const row of attemptOrder) {
    attempts++;
    tried.push(row.provider);
    const key = row.key_optional ? (await open(env, row.secret_iv, row.secret_ct)) || '' : await open(env, row.secret_iv, row.secret_ct);
    if (!row.key_optional && !key) {
      await noteFailure(env, uid, row, 'stored key could not be decrypted', 3600_000);
      continue;
    }
    const ctl = new AbortController();
    // A long prompt needs longer to answer than a short one, or the first provider times out on a
    // paste that would have worked. 25s base, plus 1s per 10k characters, capped at 2 minutes.
    const totalChars = messages.reduce((n, m) => n + m.content.length, 0);
    const waitMs = Math.min(120000, 25000 + Math.round(totalChars / 10000) * 1000);
    const timer = setTimeout(() => ctl.abort(), waitMs);
    try {
      const res = await fetch(row.base_url + '/chat/completions', {
        method: 'POST',
        signal: ctl.signal,
        headers: { 'content-type': 'application/json', accept: 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
        body: JSON.stringify({ model: row.model_id, messages, max_tokens: opts.maxTokens || 1200, temperature: 0.6 }),
      });
      const raw = await res.text();
      if (!res.ok) {
        const detail = raw.replace(/\s+/g, ' ').slice(0, 200);
        const long = res.status === 401 || res.status === 403;
        await noteFailure(env, uid, row, 'HTTP ' + res.status + (detail ? ': ' + detail : ''), long ? 3600_000 : backoff(row.failures));
        continue;
      }
      let reply = '';
      let model = row.model_id;
      let reasoningOnly = false;
      try {
        const d = JSON.parse(raw) as any;
        reply = String(d?.choices?.[0]?.message?.content ?? '').trim();
        model = String(d?.model || row.model_id);
        // A thinking model can spend the whole budget before it writes the answer.
        reasoningOnly = !reply && !!String(d?.choices?.[0]?.message?.reasoning ?? '').trim();
      } catch {
        reply = raw.slice(0, 4000);
      }
      if (reasoningOnly) {
        // One retry with more room, which is what a thinking model needs to reach the answer.
        try {
          const res2 = await fetch(row.base_url + '/chat/completions', {
            method: 'POST',
            signal: ctl.signal,
            headers: { 'content-type': 'application/json', accept: 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
            body: JSON.stringify({ model: row.model_id, messages, max_tokens: Math.min(3000, (opts.maxTokens || 1200) * 2), temperature: 0.6 }),
          });
          const raw2 = await res2.text();
          if (res2.ok) {
            const d2 = JSON.parse(raw2) as any;
            reply = String(d2?.choices?.[0]?.message?.content ?? '').trim();
            model = String(d2?.model || row.model_id);
          }
        } catch {
          /* the first reply stays empty and the next provider gets its turn */
        }
      }
      if (!reply) {
        await noteFailure(env, uid, row, 'empty reply', backoff(row.failures));
        continue;
      }
      await noteSuccess(env, uid, row);
      return { ok: true, reply, model, provider: row.provider, attempts, ms: Date.now() - started };
    } catch (err) {
      const aborted = err instanceof Error && err.name === 'AbortError';
      await noteFailure(env, uid, row, aborted ? 'no answer within ' + Math.round(waitMs / 1000) + ' seconds' : 'network: ' + (err instanceof Error ? err.message : 'unknown'), backoff(row.failures));
    } finally {
      clearTimeout(timer);
    }
  }
  void cooling;
  return { ok: false, error: 'Every saved provider failed.', attempts, tried };
}

function backoff(failures: number): number {
  const step = Math.min(Math.max(failures, 1), 6);
  return Math.min(30_000 * Math.pow(2, step - 1), 30 * 60_000);
}

async function noteFailure(env: ExtEnv, uid: string, row: Row, error: string, cooldownMs: number): Promise<void> {
  const failures = (row.failures || 0) + 1;
  await env.DB.prepare('UPDATE external_providers SET failures = ?1, cooldown_until = ?2, last_error = ?3, status = ?4, updated_at = ?5 WHERE user_id = ?6 AND provider = ?7')
    .bind(failures, Date.now() + cooldownMs, error.slice(0, 300), 'error', Date.now(), uid, row.provider)
    .run()
    .catch(() => null);
}

async function noteSuccess(env: ExtEnv, uid: string, row: Row): Promise<void> {
  const now = Date.now();
  await env.DB.prepare('UPDATE external_providers SET failures = 0, cooldown_until = NULL, last_error = NULL, status = ?1, last_ok_at = ?2, updated_at = ?2 WHERE user_id = ?3 AND provider = ?4')
    .bind('active', now, uid, row.provider)
    .run()
    .catch(() => null);
}

// ---------- routes ----------

async function status(env: ExtEnv, uid: string): Promise<Response> {
  const rows = await rowsFor(env, uid);
  const mode = await modeFor(env, uid);
  const now = Date.now();
  const providers = order(rows, mode).map((r) => ({
    provider: r.provider,
    name: META.get(r.provider as any)?.name || r.provider,
    modelId: r.model_id,
    keyOptional: !!r.key_optional,
    status: r.status,
    cooling: !!(r.cooldown_until && r.cooldown_until > now),
    lastOkAt: r.last_ok_at,
    lastError: r.last_error,
  }));
  return json({
    mode,
    modes: [
      { id: 'fast', label: 'سريع' },
      { id: 'expert', label: 'خبير' },
      { id: 'auto', label: 'أوتو' },
    ],
    connected: providers.length > 0,
    providers,
    note: providers.length
      ? 'Your own keys only. Requests go to whichever provider answers first, in a fixed order you can change.'
      : 'No external model is connected. Sora answers with its own model.',
    presets: PRESETS,
  });
}

async function setMode(req: Request, env: ExtEnv, uid: string): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { mode?: string } | null;
  const mode = String(body?.mode || '');
  if (mode !== 'fast' && mode !== 'expert' && mode !== 'auto') return json({ ok: false, error: 'Pick one of: fast, expert, auto.' }, 400);
  await env.DB.prepare('INSERT INTO external_mode (user_id, mode, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET mode = excluded.mode, updated_at = excluded.updated_at')
    .bind(uid, mode, Date.now())
    .run();
  return json({ ok: true, mode });
}

function cleanBase(raw: string): string {
  const v = raw.trim().replace(/\/+$/, '');
  return /^https:\/\/[^\s]+$/i.test(v) ? v : '';
}

async function saveProvider(req: Request, env: ExtEnv, uid: string): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { provider?: string; baseUrl?: string; modelId?: string; key?: string } | null;
  const preset = META.get(String(body?.provider || '') as any);
  const base = cleanBase(String(body?.baseUrl || preset?.baseUrl || ''));
  const model = String(body?.modelId || preset?.modelId || '').trim();
  const key = String(body?.key || '').trim();
  const keyOptional = !!preset?.keyOptional;
  if (!preset) return json({ ok: false, error: 'Pick a provider from the list.' }, 400);
  if (!base) return json({ ok: false, error: 'The base URL has to start with https:// and have no spaces.' }, 400);
  if (!model || !/^[A-Za-z0-9._:\/-]{1,120}$/.test(model)) return json({ ok: false, error: 'Give the model id that provider uses.' }, 400);
  if (!key && !keyOptional) return json({ ok: false, error: 'Paste the API key for that provider, or pick one that runs without a key.' }, 400);
  if (key.length > 400) return json({ ok: false, error: 'That key is longer than any provider uses.' }, 400);

  const sealed = await seal(env, key);
  if (!sealed) return json({ ok: false, error: 'No encryption key is set on the server, so the API key cannot be stored safely.' }, 500);

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO external_providers (user_id, provider, base_url, model_id, secret_iv, secret_ct, key_optional, status, failures, cooldown_until, created_at, updated_at, last_ok_at, last_error)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'active', 0, NULL, ?8, ?8, NULL, NULL)
     ON CONFLICT(user_id, provider) DO UPDATE SET
       base_url = excluded.base_url,
       model_id = excluded.model_id,
       secret_iv = excluded.secret_iv,
       secret_ct = excluded.secret_ct,
       key_optional = excluded.key_optional,
       status = 'active',
       failures = 0,
       cooldown_until = NULL,
       updated_at = excluded.updated_at,
       last_error = NULL`,
  )
    .bind(uid, preset.id, base, model, sealed.iv, sealed.ct, keyOptional ? 1 : 0, now)
    .run();

  return json({ ok: true, provider: preset.id, name: preset.name });
}

async function removeProvider(env: ExtEnv, uid: string, provider: string): Promise<Response> {
  await env.DB.prepare('DELETE FROM external_providers WHERE user_id = ?1 AND provider = ?2').bind(uid, provider).run();
  return json({ ok: true, provider });
}

// One tiny request per saved provider, in chain order, and the provider's own
// words when it fails. Nothing is hidden here: this is the advanced layer.
async function testChain(env: ExtEnv, uid: string): Promise<Response> {
  const rows = await rowsFor(env, uid);
  if (!rows.length) return json({ ok: false, error: 'No provider is saved yet.' }, 200);
  const mode = await modeFor(env, uid);
  const results: { provider: string; name: string; ok: boolean; detail: string; ms: number }[] = [];
  for (const row of order(rows, mode)) {
    const started = Date.now();
    const key = (await open(env, row.secret_iv, row.secret_ct)) || '';
    if (!row.key_optional && !key) {
      results.push({ provider: row.provider, name: META.get(row.provider)?.name || row.provider, ok: false, detail: 'the stored key could not be decrypted', ms: 0 });
      continue;
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const res = await fetch(row.base_url + '/chat/completions', {
        method: 'POST',
        signal: ctl.signal,
        headers: { 'content-type': 'application/json', accept: 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
        body: JSON.stringify({ model: row.model_id, messages: [{ role: 'user', content: 'Reply with the single word: ok' }], max_tokens: 16, temperature: 0 }),
      });
      const raw = await res.text();
      const ms = Date.now() - started;
      if (!res.ok) {
        const detail = 'HTTP ' + res.status + ': ' + raw.replace(/\s+/g, ' ').slice(0, 160);
        await noteFailure(env, uid, row, detail, res.status === 401 || res.status === 403 ? 3600_000 : backoff(row.failures));
        results.push({ provider: row.provider, name: META.get(row.provider)?.name || row.provider, ok: false, detail, ms });
        continue;
      }
      await noteSuccess(env, uid, row);
      results.push({ provider: row.provider, name: META.get(row.provider)?.name || row.provider, ok: true, detail: 'answered', ms });
    } catch (err) {
      const aborted = err instanceof Error && err.name === 'AbortError';
      const detail = aborted ? 'no answer within 20 seconds' : 'network: ' + (err instanceof Error ? err.message : 'unknown');
      await noteFailure(env, uid, row, detail, backoff(row.failures));
      results.push({ provider: row.provider, name: META.get(row.provider)?.name || row.provider, ok: false, detail, ms: Date.now() - started });
    } finally {
      clearTimeout(timer);
    }
  }
  return json({ ok: results.some((r) => r.ok), mode, results });
}

export async function handleExternalApi(req: Request, env: ExtEnv, session: { uid: string }, url: URL): Promise<Response | null> {
  const { pathname } = url;
  if (!pathname.startsWith('/api/external-model')) return null;
  const uid = session.uid;
  try {
    await ensureExternal(env.DB);
    if (pathname === '/api/external-model' && req.method === 'GET') return await status(env, uid);
    if (pathname === '/api/external-model/mode' && req.method === 'POST') return await setMode(req, env, uid);
    if (pathname === '/api/external-model/providers' && req.method === 'POST') return await saveProvider(req, env, uid);
    const del = /^\/api\/external-model\/providers\/([a-z0-9-]+)$/.exec(pathname);
    if (del && req.method === 'DELETE') return await removeProvider(env, uid, del[1]);
    if (pathname === '/api/external-model/test' && req.method === 'POST') return await testChain(env, uid);
    if (pathname === '/api/external-model/chat' && req.method === 'POST') {
      const body = (await req.json().catch(() => null)) as { messages?: Msg[] } | null;
      const messages = Array.isArray(body?.messages) ? body!.messages!.slice(-20) : [];
      if (!messages.length) return json({ error: 'Send at least one message.' }, 400);
      const out = await runChain(env, uid, messages);
      return json(out.ok ? { reply: out.reply, model: out.model, attempts: out.attempts, ms: out.ms } : { error: out.error, tried: out.tried });
    }
    return json({ error: 'No such external-model route.' }, 404);
  } catch (err) {
    return json({ error: 'External model failed: ' + (err instanceof Error ? err.message : 'unknown') }, 500);
  }
}
