// Connections: one encrypted credential record per user per provider, plus the
// GitHub tools the model can call. Tokens are encrypted with AES-GCM under a key
// derived from a Worker secret, never returned to the client and never logged.
import type { D1Db } from './db.ts';

export interface ConnEnv {
  DB: D1Db;
  CONNECTION_KEY?: string;
  APP_PASSWORD?: string;
}

const te = new TextEncoder();
const td = new TextDecoder();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

let ready: Promise<void> | null = null;
function ensureConnections(db: D1Db): Promise<void> {
  if (!ready) {
    ready = db
      .batch([
        db.prepare(
          `CREATE TABLE IF NOT EXISTS connections (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             provider TEXT NOT NULL,
             account_label TEXT,
             scopes TEXT,
             secret_iv TEXT NOT NULL,
             secret_ct TEXT NOT NULL,
             status TEXT NOT NULL DEFAULT 'active',
             created_at INTEGER NOT NULL,
             updated_at INTEGER NOT NULL,
             last_ok_at INTEGER,
             last_error TEXT
           )`,
        ),
        db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS connections_user_provider ON connections (user_id, provider)`),
      ])
      .then(() => undefined)
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
}

// ---------- crypto ----------

function b64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function unb64(s: string): Uint8Array {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function keyFor(env: ConnEnv): Promise<CryptoKey | null> {
  const material = (env.CONNECTION_KEY || env.APP_PASSWORD || '').trim();
  if (!material) return null;
  const base = await crypto.subtle.importKey('raw', te.encode(material), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: te.encode('sora-connections-salt-v1'), info: te.encode('connections-aes-gcm-v1') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function seal(env: ConnEnv, plain: string): Promise<{ iv: string; ct: string } | null> {
  const key = await keyFor(env);
  if (!key) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as unknown as BufferSource }, key, te.encode(plain));
  return { iv: b64(iv), ct: b64(ct) };
}

export async function open(env: ConnEnv, iv: string, ct: string): Promise<string | null> {
  const key = await keyFor(env);
  if (!key) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) as unknown as BufferSource }, key, unb64(ct) as unknown as BufferSource);
    return td.decode(plain);
  } catch {
    return null;
  }
}

// ---------- GitHub ----------

const TOKEN_SHAPE = /^(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|[a-f0-9]{40})$/;

async function gh(path: string, token: string, init: RequestInit = {}): Promise<Response> {
  return fetch('https://api.github.com' + path, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: 'Bearer ' + token,
      'user-agent': 'Sora',
      'x-github-api-version': '2022-11-28',
      ...((init.headers as Record<string, string>) || {}),
    },
  });
}

function ghError(status: number, what: string): string {
  if (status === 401) return 'GitHub rejected the saved token. Connect again with a new one.';
  if (status === 403) return 'GitHub refused that request (rate limit or the token lacks the scope).';
  if (status === 404) return what + ' was not found, or the token cannot see it.';
  return 'GitHub answered ' + status + ' for ' + what + '.';
}

async function tokenFor(env: ConnEnv, uid: string, provider = 'github'): Promise<string | null> {
  const row = await env.DB.prepare('SELECT secret_iv, secret_ct FROM connections WHERE user_id = ?1 AND provider = ?2')
    .bind(uid, provider)
    .first<{ secret_iv: string; secret_ct: string }>();
  if (!row) return null;
  return open(env, row.secret_iv, row.secret_ct);
}

async function connectGithub(req: Request, env: ConnEnv, uid: string): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { token?: string } | null;
  const token = String(body?.token || '').trim();
  if (!token) return json({ ok: false, error: 'Paste a GitHub token first.' }, 400);
  if (!TOKEN_SHAPE.test(token)) return json({ ok: false, error: 'That does not look like a GitHub token (it starts with ghp_ or github_pat_).' }, 400);

  const me = await gh('/user', token);
  if (!me.ok) return json({ ok: false, error: ghError(me.status, 'the account behind that token') }, 200);
  const user = (await me.json()) as { login?: string };
  const scopes = me.headers.get('x-oauth-scopes') || '';

  const sealed = await seal(env, token);
  if (!sealed) return json({ ok: false, error: 'No encryption key is set on the server, so a token cannot be stored safely.' }, 500);

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO connections (id, user_id, provider, account_label, scopes, secret_iv, secret_ct, status, created_at, updated_at, last_ok_at, last_error)
     VALUES (?1, ?2, 'github', ?3, ?4, ?5, ?6, 'active', ?7, ?7, ?7, NULL)
     ON CONFLICT(user_id, provider) DO UPDATE SET
       account_label = excluded.account_label,
       scopes = excluded.scopes,
       secret_iv = excluded.secret_iv,
       secret_ct = excluded.secret_ct,
       status = 'active',
       updated_at = excluded.updated_at,
       last_ok_at = excluded.last_ok_at,
       last_error = NULL`,
  )
    .bind(crypto.randomUUID(), uid, user.login || '', scopes, sealed.iv, sealed.ct, now)
    .run();

  return json({ ok: true, provider: 'github', account: user.login || '', scopes, connectedAt: now });
}

async function listConnections(env: ConnEnv, uid: string): Promise<Response> {
  const rows = await env.DB.prepare(
    'SELECT provider, account_label, scopes, status, created_at, updated_at, last_ok_at, last_error FROM connections WHERE user_id = ?1 ORDER BY provider',
  )
    .bind(uid)
    .all<{ provider: string; account_label: string; scopes: string; status: string; created_at: number; updated_at: number; last_ok_at: number | null; last_error: string | null }>();
  return json({
    connections: (rows.results || []).map((r) => ({
      provider: r.provider,
      account: r.account_label || '',
      scopes: r.scopes || '',
      status: r.status,
      connectedAt: r.created_at,
      updatedAt: r.updated_at,
      lastOkAt: r.last_ok_at,
      lastError: r.last_error,
    })),
  });
}

async function testGithub(env: ConnEnv, uid: string): Promise<Response> {
  const token = await tokenFor(env, uid);
  if (!token) return json({ ok: false, connected: false, error: 'No GitHub token is stored for this account.' }, 200);
  const res = await gh('/user', token);
  const now = Date.now();
  if (!res.ok) {
    const msg = ghError(res.status, 'your account');
    await env.DB.prepare('UPDATE connections SET last_error = ?1, status = ?2 WHERE user_id = ?3 AND provider = ?4')
      .bind(msg, res.status === 401 ? 'error' : 'active', uid, 'github')
      .run();
    return json({ ok: false, connected: true, error: msg }, 200);
  }
  const user = (await res.json()) as { login?: string; public_repos?: number; total_private_repos?: number };
  await env.DB.prepare('UPDATE connections SET last_ok_at = ?1, last_error = NULL, status = ?2, account_label = ?3 WHERE user_id = ?4 AND provider = ?5')
    .bind(now, 'active', user.login || '', uid, 'github')
    .run();
  return json({ ok: true, connected: true, account: user.login || '', publicRepos: user.public_repos || 0, privateRepos: user.total_private_repos || 0, checkedAt: now });
}

async function disconnect(env: ConnEnv, uid: string, provider: string): Promise<Response> {
  await env.DB.prepare('DELETE FROM connections WHERE user_id = ?1 AND provider = ?2').bind(uid, provider).run();
  return json({ ok: true, provider, connected: false });
}

// ---------- GitHub tools ----------

async function listRepos(env: ConnEnv, uid: string, url: URL): Promise<Response> {
  const token = await tokenFor(env, uid);
  if (!token) return json({ error: 'GitHub is not connected.' }, 200);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 30) || 30, 1), 100);
  const res = await gh(`/user/repos?sort=pushed&per_page=${limit}&affiliation=owner,collaborator,organization_member`, token);
  if (!res.ok) return json({ error: ghError(res.status, 'your repositories') }, 200);
  const list = (await res.json()) as any[];
  return json({
    repos: (list || []).map((r) => ({
      fullName: String(r.full_name || ''),
      private: !!r.private,
      defaultBranch: String(r.default_branch || ''),
      updatedAt: String(r.pushed_at || r.updated_at || ''),
      url: String(r.html_url || ''),
      description: String(r.description || '').slice(0, 200),
    })),
  });
}

