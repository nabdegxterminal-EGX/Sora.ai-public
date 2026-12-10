// Labs API: the newer Sora tools that need the server.
// Link checker, document Q&A (RAG over D1 + Workers AI embeddings), shared chats,
// the CVE board, and the optional VirusTotal hash lookup.
//
// Everything here runs inside the free Cloudflare plan: D1 for storage, the
// Workers AI binding for embeddings, and public feeds that need no API key.
import type { D1Db } from './db.ts';
import { queryGroqChat } from '../src/server/groqClient.ts';
import type { GroqChatMessage } from '../src/server/groqClient.ts';

export interface LabsEnv {
  DB: D1Db;
  AI?: { run: (model: string, input: Record<string, unknown>) => Promise<any> };
  GROQ_API_KEY?: string;
  VT_API_KEY?: string;
}

const EMBED_MODEL = '@cf/baai/bge-small-en-v1.5';
const MAX_DOC_CHARS = 120_000;
const MAX_CHUNKS = 240;
const CHUNK_CHARS = 900;
const MAX_COLLAB_MESSAGES = 400;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

function randomId(len = 12): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

function roomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

let schemaReady: Promise<void> | null = null;
function ensureLabsSchema(db: D1Db): Promise<void> {
  if (!schemaReady) {
    schemaReady = db
      .batch([
        db.prepare(
          `CREATE TABLE IF NOT EXISTS lab_docs (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             name TEXT NOT NULL,
             chars INTEGER NOT NULL,
             chunks INTEGER NOT NULL,
             created_at INTEGER NOT NULL
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_lab_docs_user ON lab_docs(user_id, created_at DESC)`),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS lab_chunks (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             doc_id TEXT NOT NULL,
             user_id TEXT NOT NULL,
             idx INTEGER NOT NULL,
             body TEXT NOT NULL,
             vec TEXT NOT NULL
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_lab_chunks_doc ON lab_chunks(doc_id)`),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS lab_rooms (
             code TEXT PRIMARY KEY,
             title TEXT NOT NULL,
             created_by TEXT NOT NULL,
             created_at INTEGER NOT NULL
           )`,
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS lab_messages (
             id TEXT PRIMARY KEY,
             code TEXT NOT NULL,
             user_id TEXT NOT NULL,
             name TEXT NOT NULL,
             body TEXT NOT NULL,
             created_at INTEGER NOT NULL
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_lab_messages_code ON lab_messages(code, created_at)`),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS lab_cache (
             key TEXT PRIMARY KEY,
             body TEXT NOT NULL,
             updated_at INTEGER NOT NULL
           )`,
        ),
      ])
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

async function cacheGet(db: D1Db, key: string, maxAgeSec: number): Promise<any | null> {
  const row = await db.prepare('SELECT body, updated_at FROM lab_cache WHERE key = ?1').bind(key).first<{ body: string; updated_at: number }>();
  if (!row) return null;
  if (nowSec() - row.updated_at > maxAgeSec) return null;
  try {
    return JSON.parse(row.body);
  } catch {
    return null;
  }
}

async function cachePut(db: D1Db, key: string, value: unknown): Promise<void> {
  await db
    .prepare('INSERT INTO lab_cache (key, body, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET body = ?2, updated_at = ?3')
    .bind(key, JSON.stringify(value), nowSec())
    .run();
}

// ---------- link checker ----------

function hostIsPrivate(host: string): boolean {
  const h = host.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (h.startsWith('[') || h.includes(':')) return true;
  return false;
}

function normalizeUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u;
  } catch {
    return null;
  }
}

async function linkCheck(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { url?: string } | null;
  const target = normalizeUrl(String(body?.url || ''));
  if (!target) return json({ error: 'Enter a full link, for example https://example.com/login.' }, 400);
  if (hostIsPrivate(target.hostname)) return json({ error: 'That address is on a private network, so it cannot be checked.' }, 400);

  const chain: Array<{ url: string; status: number }> = [];
  let current = target;
  let finalResponse: Response | null = null;
  for (let hop = 0; hop < 5; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let res: Response;
    try {
      res = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SoraLinkCheck/1.0)', Accept: 'text/html,*/*' },
      });
    } catch (err) {
      clearTimeout(timer);
      return json({
        ok: false,
        chain,
        final: current.toString(),
        error: 'The site did not answer: ' + (err instanceof Error ? err.message : 'connection failed'),
      });
    }
    clearTimeout(timer);
    chain.push({ url: current.toString(), status: res.status });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      const next = new URL(location, current);
      if (hostIsPrivate(next.hostname)) {
        return json({ ok: true, chain, final: next.toString(), note: 'The link redirects to a private address.' });
      }
      current = next;
      continue;
    }
    finalResponse = res;
    break;
  }

  const headers = finalResponse ? finalResponse.headers : new Headers();
  const server = headers.get('server') || '';
  const powered = headers.get('x-powered-by') || '';
  const contentType = headers.get('content-type') || '';
  let title = '';
  if (finalResponse && contentType.includes('text/html')) {
    try {
      const text = (await finalResponse.text()).slice(0, 200_000);
      const match = /<title[^>]*>([\s\S]{0,200}?)<\/title>/i.exec(text);
      title = match ? match[1].replace(/\s+/g, ' ').trim() : '';
    } catch {
      title = '';
    }
  }

  return json({
    ok: true,
    chain,
    final: current.toString(),
    status: finalResponse ? finalResponse.status : chain[chain.length - 1]?.status || 0,
    title,
    server,
    powered,
    contentType,
  });
}

// ---------- document Q&A ----------

function chunkText(text: string): string[] {
  const clean = text.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
  const chunks: string[] = [];
  let buffer = '';
  for (const para of clean.split(/\n{2,}/)) {
    if (!para.trim()) continue;
    if ((buffer + '\n\n' + para).length <= CHUNK_CHARS) {
      buffer = buffer ? buffer + '\n\n' + para : para;
      continue;
    }
    if (buffer) chunks.push(buffer);
    if (para.length <= CHUNK_CHARS) {
      buffer = para;
    } else {
      for (let i = 0; i < para.length; i += CHUNK_CHARS) chunks.push(para.slice(i, i + CHUNK_CHARS));
      buffer = '';
    }
    if (chunks.length >= MAX_CHUNKS) break;
  }
  if (buffer) chunks.push(buffer);
  return chunks.slice(0, MAX_CHUNKS);
}

async function embed(env: LabsEnv, texts: string[]): Promise<number[][] | null> {
  if (!env.AI || texts.length === 0) return null;
  try {
    const out = await env.AI.run(EMBED_MODEL, { text: texts });
    const data = (out as any)?.data;
    if (Array.isArray(data) && Array.isArray(data[0])) return data as number[][];
    return null;
  } catch {
    return null;
  }
}

// Keyword score used when the embedding model is unavailable, and as a small boost.
function keywordScore(question: string, body: string): number {
  const words = question
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06FF]+/)
    .filter((w) => w.length > 2)
    .slice(0, 24);
  if (words.length === 0) return 0;
  const lower = body.toLowerCase();
  let hits = 0;
  for (const w of words) if (lower.includes(w)) hits++;
  return hits / words.length;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

async function ingestDoc(req: Request, env: LabsEnv, uid: string): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { name?: string; text?: string } | null;
  const name = String(body?.name || 'document').slice(0, 120);
  const text = String(body?.text || '');
  if (text.trim().length < 200) return json({ error: 'That document has too little readable text (needs at least 200 characters).' }, 400);
  const clipped = text.slice(0, MAX_DOC_CHARS);
  const chunks = chunkText(clipped);
  if (chunks.length === 0) return json({ error: 'Could not split that document into readable pieces.' }, 400);

  const vectors = await embed(env, chunks);
  const docId = randomId(14);
  await env.DB.prepare('INSERT INTO lab_docs (id, user_id, name, chars, chunks, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(docId, uid, name, clipped.length, chunks.length, nowSec())
    .run();

  const statements = chunks.map((chunk, idx) => {
    const vec = vectors && vectors[idx] ? JSON.stringify(vectors[idx].map((v) => Math.round(v * 1000) / 1000)) : '[]';
    return env.DB.prepare('INSERT INTO lab_chunks (doc_id, user_id, idx, body, vec) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(docId, uid, idx, chunk, vec);
  });
  for (let i = 0; i < statements.length; i += 40) {
    await env.DB.batch(statements.slice(i, i + 40));
  }

  return json({
    ok: true,
    doc: { id: docId, name, chars: clipped.length, chunks: chunks.length, createdAt: nowSec() },
    embedded: !!vectors,
  });
}

async function askDoc(req: Request, env: LabsEnv, uid: string): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { docId?: string; question?: string } | null;
  const docId = String(body?.docId || '');
  const question = String(body?.question || '').trim();
  if (!docId || question.length < 2) return json({ error: 'Pick a document and type a question.' }, 400);

  const doc = await env.DB.prepare('SELECT id, name, chunks FROM lab_docs WHERE id = ?1 AND user_id = ?2').bind(docId, uid).first<{ id: string; name: string; chunks: number }>();
  if (!doc) return json({ error: 'That document is not in your library.' }, 404);

  const rows = await env.DB.prepare('SELECT idx, body, vec FROM lab_chunks WHERE doc_id = ?1 AND user_id = ?2 ORDER BY idx ASC LIMIT 400')
    .bind(docId, uid)
    .all<{ idx: number; body: string; vec: string }>();
  const chunks = rows.results || [];
  if (chunks.length === 0) return json({ error: 'That document has no stored text.' }, 404);

  const qvec = (await embed(env, [question]))?.[0] || null;
  const scored = chunks.map((row) => {
    let vec: number[] = [];
    try {
      vec = JSON.parse(row.vec);
    } catch {
      vec = [];
    }
    const semantic = qvec && vec.length ? cosine(qvec, vec) : 0;
    const keyword = keywordScore(question, row.body);
    return { idx: row.idx, body: row.body, score: semantic * 0.75 + keyword * 0.25 };
  });
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 6);

  const context = top
    .map((c, i) => `[Excerpt ${i + 1}]\n${c.body}`)
    .join('\n\n')
    .slice(0, 9000);

  const apiKey = (env.GROQ_API_KEY || '').trim();
  if (!apiKey) {
    return json({
      ok: true,
      answer: '',
      excerpts: top.map((c) => ({ idx: c.idx, text: c.body.slice(0, 700), score: Math.round(c.score * 1000) / 1000 })),
      note: 'The answer model is not configured, so here are the closest passages from your document.',
    });
  }

  const messages: GroqChatMessage[] = [
    {
      role: 'system',
      content:
        'You answer questions using only the numbered excerpts from the user document. Quote short phrases from the excerpts when useful. ' +
        'If the answer is not in the excerpts, say clearly that the document does not cover it. Never invent facts, names or numbers. ' +
        'Answer in the same language as the question. Keep it tight: a short paragraph or a few bullets.',
    },
    { role: 'user', content: `Document: ${doc.name}\n\n${context}\n\nQuestion: ${question}` },
  ];

  try {
    const result = await queryGroqChat(messages, apiKey, 22000);
    return json({
      ok: true,
      answer: result.reply,
      model: result.model,
      excerpts: top.map((c) => ({ idx: c.idx, text: c.body.slice(0, 500), score: Math.round(c.score * 1000) / 1000 })),
    });
  } catch (err) {
    return json({
      ok: true,
      answer: '',
      excerpts: top.map((c) => ({ idx: c.idx, text: c.body.slice(0, 700), score: Math.round(c.score * 1000) / 1000 })),
      note: 'The answer model failed (' + (err instanceof Error ? err.message : 'unknown error') + '), so here are the closest passages.',
    });
  }
}

// ---------- shared chats ----------

async function collabNew(req: Request, env: LabsEnv, uid: string): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { title?: string } | null;
  const title = String(body?.title || 'Shared chat').slice(0, 80);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = roomCode();
    const existing = await env.DB.prepare('SELECT code FROM lab_rooms WHERE code = ?1').bind(code).first();
    if (existing) continue;
    await env.DB.prepare('INSERT INTO lab_rooms (code, title, created_by, created_at) VALUES (?1, ?2, ?3, ?4)')
      .bind(code, title, uid, nowSec())
      .run();
    return json({ ok: true, code, title });
  }
  return json({ error: 'Could not create a room, try again.' }, 500);
}

async function collabRead(env: LabsEnv, code: string, since: number): Promise<Response> {
  const room = await env.DB.prepare('SELECT code, title FROM lab_rooms WHERE code = ?1').bind(code).first<{ code: string; title: string }>();
  if (!room) return json({ error: 'No shared chat with that code.' }, 404);
  const rows = await env.DB.prepare(
    'SELECT id, user_id, name, body, created_at FROM lab_messages WHERE code = ?1 AND created_at > ?2 ORDER BY created_at ASC LIMIT 200',
  )
    .bind(code, since)
    .all<{ id: string; user_id: string; name: string; body: string; created_at: number }>();
  return json({ ok: true, code: room.code, title: room.title, messages: rows.results || [] });
}

async function collabPost(req: Request, env: LabsEnv, uid: string, code: string, name: string): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { text?: string } | null;
  const text = String(body?.text || '').trim().slice(0, 2000);
  if (!text) return json({ error: 'Type a message first.' }, 400);
  const room = await env.DB.prepare('SELECT code FROM lab_rooms WHERE code = ?1').bind(code).first();
  if (!room) return json({ error: 'No shared chat with that code.' }, 404);
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM lab_messages WHERE code = ?1').bind(code).first<{ n: number }>();
  if ((count?.n || 0) >= MAX_COLLAB_MESSAGES) return json({ error: 'This shared chat is full. Start a new one.' }, 429);
  await env.DB.prepare('INSERT INTO lab_messages (id, code, user_id, name, body, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(randomId(16), code, uid, name, text, nowSec())
    .run();
  return json({ ok: true });
}

// ---------- CVE board ----------

interface CveItem {
  id: string;
  title: string;
  severity: string;
  score: number | null;
  published: string;
  kev: boolean;
  url: string;
}

function severityOf(score: number | null): string {
  if (score === null) return 'unknown';
  if (score >= 9) return 'critical';
  if (score >= 7) return 'high';
  if (score >= 4) return 'medium';
  return 'low';
}

async function loadCves(env: LabsEnv): Promise<{ items: CveItem[]; source: string; cached: boolean }> {
  const cached = await cacheGet(env.DB, 'cve-board', 3600);
  if (cached) return { items: cached.items as CveItem[], source: String(cached.source || 'cache'), cached: true };

  const items: CveItem[] = [];

  // CISA Known Exploited Vulnerabilities: the ones attackers are using right now.
  try {
    const res = await fetch('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const feed = (await res.json()) as { vulnerabilities?: any[] };
      const list = (feed.vulnerabilities || []).slice().sort((a, b) => String(b.dateAdded).localeCompare(String(a.dateAdded))).slice(0, 12);
      for (const v of list) {
        items.push({
          id: String(v.cveID || ''),
          title: String(v.vulnerabilityName || v.shortDescription || '').slice(0, 220),
          severity: 'exploited',
          score: null,
          published: String(v.dateAdded || ''),
          kev: true,
          url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(String(v.cveID || ''))}`,
        });
      }
    }
  } catch {
    /* feed unavailable */
  }

  // NVD: the newest published CVEs.
  try {
    const end = new Date();
    const start = new Date(end.getTime() - 7 * 24 * 3600 * 1000);
    const fmt = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, '.000Z');
    const url = `https://services.nvd.nist.gov/rest/json/cves/2.0?resultsPerPage=25&pubStartDate=${encodeURIComponent(fmt(start))}&pubEndDate=${encodeURIComponent(fmt(end))}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const data = (await res.json()) as { vulnerabilities?: any[] };
      for (const entry of (data.vulnerabilities || []).slice(0, 25)) {
        const cve = entry.cve || {};
        const metrics = cve.metrics || {};
        const metric =
          (metrics.cvssMetricV31 && metrics.cvssMetricV31[0]) ||
          (metrics.cvssMetricV30 && metrics.cvssMetricV30[0]) ||
          (metrics.cvssMetricV2 && metrics.cvssMetricV2[0]) ||
          null;
        const score = metric?.cvssData?.baseScore ?? null;
        const description = (cve.descriptions || []).find((d: any) => d.lang === 'en')?.value || '';
        items.push({
          id: String(cve.id || ''),
          title: String(description).slice(0, 260),
          severity: severityOf(typeof score === 'number' ? score : null),
          score: typeof score === 'number' ? score : null,
          published: String(cve.published || '').slice(0, 10),
          kev: false,
          url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(String(cve.id || ''))}`,
        });
      }
    }
  } catch {
    /* feed unavailable */
  }

  const source = items.length ? 'CISA KEV + NVD' : 'unavailable';
  if (items.length) await cachePut(env.DB, 'cve-board', { items, source });
  return { items, source, cached: false };
}

