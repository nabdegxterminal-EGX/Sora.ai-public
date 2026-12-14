// Accounts for Sora: email + password on D1, PBKDF2 hashing, signed session cookies,
// per-IP throttling, and the owner password (APP_PASSWORD) as an admin escape hatch.
import { ensureSchema, findUserByEmail, createUser, signupsToday, bumpSignups, consumeQuota, type D1Db , getSessionEpoch, revokeSessionSig, isSessionRevoked, bumpSessionEpoch } from './db.ts';
import { seoHead, seoTitle } from './seo.ts';

const COOKIE = 'sora_session';
const SESSION_SECONDS = 30 * 24 * 3600;
const PBKDF2_ITER = 20000;
const MIN_PW = 8;
const MAX_PW = 200;
const MAX_NAME = 60;
const LOGIN_FAILS = 8;
const SIGNUP_PER_HOUR = 5;
const SIGNUP_PER_DAY = 10;
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const enc = new TextEncoder();

export type Lang = 'en' | 'ar';
const LANG_COOKIE = 'lang';
const STR: Record<Lang, Record<string, string>> = {"en": {"tagline": "Cybersecurity Engineering Suite", "title.signin": "Sign in", "title.signup": "Create your account", "title.owner": "Owner access", "sub.signin": "Sign in to the Sora console.", "sub.signup": "Email and password. No verification email is needed.", "sub.owner": "Enter the owner password for full access.", "accent.title.signin": "Welcome back!", "accent.title.signup": "Hello, friend!", "accent.title.owner": "Owner access", "accent.text.signin": "To stay connected, sign in with your email and password.", "accent.text.signup": "Create an account with your email and start using the Sora console.", "accent.text.owner": "Administrator sign in for the workspace owner.", "accent.btn.signup": "Create an account", "accent.btn.signin": "Sign in instead", "switch.toSignup": "Don't have an account? Create one", "switch.toSignin": "Already have an account? Sign in", "link.owner": "Owner access", "link.back": "Back to sign in", "btn.signin": "Sign in", "btn.signup": "Create account", "btn.owner": "Enter as owner", "btn.waiting": "Please wait...", "ph.email": "Email address", "ph.password": "Password", "ph.name": "Name (optional)", "ph.newPassword": "Password, 8+ characters", "ph.ownerPassword": "Owner password", "label.email": "Email", "label.password": "Password", "label.name": "Name", "label.ownerPassword": "Owner password", "a11y.show": "Show password", "a11y.hide": "Hide password", "a11y.lang": "Switch to Arabic", "foot": "Passwords are hashed. Sessions last 30 days.", "err.badCreds": "Email or password is incorrect.", "err.missing": "Enter your email and password.", "err.locked": "Too many attempts. Try again in {min} min.", "err.invalidEmail": "Enter a valid email address.", "err.pwShort": "Password must be at least 8 characters.", "err.pwLong": "Password is too long.", "err.exists": "An account with this email already exists. Sign in instead.", "err.signupBlocked": "Too many accounts created from this connection. Try again later.", "err.signupDaily": "Daily signup limit reached for this connection. Try again tomorrow.", "err.ownerBad": "Incorrect owner password.", "err.suspended": "This account is suspended. Contact the owner.", "err.tooMany": "Too many attempts. Try again in a minute.", "err.noProvider": "Email sign-in is not enabled on Firebase yet. Ask the owner to turn it on.", "err.session": "Signed in, but the server did not accept the session. Try again."}, "ar": {"tagline": "منصة هندسة الأمن السيبراني", "title.signin": "تسجيل الدخول", "title.signup": "إنشاء حساب", "title.owner": "دخول المالك", "sub.signin": "سجّل الدخول إلى منصة سورا.", "sub.signup": "بالبريد الإلكتروني وكلمة المرور. لا حاجة لرسالة تحقق.", "sub.owner": "أدخل كلمة مرور المالك للوصول الكامل.", "accent.title.signin": "أهلاً بعودتك!", "accent.title.signup": "أهلاً بك!", "accent.title.owner": "دخول المالك", "accent.text.signin": "لتبقى على اتصال، سجّل الدخول ببريدك الإلكتروني وكلمة المرور.", "accent.text.signup": "أنشئ حسابًا ببريدك الإلكتروني وابدأ استخدام منصة سورا.", "accent.text.owner": "دخول المسؤول لمالك مساحة العمل.", "accent.btn.signup": "إنشاء حساب", "accent.btn.signin": "تسجيل الدخول بدلًا من ذلك", "switch.toSignup": "ليس لديك حساب؟ أنشئ واحدًا", "switch.toSignin": "لديك حساب بالفعل؟ سجّل الدخول", "link.owner": "دخول المالك", "link.back": "رجوع لتسجيل الدخول", "btn.signin": "تسجيل الدخول", "btn.signup": "إنشاء حساب", "btn.owner": "دخول المالك", "btn.waiting": "جارٍ التحقق...", "ph.email": "البريد الإلكتروني", "ph.password": "كلمة المرور", "ph.name": "الاسم (اختياري)", "ph.newPassword": "كلمة المرور، 8 أحرف أو أكثر", "ph.ownerPassword": "كلمة مرور المالك", "label.email": "البريد الإلكتروني", "label.password": "كلمة المرور", "label.name": "الاسم", "label.ownerPassword": "كلمة مرور المالك", "a11y.show": "إظهار كلمة المرور", "a11y.hide": "إخفاء كلمة المرور", "a11y.lang": "التبديل إلى الإنجليزية", "foot": "كلمات المرور مشفّرة. الجلسة صالحة لمدة 30 يومًا.", "err.badCreds": "البريد الإلكتروني أو كلمة المرور غير صحيحة.", "err.missing": "أدخل بريدك الإلكتروني وكلمة المرور.", "err.locked": "محاولات كثيرة. حاول بعد {min} دقيقة.", "err.invalidEmail": "أدخل بريدًا إلكترونيًا صحيحًا.", "err.pwShort": "كلمة المرور يجب أن تكون 8 أحرف على الأقل.", "err.pwLong": "كلمة المرور طويلة جدًا.", "err.exists": "يوجد حساب بهذا البريد الإلكتروني. سجّل الدخول بدلًا من ذلك.", "err.signupBlocked": "تم إنشاء حسابات كثيرة من هذا الاتصال. حاول لاحقًا.", "err.signupDaily": "تم بلوغ حد إنشاء الحسابات اليومي لهذا الاتصال. حاول غدًا.", "err.ownerBad": "كلمة مرور المالك غير صحيحة.", "err.suspended": "تم إيقاف هذا الحساب. تواصل مع المالك.", "err.tooMany": "محاولات كثيرة. حاول بعد دقيقة.", "err.noProvider": "تسجيل الدخول بالبريد غير مُفعّل في Firebase بعد. اطلب من المالك تفعيله.", "err.session": "تم تسجيل الدخول لكن الخادم لم يقبل الجلسة. حاول مرة أخرى."}};
export function t(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const table = STR[lang] || STR.en;
  let out = table[key] ?? STR.en[key] ?? key;
  if (vars) for (const k of Object.keys(vars)) out = out.split(`{${k}}`).join(String(vars[k]));
  return out;
}
export function langOf(req: Request): Lang {
  const raw = req.headers.get('Cookie') || '';
  const hit = raw.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${LANG_COOKIE}=`));
  return hit && hit.slice(LANG_COOKIE.length + 1) === 'ar' ? 'ar' : 'en';
}
const langCookie = (lang: Lang) => `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`;

// Your own Firebase web config. These are placeholders: at deploy time they are replaced by the
// FIREBASE_API_KEY and FIREBASE_PROJECT_ID secrets (see configureFirebase below), so nothing here has
// to hold a real project. A Firebase web API key is a public identifier, not a secret, but it belongs
// to the person who owns the project, so this repository ships placeholders and you bring your own.
export const FB = {
  apiKey: 'YOUR_FIREBASE_WEB_API_KEY',
  projectId: 'your-firebase-project',
};
export function configureFirebase(apiKey?: string, projectId?: string) {
  if (apiKey && apiKey.trim()) FB.apiKey = apiKey.trim();
  if (projectId && projectId.trim()) FB.projectId = projectId.trim();
}


export interface Session {
  uid: string;
  /** Has a role above plain user: an admin account, or the owner. */
  admin: boolean;
  /** The owner, and only the owner. An admin is never the owner. */
  owner: boolean;
  exp: number;
  /** Account epoch at issue time, checked on every authenticated request. */
  epoch?: number;
  /** The cookie signature, so a logout can revoke exactly this session. */
  sig?: string;
}

// ---------- crypto ----------
function b64(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(`sora-session:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}
async function sign(secret: string, payload: string): Promise<string> {
  const key = await hmacKey(secret);
  return b64(await crypto.subtle.sign('HMAC', key, enc.encode(payload)));
}
async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return b64(bits);
}
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITER);
  return `pbkdf2$${PBKDF2_ITER}$${b64(salt)}$${hash}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 1000 || iterations > 2000000) return false;
  let salt: Uint8Array;
  try {
    salt = unb64(parts[2]);
  } catch {
    return false;
  }
  const hash = await pbkdf2(password, salt, iterations);
  return safeEqual(hash, parts[3]);
}

// ---------- sessions ----------
export async function sessionCookie(secret: string, uid: string, admin: boolean, owner = false, epoch = 0): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  // The owner flag and the epoch are signed too, so a session cannot be edited into owner and
  // cannot outlive a password change.
  const payload = `${uid}.${exp}.${admin ? 1 : 0}.${owner ? 1 : 0}.${Math.max(0, Math.floor(epoch))}`;
  const sig = await sign(secret, `s:${payload}`);
  return `${COOKIE}=${payload}.${sig}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_SECONDS}`;
}

/** Issues a cookie carrying the account's current epoch, so it can be revoked by bumping that epoch. */
export async function sessionCookieFor(db: D1Db, secret: string, uid: string, admin: boolean, owner = false): Promise<string> {
  const epoch = await getSessionEpoch(db, uid);
  return sessionCookie(secret, uid, admin, owner, epoch);
}
export async function readSession(req: Request, secret: string): Promise<Session | null> {
  const raw = req.headers.get('Cookie') || '';
  const part = raw.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${COOKIE}=`));
  if (!part) return null;
  const value = part.slice(COOKIE.length + 1);
  const pieces = value.split('.');
  // Four pieces is a session from before the owner flag existed: it is an admin session, not an owner
  // one, so a role granted earlier cannot keep owner powers.
  if (pieces.length !== 4 && pieces.length !== 5 && pieces.length !== 6) return null;
  const [uid, expRaw, adminRaw] = pieces;
  // Layouts: 4 pieces (no owner, no epoch), 5 pieces (owner, no epoch), 6 pieces (owner and epoch).
  const ownerRaw = pieces.length >= 5 ? pieces[3] : '0';
  const epochRaw = pieces.length === 6 ? pieces[4] : '0';
  const signature = pieces[pieces.length - 1];
  if (!uid || !/^\d+$/.test(expRaw) || !/^\d+$/.test(epochRaw)) return null;
  const exp = Number(expRaw);
  if (exp < Date.now() / 1000) return null;
  const expected = await sign(secret, `s:${uid}.${expRaw}.${adminRaw}.${ownerRaw}.${epochRaw}`);
  if (!safeEqual(signature, expected)) return null;
  return { uid, admin: adminRaw === '1' || ownerRaw === '1', owner: ownerRaw === '1', exp, epoch: Number(epochRaw), sig: signature };
}

