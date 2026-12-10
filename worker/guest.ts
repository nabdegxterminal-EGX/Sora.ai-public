// Guest access: let a first-time visitor try Sora for a few minutes before signing in.
// The trial is capped by time (5 minutes) and by messages, and new guest sessions
// are limited per IP so a reload cannot burn the free AI allowance.
import type { D1Db } from './db.ts';

const COOKIE = 'sora_guest';
const GUEST_SECONDS = 300; // the trial window: five minutes of guest use
const GUEST_COOKIE_SECONDS = 30 * 86400; // the device keeps its guest identity for a month
const GUEST_MESSAGES = 6;
const GUEST_SESSIONS_PER_IP_HOUR = 3;

export interface GuestRef {
  id: string;
  exp: number;
}

function b64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return btoa(out);
}

function enc(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function sign(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc(secret) as unknown as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, enc(payload) as unknown as BufferSource));
}

let ready: Promise<void> | null = null;
function ensureGuestSchema(db: D1Db): Promise<void> {
  if (!ready) {
    ready = db
      .prepare(
        `CREATE TABLE IF NOT EXISTS guest_sessions (
           id TEXT PRIMARY KEY,
           ip TEXT NOT NULL,
           messages INTEGER NOT NULL DEFAULT 0,
           created_at INTEGER NOT NULL
         )`,
      )
      .run()
      .then(() => undefined)
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
}

export async function readGuest(req: Request, secret: string): Promise<GuestRef | null> {
  const raw = req.headers.get('Cookie') || '';
  const part = raw
    .split(';')
    .map((piece) => piece.trim())
    .find((piece) => piece.startsWith(COOKIE + '='));
  if (!part) return null;
  const value = part.slice(COOKIE.length + 1);
  const pieces = value.split('.');
  if (pieces.length !== 3) return null;
  const [id, expRaw, sig] = pieces;
  if (!id || !/^\d+$/.test(expRaw)) return null;
  const exp = Number(expRaw);
  if (exp < Math.floor(Date.now() / 1000)) return null;
  const expected = await sign(secret, 'g:' + id + '.' + expRaw);
  if (sig !== expected) return null;
  return { id, exp };
}

function cookieHeader(id: string, exp: number, sig: string): string {
  return `${COOKIE}=${id}.${exp}.${sig}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${GUEST_COOKIE_SECONDS}`;
}

export async function createGuest(db: D1Db, ip: string, secret: string): Promise<{ guest: GuestRef; cookie: string } | null> {
  await ensureGuestSchema(db);
  const hourAgo = Math.floor(Date.now() / 1000) - 3600;
  const recent = await db
    .prepare('SELECT COUNT(*) AS n FROM guest_sessions WHERE ip = ?1 AND created_at > ?2')
    .bind(ip, hourAgo)
    .first<{ n: number }>();
  if ((recent?.n || 0) >= GUEST_SESSIONS_PER_IP_HOUR) return null;

  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const id = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const exp = Math.floor(Date.now() / 1000) + GUEST_COOKIE_SECONDS;
  await db
    .prepare('INSERT INTO guest_sessions (id, ip, messages, created_at) VALUES (?1, ?2, 0, ?3)')
    .bind(id, ip, Math.floor(Date.now() / 1000))
    .run();
  const sig = await sign(secret, 'g:' + id + '.' + exp);
  return { guest: { id, exp }, cookie: cookieHeader(id, exp, sig) };
}

export async function guestRemaining(db: D1Db, id: string): Promise<number> {
  await ensureGuestSchema(db);
  const row = await db
    .prepare('SELECT messages, created_at FROM guest_sessions WHERE id = ?1')
    .bind(id)
    .first<{ messages: number; created_at: number }>();
  if (!row) return 0;
  // The trial is the five minutes from when this device first started one; a returning visitor keeps
  // the same row, so they are told the trial is over instead of burning a fresh session each visit.
  if (Math.floor(Date.now() / 1000) > row.created_at + GUEST_SECONDS) return 0;
  return Math.max(0, GUEST_MESSAGES - row.messages);
}

/** When this device's trial ends, so the UI can count down the real window rather than the cookie. */
export async function guestTrialEnd(db: D1Db, id: string): Promise<number> {
  await ensureGuestSchema(db);
  const row = await db.prepare('SELECT created_at FROM guest_sessions WHERE id = ?1').bind(id).first<{ created_at: number }>();
  return row ? row.created_at + GUEST_SECONDS : Math.floor(Date.now() / 1000);
}

export async function consumeGuestMessage(db: D1Db, id: string): Promise<{ ok: boolean; remaining: number }> {
  await ensureGuestSchema(db);
  const row = await db.prepare('SELECT messages FROM guest_sessions WHERE id = ?1').bind(id).first<{ messages: number }>();
  if (!row) return { ok: false, remaining: 0 };
  if (row.messages >= GUEST_MESSAGES) return { ok: false, remaining: 0 };
  await db.prepare('UPDATE guest_sessions SET messages = messages + 1 WHERE id = ?1').bind(id).run();
  return { ok: true, remaining: Math.max(0, GUEST_MESSAGES - row.messages - 1) };
}

export const GUEST_LIMITS = { seconds: GUEST_SECONDS, messages: GUEST_MESSAGES };
