// What each engine did the last time it was asked, so a mode can choose an engine that is
// actually answering instead of the one that looks best on paper.
import type { D1Db } from './db.ts';

/** How long a good answer keeps an engine trusted. */
export const TRUST_WINDOW_MS = 30 * 60 * 1000;

export interface HealthRow {
  last_ok_at: number | null;
  last_fail_at: number | null;
}

/**
 * Trusted means: it answered, the last thing it did was answer, and that was recent. A provider
 * that has never answered is not trusted, because choosing it costs the user the wait.
 */
export function isTrusted(row: HealthRow | null | undefined, now: number, windowMs = TRUST_WINDOW_MS): boolean {
  if (!row || !row.last_ok_at) return false;
  if (row.last_fail_at && row.last_fail_at >= row.last_ok_at) return false;
  const age = now - row.last_ok_at;
  return age >= 0 && age <= windowMs;
}

let schemaReady: Promise<void> | null = null;
function ensureHealthSchema(db: D1Db): Promise<void> {
  if (!schemaReady) {
    schemaReady = db
      .batch([
        db.prepare(
          `CREATE TABLE IF NOT EXISTS provider_health (
             user_id TEXT NOT NULL,
             provider TEXT NOT NULL,
             last_ok_at INTEGER,
             last_fail_at INTEGER,
             PRIMARY KEY (user_id, provider)
           )`,
        ),
      ])
      .then(() => undefined);
  }
  return schemaReady;
}

export async function readHealth(db: D1Db, uid: string, provider: string): Promise<HealthRow | null> {
  try {
    await ensureHealthSchema(db);
    const row = await db
      .prepare('SELECT last_ok_at, last_fail_at FROM provider_health WHERE user_id = ?1 AND provider = ?2')
      .bind(uid, provider)
      .first<HealthRow>();
    return row || null;
  } catch {
    return null;
  }
}

export async function recordResult(db: D1Db, uid: string, provider: string, ok: boolean, now = Date.now()): Promise<void> {
  try {
    await ensureHealthSchema(db);
    await db
      .prepare(
        `INSERT INTO provider_health (user_id, provider, last_ok_at, last_fail_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(user_id, provider) DO UPDATE SET
           last_ok_at = COALESCE(excluded.last_ok_at, provider_health.last_ok_at),
           last_fail_at = COALESCE(excluded.last_fail_at, provider_health.last_fail_at)`,
      )
      .bind(uid, provider, ok ? now : null, ok ? null : now)
      .run();
  } catch {
    /* health is an optimisation: a failed write must never break the reply */
  }
}