/** True only while the cookie's epoch still matches the account and the signature is not revoked. */
export async function sessionUsable(db: D1Db, session: Session): Promise<boolean> {
  if (!session) return false;
  if (session.sig && (await isSessionRevoked(db, session.sig))) return false;
  const current = await getSessionEpoch(db, session.uid);
  return current === (session.epoch || 0);
}

// ---------- throttling (per isolate, best effort) ----------
const loginFails = new Map<string, number[]>();
const signupHits = new Map<string, number[]>();
const ownerFails = new Map<string, number[]>();

function recent(map: Map<string, number[]>, key: string, windowMs: number): number[] {
  const now = Date.now();
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  map.set(key, list);
  if (map.size > 5000) map.clear();
  return list;
}
function loginLockSeconds(ip: string): number {
  const list = recent(loginFails, ip, FAIL_WINDOW_MS);
  if (list.length < LOGIN_FAILS) return 0;
  return Math.ceil((FAIL_WINDOW_MS - (Date.now() - list[0])) / 1000);
}
function signupBlocked(ip: string): boolean {
  return recent(signupHits, ip, HOUR_MS).length >= SIGNUP_PER_HOUR;
}

// ---------- helpers ----------
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const safeNext = (n: unknown) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') && !n.startsWith('/login') && !n.startsWith('/signup') && !n.startsWith('/owner') && !n.startsWith('/logout') ? n : '/');
const normalizeEmail = (v: unknown) => String(v ?? '').trim().toLowerCase().slice(0, 254);
const validEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

