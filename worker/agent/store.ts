// D1 persistence for agent mode: devices (paired browsers), tasks, and the action queue.
// Uses the Worker's existing DB binding, so there is no new Cloudflare resource to create.

let schemaReady: Promise<void> | null = null;

export function ensureAgentSchema(db: any): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const stmts = [
        `CREATE TABLE IF NOT EXISTS agent_devices (
           id TEXT PRIMARY KEY,
           uid TEXT NOT NULL,
           token_hash TEXT NOT NULL,
           label TEXT,
           backend TEXT NOT NULL DEFAULT 'extension',
           created_at INTEGER NOT NULL,
           last_seen INTEGER
         )`,
        `CREATE TABLE IF NOT EXISTS agent_pair_codes (
           code TEXT PRIMARY KEY,
           uid TEXT NOT NULL,
           created_at INTEGER NOT NULL,
           used INTEGER NOT NULL DEFAULT 0
         )`,
        `CREATE TABLE IF NOT EXISTS agent_tasks (
           id TEXT PRIMARY KEY,
           uid TEXT NOT NULL,
           goal TEXT NOT NULL,
           backend TEXT NOT NULL,
           status TEXT NOT NULL,
           step INTEGER NOT NULL DEFAULT 0,
           max_steps INTEGER NOT NULL DEFAULT 12,
           transcript TEXT NOT NULL DEFAULT '[]',
           result TEXT NOT NULL DEFAULT '',
           artifact TEXT NOT NULL DEFAULT '',
           error TEXT NOT NULL DEFAULT '',
           created_at INTEGER NOT NULL,
           updated_at INTEGER NOT NULL
         )`,
        `CREATE TABLE IF NOT EXISTS agent_actions (
           id TEXT PRIMARY KEY,
           task_id TEXT NOT NULL,
           seq INTEGER NOT NULL,
           action TEXT NOT NULL,
           status TEXT NOT NULL,
           claimed_at INTEGER NOT NULL DEFAULT 0,
           created_at INTEGER NOT NULL
         )`,
        `CREATE INDEX IF NOT EXISTS agent_tasks_uid ON agent_tasks (uid, created_at)`,
        `CREATE INDEX IF NOT EXISTS agent_actions_task ON agent_actions (task_id, seq)`,
      ];
      for (const sql of stmts) await db.prepare(sql).run();
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomToken(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function pairCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => alphabet[b % alphabet.length]).join('');
}

// ---------- devices ----------

