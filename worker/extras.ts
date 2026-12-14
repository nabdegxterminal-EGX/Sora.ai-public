// Per-account image history and read-only chat share links.
import type { D1Db } from './db.ts';

const MAX_IMAGE_CHARS = 1_800_000; // base64 chars per image (D1 row limit is 2 MB)
const MAX_IMAGES_PER_USER = 200;

let ready: Promise<void> | null = null;
function ensureExtras(db: D1Db): Promise<void> {
  if (!ready) {
    ready = db
      .batch([
        db.prepare(
          `CREATE TABLE IF NOT EXISTS user_images (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             prompt TEXT,
             mime TEXT NOT NULL,
             data TEXT NOT NULL,
             created_at INTEGER NOT NULL
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_user_images_user ON user_images(user_id, created_at DESC)`),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS chat_shares (
             token TEXT PRIMARY KEY,
             chat_id TEXT NOT NULL,
             user_id TEXT NOT NULL,
             created_at INTEGER NOT NULL
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_chat_shares_chat ON chat_shares(chat_id, user_id)`),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS user_videos (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             prompt TEXT,
             seconds INTEGER NOT NULL DEFAULT 5,
             url TEXT,
             status TEXT NOT NULL DEFAULT 'pending',
             created_at INTEGER NOT NULL
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_user_videos_user ON user_videos(user_id, created_at DESC)`),
      ])
      .then(() => undefined)
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
}

const MAX_VIDEOS_PER_USER = 60;

// A clip is kept the way an image is: the row appears when the render starts (so the clip still
// lands in the history if the tab is closed while it renders) and gets its link when it finishes.
export async function videoPending(db: D1Db, uid: string, id: string, prompt: string, seconds: number): Promise<void> {
  await ensureExtras(db);
  await db
    .prepare(
      "INSERT OR REPLACE INTO user_videos (id, user_id, prompt, seconds, url, status, created_at) VALUES (?1, ?2, ?3, ?4, NULL, 'pending', ?5)",
    )
    .bind(id, uid, String(prompt || '').slice(0, 1000), Math.max(1, Math.min(12, seconds | 0)), Math.floor(Date.now() / 1000))
    .run();
  // Keep only the newest finished clips per account.
  await db
    .prepare(
      `DELETE FROM user_videos WHERE user_id = ?1 AND url IS NOT NULL AND id NOT IN
         (SELECT id FROM user_videos WHERE user_id = ?1 AND url IS NOT NULL ORDER BY created_at DESC LIMIT ?2)`,
    )
    .bind(uid, MAX_VIDEOS_PER_USER)
    .run();
}

export async function videoFinish(db: D1Db, uid: string, id: string, url: string): Promise<void> {
  await ensureExtras(db);
  await db.prepare("UPDATE user_videos SET url = ?1, status = 'done' WHERE id = ?2 AND user_id = ?3").bind(url, id, uid).run();
}

export async function videoFail(db: D1Db, uid: string, id: string): Promise<void> {
  await ensureExtras(db);
  await db.prepare("UPDATE user_videos SET status = 'failed' WHERE id = ?1 AND user_id = ?2").bind(id, uid).run();
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function randomId(bytes: number): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Signed-in API: /api/images*, /api/chats/:id/share. Returns null when the path is not ours.
export async function handleExtrasApi(req: Request, db: D1Db, session: { uid: string }, url: URL): Promise<Response | null> {
  const { pathname } = url;
  const shareMatch = pathname.match(/^\/api\/chats\/([^/]+)\/share$/);
  const isImages = pathname === '/api/images' || pathname.startsWith('/api/images/');
  const isVideos = pathname === '/api/videos' || pathname.startsWith('/api/videos/');
  if (!shareMatch && !isImages && !isVideos) return null;
  await ensureExtras(db);
  const uid = session.uid;

  if (shareMatch) {
    const chatId = decodeURIComponent(shareMatch[1]).slice(0, 120);
    if (req.method === 'POST') {
      const chat = await db.prepare('SELECT id FROM chats WHERE id = ?1 AND user_id = ?2').bind(chatId, uid).first();
      if (!chat) return json({ error: 'Chat is not saved yet. Open it, send a message and try again.' }, 404);
      const existing = await db
        .prepare('SELECT token FROM chat_shares WHERE chat_id = ?1 AND user_id = ?2 LIMIT 1')
        .bind(chatId, uid)
        .first<{ token: string }>();
      const token = existing?.token || randomId(16);
      if (!existing) {
        await db
          .prepare('INSERT INTO chat_shares (token, chat_id, user_id, created_at) VALUES (?1, ?2, ?3, ?4)')
          .bind(token, chatId, uid, Math.floor(Date.now() / 1000))
          .run();
      }
      return json({ ok: true, token, url: `${url.origin}/s/${token}` });
    }
    if (req.method === 'DELETE') {
      await db.prepare('DELETE FROM chat_shares WHERE chat_id = ?1 AND user_id = ?2').bind(chatId, uid).run();
      return json({ ok: true });
    }
    return json({ error: 'Method not allowed' }, 405);
  }

  if (pathname === '/api/images' && req.method === 'GET') {
    const res = await db
      .prepare('SELECT id, prompt, mime, created_at FROM user_images WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 100')
      .bind(uid)
      .all<{ id: string; prompt: string | null; mime: string; created_at: number }>();
    return json({ images: res.results || [] });
  }

  if (pathname === '/api/images' && req.method === 'POST') {
    const body = (await req.json().catch(() => null)) as { prompt?: string; mimeType?: string; data?: string } | null;
    const mime = String(body?.mimeType || '');
    const data = String(body?.data || '');
    if (!/^image\/(png|jpeg|webp|gif)$/.test(mime)) return json({ error: 'Unsupported image type.' }, 400);
    if (!data || !/^[A-Za-z0-9+/=]+$/.test(data)) return json({ error: 'Invalid image data.' }, 400);
    if (data.length > MAX_IMAGE_CHARS) return json({ error: 'Image too large to keep in history.' }, 413);
    const id = randomId(12);
    await db
      .prepare('INSERT INTO user_images (id, user_id, prompt, mime, data, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(id, uid, String(body?.prompt || '').slice(0, 1500), mime, data, Math.floor(Date.now() / 1000))
      .run();
    // Keep only the newest images per account.
    await db
      .prepare(
        `DELETE FROM user_images WHERE user_id = ?1 AND id NOT IN
           (SELECT id FROM user_images WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ?2)`,
      )
      .bind(uid, MAX_IMAGES_PER_USER)
      .run();
    return json({ ok: true, id });
  }

  const imgMatch = pathname.match(/^\/api\/images\/([A-Za-z0-9]+)$/);
  if (imgMatch && req.method === 'GET') {
    const row = await db
      .prepare('SELECT mime, data FROM user_images WHERE id = ?1 AND user_id = ?2')
      .bind(imgMatch[1], uid)
      .first<{ mime: string; data: string }>();
    if (!row) return json({ error: 'Not found' }, 404);
    const bin = atob(row.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(bytes, {
      headers: { 'Content-Type': row.mime, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
    });
  }
  if (imgMatch && req.method === 'DELETE') {
    await db.prepare('DELETE FROM user_images WHERE id = ?1 AND user_id = ?2').bind(imgMatch[1], uid).run();
    return json({ ok: true });
  }

  if (pathname === '/api/videos' && req.method === 'GET') {
    const res = await db
      .prepare(
        'SELECT id, prompt, seconds, created_at FROM user_videos WHERE user_id = ?1 AND url IS NOT NULL ORDER BY created_at DESC LIMIT 100',
      )
      .bind(uid)
      .all<{ id: string; prompt: string | null; seconds: number; created_at: number }>();
    return json({ videos: res.results || [] });
  }

  // The clip itself, served from this origin: the engine's own link would need a signed-in session
  // there and may expire, and a same-origin response is what lets the player seek and the download
  // button save the file.
  const vidFile = pathname.match(/^\/api\/videos\/([A-Za-z0-9_-]+)\/file$/);
  if (vidFile && req.method === 'GET') {
    const row = await db
      .prepare('SELECT url FROM user_videos WHERE id = ?1 AND user_id = ?2')
      .bind(vidFile[1], uid)
      .first<{ url: string | null }>();
    if (!row?.url || !/^https:\/\//.test(row.url)) return json({ error: 'That video is not ready yet.' }, 404);
    const range = req.headers.get('Range');
    let upstream: Response;
    try {
      upstream = await fetch(row.url, range ? { headers: { Range: range } } : {});
    } catch {
      return json({ error: 'Could not load that video.' }, 502);
    }
    if (!upstream.ok) return json({ error: 'Could not load that video.' }, 502);
    const headers = new Headers();
    headers.set('Content-Type', upstream.headers.get('Content-Type') || 'video/mp4');
    headers.set('Cache-Control', 'private, max-age=3600');
    headers.set('Accept-Ranges', upstream.headers.get('Accept-Ranges') || 'bytes');
    headers.set('X-Content-Type-Options', 'nosniff');
    const len = upstream.headers.get('Content-Length');
    if (len) headers.set('Content-Length', len);
    const cr = upstream.headers.get('Content-Range');
    if (cr) headers.set('Content-Range', cr);
    return new Response(upstream.body, { status: upstream.status, headers });
  }

  const vidMatch = pathname.match(/^\/api\/videos\/([A-Za-z0-9_-]+)$/);
  if (vidMatch && req.method === 'DELETE') {
    await db.prepare('DELETE FROM user_videos WHERE id = ?1 AND user_id = ?2').bind(vidMatch[1], uid).run();
    return json({ ok: true });
  }
  return json({ error: 'Not found' }, 404);
}

// Public read-only page: GET /s/:token
export async function handleSharedChat(db: D1Db, pathname: string): Promise<Response> {
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
  };
  const page = (status: number, title: string, body: string) =>
    new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title><style>
*{box-sizing:border-box}body{margin:0;background:#0a0a0a;color:#e8e8e8;font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.wrap{max-width:760px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:20px;margin:0 0 4px}.sub{color:#8b8b8b;font-size:13px;margin-bottom:24px}
.m{border-radius:14px;padding:12px 14px;margin:10px 0;white-space:pre-wrap;word-wrap:break-word;overflow-wrap:anywhere}
.u{background:#1b1b1b;border:1px solid #272727}.a{background:#0e0e0e;border:1px solid #1f1f1f}
.r{font-size:12px;font-weight:600;margin-bottom:4px;color:#c3c3c3}.u .r{color:#a1a1a1}
</style></head><body><div class="wrap">${body}</div></body></html>`,
      { status, headers },
    );
  try {
    await ensureExtras(db);
    const m = pathname.match(/^\/s\/([a-f0-9]{32})$/);
    if (!m) return page(404, 'Not found', '<h1>Link not found</h1>');
    const share = await db
      .prepare('SELECT chat_id, user_id FROM chat_shares WHERE token = ?1')
      .bind(m[1])
      .first<{ chat_id: string; user_id: string }>();
    if (!share) return page(404, 'Not found', '<h1>This link is not available</h1><div class="sub">It may have been turned off.</div>');
    const chat = await db
      .prepare('SELECT title FROM chats WHERE id = ?1 AND user_id = ?2')
      .bind(share.chat_id, share.user_id)
      .first<{ title: string | null }>();
    if (!chat) return page(404, 'Not found', '<h1>This link is not available</h1>');
    const res = await db
      .prepare('SELECT role, content FROM chat_messages WHERE chat_id = ?1 AND user_id = ?2 ORDER BY created_at ASC LIMIT 500')
      .bind(share.chat_id, share.user_id)
      .all<{ role: string; content: string }>();
    const rows = (res.results || [])
      .map((r) => {
        const isUser = r.role === 'user';
        return `<div class="m ${isUser ? 'u' : 'a'}" dir="auto"><div class="r">${isUser ? 'User' : 'Sora'}</div>${esc(r.content)}</div>`;
      })
      .join('');
    const title = chat.title || 'Chat';
    return page(200, `${title} - Sora`, `<h1>${esc(title)}</h1><div class="sub">Shared from Sora (read-only)</div>${rows}`);
  } catch {
    return page(500, 'Error', '<h1>Something went wrong</h1>');
  }
}