const redirect = (to: string, cookie?: string): Response =>
  new Response(null, {
    status: 303,
    headers: { Location: to, 'Cache-Control': 'no-store', ...(cookie ? { 'Set-Cookie': cookie } : {}) },
  });

const html = (body: string, status = 200, extra: Record<string, string> = {}): Response =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', ...extra },
  });

// ---------- page ----------
type Mode = 'signin' | 'signup' | 'owner';

function page(opts: { mode: Mode; next: string; lang: Lang; error?: string; email?: string; name?: string }, status = 200, extra: Record<string, string> = {}): Response {
  const mode = opts.mode;
  const lang = opts.lang;
  const ar = lang === 'ar';
  const tr = (k: string) => t(lang, k);
  const title = t(lang, `title.${mode}`);
  const sub = t(lang, `sub.${mode}`);
  const accentTitle = t(lang, `accent.title.${mode}`);
  const accentText = t(lang, `accent.text.${mode}`);
  const accentBtn = t(lang, mode === 'signin' ? 'accent.btn.signup' : 'accent.btn.signin');
  const mobileSwitch = t(lang, mode === 'signup' ? 'switch.toSignin' : 'switch.toSignup');
  const body = `<!doctype html>
<html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}" class="dark"><head><meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
${mode === 'owner' ? '<meta name="robots" content="noindex,nofollow"/>' : seoHead(mode === 'signup' ? '/signup' : '/login', ar ? 'ar' : 'en')}
<meta name="theme-color" content="#000000"/>
<meta name="color-scheme" content="dark"/>
<title>${esc(mode === 'owner' ? title : seoTitle(ar ? 'ar' : 'en'))}</title>
<link rel="icon" type="image/png" sizes="64x64" href="/favicon.png?v=2"/>
<link rel="manifest" href="${ar ? '/manifest-ar.webmanifest' : '/manifest.webmanifest'}"/>
<script>if('serviceWorker' in navigator){addEventListener('load',function(){navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(function(){})})}</script>
<link rel="apple-touch-icon" href="/icon-192.png?v=2"/>
<link rel="preconnect" href="https://fonts.googleapis.com"/><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet"/>
<style>
:root{color-scheme:dark;--red:#ffffff;--line:rgba(161,161,161,.16);--muted:#9e9e9e;--faint:#757575}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:clamp(14px,3.4vw,34px);background:#000000;color:#ededed;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.backdrop{position:fixed;inset:0;z-index:0;pointer-events:none;background:radial-gradient(70% 55% at 50% -12%,rgba(179,179,179,.26),transparent 68%),radial-gradient(45% 40% at 88% 112%,rgba(179,179,179,.13),transparent 70%),radial-gradient(40% 35% at 6% 100%,rgba(85,85,85,.14),transparent 70%),#000000}
.backdrop:after{content:'';position:absolute;inset:0;background-image:linear-gradient(rgba(161,161,161,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(161,161,161,.05) 1px,transparent 1px);background-size:56px 56px;mask-image:radial-gradient(70% 60% at 50% 45%,#000 20%,transparent 78%);-webkit-mask-image:radial-gradient(70% 60% at 50% 45%,#000 20%,transparent 78%)}
.shell{position:relative;z-index:1;display:grid;grid-template-columns:1.12fr .88fr;width:100%;max-width:860px;border-radius:22px;overflow:hidden;border:1px solid rgba(195,195,195,.22);background:#0a0a0a;box-shadow:0 44px 110px -46px rgba(0,0,0,.95),0 0 0 1px rgba(255,255,255,.02) inset}
.pane{min-width:0}
.pane.form{padding:clamp(22px,3.6vw,36px);background:linear-gradient(180deg,#141414,#080808)}
.pane.accent{position:relative;display:grid;place-items:center;padding:clamp(22px,3.6vw,36px);text-align:center;background:linear-gradient(155deg,#ffffff 0%,#e5e5e5 55%,#bdbdbd 100%)}
.pane.accent:before{content:'';position:absolute;inset:0;background:radial-gradient(70% 60% at 78% 0%,rgba(255,255,255,.6),transparent 62%),radial-gradient(50% 50% at 10% 100%,rgba(0,0,0,.10),transparent 70%);pointer-events:none}
.accent-inner{position:relative;z-index:1;max-width:260px}
.accent h2{margin:0 0 10px;font-size:clamp(21px,2.6vw,28px);line-height:1.15;font-weight:800;letter-spacing:.01em;text-transform:uppercase;color:#0a0a0a}
.accent p{margin:0 0 22px;font-size:12.5px;line-height:1.6;color:rgba(0,0,0,.72)}
.ghost{border:1.5px solid rgba(0,0,0,.7);background:rgba(0,0,0,.04);color:#0a0a0a;padding:11px 22px;border-radius:999px;font-family:inherit;font-size:12.5px;font-weight:700;letter-spacing:.03em;cursor:pointer;transition:background .18s ease,border-color .18s ease,transform .12s ease}
.ghost:hover{background:#0a0a0a;border-color:#0a0a0a;color:#fff}
.ghost:active{transform:translateY(1px)}
.shell.signup .accent{order:-1}
@keyframes slidein{from{opacity:0;transform:translateX(18px)}to{opacity:1;transform:none}}
.shell.anim .accent-inner{animation:slidein .4s cubic-bezier(.22,.61,.36,1) both}
.brand{display:flex;align-items:center;gap:11px;margin-bottom:20px}
.mark{width:44px;height:44px;flex:0 0 44px;border-radius:12px;display:block;object-fit:contain;padding:5px;background:#000;border:1px solid rgba(255,255,255,.18);box-shadow:0 10px 24px -12px rgba(195,195,195,.95),0 1px 0 rgba(255,255,255,.14) inset}
.mark svg{width:21px;height:21px;display:block}
.wordmark{display:block;font-size:16px;font-weight:800;letter-spacing:-.01em;line-height:1.15}
.tagline{display:block;margin-top:3px;font-size:9.5px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:var(--faint)}
h1{margin:0 0 6px;font-size:clamp(19px,2.6vw,22px);font-weight:700;letter-spacing:-.02em}
.sub{margin:0 0 16px;font-size:12.5px;line-height:1.55;color:var(--muted)}
.alert{display:flex;align-items:flex-start;gap:9px;margin:0 0 14px;padding:11px 12px;border-radius:11px;border:1px solid rgba(195,195,195,.34);background:rgba(195,195,195,.10);color:#dadada;font-size:12.5px;line-height:1.45}
.alert svg{width:15px;height:15px;flex:0 0 15px;margin-top:1px;color:#d5d5d5}
form[hidden]{display:none}
[hidden]{display:none!important}
.field{position:relative;margin:0 0 12px}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.ico{position:absolute;inset-inline-start:14px;top:50%;transform:translateY(-50%);width:16px;height:16px;color:#666666;pointer-events:none}
input{width:100%;height:48px;padding:0 14px;padding-inline-start:42px;border-radius:12px;border:1px solid #2f2f2f;background:#0f0f0f;color:#fafafa;font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;font-size:16px;line-height:1.35;outline:none;-webkit-appearance:none;appearance:none;transition:border-color .16s ease,box-shadow .16s ease,background .16s ease}
input::placeholder{color:#565656}
input:focus{border-color:var(--red);background:#101010;box-shadow:0 0 0 3px rgba(195,195,195,.18)}
input[type='password']{padding-inline-end:46px}
input[aria-invalid='true']{border-color:rgba(195,195,195,.7)}
.reveal{position:absolute;top:50%;inset-inline-end:6px;transform:translateY(-50%);width:34px;height:34px;display:grid;place-items:center;border:0;border-radius:9px;background:transparent;color:#868686;cursor:pointer;transition:color .15s ease,background .15s ease}
.reveal:hover{color:#e7e7e7;background:rgba(161,161,161,.10)}
.reveal svg{width:17px;height:17px}
.reveal .eye-off{display:none}
.reveal[aria-pressed='true'] .eye-on{display:none}
.reveal[aria-pressed='true'] .eye-off{display:block}
.submit{position:relative;width:100%;margin-top:6px;height:48px;padding:0 16px;border:0;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;gap:9px;background:#fafafa;color:#0a0a0a;font-family:inherit;font-size:14.5px;font-weight:700;letter-spacing:.01em;cursor:pointer;box-shadow:0 14px 30px -18px rgba(255,255,255,.55);transition:filter .15s ease,transform .12s ease}
.submit:hover{filter:brightness(1.07)}
.submit:active{transform:translateY(1px)}
.submit:disabled{filter:saturate(.85) brightness(.95);cursor:progress}
.spinner{width:15px;height:15px;border-radius:50%;border:2px solid rgba(0,0,0,.25);border-top-color:#0a0a0a;animation:spin .7s linear infinite}
.spinner[hidden]{display:none}
@keyframes spin{to{transform:rotate(360deg)}}
.switch-mobile{display:none;margin:14px 0 0;text-align:center}
.google{width:100%;height:48px;margin:0 0 14px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,.28);background:#000;color:#fafafa;font-family:inherit;font-size:14px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:12px;line-height:1;cursor:pointer;transition:background .15s ease,border-color .15s ease,transform .12s ease}
.google:hover{background:#171717;border-color:rgba(255,255,255,.6)}
.google:active{transform:translateY(1px)}
.google:disabled{opacity:.6;cursor:progress}
.google svg{width:24px;height:24px;flex:0 0 24px}
.or{display:flex;align-items:center;gap:10px;margin:0 0 14px;color:var(--faint);font-size:11px;text-transform:uppercase;letter-spacing:.12em}
.or:before,.or:after{content:'';flex:1;height:1px;background:rgba(255,255,255,.14)}
.alt{margin:12px 0 0;text-align:center}
.linkbtn{border:0;background:none;padding:2px 4px;color:#959595;font-family:inherit;font-size:11.5px;text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.linkbtn:hover{color:#d5d5d5}
.foot{margin:14px 0 0;padding-top:13px;border-top:1px solid rgba(161,161,161,.10);display:flex;align-items:center;justify-content:center;gap:6px;font-size:10.5px;line-height:1.4;color:var(--faint);text-align:center}
.foot svg{width:12px;height:12px;flex:0 0 12px}
:focus-visible{outline:2px solid #d5d5d5;outline-offset:2px}
@media (max-width:760px){
  .shell{grid-template-columns:1fr;max-width:430px;border-radius:20px}
  .pane.accent{order:-1;display:block;text-align:start;padding:18px 22px}
  .accent-inner{max-width:none}
  .accent h2{font-size:18px;margin:0 0 5px}
  .accent p{font-size:11.5px;margin:0 0 12px}
  .ghost{padding:9px 16px;font-size:11.5px}
  .switch-mobile{display:block}
  .pane.form{padding:20px}
  .brand{margin-bottom:16px}
}
html[lang='ar'] body{font-family:'Segoe UI',Tahoma,'Noto Sans Arabic',Arial,sans-serif}
html[lang='ar'] input{font-family:'Segoe UI',Tahoma,'Noto Sans Arabic',Arial,sans-serif}
html[lang='ar'] .accent h2{text-transform:none;letter-spacing:0}
html[lang='ar'] .tagline{letter-spacing:0;text-transform:none;font-size:10px}
.langpill{position:absolute;inset-inline-end:clamp(16px,3vw,28px);top:clamp(16px,3vw,24px);z-index:2;display:inline-flex;align-items:center;gap:5px;padding:6px 11px;border-radius:999px;border:1px solid rgba(255,255,255,.25);background:#0a0a0a;color:#f5f5f5;font-size:11px;font-weight:600;text-decoration:none;transition:border-color .16s ease,color .16s ease,background .16s ease}
.langpill:hover{border-color:rgba(195,195,195,.55);color:#fff;background:rgba(195,195,195,.14)}
@media (max-width:760px){.langpill{top:12px;inset-inline-end:14px}}
@media (prefers-reduced-motion:reduce){*{animation-duration:.001ms!important;transition-duration:.001ms!important}}
</style></head><body>
<div class="backdrop" aria-hidden="true"></div>
<main class="shell${mode === 'signup' ? ' signup' : ''}" id="shell">
  <a class="langpill" href="/login?lang=${ar ? 'en' : 'ar'}" aria-label="${esc(tr('a11y.lang'))}">${ar ? 'English' : 'العربية'}</a>
  <section class="pane form">
    <div class="brand">
      <img class="mark" src="/logo.png?v=2" alt="Sora" width="44" height="44"/>
      <span>
        <span class="wordmark">Sora</span>
        <span class="tagline">${esc(tr('tagline'))}</span>
      </span>
    </div>
    <h1 id="title">${esc(title)}</h1>
    <p class="sub" id="sub">${esc(sub)}</p>
    <div class="alert" id="form-error" role="alert"${opts.error ? '' : ' hidden'}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4.5"/><path d="M12 16h.01"/></svg><span>${esc(opts.error || '')}</span></div>
    <div id="google-block"${mode === 'owner' ? ' hidden' : ''}>
      <button type="button" class="google" id="google-btn"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#34A853" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#EA4335" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg><span class="label" style="display:inline-flex;align-items:center;line-height:1">${ar ? 'المتابعة باستخدام جوجل' : 'Continue with Google'}</span></button>
      <div class="or"><span>${ar ? 'أو' : 'or'}</span></div>
    </div>
    <form id="form-signin" method="POST" action="/login"${mode === 'signin' ? '' : ' hidden'}>
      <input type="hidden" name="next" value="${esc(opts.next)}"/>
      <div class="field">
        <label class="sr-only" for="email">Email</label>
        <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c.7-3.6 3.8-5.6 7.5-5.6s6.8 2 7.5 5.6"/></svg>
        <input id="email" name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${esc(tr('ph.email'))}" value="${esc(opts.email || '')}"${mode === 'signin' ? ' autofocus' : ''} required/>
      </div>
      <div class="field">
        <label class="sr-only" for="pw">Password</label>
        <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="9.5" rx="2.4"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>
        <input id="pw" name="password" type="password" autocomplete="current-password" placeholder="${esc(tr('ph.password'))}" required/>
        <button type="button" class="reveal" data-target="pw" aria-label="${esc(tr('a11y.show'))}" aria-pressed="false"><svg class="eye-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12S18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 6.1A9.7 9.7 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-2.9 3.6"/><path d="M6.4 7.9A16.7 16.7 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 4.2-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg></button>
      </div>
      <button type="submit" class="submit"><span class="spinner" hidden></span><span class="label">${esc(tr('btn.signin'))}</span></button>
      <p style="margin:10px 0 0;text-align:end;font-size:12.5px"><a href="/forgot" style="color:#9e9e9e;text-decoration:none;border-bottom:1px solid rgba(255,255,255,.2)">${esc(ar ? 'نسيت كلمة السر؟' : 'Forgot your password?')}</a></p>
    </form>
    <form id="form-signup" method="POST" action="/signup"${mode === 'signup' ? '' : ' hidden'}>
      <input type="hidden" name="next" value="${esc(opts.next)}"/>
      <div class="field">
        <label class="sr-only" for="name">Name</label>
        <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c.7-3.6 3.8-5.6 7.5-5.6s6.8 2 7.5 5.6"/></svg>
        <input id="name" name="name" type="text" autocomplete="name" placeholder="${esc(tr('ph.name'))}" maxlength="${MAX_NAME}" value="${esc(opts.name || '')}"${mode === 'signup' ? ' autofocus' : ''}/>
      </div>
      <div class="field">
        <label class="sr-only" for="email2">Email</label>
        <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="2.4"/><path d="M4 7l8 6 8-6"/></svg>
        <input id="email2" name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${esc(tr('ph.email'))}" value="${mode === 'signup' ? esc(opts.email || '') : ''}" required/>
      </div>
      <div class="field">
        <label class="sr-only" for="pw2">Password</label>
        <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="9.5" rx="2.4"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>
        <input id="pw2" name="password" type="password" autocomplete="new-password" placeholder="${esc(tr('ph.newPassword'))}" minlength="${MIN_PW}" maxlength="${MAX_PW}" required/>
        <button type="button" class="reveal" data-target="pw2" aria-label="${esc(tr('a11y.show'))}" aria-pressed="false"><svg class="eye-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12S18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 6.1A9.7 9.7 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-2.9 3.6"/><path d="M6.4 7.9A16.7 16.7 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 4.2-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg></button>
      </div>
      <button type="submit" class="submit"><span class="spinner" hidden></span><span class="label">${esc(tr('btn.signup'))}</span></button>
    </form>
    <form id="form-owner" method="POST" action="/owner"${mode === 'owner' ? '' : ' hidden'}>
      <input type="hidden" name="next" value="${esc(opts.next)}"/>
      <div class="field">
        <label class="sr-only" for="pwo">Owner password</label>
        <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l7.5 3v6c0 4.6-3.1 8.5-7.5 9.5-4.4-1-7.5-4.9-7.5-9.5v-6l7.5-3z"/></svg>
        <input id="pwo" name="password" type="password" autocomplete="current-password" placeholder="${esc(tr('ph.ownerPassword'))}"${mode === 'owner' ? ' autofocus' : ''} required/>
        <button type="button" class="reveal" data-target="pwo" aria-label="${esc(tr('a11y.show'))}" aria-pressed="false"><svg class="eye-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12S18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 6.1A9.7 9.7 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-2.9 3.6"/><path d="M6.4 7.9A16.7 16.7 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 4.2-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg></button>
      </div>
      <button type="submit" class="submit"><span class="spinner" hidden></span><span class="label">${esc(tr('btn.owner'))}</span></button>
    </form>
    <p class="switch-mobile"><button type="button" class="linkbtn" id="switch-mobile">${esc(mobileSwitch)}</button></p>
    <p class="alt"><button type="button" class="linkbtn" id="owner-toggle">${esc(tr(mode === 'owner' ? 'link.back' : 'link.owner'))}</button></p>
    <p class="foot"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg><span>${esc(tr('foot'))}</span></p>
  </section>
  <aside class="pane accent">
    <div class="accent-inner" id="accent-inner">
      <h2 id="accent-title">${esc(accentTitle)}</h2>
      <p id="accent-text">${esc(accentText)}</p>
      <button type="button" class="ghost" id="accent-switch">${esc(accentBtn)}</button>
    </div>
  </aside>
</main>
<script>window.__SORA_STR=${JSON.stringify(STR[lang])};window.__SORA_FB=${JSON.stringify(FB)};</script>
<script>
(function(){
  var L=window.__SORA_STR||{};
  var NEXT=${JSON.stringify(opts.next || '/')};
  var shell=document.getElementById('shell');
  // Look the forms up by id first, then by their action, so a broken id can never leave the
  // page with nothing visible. The server already renders the right one open.
  function byAction(a){ return document.querySelector('form[action="'+a+'"]'); }
  var forms={signin:document.getElementById('form-signin')||byAction('/login'),signup:document.getElementById('form-signup')||byAction('/signup'),owner:document.getElementById('form-owner')||byAction('/owner')};
  function isShown(k){ return !!(forms[k] && !forms[k].hidden); }
  var title=document.getElementById('title'),sub=document.getElementById('sub');
  var at=document.getElementById('accent-title'),ax=document.getElementById('accent-text'),ab=document.getElementById('accent-switch');
  var inner=document.getElementById('accent-inner'),mt=document.getElementById('switch-mobile'),ot=document.getElementById('owner-toggle');
  var copy={
    signin:{title:'Sign in',sub:'Sign in to the Sora console.',at:'Welcome back!',ax:'To stay connected, sign in with your email and password.',ab:'Create an account',mt:"Don't have an account? Create one",ot:'Owner access'},
    signup:{title:'Create your account',sub:'Email and password. No verification email is needed.',at:'Hello, friend!',ax:'Create an account with your email and start using the Sora console.',ab:'Sign in instead',mt:'Already have an account? Sign in',ot:'Owner access'},
    owner:{title:'Owner access',sub:'Enter the owner password for full access.',at:'Owner access',ax:'Administrator sign in for the workspace owner.',ab:'Sign in instead',mt:'Back to sign in',ot:'Back to sign in'}
  };
  function setText(el,v){ if(el) el.textContent=v; }
  function show(mode){
    Object.keys(forms).forEach(function(k){ if(forms[k]) forms[k].hidden = k!==mode; });
    var c=copy[mode]||copy.signin;
    setText(title,c.title); setText(sub,c.sub); setText(at,c.at); setText(ax,c.ax); setText(ab,c.ab); setText(mt,c.mt); setText(ot,c.ot);
    setGoogleVisible(mode);
    shell.classList.toggle('signup', mode==='signup');
    shell.classList.remove('anim'); void shell.offsetWidth; shell.classList.add('anim');
    var f=forms[mode];
    // Never end up with every form hidden: the sign-in form is the floor.
    if(!Object.keys(forms).some(isShown) && forms.signin) forms.signin.hidden=false;
    if(f){ var first=f.querySelector('input:not([type=hidden])'); if(first) try{first.focus({preventScroll:true});}catch(e){} }
  }
  if(ab) ab.addEventListener('click',function(){ var cur=isShown('signup')?'signup':(isShown('owner')?'owner':'signin'); show(cur==='signin'?'signup':'signin'); });
  if(mt) mt.addEventListener('click',function(){ var cur=isShown('signup')?'signup':(isShown('owner')?'owner':'signin'); show(cur==='signin'?'signup':'signin'); });
  if(ot) ot.addEventListener('click',function(){ show(isShown('owner')?'signin':'owner'); });
  document.querySelectorAll('.reveal').forEach(function(b){
    b.addEventListener('click',function(){
      var input=document.getElementById(b.getAttribute('data-target'));
      if(!input) return;
      var showing=input.type==='password';
      input.type=showing?'text':'password';
      b.setAttribute('aria-pressed',showing?'true':'false');
      b.setAttribute('aria-label',showing?(L['a11y.hide']||'Hide password'):(L['a11y.show']||'Show password'));
      try{input.focus({preventScroll:true});}catch(e){}
    });
  });
  var errBox=document.getElementById('form-error');
  function showError(msg){
    if(!errBox) return;
    var span=errBox.querySelector('span'); if(span) span.textContent=msg;
    errBox.hidden=false;
  }
  function hideError(){ if(errBox) errBox.hidden=true; }
  var FBERR={EMAIL_NOT_FOUND:'err.badCreds',INVALID_PASSWORD:'err.badCreds',INVALID_LOGIN_CREDENTIALS:'err.badCreds',USER_DISABLED:'err.suspended',EMAIL_EXISTS:'err.exists',WEAK_PASSWORD:'err.pwShort',TOO_MANY_ATTEMPTS_TRY_LATER:'err.tooMany',OPERATION_NOT_ALLOWED:'err.noProvider',PASSWORD_LOGIN_DISABLED:'err.noProvider'};
  function busy(btn,on){
    if(!btn) return;
    btn.disabled=on;
    var l=btn.querySelector('.label'),s=btn.querySelector('.spinner');
    if(l && btn.__orig===undefined) btn.__orig=l.textContent;
    if(l) l.textContent=on?(L['btn.waiting']||'Please wait...'):(btn.__orig||'');
    if(s) s.hidden=!on;
  }
  function signIn(mode,email,password,btn,f){
    var fb=window.__SORA_FB||{};
    if(!fb.apiKey){ showError(L['err.session']||'Sign in is not configured.'); return; }
    var ep=mode==='signup'?'accounts:signUp':'accounts:signInWithPassword';
    busy(btn,true); hideError();
    fetch('https://identitytoolkit.googleapis.com/v1/'+ep+'?key='+encodeURIComponent(fb.apiKey),{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:email,password:password,returnSecureToken:true})
    }).then(function(r){
      return r.json().catch(function(){return {};}).then(function(j){ return {ok:r.ok,body:j}; });
    }).then(function(res){
      if(!res.ok){
        var code=(res.body&&res.body.error&&res.body.error.message)||'';
        if(code==='OPERATION_NOT_ALLOWED'||code==='PASSWORD_LOGIN_DISABLED'){
          // Firebase email/password is not switched on yet: fall back to the Worker's own accounts.
          busy(btn,false);
          f.setAttribute('data-fb-fallback','1');
          f.submit();
          return Promise.reject({handled:true});
        }
        var key=FBERR[code];
        throw new Error(L[key]||L['err.badCreds']||'Sign in failed.');
      }
      return fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:res.body.idToken,next:NEXT})});
    }).then(function(r){
      return r.json().catch(function(){return {};}).then(function(j){ return {ok:r.ok,body:j}; });
    }).then(function(res){
      if(!res.ok) throw new Error((res.body&&res.body.error)||L['err.session']||'Sign in failed.');
      location.href=(res.body&&res.body.redirect)||'/';
    }).catch(function(err){
      if(err&&err.handled) return;
      busy(btn,false);
      showError(err&&err.message?err.message:(L['err.badCreds']||'Sign in failed.'));
    });
  }
  function setGoogleVisible(mode){ var gb=document.getElementById('google-block'); if(gb) gb.hidden=(mode==='owner'); }
  var gbtn=document.getElementById('google-btn');
  if(gbtn) gbtn.addEventListener('click',function(){
    var fb=window.__SORA_FB||{};
    if(!fb.apiKey){ showError(L['err.session']||'Sign in is not configured.'); return; }
    var lab=gbtn.querySelector('.label'),orig=lab?lab.textContent:'';
    gbtn.disabled=true; hideError();
    Promise.all([
      import('https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js')
    ]).then(function(m){
      var app=m[0].initializeApp({apiKey:fb.apiKey,authDomain:fb.projectId+'.firebaseapp.com',projectId:fb.projectId});
      var auth=m[1].getAuth(app);
      return m[1].signInWithPopup(auth,new m[1].GoogleAuthProvider());
    }).then(function(cred){ return cred.user.getIdToken(); })
    .then(function(idToken){
      return fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:idToken,next:NEXT})});
    }).then(function(r){
      return r.json().catch(function(){return {};}).then(function(j){ return {ok:r.ok,body:j}; });
    }).then(function(res){
      if(!res.ok) throw new Error((res.body&&res.body.error)||L['err.session']||'Sign in failed.');
      location.href=(res.body&&res.body.redirect)||'/';
    }).catch(function(err){
      gbtn.disabled=false; if(lab) lab.textContent=orig;
      var c=err&&err.code||'';
      if(c==='auth/popup-closed-by-user'||c==='auth/cancelled-popup-request') return;
      showError(c==='auth/unauthorized-domain'?'This domain is not authorized for Google sign in in Firebase.':(c==='auth/operation-not-allowed'?'Google sign in is not enabled in Firebase.':(err&&err.message&&c.indexOf('auth/')!==0?err.message:'Google sign in failed. Try again.')));
    });
  });
  Object.keys(forms).forEach(function(k){
    var f=forms[k]; if(!f) return;
    f.addEventListener('submit',function(ev){
      var btn=f.querySelector('button[type=submit]');
      if(k==='owner'||f.getAttribute('data-fb-fallback')==='1'){ busy(btn,true); return; }
      ev.preventDefault();
      var email=(f.querySelector('input[name=email]')||{}).value||'';
      var password=(f.querySelector('input[name=password]')||{}).value||'';
      if(!email||!password){ showError(L['err.missing']||'Enter your email and password.'); return; }
      signIn(k,email,password,btn,f);
    });
  });
})();
</script>
</body></html>`;
  return html(body, status, extra);
}