async function tree(env: ConnEnv, uid: string, url: URL): Promise<Response> {
  const token = await tokenFor(env, uid);
  if (!token) return json({ error: 'GitHub is not connected.' }, 200);
  const repo = String(url.searchParams.get('repo') || '').trim();
  const path = String(url.searchParams.get('path') || '').trim().replace(/^\/+/, '');
  const ref = String(url.searchParams.get('ref') || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return json({ error: 'Say which repository, as owner/name.' }, 400);
  const qs = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const res = await gh(`/repos/${repo}/contents/${path}${qs}`, token);
  if (!res.ok) return json({ error: ghError(res.status, path || 'that folder') }, 200);
  const data = (await res.json()) as any;
  const items = Array.isArray(data) ? data : [data];
  return json({
    repo,
    path,
    entries: items.map((e: any) => ({ name: String(e.name || ''), path: String(e.path || ''), type: String(e.type || ''), size: Number(e.size || 0) })),
  });
}

async function readFile(env: ConnEnv, uid: string, url: URL): Promise<Response> {
  const token = await tokenFor(env, uid);
  if (!token) return json({ error: 'GitHub is not connected.' }, 200);
  const repo = String(url.searchParams.get('repo') || '').trim();
  const path = String(url.searchParams.get('path') || '').trim().replace(/^\/+/, '');
  const ref = String(url.searchParams.get('ref') || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !path) return json({ error: 'Need a repository as owner/name and a file path.' }, 400);
  const qs = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const res = await gh(`/repos/${repo}/contents/${path}${qs}`, token);
  if (!res.ok) return json({ error: ghError(res.status, path) }, 200);
  const data = (await res.json()) as any;
  if (data.type !== 'file') return json({ error: 'That path is a ' + String(data.type || 'folder') + ', not a file.' }, 200);
  const raw = String(data.content || '').replace(/\n/g, '');
  const text = raw ? td.decode(unb64(raw)) : '';
  const clipped = text.length > 200_000;
  return json({ repo, path, sha: String(data.sha || ''), bytes: Number(data.size || 0), truncated: clipped, content: clipped ? text.slice(0, 200_000) : text, url: String(data.html_url || '') });
}

async function writeFile(req: Request, env: ConnEnv, uid: string): Promise<Response> {
  const token = await tokenFor(env, uid);
  if (!token) return json({ ok: false, error: 'GitHub is not connected.' }, 200);
  const body = (await req.json().catch(() => null)) as { repo?: string; path?: string; content?: string; message?: string; branch?: string } | null;
  const repo = String(body?.repo || '').trim();
  const path = String(body?.path || '').trim().replace(/^\/+/, '');
  const content = String(body?.content ?? '');
  const message = String(body?.message || 'Update ' + path).slice(0, 200);
  const branch = String(body?.branch || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !path) return json({ ok: false, error: 'Need a repository as owner/name and a file path.' }, 400);
  if (!content) return json({ ok: false, error: 'Nothing to write: the file content is empty.' }, 400);

  // An update needs the current blob sha; a new file must not send one.
  const existing = await gh(`/repos/${repo}/contents/${path}${branch ? '?ref=' + encodeURIComponent(branch) : ''}`, token);
  const sha = existing.ok ? ((await existing.json()) as any).sha : '';
  const put = await gh(`/repos/${repo}/contents/${path}`, token, {
    method: 'PUT',
    body: JSON.stringify({ message, content: b64(te.encode(content)), ...(sha ? { sha } : {}), ...(branch ? { branch } : {}) }),
  });
  if (!put.ok) return json({ ok: false, error: ghError(put.status, path) }, 200);
  const out = (await put.json()) as any;
  return json({ ok: true, repo, path, created: !sha, commit: String(out?.commit?.sha || ''), url: String(out?.commit?.html_url || ''), branch: String(out?.commit?.html_url || '') ? branch || '' : branch });
}

// ---------- Vercel ----------

const VTOKEN_SHAPE = /^[A-Za-z0-9]{20,}$/;

async function vc(path: string, token: string, init: RequestInit = {}): Promise<Response> {
  return fetch('https://api.vercel.com' + path, {
    ...init,
    headers: {
      authorization: 'Bearer ' + token,
      accept: 'application/json',
      'user-agent': 'Sora',
      ...((init.headers as Record<string, string>) || {}),
    },
  });
}

function vcError(status: number, what: string): string {
  if (status === 401 || status === 403) return 'Vercel rejected the saved token. Connect again with a new one.';
  if (status === 404) return what + ' was not found, or the token cannot see it.';
  return 'Vercel answered ' + status + ' for ' + what + '.';
}

async function connectVercel(req: Request, env: ConnEnv, uid: string): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { token?: string } | null;
  const token = String(body?.token || '').trim();
  if (!token) return json({ ok: false, error: 'Paste a Vercel token first.' }, 400);
  if (!VTOKEN_SHAPE.test(token)) return json({ ok: false, error: 'That does not look like a Vercel token (they are a short string of letters and digits).' }, 400);

  const me = await vc('/v2/user', token);
  if (!me.ok) return json({ ok: false, error: vcError(me.status, 'the account behind that token') }, 200);
  const data = (await me.json()) as any;
  const label = String(data?.user?.username || data?.user?.email || '');

  const sealed = await seal(env, token);
  if (!sealed) return json({ ok: false, error: 'No encryption key is set on the server, so a token cannot be stored safely.' }, 500);

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO connections (id, user_id, provider, account_label, scopes, secret_iv, secret_ct, status, created_at, updated_at, last_ok_at, last_error)
     VALUES (?1, ?2, 'vercel', ?3, '', ?4, ?5, 'active', ?6, ?6, ?6, NULL)
     ON CONFLICT(user_id, provider) DO UPDATE SET
       account_label = excluded.account_label,
       secret_iv = excluded.secret_iv,
       secret_ct = excluded.secret_ct,
       status = 'active',
       updated_at = excluded.updated_at,
       last_ok_at = excluded.last_ok_at,
       last_error = NULL`,
  )
    .bind(crypto.randomUUID(), uid, label, sealed.iv, sealed.ct, now)
    .run();

  return json({ ok: true, provider: 'vercel', account: label, connectedAt: now });
}

async function testVercel(env: ConnEnv, uid: string): Promise<Response> {
  const token = await tokenFor(env, uid, 'vercel');
  if (!token) return json({ ok: false, connected: false, error: 'No Vercel token is stored for this account.' }, 200);
  const res = await vc('/v2/user', token);
  const now = Date.now();
  if (!res.ok) {
    const msg = vcError(res.status, 'your account');
    await env.DB.prepare('UPDATE connections SET last_error = ?1, status = ?2 WHERE user_id = ?3 AND provider = ?4')
      .bind(msg, res.status === 401 || res.status === 403 ? 'error' : 'active', uid, 'vercel')
      .run();
    return json({ ok: false, connected: true, error: msg }, 200);
  }
  const data = (await res.json()) as any;
  const label = String(data?.user?.username || data?.user?.email || '');
  await env.DB.prepare('UPDATE connections SET last_ok_at = ?1, last_error = NULL, status = ?2, account_label = ?3 WHERE user_id = ?4 AND provider = ?5')
    .bind(now, 'active', label, uid, 'vercel')
    .run();
  return json({ ok: true, connected: true, account: label, checkedAt: now });
}

async function vercelProjects(env: ConnEnv, uid: string, url: URL): Promise<Response> {
  const token = await tokenFor(env, uid, 'vercel');
  if (!token) return json({ error: 'Vercel is not connected.' }, 200);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 20) || 20, 1), 100);
  const res = await vc(`/v9/projects?limit=${limit}`, token);
  if (!res.ok) return json({ error: vcError(res.status, 'your projects') }, 200);
  const d = (await res.json()) as any;
  return json({
    projects: (Array.isArray(d.projects) ? d.projects : []).map((p: any) => ({
      name: String(p.name || ''),
      framework: String(p.framework || ''),
      updatedAt: p.updatedAt ? new Date(Number(p.updatedAt)).toISOString() : '',
      url: String(p.alias?.[0]?.domain || p.name || ''),
      link: p.link?.repo ? String(p.link.repo) : '',
    })),
  });
}

async function vercelDeployments(env: ConnEnv, uid: string, url: URL): Promise<Response> {
  const token = await tokenFor(env, uid, 'vercel');
  if (!token) return json({ error: 'Vercel is not connected.' }, 200);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 15) || 15, 1), 100);
  const project = String(url.searchParams.get('project') || '').trim();
  const res = await vc(`/v6/deployments?limit=${limit}${project ? '&projectId=' + encodeURIComponent(project) : ''}`, token);
  if (!res.ok) return json({ error: vcError(res.status, 'your deployments') }, 200);
  const d = (await res.json()) as any;
  return json({
    deployments: (Array.isArray(d.deployments) ? d.deployments : []).map((x: any) => ({
      name: String(x.name || ''),
      state: String(x.state || x.readyState || ''),
      target: String(x.target || ''),
      createdAt: x.created ? new Date(Number(x.created)).toISOString() : '',
      url: String(x.url || ''),
    })),
  });
}

// ---------- Figma ----------

const FIGMA_SHAPE = /^figd_[A-Za-z0-9_-]{20,}$/;

async function fg(path: string, token: string): Promise<Response> {
  return fetch('https://api.figma.com' + path, {
    headers: { 'x-figma-token': token, accept: 'application/json', 'user-agent': 'Sora' },
  });
}

function fgError(status: number, what: string): string {
  if (status === 401 || status === 403) return 'Figma rejected the saved token, or it lacks access to ' + what + '.';
  if (status === 404) return what + ' was not found for that token.';
  return 'Figma answered ' + status + ' for ' + what + '.';
}

async function connectFigma(req: Request, env: ConnEnv, uid: string): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { token?: string } | null;
  const token = String(body?.token || '').trim();
  if (!token) return json({ ok: false, error: 'Paste a Figma token first.' }, 400);
  if (!FIGMA_SHAPE.test(token)) return json({ ok: false, error: 'That does not look like a Figma token (they start with figd_).' }, 400);

  const me = await fg('/v1/me', token);
  if (!me.ok) return json({ ok: false, error: fgError(me.status, 'your account') }, 200);
  const data = (await me.json()) as any;
  const label = String(data?.handle || data?.email || '');

  const sealed = await seal(env, token);
  if (!sealed) return json({ ok: false, error: 'No encryption key is set on the server, so a token cannot be stored safely.' }, 500);

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO connections (id, user_id, provider, account_label, scopes, secret_iv, secret_ct, status, created_at, updated_at, last_ok_at, last_error)
     VALUES (?1, ?2, 'figma', ?3, 'read-only', ?4, ?5, 'active', ?6, ?6, ?6, NULL)
     ON CONFLICT(user_id, provider) DO UPDATE SET
       account_label = excluded.account_label,
       secret_iv = excluded.secret_iv,
       secret_ct = excluded.secret_ct,
       status = 'active',
       updated_at = excluded.updated_at,
       last_ok_at = excluded.last_ok_at,
       last_error = NULL`,
  )
    .bind(crypto.randomUUID(), uid, label, sealed.iv, sealed.ct, now)
    .run();

  return json({ ok: true, provider: 'figma', account: label, scopes: 'read-only', connectedAt: now });
}