export async function createDevice(db: any, uid: string, label: string, backend = 'extension') {
  const id = `dev_${randomToken(8)}`;
  const token = randomToken(32);
  const hash = await sha256Hex(token);
  const now = Date.now();
  await db
    .prepare('INSERT INTO agent_devices (id, uid, token_hash, label, backend, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, uid, hash, String(label || '').slice(0, 80), backend, now, now)
    .run();
  return { id, token };
}

export async function deviceByToken(db: any, token: string) {
  if (!token || token.length < 20) return null;
  const hash = await sha256Hex(token);
  const row = await db.prepare('SELECT * FROM agent_devices WHERE token_hash = ?').bind(hash).first();
  return row || null;
}

export async function touchDevice(db: any, id: string) {
  await db.prepare('UPDATE agent_devices SET last_seen = ? WHERE id = ?').bind(Date.now(), id).run().catch(() => null);
}

export async function listDevices(db: any, uid: string) {
  const res = await db
    .prepare('SELECT id, label, backend, created_at, last_seen FROM agent_devices WHERE uid = ? ORDER BY created_at DESC')
    .bind(uid)
    .all();
  return res?.results || [];
}

export async function deleteDevice(db: any, uid: string, id: string) {
  await db.prepare('DELETE FROM agent_devices WHERE id = ? AND uid = ?').bind(id, uid).run();
}

// ---------- pairing ----------

export async function createPairCode(db: any, uid: string) {
  const code = pairCode();
  const now = Date.now();
  await db.prepare('DELETE FROM agent_pair_codes WHERE created_at < ?').bind(now - 60 * 60 * 1000).run().catch(() => null);
  await db.prepare('INSERT INTO agent_pair_codes (code, uid, created_at, used) VALUES (?, ?, ?, 0)').bind(code, uid, now).run();
  return { code, expiresAt: now + 15 * 60 * 1000 };
}

export async function consumePairCode(db: any, code: string) {
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (clean.length < 4) return null;
  const row = await db.prepare('SELECT * FROM agent_pair_codes WHERE code = ?').bind(clean).first();
  if (!row || row.used) return null;
  if (Date.now() - Number(row.created_at) > 15 * 60 * 1000) return null;
  await db.prepare('UPDATE agent_pair_codes SET used = 1 WHERE code = ?').bind(clean).run();
  return row;
}

// ---------- tasks ----------

export async function createTask(db: any, input: { uid: string; goal: string; backend: string; maxSteps: number }) {
  const id = `task_${randomToken(8)}`;
  const now = Date.now();
  await db
    .prepare(
      'INSERT INTO agent_tasks (id, uid, goal, backend, status, step, max_steps, transcript, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)',
    )
    .bind(id, input.uid, input.goal.slice(0, 4000), input.backend, 'running', input.maxSteps, '[]', now, now)
    .run();
  return getTask(db, id);
}

export async function getTask(db: any, id: string) {
  return (await db.prepare('SELECT * FROM agent_tasks WHERE id = ?').bind(id).first()) || null;
}

export async function listTasks(db: any, uid: string, limit = 20) {
  const res = await db
    .prepare('SELECT id, goal, backend, status, step, max_steps, result, error, created_at, updated_at FROM agent_tasks WHERE uid = ? ORDER BY created_at DESC LIMIT ?')
    .bind(uid, limit)
    .all();
  return res?.results || [];
}

export async function updateTask(db: any, id: string, patch: Record<string, any>) {
  const fields = Object.keys(patch);
  if (!fields.length) return;
  const sql = `UPDATE agent_tasks SET ${fields.map((f) => `${f} = ?`).join(', ')}, updated_at = ? WHERE id = ?`;
  const values = fields.map((f) => patch[f]);
  await db.prepare(sql).bind(...values, Date.now(), id).run();
}

// ---------- action queue ----------

export async function enqueueAction(db: any, taskId: string, seq: number, action: unknown) {
  const id = `act_${randomToken(8)}`;
  await db
    .prepare('INSERT INTO agent_actions (id, task_id, seq, action, status, claimed_at, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
    .bind(id, taskId, seq, JSON.stringify(action), 'queued', Date.now())
    .run();
  return id;
}

export async function claimNextAction(db: any, uid: string | null, backend: string) {
  const now = Date.now();
  // Re-queue actions whose executor vanished (claimed but never answered).
  await db
    .prepare(
      `UPDATE agent_actions SET status = 'queued' WHERE status = 'taken' AND claimed_at > 0 AND claimed_at < ?`,
    )
    .bind(now - 90_000)
    .run()
    .catch(() => null);

  const candidate = uid
    ? await db
        .prepare(
          `SELECT a.* FROM agent_actions a
             JOIN agent_tasks t ON t.id = a.task_id
            WHERE a.status = 'queued' AND t.status = 'running' AND t.uid = ? AND t.backend = ?
            ORDER BY a.created_at ASC LIMIT 1`,
        )
        .bind(uid, backend)
        .first()
    : await db
        .prepare(
          `SELECT a.* FROM agent_actions a
             JOIN agent_tasks t ON t.id = a.task_id
            WHERE a.status = 'queued' AND t.status = 'running' AND t.backend = ?
            ORDER BY a.created_at ASC LIMIT 1`,
        )
        .bind(backend)
        .first();
  if (!candidate) return null;
  const taken = await db
    .prepare(`UPDATE agent_actions SET status = 'taken', claimed_at = ? WHERE id = ? AND status = 'queued'`)
    .bind(now, candidate.id)
    .run();
  const changed = (taken as any)?.meta?.changes ?? (taken as any)?.changes ?? 1;
  if (!changed) return null;
  return candidate;
}

export async function markActionTaken(db: any, id: string) {
  await db.prepare(`UPDATE agent_actions SET status = 'taken', claimed_at = ? WHERE id = ? AND status = 'queued'`).bind(Date.now(), id).run();
}

export async function actionById(db: any, id: string) {
  return (await db.prepare('SELECT * FROM agent_actions WHERE id = ?').bind(id).first()) || null;
}

export async function finishAction(db: any, id: string, status: string) {
  await db.prepare('UPDATE agent_actions SET status = ? WHERE id = ?').bind(status, id).run();
}

export async function cancelActions(db: any, taskId: string) {
  await db.prepare(`UPDATE agent_actions SET status = 'cancelled' WHERE task_id = ? AND status IN ('queued','taken')`).bind(taskId).run();
}