// ---------- handlers ----------
export function misconfigured(): Response {
  return new Response('Access is locked: APP_PASSWORD is not configured for this deployment.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

export function handleAuthPage(req: Request): Response {
  const url = new URL(req.url);
  const mode: Mode = url.pathname === '/signup' ? 'signup' : 'signin';
  const asked = url.searchParams.get('lang');
  const lang: Lang = asked === 'ar' || asked === 'en' ? asked : langOf(req);
  const res = page({ mode, next: safeNext(url.searchParams.get('next')), lang });
  if (asked === 'ar' || asked === 'en') {
    const headers = new Headers(res.headers);
    headers.append('Set-Cookie', langCookie(lang));
    return new Response(res.body, { status: res.status, headers });
  }
  return res;
}

async function formOf(req: Request): Promise<FormData | null> {
  try {
    return await req.formData();
  } catch {
    return null;
  }
}

export async function handleSignIn(req: Request, secret: string, db: D1Db, ip: string): Promise<Response> {
  const url = new URL(req.url);
  const lang = langOf(req);
  const origin = req.headers.get('Origin');
  if (origin && origin !== url.origin) return new Response('Forbidden', { status: 403 });
  const form = await formOf(req);
  const next = safeNext(form?.get('next'));
  const email = normalizeEmail(form?.get('email'));
  const password = String(form?.get('password') ?? '');
  const fail = (msg: string, status = 401) => page({ mode: 'signin', next, error: msg, email, lang }, status);

  const wait = loginLockSeconds(ip);
  if (wait > 0) return page({ mode: 'signin', next, email, lang, error: t(lang, 'err.locked', { min: Math.ceil(wait / 60) }) }, 429, { 'Retry-After': String(wait) });
  if (!validEmail(email) || password.length < 1) return fail(t(lang, 'err.missing'), 400);

  await ensureSchema(db);
  const user = await findUserByEmail(db, email);
  const ok = user ? await verifyPassword(password, user.pw) : false;
  if (!ok) {
    const list = recent(loginFails, ip, FAIL_WINDOW_MS);
    list.push(Date.now());
    loginFails.set(ip, list);
    return fail(t(lang, 'err.badCreds'));
  }
  if (user!.suspended) return fail(t(lang, 'err.suspended'), 403);
  loginFails.delete(ip);
  return redirect(next, await sessionCookieFor(db, secret, user!.id, false));
}

export async function handleSignUp(req: Request, secret: string, db: D1Db, ip: string): Promise<Response> {
  const url = new URL(req.url);
  const lang = langOf(req);
  const origin = req.headers.get('Origin');
  if (origin && origin !== url.origin) return new Response('Forbidden', { status: 403 });
  const form = await formOf(req);
  const next = safeNext(form?.get('next'));
  const email = normalizeEmail(form?.get('email'));
  const name = String(form?.get('name') ?? '').trim().slice(0, MAX_NAME);
  const password = String(form?.get('password') ?? '');
  const fail = (msg: string, status = 400) => page({ mode: 'signup', next, error: msg, email, name, lang }, status);

  if (signupBlocked(ip)) return fail(t(lang, 'err.signupBlocked'), 429);
  if (!validEmail(email)) return fail(t(lang, 'err.invalidEmail'));
  if (password.length < MIN_PW) return fail(t(lang, 'err.pwShort'));
  if (password.length > MAX_PW) return fail(t(lang, 'err.pwLong'));

  await ensureSchema(db);
  if ((await signupsToday(db, ip)) >= SIGNUP_PER_DAY) return fail(t(lang, 'err.signupDaily'), 429);
  if (await findUserByEmail(db, email)) return fail(t(lang, 'err.exists'));

  const pw = await hashPassword(password);
  let user;
  try {
    user = await createUser(db, email, name, pw);
  } catch (err: any) {
    if (String(err?.message || '').toLowerCase().includes('unique')) return fail(t(lang, 'err.exists'));
    throw err;
  }
  await bumpSignups(db, ip);
  const list = recent(signupHits, ip, HOUR_MS);
  list.push(Date.now());
  signupHits.set(ip, list);
  return redirect(next, await sessionCookieFor(db, secret, user.id, false));
}

export async function handleOwner(req: Request, secret: string, ip: string, db: D1Db): Promise<Response> {
  const url = new URL(req.url);
  const lang = langOf(req);
  const origin = req.headers.get('Origin');
  if (origin && origin !== url.origin) return new Response('Forbidden', { status: 403 });
  const form = await formOf(req);
  const next = safeNext(form?.get('next'));
  const given = String(form?.get('password') ?? '');

  const wait = loginLockSeconds(`owner:${ip}`);
  if (wait > 0) return page({ mode: 'owner', next, lang, error: t(lang, 'err.locked', { min: Math.ceil(wait / 60) }) }, 429, { 'Retry-After': String(wait) });
  const a = await sign(secret, `pw:${given}`);
  const b = await sign(secret, `pw:${secret}`);
  if (!safeEqual(a, b)) {
    const key = `owner:${ip}`;
    const list = (ownerFails.get(key) || []).filter((t) => Date.now() - t < FAIL_WINDOW_MS);
    list.push(Date.now());
    ownerFails.set(key, list);
    await new Promise((r) => setTimeout(r, 400));
    return page({ mode: 'owner', next, lang, error: t(lang, 'err.ownerBad') }, 401);
  }
  ownerFails.delete(`owner:${ip}`);
  return redirect(next, await sessionCookieFor(db, secret, 'owner', true, true));
}

export async function handleLogout(req: Request, secret: string, db: D1Db): Promise<Response> {
  // Clear the browser copy and revoke this exact signature server-side, so a copied cookie is dead too.
  const session = await readSession(req, secret);
  if (session?.sig) {
    try {
      await revokeSessionSig(db, session.sig, session.exp);
    } catch {
      // A revocation write failure must not block the user from leaving.
    }
  }
  return new Response(null, {
    status: 303,
    headers: { Location: '/login', 'Set-Cookie': `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`, 'Cache-Control': 'no-store' },
  });
}

// Daily per-user quota. The owner session is never counted.
export async function checkQuota(db: D1Db, session: Session, kind: 'chat' | 'image', limit: number): Promise<{ ok: boolean; message?: string; used?: number }> {
  if (session.admin) return { ok: true };
  await ensureSchema(db);
  const res = await consumeQuota(db, session.uid, kind, limit);
  if (res.ok) return { ok: true, used: res.used };
  return { ok: false, used: res.used, message: `Daily ${kind} limit reached (${limit} per day). It resets at midnight UTC.` };
}