async function testFigma(env: ConnEnv, uid: string): Promise<Response> {
  const token = await tokenFor(env, uid, 'figma');
  if (!token) return json({ ok: false, connected: false, error: 'No Figma token is stored for this account.' }, 200);
  const res = await fg('/v1/me', token);
  const now = Date.now();
  if (!res.ok) {
    const msg = fgError(res.status, 'your account');
    await env.DB.prepare('UPDATE connections SET last_error = ?1, status = ?2 WHERE user_id = ?3 AND provider = ?4')
      .bind(msg, res.status === 401 || res.status === 403 ? 'error' : 'active', uid, 'figma')
      .run();
    return json({ ok: false, connected: true, error: msg }, 200);
  }
  const data = (await res.json()) as any;
  const label = String(data?.handle || data?.email || '');
  await env.DB.prepare('UPDATE connections SET last_ok_at = ?1, last_error = NULL, status = ?2, account_label = ?3 WHERE user_id = ?4 AND provider = ?5')
    .bind(now, 'active', label, uid, 'figma')
    .run();
  return json({ ok: true, connected: true, account: label, checkedAt: now });
}

// Figma has no endpoint that lists every file in an account, so a file is read by
// its key from the file URL. Saying that plainly beats pretending otherwise.
async function figmaFile(env: ConnEnv, uid: string, url: URL): Promise<Response> {
  const token = await tokenFor(env, uid, 'figma');
  if (!token) return json({ error: 'Figma is not connected.' }, 200);
  const key = String(url.searchParams.get('key') || '').trim();
  if (!/^[A-Za-z0-9]{10,}$/.test(key)) return json({ error: 'Give the file key from the Figma link (figma.com/file/<key>/...).' }, 400);
  const depth = Math.min(Math.max(Number(url.searchParams.get('depth') || 2) || 2, 1), 4);
  const res = await fg(`/v1/files/${key}?depth=${depth}`, token);
  if (!res.ok) return json({ error: fgError(res.status, 'that file') }, 200);
  const d = (await res.json()) as any;
  const walk = (node: any, level: number): any[] => {
    if (!node || level > depth) return [];
    const kids = Array.isArray(node.children) ? node.children : [];
    return kids.map((c: any) => ({ name: String(c.name || ''), type: String(c.type || ''), children: walk(c, level + 1) }));
  };
  return json({
    key,
    name: String(d.name || ''),
    lastModified: String(d.lastModified || ''),
    version: String(d.version || ''),
    pages: walk(d.document, 1),
    note: 'Read-only. Names and structure only, no layout values.',
  });
}

