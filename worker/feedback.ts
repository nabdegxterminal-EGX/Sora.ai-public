// Feedback: what people think of Sora, and what they want changed.
// Anyone signed in can send one; only the owner can read them, at /feedback.
import type { D1Db } from './db.ts';
import { getAccount } from './db.ts';
import { langOf } from './auth.ts';
import type { Lang, Session } from './auth.ts';

export interface FeedbackEnv {
  DB: D1Db;
  APP_PASSWORD?: string;
}

const MAX_OPINION = 2000;
const MAX_IMPROVE = 2000;
const MAX_NAME = 80;
const DAILY_LIMIT = 5;

let ready: Promise<void> | null = null;

function ensureFeedback(db: D1Db): Promise<void> {
  if (!ready) {
    ready = db
      .batch([
        db.prepare(
          `CREATE TABLE IF NOT EXISTS feedback (
             id TEXT PRIMARY KEY,
             uid TEXT,
             email TEXT,
             name TEXT,
             rating INTEGER NOT NULL DEFAULT 0,
             opinion TEXT NOT NULL DEFAULT '',
             improve TEXT NOT NULL DEFAULT '',
             platform TEXT,
             version TEXT,
             created_at INTEGER NOT NULL
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(created_at DESC)`),
      ])
      .then(() => undefined)
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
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

interface Row {
  id: string;
  uid: string | null;
  email: string | null;
  name: string | null;
  rating: number;
  opinion: string;
  improve: string;
  platform: string | null;
  version: string | null;
  created_at: number;
}

async function accountOf(db: D1Db, session: Session) {
  if (!session.uid || session.uid.startsWith('guest:')) return null;
  try {
    return await getAccount(db, session.uid);
  } catch {
    return null;
  }
}

const isOwner = (session: Session, acct: { is_admin?: number } | null) =>
  !!session.admin || !!acct && acct.is_admin === 1;

/** Signed-in API: POST /api/feedback (send), GET /api/feedback (owner reads), DELETE /api/feedback/:id (owner removes). */
export async function handleFeedbackApi(
  req: Request,
  db: D1Db,
  session: Session,
  url: URL,
): Promise<Response | null> {
  const { pathname } = url;
  const isList = pathname === '/api/feedback';
  const one = pathname.match(/^\/api\/feedback\/([A-Za-z0-9]{1,40})$/);
  if (!isList && !one) return null;
  await ensureFeedback(db);
  const acct = await accountOf(db, session);
  const owner = isOwner(session, acct);

  if (one && req.method === 'DELETE') {
    if (!owner) return json({ error: 'Only the owner can remove feedback.' }, 403);
    await db.prepare('DELETE FROM feedback WHERE id = ?1').bind(one[1]).run();
    return json({ ok: true });
  }

  if (isList && req.method === 'GET') {
    if (!owner) return json({ error: 'Only the owner can read feedback.' }, 403);
    const res = await db
      .prepare(
        `SELECT id, uid, email, name, rating, opinion, improve, platform, version, created_at
           FROM feedback ORDER BY created_at DESC LIMIT 300`,
      )
      .all<Row>();
    return json({ items: res.results || [] });
  }

  if (isList && req.method === 'POST') {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const opinion = String(body?.opinion ?? '').trim().slice(0, MAX_OPINION);
    const improve = String(body?.improve ?? '').trim().slice(0, MAX_IMPROVE);
    const name = String(body?.name ?? '').trim().slice(0, MAX_NAME);
    const rating = Math.max(0, Math.min(5, Math.round(Number(body?.rating) || 0)));
    const platform = String(body?.platform ?? 'web').slice(0, 20);
    const version = String(body?.version ?? '').slice(0, 20);
    if (opinion.length < 2 && improve.length < 2) {
      return json({ error: 'Write a line or two first.' }, 400);
    }
    const now = Math.floor(Date.now() / 1000);
    const today = await db
      .prepare('SELECT COUNT(*) AS n FROM feedback WHERE uid = ?1 AND created_at > ?2')
      .bind(session.uid, now - 86400)
      .first<{ n: number }>();
    if ((today?.n || 0) >= DAILY_LIMIT) {
      return json({ error: 'That is enough feedback for today. Thank you.' }, 429);
    }
    const id = randomId(10);
    await db
      .prepare(
        `INSERT INTO feedback (id, uid, email, name, rating, opinion, improve, platform, version, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
      )
      .bind(id, session.uid, acct?.email || '', name, rating, opinion, improve, platform, version, now)
      .run();
    return json({ ok: true, id });
  }

  return json({ error: 'Method not allowed' }, 405);
}

const L = (lang: Lang, key: 'title' | 'sub' | 'none' | 'denied' | 'opinion' | 'improve' | 'who' | 'when' | 'rating' | 'remove' | 'back' | 'count') => {
  const en: Record<string, string> = {
    title: 'Feedback',
    sub: 'What people say about Sora, and what they want changed.',
    none: 'Nothing yet. Entries show up here as soon as someone sends one.',
    denied: 'This page is for the owner account.',
    opinion: 'Their view',
    improve: 'What they want changed',
    who: 'From',
    when: 'When',
    rating: 'Rating',
    remove: 'Remove',
    back: 'Open Sora',
    count: '{n} entries',
  };
  const ar: Record<string, string> = {
    title: 'آراء المستخدمين',
    sub: 'الناس بتقول إيه عن سورا، وعايزين يتغير إيه.',
    none: 'لسه مفيش حاجة. أول ما حد يبعت رأيه هيظهر هنا.',
    denied: 'الصفحة دي لحساب المالك.',
    opinion: 'رأيه',
    improve: 'عايز يتغير إيه',
    who: 'من',
    when: 'الوقت',
    rating: 'التقييم',
    remove: 'حذف',
    back: 'افتح سورا',
    count: '{n} رأي',
  };
  return (lang === 'ar' ? ar : en)[key] || key;
};

const stars = (n: number) => '★'.repeat(Math.max(0, Math.min(5, n))) + '☆'.repeat(Math.max(0, 5 - Math.max(0, Math.min(5, n))));

const fmtWhen = (sec: number) => {
  try {
    return new Date(sec * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  } catch {
    return '—';
  }
};

function page(lang: Lang, body: string, status = 200): Response {
  const html = `<!doctype html>
<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(L(lang, 'title'))} · Sora</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0d0d0d; color: #f5f5f5; font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  header { display: flex; align-items: center; gap: 12px; padding: 20px 18px 8px; }
  header h1 { font-size: 20px; margin: 0; flex: 1; }
  header a { color: #a3a3a3; text-decoration: none; font-size: 13px; border: 1px solid #262626; border-radius: 999px; padding: 6px 12px; }
  .sub { color: #a3a3a3; font-size: 13px; padding: 0 18px 12px; }
  main { padding: 0 18px 40px; display: grid; gap: 12px; max-width: 760px; }
  .card { background: #161616; border: 1px solid #262626; border-radius: 16px; padding: 14px 16px; }
  .top { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; margin-bottom: 6px; }
  .stars { color: #facc15; letter-spacing: 2px; }
  .who { color: #e5e5e5; font-weight: 600; font-size: 13px; }
  .meta { color: #737373; font-size: 12px; }
  .label { color: #737373; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; margin-top: 10px; }
  .text { white-space: pre-wrap; }
  .empty { color: #a3a3a3; padding: 18px 0; }
  form { margin: 0; }
  button { background: none; border: 1px solid #3f1d1d; color: #ef4444; border-radius: 999px; padding: 4px 10px; font-size: 12px; cursor: pointer; }
</style>
</head>
<body>
<header>
  <h1>${esc(L(lang, 'title'))}</h1>
  <a href="/">${esc(L(lang, 'back'))}</a>
</header>
<p class="sub">${esc(L(lang, 'sub'))}</p>
<main>${body}</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

export async function handleFeedbackPage(req: Request, env: FeedbackEnv, session: Session): Promise<Response> {
  const lang = langOf(req);
  await ensureFeedback(env.DB);
  const acct = await accountOf(env.DB, session);
  if (!isOwner(session, acct)) return page(lang, `<p class="empty">${esc(L(lang, 'denied'))}</p>`, 403);

  const res = await env.DB.prepare(
    `SELECT id, uid, email, name, rating, opinion, improve, platform, version, created_at
       FROM feedback ORDER BY created_at DESC LIMIT 300`,
  ).all<Row>();
  const items = res.results || [];
  const count = L(lang, 'count').replace('{n}', String(items.length));
  if (!items.length) {
    return page(lang, `<p class="empty">${esc(count)} · ${esc(L(lang, 'none'))}</p>`);
  }
  const cards = items
    .map((it) => {
      const who = esc(it.name || it.email || (it.uid || '').slice(0, 12) || '—');
      const contact = it.name && it.email ? ` · ${esc(it.email)}` : '';
      const version = it.version ? ` · v${esc(it.version)}` : '';
      const platform = it.platform ? ` · ${esc(it.platform)}` : '';
      return `<div class="card">
  <div class="top">
    <span class="stars">${stars(it.rating)}</span>
    <span class="who">${who}</span>${contact}
    <span class="meta">${esc(fmtWhen(it.created_at))}${platform}${version}</span>
  </div>
  ${it.opinion ? `<div class="label">${esc(L(lang, 'opinion'))}</div><div class="text">${esc(it.opinion)}</div>` : ''}
  ${it.improve ? `<div class="label">${esc(L(lang, 'improve'))}</div><div class="text">${esc(it.improve)}</div>` : ''}
  <form method="post" action="/feedback/delete"><input type="hidden" name="id" value="${esc(it.id)}"><button type="submit">${esc(L(lang, 'remove'))}</button></form>
</div>`;
    })
    .join('\n');
  return page(lang, `<p class="meta">${esc(count)}</p>\n${cards}`);
}

export async function handleFeedbackDelete(req: Request, env: FeedbackEnv, session: Session): Promise<Response> {
  const lang = langOf(req);
  await ensureFeedback(env.DB);
  const acct = await accountOf(env.DB, session);
  if (!isOwner(session, acct)) return page(lang, `<p class="empty">${esc(L(lang, 'denied'))}</p>`, 403);
  const form = await req.formData().catch(() => null);
  const id = String(form?.get('id') || '').slice(0, 40);
  if (id) await env.DB.prepare('DELETE FROM feedback WHERE id = ?1').bind(id).run();
  return new Response(null, {
    status: 303,
    headers: { Location: `/feedback?lang=${lang}`, 'Cache-Control': 'no-store' },
  });
}
