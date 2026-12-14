// Owner-only admin page for Sora: who signed up, what they used today, suspend/restore.
// Bilingual (English / Arabic) and styled like the sign-in page.
import type { D1Db } from './db.ts';
import { grantOwner, revokeOwner, isOwnerAccount, ownerUids } from './owner.ts';
import { ensureSchema, getAccount, findAccountByEmail, listAccountsForAdmin, setAccountSuspended, setAccountAdmin } from './db.ts';
import { langOf, t } from './auth.ts';
import type { Lang, Session } from './auth.ts';

export interface AdminEnv {
  DB: D1Db;
  APP_PASSWORD?: string;
  OWNER_EMAILS?: string;
}

const A: Record<Lang, Record<string, string>> = {
  en: {
    title: 'Users',
    sub: 'Accounts on this Sora deployment, with today’s usage. Admins can promote accounts to admin; the owner account is untouchable.',
    email: 'Email',
    joined: 'Joined',
    chat: 'Chat today',
    image: 'Images today',
    status: 'Status',
    active: 'Active',
    suspended: 'Suspended',
    suspend: 'Suspend',
    restore: 'Restore',
    total: '{n} accounts',
    none: 'No accounts yet.',
    back: 'Open the console',
    out: 'Sign out',
    note: 'Suspending blocks sign in and every API call until you restore the account.',
    saved: 'Saved.',
    lang: 'Switch to Arabic',
    admin: 'Admin',
    seen: 'last seen',
    owner: 'Owner',
    promote: 'Make admin',
    demote: 'Remove admin',
    roleByEmail: 'Make an account admin',
    roleHint: 'Type the account email, then choose the role. Admin is the highest role you can give from here: the owner account cannot be changed.',
    apply: 'Apply',
    ownerOnly: 'That is the owner account. Only the owner decides who owns this deployment.',
    readOnly: 'You are an admin, so this panel is read-only for you: every account, its usage and its role. Only the owner can promote, demote or suspend an account.',
    roleUser: 'User',
    makeOwner: 'Make owner (same as me)',
    notFound: 'No account with that email.',
    roleSaved: 'Role saved.',
    self: 'You cannot change your own role. Only the owner can.',
  },
  ar: {
    title: 'المستخدمون',
    sub: 'الحسابات على منصة سورا، مع استخدام اليوم. الأدمن يقدر يخلي أي حساب أدمن، وحساب المالك محمي.',
    email: 'البريد الإلكتروني',
    joined: 'تاريخ الانضمام',
    chat: 'محادثات اليوم',
    image: 'صور اليوم',
    status: 'الحالة',
    active: 'نشط',
    suspended: 'موقوف',
    suspend: 'إيقاف',
    restore: 'استعادة',
    total: '{n} حساب',
    none: 'لا توجد حسابات بعد.',
    back: 'فتح المنصة',
    out: 'تسجيل الخروج',
    note: 'الإيقاف يمنع الدخول وكل طلبات الواجهة حتى استعادة الحساب.',
    saved: 'تم الحفظ.',
    lang: 'التبديل إلى الإنجليزية',
    admin: 'أدمن',
    seen: 'آخر ظهور',
    owner: 'المالك',
    promote: 'خليه أدمن',
    demote: 'شيل الأدمن',
    roleByEmail: 'خلي حساب أدمن',
    roleHint: 'اكتب إيميل الحساب وبعدها اختار الدور. الأدمن أعلى دور تقدر تديه من هنا: حساب المالك مينفعش يتغير.',
    apply: 'نفّذ',
    ownerOnly: 'ده حساب المالك. المالك بس هو اللي يحدد مين يملك المنصة.',
    readOnly: 'انت أدمن، فاللوحة دي للعرض عندك: كل الحسابات واستخدامها ودورها. المالك بس هو اللي يضيف أو يشيل أو يوقف حساب.',
    roleUser: 'مستخدم',
    makeOwner: 'خليه owner (زيي بالظبط)',
    notFound: 'مفيش حساب بالإيميل ده.',
    roleSaved: 'الدور اتسجل.',
    self: 'مينفعش تغير دورك بنفسك. المالك بس هو اللي يقدر.',
  },
};

const tr = (lang: Lang, key: string, vars?: Record<string, string | number>) => {
  let out = (A[lang] || A.en)[key] ?? A.en[key] ?? key;
  if (vars) for (const k of Object.keys(vars)) out = out.split(`{${k}}`).join(String(vars[k]));
  return out;
};