async function figmaNodes(env: ConnEnv, uid: string, url: URL): Promise<Response> {
  const token = await tokenFor(env, uid, 'figma');
  if (!token) return json({ error: 'Figma is not connected.' }, 200);
  const key = String(url.searchParams.get('key') || '').trim();
  const ids = String(url.searchParams.get('ids') || '').trim();
  if (!/^[A-Za-z0-9]{10,}$/.test(key)) return json({ error: 'Give the file key from the Figma link.' }, 400);
  if (!ids) return json({ error: 'Give one or more node ids, comma separated.' }, 400);
  const res = await fg(`/v1/files/${key}/nodes?ids=${encodeURIComponent(ids)}`, token);
  if (!res.ok) return json({ error: fgError(res.status, 'those nodes') }, 200);
  const d = (await res.json()) as any;
  const nodes = Object.values(d?.nodes || {}).map((n: any) => ({
    id: String(n?.document?.id || ''),
    name: String(n?.document?.name || ''),
    type: String(n?.document?.type || ''),
    children: Array.isArray(n?.document?.children) ? n.document.children.length : 0,
  }));
  return json({ key, ids, nodes });
}

// ---------- router ----------

export async function handleConnectionsApi(
  req: Request,
  env: ConnEnv,
  session: { uid: string },
  url: URL,
): Promise<Response | null> {
  const { pathname } = url;
  if (!pathname.startsWith('/api/connections')) return null;
  const uid = session.uid;
  try {
    await ensureConnections(env.DB);

    if (pathname === '/api/connections' && req.method === 'GET') return await listConnections(env, uid);
    if (pathname === '/api/connections/github/token' && req.method === 'POST') return await connectGithub(req, env, uid);
    if (pathname === '/api/connections/github/test' && req.method === 'POST') return await testGithub(env, uid);
    if (pathname === '/api/connections/github' && req.method === 'DELETE') return await disconnect(env, uid, 'github');
    if (pathname === '/api/connections/github/repos' && req.method === 'GET') return await listRepos(env, uid, url);
    if (pathname === '/api/connections/github/tree' && req.method === 'GET') return await tree(env, uid, url);
    if (pathname === '/api/connections/github/file' && req.method === 'GET') return await readFile(env, uid, url);
    if (pathname === '/api/connections/github/file' && req.method === 'POST') return await writeFile(req, env, uid);
    if (pathname === '/api/connections/vercel/token' && req.method === 'POST') return await connectVercel(req, env, uid);
    if (pathname === '/api/connections/vercel/test' && req.method === 'POST') return await testVercel(env, uid);
    if (pathname === '/api/connections/vercel' && req.method === 'DELETE') return await disconnect(env, uid, 'vercel');
    if (pathname === '/api/connections/vercel/projects' && req.method === 'GET') return await vercelProjects(env, uid, url);
    if (pathname === '/api/connections/vercel/deployments' && req.method === 'GET') return await vercelDeployments(env, uid, url);
    if (pathname === '/api/connections/figma/token' && req.method === 'POST') return await connectFigma(req, env, uid);
    if (pathname === '/api/connections/figma/test' && req.method === 'POST') return await testFigma(env, uid);
    if (pathname === '/api/connections/figma' && req.method === 'DELETE') return await disconnect(env, uid, 'figma');
    if (pathname === '/api/connections/figma/file' && req.method === 'GET') return await figmaFile(env, uid, url);
    if (pathname === '/api/connections/figma/nodes' && req.method === 'GET') return await figmaNodes(env, uid, url);
    return json({ error: 'No such connection route.' }, 404);
  } catch (err) {
    return json({ error: 'Connections failed: ' + (err instanceof Error ? err.message : 'unknown') }, 500);
  }
}

// Tool surface for the model: one entry per callable action, so the chat layer can
// offer these only when the provider is actually connected.
export const CONNECTION_TOOLS = [
  { name: 'figma_read_file', provider: 'figma', description: 'Read the page and layer names of a Figma file by its file key. Read-only.' },
  { name: 'figma_read_nodes', provider: 'figma', description: 'Read specific Figma nodes by file key and node ids. Read-only.' },
  { name: 'vercel_list_projects', provider: 'vercel', description: 'List the projects in the connected Vercel account with their framework and latest update.' },
  { name: 'vercel_list_deployments', provider: 'vercel', description: 'List recent Vercel deployments and their state, optionally for one project.' },
  { name: 'github_list_repos', provider: 'github', description: 'List the repositories the connected GitHub account can push to, most recently pushed first.' },
  { name: 'github_tree', provider: 'github', description: 'List the files and folders at a path in one repository.' },
  { name: 'github_read_file', provider: 'github', description: 'Read one text file from a repository.' },
  { name: 'github_write_file', provider: 'github', description: 'Create or update one text file in a repository, committing it with a message.' },
] as const;
