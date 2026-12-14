// D1 storage for Sora accounts: users, daily usage counters and signup throttling.
// Minimal structural types so the Worker builds without @cloudflare/workers-types.

export interface D1Result<T = any> {
  results?: T[];
  success: boolean;
  meta?: { changes?: number; last_row_id?: number; [k: string]: any };
}
export interface D1Stmt {
  bind(...values: any[]): D1Stmt;
  first<T = any>(colName?: string): Promise<T | null>;
  all<T = any>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
export interface D1Db {
  prepare(query: string): D1Stmt;
  batch(stmts: D1Stmt[]): Promise<D1Result[]>;
  exec(query: string): Promise<any>;
}

export interface UserRow {
  id: string;
  email: string;
  name: string | null;
  pw: string;
  created_at: number;
  is_admin: number;
  suspended?: number;
}

let schemaReady: Promise<void> | null = null;

// Idempotent schema bootstrap, once per isolate.
export function ensureSchema(db: D1Db): Promise<void> {
  if (!schemaReady) {
    schemaReady = db
      .batch([
        db.prepare(
          `CREATE TABLE IF NOT EXISTS users (
             id TEXT PRIMARY KEY,
             email TEXT NOT NULL UNIQUE,
             name TEXT,
             pw TEXT NOT NULL,
             created_at INTEGER NOT NULL,
             is_admin INTEGER NOT NULL DEFAULT 0
           )`,
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS usage (
             user_id TEXT NOT NULL,
             day TEXT NOT NULL,
             chat INTEGER NOT NULL DEFAULT 0,
             image INTEGER NOT NULL DEFAULT 0,
             PRIMARY KEY (user_id, day)
           )`,
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS signup_ips (
             ip TEXT NOT NULL,
             day TEXT NOT NULL,
             count INTEGER NOT NULL DEFAULT 0,
             PRIMARY KEY (ip, day)
           )`,
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS rate_hits (
             user_id TEXT NOT NULL,
             bucket TEXT NOT NULL,
             slot INTEGER NOT NULL,
             hits INTEGER NOT NULL DEFAULT 0,
             PRIMARY KEY (user_id, bucket, slot)
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_usage_day ON usage(day)`),
        // One row per UTC day for the whole account: the free Workers AI allowance is shared by
        // every person using the app, so the spend has to be counted once, not per user.
        db.prepare(
          `CREATE TABLE IF NOT EXISTS ai_budget (
             day TEXT PRIMARY KEY,
             neurons INTEGER NOT NULL DEFAULT 0,
             images INTEGER NOT NULL DEFAULT 0
           )`,
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS accounts (
             uid TEXT PRIMARY KEY,
             email TEXT NOT NULL,
             name TEXT,
             created_at INTEGER NOT NULL,
             last_seen INTEGER NOT NULL,
             is_admin INTEGER NOT NULL DEFAULT 0,
             suspended INTEGER NOT NULL DEFAULT 0,
             session_epoch INTEGER NOT NULL DEFAULT 0
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_accounts_email ON accounts(email)`),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS revoked_sessions (
             sig TEXT PRIMARY KEY,
             exp INTEGER NOT NULL
           )`,
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS chats (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             title TEXT,
             created_at INTEGER NOT NULL,
             updated_at INTEGER NOT NULL
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_chats_user ON chats(user_id, updated_at DESC)`),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS chat_messages (
             id TEXT PRIMARY KEY,
             chat_id TEXT NOT NULL,
             user_id TEXT NOT NULL,
             role TEXT NOT NULL,
             content TEXT NOT NULL,
             created_at INTEGER NOT NULL
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_chat_messages ON chat_messages(chat_id, created_at)`),
        // A conversation the account deleted stays deleted. Without this, a device that still holds a
        // local copy puts the row straight back the next time it syncs, which looks like the delete
        // never happened.
        db.prepare(
          `CREATE TABLE IF NOT EXISTS deleted_chats (
             user_id TEXT NOT NULL,
             chat_id TEXT NOT NULL,
             deleted_at INTEGER NOT NULL,
             PRIMARY KEY (user_id, chat_id)
           )`,
        ),
      ])
      .then(() => db.exec('ALTER TABLE users ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0').catch(() => undefined))
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function findUserByEmail(db: D1Db, email: string): Promise<UserRow | null> {
  return await db.prepare('SELECT id, email, name, pw, created_at, is_admin FROM users WHERE email = ?1').bind(email).first<UserRow>();
}

export async function createUser(db: D1Db, email: string, name: string, pw: string): Promise<UserRow> {
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  const now = Math.floor(Date.now() / 1000);
  await db.prepare('INSERT INTO users (id, email, name, pw, created_at, is_admin) VALUES (?1, ?2, ?3, ?4, ?5, 0)').bind(id, email, name, pw, now).run();
  return { id, email, name, pw, created_at: now, is_admin: 0 };
}

export async function signupsToday(db: D1Db, ip: string): Promise<number> {
  const row = await db.prepare('SELECT count FROM signup_ips WHERE ip = ?1 AND day = ?2').bind(ip, today()).first<{ count: number }>();
  return row?.count ?? 0;
}

export async function bumpSignups(db: D1Db, ip: string): Promise<void> {
  await db
    .prepare('INSERT INTO signup_ips (ip, day, count) VALUES (?1, ?2, 1) ON CONFLICT(ip, day) DO UPDATE SET count = count + 1')
    .bind(ip, today())
    .run();
}

export async function userCount(db: D1Db): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  return row?.n ?? 0;
}

// Atomic daily quota bump: the UPDATE only matches while under the limit.
export async function consumeQuota(db: D1Db, userId: string, kind: 'chat' | 'image', limit: number): Promise<{ ok: boolean; used: number }> {
  const day = today();
  const col = kind === 'image' ? 'image' : 'chat';
  await db.prepare('INSERT INTO usage (user_id, day, chat, image) VALUES (?1, ?2, 0, 0) ON CONFLICT(user_id, day) DO NOTHING').bind(userId, day).run();
  const res = await db
    .prepare(`UPDATE usage SET ${col} = ${col} + 1 WHERE user_id = ?1 AND day = ?2 AND ${col} < ?3`)
    .bind(userId, day, limit)
    .run();
  const changed = res.meta?.changes ?? 0;
  const row = await db.prepare(`SELECT ${col} AS used FROM usage WHERE user_id = ?1 AND day = ?2`).bind(userId, day).first<{ used: number }>();
  return { ok: changed > 0, used: row?.used ?? limit };
}

export async function usageToday(db: D1Db, userId: string): Promise<{ chat: number; image: number }> {
  const row = await db.prepare('SELECT chat, image FROM usage WHERE user_id = ?1 AND day = ?2').bind(userId, today()).first<{ chat: number; image: number }>();
  return { chat: row?.chat ?? 0, image: row?.image ?? 0 };
}


// ---------- owner admin ----------
export interface AdminUserRow {
  id: string;
  email: string;
  name: string | null;
  created_at: number;
  is_admin: number;
  suspended: number;
  chat: number;
  image: number;
}

export async function findUserById(db: D1Db, id: string): Promise<UserRow | null> {
  return await db.prepare('SELECT id, email, name, pw, created_at, is_admin, suspended FROM users WHERE id = ?1').bind(id).first<UserRow>();
}

export async function listUsersForAdmin(db: D1Db): Promise<AdminUserRow[]> {
  const day = today();
  const res = await db
    .prepare(
      `SELECT u.id, u.email, u.name, u.created_at, u.is_admin, COALESCE(u.suspended, 0) AS suspended,
              COALESCE(g.chat, 0) AS chat, COALESCE(g.image, 0) AS image
         FROM users u
         LEFT JOIN usage g ON g.user_id = u.id AND g.day = ?1
        ORDER BY u.created_at DESC
        LIMIT 500`,
    )
    .bind(day)
    .all<AdminUserRow>();
  return res.results || [];
}

export async function setSuspended(db: D1Db, id: string, suspended: boolean): Promise<boolean> {
  const res = await db.prepare('UPDATE users SET suspended = ?1 WHERE id = ?2').bind(suspended ? 1 : 0, id).run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function markAdmin(db: D1Db, email: string): Promise<boolean> {
  const res = await db.prepare('UPDATE users SET is_admin = 1 WHERE email = ?1').bind(email).run();
  return (res.meta?.changes ?? 0) > 0;
}

// ---------- accounts (Firebase uid is the primary key) ----------
export interface AccountRow {
  uid: string;
  email: string;
  name: string | null;
  created_at: number;
  last_seen: number;
  is_admin: number;
  suspended: number;
}

export interface AdminAccountRow extends AccountRow {
  chat: number;
  image: number;
}

export async function upsertAccount(
  db: D1Db,
  user: { uid: string; email: string | null; name?: string | null },
): Promise<AccountRow> {
  const now = Math.floor(Date.now() / 1000);
  const email = (user.email || '').toLowerCase();
  await db
    .prepare(
      `INSERT INTO accounts (uid, email, name, created_at, last_seen, is_admin, suspended)
       VALUES (?1, ?2, ?3, ?4, ?4, 0, 0)
       ON CONFLICT(uid) DO UPDATE SET email = excluded.email,
                                      name = COALESCE(excluded.name, accounts.name),
                                      last_seen = excluded.last_seen`,
    )
    .bind(user.uid, email, user.name || null, now)
    .run();
  const row = await getAccount(db, user.uid);
  return row as AccountRow;
}

/** The panel promotes accounts by typing the address, so this is the lookup behind that box. */
export async function findAccountByEmail(db: D1Db, email: string): Promise<AccountRow | null> {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return null;
  try {
    const row = await db
      .prepare('SELECT uid, email, name, created_at, last_seen, is_admin, suspended FROM accounts WHERE lower(email) = ?1')
      .bind(clean)
      .first<AccountRow>();
    return row ?? null;
  } catch {
    return null;
  }
}

export async function getAccount(db: D1Db, uid: string): Promise<AccountRow | null> {
  return await db
    .prepare('SELECT uid, email, name, created_at, last_seen, is_admin, suspended FROM accounts WHERE uid = ?1')
    .bind(uid)
    .first<AccountRow>();
}

export async function listAccountsForAdmin(db: D1Db): Promise<AdminAccountRow[]> {
  const day = today();
  const res = await db
    .prepare(
      `SELECT a.uid, a.email, a.name, a.created_at, a.last_seen, a.is_admin, a.suspended,
              COALESCE(g.chat, 0) AS chat, COALESCE(g.image, 0) AS image
         FROM accounts a
         LEFT JOIN usage g ON g.user_id = a.uid AND g.day = ?1
        ORDER BY a.created_at DESC
        LIMIT 500`,
    )
    .bind(day)
    .all<AdminAccountRow>();
  return res.results || [];
}

export async function setAccountSuspended(db: D1Db, uid: string, suspended: boolean): Promise<boolean> {
  const res = await db.prepare('UPDATE accounts SET suspended = ?1 WHERE uid = ?2').bind(suspended ? 1 : 0, uid).run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function setAccountAdmin(db: D1Db, uid: string, admin: boolean): Promise<boolean> {
  const res = await db.prepare('UPDATE accounts SET is_admin = ?1 WHERE uid = ?2').bind(admin ? 1 : 0, uid).run();
  return (res.meta?.changes ?? 0) > 0;
}

// ---------- chat history keyed by account ----------
export interface ChatRow {
  id: string;
  title: string | null;
  created_at: number;
  updated_at: number;
  messages?: number;
}

export async function listChats(db: D1Db, userId: string, limit = 200): Promise<ChatRow[]> {
  const res = await db
    .prepare(
      `SELECT c.id, c.title, c.created_at, c.updated_at,
              (SELECT COUNT(*) FROM chat_messages m WHERE m.chat_id = c.id) AS messages
         FROM chats c
        WHERE c.user_id = ?1
          AND NOT EXISTS (SELECT 1 FROM deleted_chats d WHERE d.user_id = c.user_id AND d.chat_id = c.id)
        ORDER BY c.updated_at DESC
        LIMIT ?2`,
    )
    .bind(userId, limit)
    .all<ChatRow>();
  return res.results || [];
}

export async function saveChat(
  db: D1Db,
  userId: string,
  chat: { id: string; title?: string | null; createdAt?: number; updatedAt?: number },
  messages: Array<{ id?: string; role: string; content: string; createdAt?: number }>,
): Promise<boolean> {
  // Deleted means deleted: a save for a tombstoned conversation is refused instead of re-creating it.
  if (await isChatDeleted(db, userId, chat.id)) return false;
  const now = Math.floor(Date.now() / 1000);
  const created = chat.createdAt && chat.createdAt > 0 ? Math.floor(chat.createdAt / 1000) : now;
  const updated = chat.updatedAt && chat.updatedAt > 0 ? Math.floor(chat.updatedAt / 1000) : now;
  const title = (chat.title || 'New chat').slice(0, 200);

  await db
    .prepare(
      `INSERT INTO chats (id, user_id, title, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at
       WHERE chats.user_id = excluded.user_id`,
    )
    .bind(chat.id, userId, title, created, updated)
    .run();

  const stmts = messages.slice(-100).map((m, i) => {
    const mid = `${chat.id}:${m.id || i}`.slice(0, 120);
    const ts = m.createdAt && m.createdAt > 0 ? Math.floor(m.createdAt / 1000) : now;
    return db
      .prepare(
        `INSERT INTO chat_messages (id, chat_id, user_id, role, content, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(id) DO UPDATE SET content = excluded.content, role = excluded.role`,
      )
      .bind(mid, chat.id, userId, String(m.role || 'user').slice(0, 20), String(m.content || '').slice(0, 20000), ts);
  });
  if (stmts.length) await db.batch(stmts);
  return true;
}

export async function getChat(
  db: D1Db,
  userId: string,
  chatId: string,
): Promise<{ chat: ChatRow | null; messages: Array<{ role: string; content: string; created_at: number }> }> {
  if (await isChatDeleted(db, userId, chatId)) return { chat: null, messages: [] };
  const chat = await db
    .prepare('SELECT id, title, created_at, updated_at FROM chats WHERE id = ?1 AND user_id = ?2')
    .bind(chatId, userId)
    .first<ChatRow>();
  if (!chat) return { chat: null, messages: [] };
  const res = await db
    .prepare('SELECT role, content, created_at FROM chat_messages WHERE chat_id = ?1 AND user_id = ?2 ORDER BY created_at ASC LIMIT 500')
    .bind(chatId, userId)
    .all<{ role: string; content: string; created_at: number }>();
  return { chat, messages: res.results || [] };
}

export async function deleteChat(db: D1Db, userId: string, chatId: string): Promise<number> {
  // Both statements are scoped to the account, so another account's conversation cannot be touched.
  // The number of removed conversation rows is what tells the caller whether anything happened.
  const results = await db.batch([
    db.prepare('DELETE FROM chat_messages WHERE chat_id = ?1 AND user_id = ?2').bind(chatId, userId),
    db.prepare('DELETE FROM chats WHERE id = ?1 AND user_id = ?2').bind(chatId, userId),
    db
      .prepare('INSERT OR REPLACE INTO deleted_chats (user_id, chat_id, deleted_at) VALUES (?1, ?2, ?3)')
      .bind(userId, chatId, Math.floor(Date.now() / 1000)),
  ]);
  const chatRows = results && results.length > 1 ? results[1] : null;
  return Number(chatRows?.meta?.changes ?? 0);
}

/** Records that this account deleted this conversation, so nothing can put it back. */
export async function tombstoneChat(db: D1Db, userId: string, chatId: string): Promise<void> {
  await db
    .prepare('INSERT OR REPLACE INTO deleted_chats (user_id, chat_id, deleted_at) VALUES (?1, ?2, ?3)')
    .bind(userId, chatId, Math.floor(Date.now() / 1000))
    .run();
}

/** True when the account deleted this conversation; a save for it is refused. */
export async function isChatDeleted(db: D1Db, userId: string, chatId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT chat_id FROM deleted_chats WHERE user_id = ?1 AND chat_id = ?2')
    .bind(userId, chatId)
    .first<{ chat_id: string }>();
  return !!row;
}

/**
 * Per-account counter kept in D1, so a limit holds across isolates and locations instead of resetting
 * with the process that happened to see the request. Returns true when the account has spent it.
 */
/** How many times this bucket has been used in the current window, without consuming one. */
export async function limitUsed(
  db: D1Db,
  userId: string,
  bucket: string,
  windowMs = 60_000,
): Promise<number> {
  const slot = Math.floor(Date.now() / windowMs);
  const row = await db
    .prepare('SELECT hits FROM rate_hits WHERE user_id = ?1 AND bucket = ?2 AND slot = ?3')
    .bind(userId, bucket, slot)
    .first<{ hits: number }>();
  return row?.hits ?? 0;
}

export async function hitLimit(
  db: D1Db,
  userId: string,
  bucket: string,
  max: number,
  windowMs = 60_000,
): Promise<boolean> {
  const slot = Math.floor(Date.now() / windowMs);
  const row = await db
    .prepare(
      `INSERT INTO rate_hits (user_id, bucket, slot, hits) VALUES (?1, ?2, ?3, 1)
       ON CONFLICT(user_id, bucket, slot) DO UPDATE SET hits = hits + 1
       RETURNING hits`,
    )
    .bind(userId, bucket, slot)
    .first<{ hits: number }>();
  const hits = row?.hits ?? 1;
  if (hits === 1) {
    await db
      .prepare('DELETE FROM rate_hits WHERE bucket = ?1 AND slot < ?2')
      .bind(bucket, slot - 2)
      .run()
      .catch(() => {});
  }
  return hits > max;
}


// ---------- sessions: epoch and revocation ----------
// A session cookie carries the account's epoch. Bumping the epoch (password change, password reset)
// invalidates every cookie issued before it. Logout records the exact signature in revoked_sessions,
// so a copied cookie cannot be replayed after the browser has forgotten it.

let epochColumnReady = false;

/** Adds the session_epoch column to databases created before it existed. Runs once per isolate. */
export async function ensureSessionEpoch(db: D1Db): Promise<void> {
  if (epochColumnReady) return;
  try {
    await db.exec('ALTER TABLE accounts ADD COLUMN session_epoch INTEGER NOT NULL DEFAULT 0');
  } catch {
    // The column is already there, which is the normal case after the first run.
  }
  epochColumnReady = true;
}

export async function getSessionEpoch(db: D1Db, uid: string): Promise<number> {
  try {
    const row = (await db.prepare('SELECT session_epoch FROM accounts WHERE uid = ?1').bind(uid).first()) as { session_epoch?: number } | null;
    return Number(row?.session_epoch || 0);
  } catch {
    return 0;
  }
}

export async function bumpSessionEpoch(db: D1Db, uid: string): Promise<void> {
  await db.prepare('UPDATE accounts SET session_epoch = session_epoch + 1 WHERE uid = ?1').bind(uid).run();
}

/** Bumps every account row with this email. Returns how many rows changed. */
export async function bumpSessionEpochByEmail(db: D1Db, email: string): Promise<number> {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return 0;
  const res = (await db
    .prepare('UPDATE accounts SET session_epoch = session_epoch + 1 WHERE lower(email) = ?1')
    .bind(clean)
    .run()) as { meta?: { changes?: number } } | undefined;
  return Number(res?.meta?.changes || 0);
}

export async function revokeSessionSig(db: D1Db, sig: string, exp: number): Promise<void> {
  if (!sig) return;
  await db.prepare('INSERT INTO revoked_sessions (sig, exp) VALUES (?1, ?2) ON CONFLICT(sig) DO NOTHING').bind(sig, exp).run();
  // Opportunistic cleanup so the table does not grow forever.
  try {
    await db.prepare('DELETE FROM revoked_sessions WHERE exp < ?1').bind(Math.floor(Date.now() / 1000) - 60).run();
  } catch {
    // Cleanup is best effort.
  }
}

export async function isSessionRevoked(db: D1Db, sig: string): Promise<boolean> {
  if (!sig) return false;
  try {
    const row = (await db.prepare('SELECT exp FROM revoked_sessions WHERE sig = ?1').bind(sig).first()) as { exp?: number } | null;
    if (!row) return false;
    return Number(row.exp || 0) > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}