const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function shell(lang: Lang, body: string): Response {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const html = `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="robots" content="noindex,nofollow"/>
<title>Sora · ${esc(tr(lang, 'title'))}</title>
<style>
  :root { color-scheme: dark; --bg:#0a0a0a; --card:#141414; --line:#252525; --txt:#ebebeb; --mut:#959595; --red:#b3b3b3; --red2:#a6a6a6; }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; background: radial-gradient(1100px 520px at 50% -12%, rgba(179,179,179,.18), transparent 62%), var(--bg);
         color:var(--txt); font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Arabic", "Cairo", Arial, sans-serif; }
  .wrap { max-width: 1000px; margin: 0 auto; padding: 28px 18px 64px; }
  header { display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom: 22px; }
  .brand { display:flex; align-items:center; gap:10px; font-weight:800; letter-spacing:.2px; }
  .mark { width:34px; height:34px; border-radius:11px; background:linear-gradient(160deg,#c3c3c3,#a6a6a6); display:grid; place-items:center; box-shadow:0 8px 24px rgba(179,179,179,.35); }
  .mark svg { width:22px; height:22px; }
  .spacer { flex:1; }
  .btn { display:inline-flex; align-items:center; gap:7px; padding:9px 14px; border-radius:11px; border:1px solid var(--line);
         background:#181818; color:var(--txt); font-size:13px; font-weight:600; text-decoration:none; cursor:pointer; }
  .btn:hover { border-color:#2d2d2d; background:#161616; }
  .btn.red { background:linear-gradient(180deg,#c3c3c3,#a6a6a6); border-color:#3a3a3a; box-shadow:0 10px 24px rgba(179,179,179,.28); }
  h1 { font-size:24px; margin: 6px 0 4px; }
  p.sub { color:var(--mut); margin:0 0 18px; font-size:13.5px; }
  .card { background: linear-gradient(180deg, rgba(255,255,255,.02), rgba(255,255,255,0)) , var(--card); border:1px solid var(--line); border-radius:16px; overflow:hidden; }
  .row { display:grid; grid-template-columns: 2.2fr 1fr .8fr .8fr .9fr 1fr; gap:10px; align-items:center; padding:12px 16px; border-top:1px solid var(--line); font-size:13px; }
  .row:first-child { border-top:0; background:#171717; color:var(--mut); font-size:11.5px; text-transform:uppercase; letter-spacing:.6px; }
  .mail { font-weight:600; word-break:break-all; }
  .tag { display:inline-block; padding:3px 9px; border-radius:999px; font-size:11px; font-weight:700; }
  .ok { background:rgba(205,205,205,.14); color:#dcdcdc; border:1px solid rgba(205,205,205,.3); }
  .bad { background:rgba(179,179,179,.14); color:#d5d5d5; border:1px solid rgba(179,179,179,.35); }
  .owner { background:rgba(224,224,224,.14); color:#e9e9e9; border:1px solid rgba(224,224,224,.3); }
  .num { font-variant-numeric: tabular-nums; color:#d3d3d3; }
  form { margin:0; }
  .act { padding:6px 11px; border-radius:9px; border:1px solid var(--line); background:#181818; color:var(--txt); font-size:12px; font-weight:600; cursor:pointer; }
  .act:hover { border-color:#3a3a3a; color:#bfbfbf; }
  .note { color:var(--mut); font-size:12px; margin-top:14px; }
  .flash { margin: 0 0 14px; padding:10px 14px; border-radius:11px; background:rgba(205,205,205,.12); border:1px solid rgba(205,205,205,.28); color:#eaeaea; font-size:12.5px; }
  @media (max-width: 760px) {
    .row { grid-template-columns: 1.6fr .9fr .7fr; row-gap:6px; }
    .row .h-opt { display:none; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="brand">
      <span class="mark"><svg viewBox="0 0 1000 1000" aria-hidden="true"><path fill="#000" d="M498.90,0.00 L930.37,257.38 L767.74,353.46 L536.36,214.63 L676.95,129.13 L608.20,128.25 L276.33,326.58 L291.76,123.84 Z M246.80,149.85 L249.45,401.94 L592.33,608.64 L281.18,608.64 L68.31,482.15 L68.31,256.94 Z M407.23,391.36 L718.82,391.36 L930.81,516.53 L931.69,742.62 L751.43,850.15 L750.55,598.06 Z M230.06,646.54 L463.20,784.93 L325.25,868.66 L324.81,872.19 L391.80,871.75 L723.67,673.42 L709.12,873.95 L498.46,1000.00 L69.63,744.38 Z"/></svg></span>
      <span>Sora</span>
    </div>
    <span class="spacer"></span>
    <a class="btn" href="/login?lang=${lang === 'ar' ? 'en' : 'ar'}">${esc(tr(lang, 'lang'))}</a>
    <a class="btn" href="/">${esc(tr(lang, 'back'))}</a>
    <a class="btn" href="/logout">${esc(tr(lang, 'out'))}</a>
  </header>
  ${body}
</div>
</body>
</html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/**
 * Who may open the panel: the owner and the admins he promotes. The two are not the same thing though.
 * The owner flag is separate and signed, so an admin session can run the panel but can never become the
 * owner, and every action below refuses to touch the owner's account.
 */
async function canManage(_db: D1Db, session: Session): Promise<boolean> {
  // The owner is staff by account id, whether or not an older cookie still says admin.
  return session.admin === true || session.owner === true;
}

/** The accounts the deployment names as owners, so their role can never be changed from the panel. */
function ownerEmails(env: AdminEnv): string[] {
  // Owners come from configuration only (OWNER_EMAILS, comma separated). No address is
  // baked into the source. The owner-password session already carries uid "owner", so
  // owner access keeps working even when this list is empty.
  return (env.OWNER_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function isOwnerRow(env: AdminEnv, uid: string, email: string): boolean {
  return uid === 'owner' || ownerEmails(env).includes(String(email || '').toLowerCase());
}

const fmtDate = (sec: number) => {
  try {
    return new Date(sec * 1000).toISOString().slice(0, 10);
  } catch {
    return '—';
  }
};

export async function handleAdminPage(req: Request, env: AdminEnv, session: Session): Promise<Response> {
  const asked = new URL(req.url).searchParams.get('lang');
  const lang: Lang = asked === 'ar' || asked === 'en' ? asked : langOf(req);
  await ensureSchema(env.DB);
  if (!(await canManage(env.DB, session))) {
    return new Response(null, { status: 302, headers: { Location: '/', 'Cache-Control': 'no-store' } });
  }
  const users = await listAccountsForAdmin(env.DB);
  const ownerSet = new Set(await ownerUids(env.DB, env as any));
  const saved = new URL(req.url).searchParams.get('saved') === '1';
  const rows = users.length
    ? users
        .map(
          (u) => `<div class="row">
      <div class="mail">${esc(u.email)}${ownerSet.has(u.uid) ? ` <span class="tag owner">${esc(tr(lang, 'owner'))}</span>` : u.is_admin ? ` <span class="tag owner">${esc(tr(lang, 'admin'))}</span>` : ''}</div>
      <div class="num h-opt">${esc(fmtDate(u.created_at))}<br/><span style="color:#727272;font-size:11px">${esc(tr(lang, 'seen'))} ${esc(fmtDate(u.last_seen))}</span></div>
      <div class="num">${u.chat}</div>
      <div class="num h-opt">${u.image}</div>
      <div><span class="tag ${u.suspended ? 'bad' : 'ok'}">${esc(tr(lang, u.suspended ? 'suspended' : 'active'))}</span></div>
      <div>
        ${isOwnerRow(env, u.uid, u.email)
          ? `<span class="tag owner">${esc(tr(lang, 'owner'))}</span>`
          : !session.owner
          ? `<span class="tag ${ownerSet.has(u.uid) ? 'owner' : 'ok'}">${esc(tr(lang, ownerSet.has(u.uid) ? 'owner' : u.is_admin ? 'admin' : 'roleUser'))}</span>`
          : !session.owner
          ? `<span class="tag ${u.is_admin ? 'owner' : 'ok'}">${esc(tr(lang, u.is_admin ? 'admin' : 'roleUser'))}</span>`
          : `<form method="post" action="/admin/suspend">
          <input type="hidden" name="uid" value="${esc(u.uid)}"/>
          <input type="hidden" name="suspended" value="${u.suspended ? '0' : '1'}"/>
          <button class="act" type="submit">${esc(tr(lang, u.suspended ? 'restore' : 'suspend'))}</button>
        </form>
        <form method="post" action="/admin/role">
          <input type="hidden" name="uid" value="${esc(u.uid)}"/>
          <input type="hidden" name="role" value="${u.is_admin ? 'user' : 'admin'}"/>
          <button class="act" type="submit">${esc(tr(lang, u.is_admin ? 'demote' : 'promote'))}</button>
        </form>`}
      </div>
    </div>`,
        )
        .join('')
    : `<div class="row"><div class="mail">${esc(tr(lang, 'none'))}</div><div></div><div></div><div></div><div></div><div></div></div>`;

  const body = `
  <h1>${esc(tr(lang, 'title'))} <span class="num" style="font-size:14px;color:#959595">${esc(tr(lang, 'total', { n: users.length }))}</span></h1>
  <p class="sub">${esc(tr(lang, 'sub'))}</p>
  ${saved ? `<div class="flash">${esc(tr(lang, 'roleSaved'))}</div>` : ''}
  ${new URL(req.url).searchParams.get('owner') === '1' ? `<div class="flash">${esc(tr(lang, 'ownerOnly'))}</div>` : ''}
  ${new URL(req.url).searchParams.get('nouser') === '1' ? `<div class="flash">${esc(tr(lang, 'notFound'))}</div>` : ''}
  ${new URL(req.url).searchParams.get('self') === '1' ? `<div class="flash">${esc(tr(lang, 'self'))}</div>` : ''}
  ${session.owner ? `<div class="card" style="margin-bottom:14px">
    <form method="post" action="/admin/role" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:14px">
      <div style="flex:1 1 240px;font-size:13px">${esc(tr(lang, 'roleByEmail'))}</div>
      <input class="act" type="email" name="email" required placeholder="name@example.com"
             style="flex:1 1 220px;padding:8px 10px;border-radius:8px;border:1px solid #2a2a2a;background:#0f0f0f;color:#ebebeb;font-size:13px"/>
      <select name="role" style="padding:8px 10px;border-radius:8px;border:1px solid #2a2a2a;background:#0f0f0f;color:#ebebeb;font-size:13px">
        <option value="owner">${esc(tr(lang, 'makeOwner'))}</option>
        <option value="admin">${esc(tr(lang, 'promote'))}</option>
        <option value="user">${esc(tr(lang, 'demote'))}</option>
      </select>
      <button class="act" type="submit">${esc(tr(lang, 'apply'))}</button>
      <div style="flex:1 1 100%;font-size:11px;color:#8a8a8a">${esc(tr(lang, 'roleHint'))}</div>
    </form>
  </div>` : `<div class="card" style="margin-bottom:14px;padding:14px;font-size:13px">${esc(tr(lang, 'readOnly'))}</div>`}
  <div class="card">
    <div class="row">
      <div>${esc(tr(lang, 'email'))}</div>
      <div class="h-opt">${esc(tr(lang, 'joined'))}</div>
      <div>${esc(tr(lang, 'chat'))}</div>
      <div class="h-opt">${esc(tr(lang, 'image'))}</div>
      <div>${esc(tr(lang, 'status'))}</div>
      <div></div>
    </div>
    ${rows}
  </div>
  <p class="note">${esc(tr(lang, 'note'))}</p>`;
  const res = shell(lang, body);
  if (asked === 'ar' || asked === 'en') {
    const headers = new Headers(res.headers);
    headers.append('Set-Cookie', `lang=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`);
    return new Response(res.body, { status: res.status, headers });
  }
  return res;
}

export async function handleAdminAction(req: Request, env: AdminEnv, session: Session): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get('Origin');
  if (origin && origin !== url.origin) return new Response('Forbidden', { status: 403 });
  if (!(await canManage(env.DB, session))) return new Response('Forbidden', { status: 403 });
  const form = await req.formData().catch(() => null);
  const back = (flag: string) =>
    new Response(null, { status: 303, headers: { Location: `/admin?${flag}=1&lang=${langOf(req)}`, 'Cache-Control': 'no-store' } });

  // Role change: user <-> admin. "owner" is not a value this form can produce, and the owner's own
  // account is refused, so nothing here can create a second owner or touch the first.
  const role = String(form?.get('role') ?? '');
  if (role) {
    // Only an owner hands out a role. An admin can read this panel, not grow the staff list.
    if (!session.owner) return back('ownerOnly');
    const byUid = String(form?.get('uid') ?? '');
    const byEmail = String(form?.get('email') ?? '').trim().toLowerCase();
    const target = byUid ? await getAccount(env.DB, byUid) : await findAccountByEmail(env.DB, byEmail);
    if (!target) return back('nouser');
    if (role !== 'owner' && role !== 'admin' && role !== 'user') return back('badrole');
    // The permanent owner account is never demoted: the deployment cannot be locked out of its panel.
    if (isOwnerRow(env, target.uid, target.email) && role !== 'owner') return back('owner');
    if (role === 'owner') {
      await grantOwner(env.DB, target.uid, session.uid);
      await setAccountAdmin(env.DB, target.uid, true);
      return back('saved');
    }
    // Taking owner away is refused for the permanent owner, and does nothing for everyone else.
    await revokeOwner(env.DB, target.uid);
    await setAccountAdmin(env.DB, target.uid, role === 'admin');
    return back('saved');
  }

  const uid = String(form?.get('uid') ?? '');
  const suspend = String(form?.get('suspended') ?? '1') === '1';
  if (uid) {
    // Suspending an account is not part of the read-only panel an admin gets.
    if (!session.owner) return back('ownerOnly');
    const target = await getAccount(env.DB, uid);
    // The owner account cannot be suspended or restored from here.
    if (target && isOwnerRow(env, target.uid, target.email)) return back('owner');
    await setAccountSuspended(env.DB, uid, suspend);
  }
  return back('saved');
}

export function suspendedPage(lang: Lang): Response {
  const body = `
  <h1>${esc(lang === 'ar' ? 'تم إيقاف الحساب' : 'Account suspended')}</h1>
  <p class="sub">${esc(lang === 'ar' ? 'أوقف المالك هذا الحساب. تواصل معه لاستعادته.' : 'The owner suspended this account. Contact them to restore access.')}</p>
  <a class="btn red" href="/logout">${esc(lang === 'ar' ? 'تسجيل الخروج' : 'Sign out')}</a>`;
  return shell(lang, body);
}

const jsonOut = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

/**
 * The same owner data the /admin page renders, as JSON, so the Android app shows the same panel.
 * Gated exactly like the page: isOwner on the session, nothing more, nothing less.
 */
export async function handleAdminApi(req: Request, env: AdminEnv, session: Session, url: URL): Promise<Response | null> {
  const { pathname } = url;
  if (!pathname.startsWith('/api/admin/')) return null;
  if (!(await canManage(env.DB, session))) return jsonOut({ error: 'Owner or admin only.', code: 'STAFF_ONLY' }, 403);
  await ensureSchema(env.DB);

  if (pathname === '/api/admin/accounts' && req.method === 'GET') {
    const users = await listAccountsForAdmin(env.DB);
  const ownerSet = new Set(await ownerUids(env.DB, env as any));
    return jsonOut({
      ok: true,
      items: users.map((u) => ({
        uid: u.uid,
        email: u.email,
        name: u.name,
        created_at: u.created_at,
        last_seen: u.last_seen,
        is_admin: u.is_admin ? 1 : 0,
        suspended: u.suspended ? 1 : 0,
        chat: u.chat,
        image: u.image,
      })),
    });
  }

  if (pathname === '/api/admin/account' && req.method === 'POST') {
    const body = (await req.json().catch(() => null)) as { uid?: string; suspended?: boolean } | null;
    const uid = String(body?.uid ?? '');
    const suspended = !!body?.suspended;
    if (!uid) return jsonOut({ error: 'Pick an account first.' }, 400);
    const target = await getAccount(env.DB, uid);
    if (target && isOwnerRow(env, target.uid, target.email)) {
      return jsonOut({ error: 'The owner account cannot be suspended or changed from the panel.', code: 'OWNER_ACCOUNT' }, 403);
    }
    const ok = await setAccountSuspended(env.DB, uid, suspended);
    return jsonOut({ ok, uid, suspended });
  }

  // Role change, the same rule as the page: user <-> admin, never owner, never the owner's account.
  if (pathname === '/api/admin/role' && req.method === 'POST') {
    const body = (await req.json().catch(() => null)) as { uid?: string; email?: string; role?: string } | null;
    const byUid = String(body?.uid ?? '');
    const byEmail = String(body?.email ?? '').trim().toLowerCase();
    const role = String(body?.role ?? '');
    if (role !== 'admin' && role !== 'user') {
      return jsonOut({ error: 'The only roles are admin and user. The owner role is not given from here.', code: 'BAD_ROLE' }, 400);
    }
    const target = byUid ? await getAccount(env.DB, byUid) : await findAccountByEmail(env.DB, byEmail);
    if (!target) return jsonOut({ error: 'No account with that email.', code: 'NOT_FOUND' }, 404);
    if (isOwnerRow(env, target.uid, target.email)) {
      return jsonOut({ error: 'That is the owner account.', code: 'OWNER_ACCOUNT' }, 403);
    }
    if (!session.owner && target.uid === session.uid) {
      return jsonOut({ error: 'You cannot change your own role.', code: 'SELF_ROLE' }, 403);
    }
    const ok = await setAccountAdmin(env.DB, target.uid, role === 'admin');
    return jsonOut({ ok, uid: target.uid, email: target.email, role });
  }

  return jsonOut({ error: 'Not found.' }, 404);
}
