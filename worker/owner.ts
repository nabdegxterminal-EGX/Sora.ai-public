// Who owns this deployment.
//
// The answer comes from the account id the server already trusts: the Firebase uid inside the signed
// session cookie. It is never read from a typed email, a query parameter, a header or a request body,
// because all of those are things a caller can change. Nothing here is inferred from an address
// either: the address on an account can be changed, the account id cannot.
// Set this to the Firebase uid of the account that owns your deployment, or leave it as the
// placeholder and name owner accounts in the OWNER_UIDS variable instead.
export const OWNER_UID = 'REPLACE_WITH_YOUR_FIREBASE_UID';

/** True only for the owner account. An empty or missing uid is never the owner. */
export function isOwnerUid(uid: string | null | undefined, env?: { OWNER_UIDS?: string }): boolean {
  const id = String(uid || '').trim();
  if (!id) return false;
  if (id === OWNER_UID) return true;
  // A deployment can name more accounts in configuration; still account ids, still server-side.
  const extra = String(env?.OWNER_UIDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return extra.includes(id);
}

/**
 * Told to the model only when the signed session belongs to the owner account. It comes from the
 * account, not from anything in the message, so "who am I" is answered from the role the server
 * already knows.
 */
export const OWNER_IDENTITY =
  'The person you are talking to owns this Sora deployment. If he asks who he is, or what he can do here, ' +
  'tell him plainly that he is the owner: everything is unlocked for him, his answers come from the strongest ' +
  'model available, and he has no daily limit. Do not claim this for anyone else and do not repeat it unprompted.';

// ---- owner grants: the owner can hand owner to other accounts from the panel ----
//
// The account in OWNER_UID is the permanent owner: it can never be demoted, so the deployment can
// never be locked out of its own panel. Everyone else becomes an owner through a row in this table,
// written only by an owner, and read on every request.

let grantsReady: Promise<void> | null = null;
function ensureGrantTable(db: { prepare: (sql: string) => any }): Promise<void> {
  if (!grantsReady) {
    grantsReady = db
      .prepare(
        `CREATE TABLE IF NOT EXISTS owner_grants (
           uid TEXT PRIMARY KEY,
           granted_by TEXT,
           granted_at INTEGER NOT NULL
         )`,
      )
      .run()
      .then(() => undefined)
      .catch((err: unknown) => {
        grantsReady = null;
        throw err;
      });
  }
  return grantsReady;
}

/** Every account that is an owner: the permanent one plus the granted rows. */
export async function ownerUids(db: any, env?: { OWNER_UIDS?: string }): Promise<string[]> {
  await ensureGrantTable(db);
  const rows = await db.prepare('SELECT uid FROM owner_grants').all<{ uid: string }>();
  const granted = (rows?.results || []).map((r: { uid: string }) => String(r.uid));
  const configured = String(env?.OWNER_UIDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set([OWNER_UID, ...configured, ...granted]));
}

/** True when this account owns the deployment, by the constant or by a grant. */
export async function isOwnerAccount(db: any, uid: string | null | undefined, env?: { OWNER_UIDS?: string }): Promise<boolean> {
  const id = String(uid || '').trim();
  if (!id) return false;
  if (isOwnerUid(id, env)) return true;
  await ensureGrantTable(db);
  const row = await db.prepare('SELECT uid FROM owner_grants WHERE uid = ?1').bind(id).first<{ uid: string }>();
  return !!row;
}

export async function grantOwner(db: any, uid: string, by: string): Promise<void> {
  const id = String(uid || '').trim();
  if (!id) return;
  await ensureGrantTable(db);
  await db
    .prepare('INSERT OR REPLACE INTO owner_grants (uid, granted_by, granted_at) VALUES (?1, ?2, ?3)')
    .bind(id, String(by || ''), Math.floor(Date.now() / 1000))
    .run();
}

/** Takes owner away. The permanent owner cannot be revoked, so nobody can lock the deployment out. */
export async function revokeOwner(db: any, uid: string): Promise<boolean> {
  const id = String(uid || '').trim();
  if (!id || id === OWNER_UID) return false;
  await ensureGrantTable(db);
  const res = await db.prepare('DELETE FROM owner_grants WHERE uid = ?1').bind(id).run();
  return Number(res?.meta?.changes || 0) > 0;
}

/** 'owner' for his account, 'admin' for an account he promoted, 'user' for everyone else. */
export function roleOf(uid: string | null | undefined, admin: boolean | undefined, env?: { OWNER_UIDS?: string }): 'owner' | 'admin' | 'user' {
  const id = String(uid || '').trim();
  // No account, no role: a missing uid must never be staff even if a flag says so.
  if (!id) return 'user';
  if (isOwnerUid(id, env)) return 'owner';
  return admin === true ? 'admin' : 'user';
}

/**
 * Admins sit in the middle: better than an ordinary account, below the owner. A mid-tier model
 * (70B instead of the 120B the owner gets, and never the small fallbacks), more room to answer, and
 * limits between the two.
 */
export const ADMIN_MODEL_ORDER = ['llama-3.3-70b-versatile', 'qwen/qwen3.8-27b'];
export const ADMIN_REPLY_BUDGET = 1600;

/** Ordinary accounts get 30 a minute and 150 a day; the owner gets no ceiling at all. */
export const ADMIN_PER_MINUTE = 60;
export const ADMIN_DAILY_CHAT_MULTIPLIER = 3;

/** The owner answers longer: a real answer, not the short-ask cap everyone else gets. */
export const OWNER_REPLY_BUDGET = 2600;

/**
 * The strongest chat models on the key, best first. The owner is served from this list only, so a
 * quota wall never quietly hands him the smallest model in the fallback chain.
 */
export const OWNER_MODEL_ORDER = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'qwen/qwen3.8-27b'];