// ---------- VirusTotal ----------

async function vtLookup(req: Request, env: LabsEnv): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { hash?: string } | null;
  const hash = String(body?.hash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{32}$|^[a-f0-9]{40}$|^[a-f0-9]{64}$/.test(hash)) return json({ error: 'That is not a file hash (needs 32, 40 or 64 hex characters).' }, 400);
  const key = (env.VT_API_KEY || '').trim();
  if (!key) return json({ configured: false, hash });
  try {
    const res = await fetch(`https://www.virustotal.com/api/v3/files/${hash}`, { headers: { 'x-apikey': key } });
    if (res.status === 404) return json({ configured: true, hash, found: false });
    if (!res.ok) return json({ configured: true, hash, error: 'VirusTotal answered ' + res.status }, 200);
    const data = (await res.json()) as any;
    const attrs = data?.data?.attributes || {};
    const stats = attrs.last_analysis_stats || {};
    return json({
      configured: true,
      found: true,
      hash,
      name: attrs.meaningful_name || attrs.known_as || '',
      type: attrs.type_description || '',
      malicious: stats.malicious || 0,
      suspicious: stats.suspicious || 0,
      harmless: stats.harmless || 0,
      undetected: stats.undetected || 0,
      engines: Object.keys(attrs.last_analysis_results || {}).length,
      firstSeen: attrs.first_submission_date ? new Date(attrs.first_submission_date * 1000).toISOString().slice(0, 10) : '',
      tags: Array.isArray(attrs.tags) ? attrs.tags.slice(0, 6) : [],
      url: `https://www.virustotal.com/gui/file/${hash}`,
    });
  } catch (err) {
    return json({ configured: true, hash, error: 'Lookup failed: ' + (err instanceof Error ? err.message : 'unknown') }, 200);
  }
}

// ---------- router ----------

export async function handleLabsApi(
  req: Request,
  env: LabsEnv,
  session: { uid: string; name?: string },
  url: URL,
): Promise<Response | null> {
  const { pathname } = url;
  if (!pathname.startsWith('/api/labs/')) return null;
  await ensureLabsSchema(env.DB);
  const uid = session.uid;
  const displayName = (session.name || 'Guest').slice(0, 40);

  try {
    if (pathname === '/api/labs/link-check' && req.method === 'POST') return await linkCheck(req);

    if (pathname === '/api/labs/docs' && req.method === 'GET') {
      const rows = await env.DB.prepare('SELECT id, name, chars, chunks, created_at FROM lab_docs WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 50')
        .bind(uid)
        .all();
      return json({ docs: rows.results || [] });
    }
    if (pathname === '/api/labs/docs' && req.method === 'POST') return await ingestDoc(req, env, uid);
    if (pathname === '/api/labs/docs/ask' && req.method === 'POST') return await askDoc(req, env, uid);
    const docDelete = /^\/api\/labs\/docs\/([a-z0-9]+)$/.exec(pathname);
    if (docDelete && req.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM lab_chunks WHERE doc_id = ?1 AND user_id = ?2').bind(docDelete[1], uid).run();
      await env.DB.prepare('DELETE FROM lab_docs WHERE id = ?1 AND user_id = ?2').bind(docDelete[1], uid).run();
      return json({ ok: true });
    }

    if (pathname === '/api/labs/collab' && req.method === 'POST') return await collabNew(req, env, uid);
    const roomMatch = /^\/api\/labs\/collab\/([A-Z0-9]{4,10})$/.exec(pathname);
    if (roomMatch) {
      if (req.method === 'GET') return await collabRead(env, roomMatch[1], Number(url.searchParams.get('since') || 0));
      if (req.method === 'POST') return await collabPost(req, env, uid, roomMatch[1], displayName);
    }

    if (pathname === '/api/labs/cve' && req.method === 'GET') {
      const data = await loadCves(env);
      return json({ ok: true, ...data });
    }

    if (pathname === '/api/labs/vt' && req.method === 'POST') return await vtLookup(req, env);

    return json({ error: 'Not found' }, 404);
  } catch (err) {
    return json({ error: 'Labs request failed: ' + (err instanceof Error ? err.message : 'unknown error') }, 500);
  }
}
