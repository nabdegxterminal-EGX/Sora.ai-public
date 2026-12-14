// Session revocation: an old cookie must stop working after a password reset, and a logged-out
// cookie must not be replayable. Both checks live in worker/auth.ts (sessionUsable / handleLogout).
import { sessionCookie, sessionCookieFor, readSession, sessionUsable, handleLogout } from '../worker/auth';
import { bumpSessionEpoch, revokeSessionSig } from '../worker/db';

const SECRET = 'test-secret-please-change';

// Minimal in-memory stand-in for the D1 binding: accounts.session_epoch and revoked_sessions.
const accounts = new Map<string, number>();
const revoked = new Map<string, number>();

function makeDb() {
  return {
    exec: async (_q: string) => ({ success: true }),
    batch: async (stmts: any[]) => stmts.map(() => ({ success: true })),
    prepare(sql: string) {
      const run = async (args: any[]) => {
        if (/ALTER TABLE accounts/i.test(sql)) return { success: true };
        if (/INSERT INTO revoked_sessions/i.test(sql)) {
          if (!revoked.has(String(args[0]))) revoked.set(String(args[0]), Number(args[1]));
          return { success: true, meta: { changes: 1 } };
        }
        if (/DELETE FROM revoked_sessions/i.test(sql)) {
          for (const [sig, exp] of [...revoked]) if (exp < Number(args[0])) revoked.delete(sig);
          return { success: true };
        }
        if (/UPDATE accounts SET session_epoch = session_epoch \+ 1 WHERE lower\(email\)/i.test(sql)) {
          const email = String(args[0]).toLowerCase();
          let changes = 0;
          for (const [uid, epoch] of [...accounts]) {
            if (uid.toLowerCase() === email) {
              accounts.set(uid, epoch + 1);
              changes += 1;
            }
          }
          return { success: true, meta: { changes } };
        }
        if (/UPDATE accounts SET session_epoch = session_epoch \+ 1/i.test(sql)) {
          const uid = String(args[0]);
          if (!accounts.has(uid)) return { success: true, meta: { changes: 0 } };
          accounts.set(uid, (accounts.get(uid) || 0) + 1);
          return { success: true, meta: { changes: 1 } };
        }
        return { success: true, meta: { changes: 0 } };
      };
      const first = async (args: any[]) => {
        if (/SELECT session_epoch FROM accounts/i.test(sql)) {
          const uid = String(args[0]);
          return accounts.has(uid) ? { session_epoch: accounts.get(uid) } : null;
        }
        if (/SELECT exp FROM revoked_sessions/i.test(sql)) {
          const sig = String(args[0]);
          return revoked.has(sig) ? { exp: revoked.get(sig) } : null;
        }
        return null;
      };
      const stmt: any = {
        bind: (...args: any[]) => ({ first: () => first(args), run: () => run(args), all: async () => ({ results: [] }) }),
        first: () => first([]),
        run: () => run([]),
        all: async () => ({ results: [] }),
      };
      return stmt;
    },
  } as any;
}

const db = makeDb();
const req = (cookie: string) => new Request('https://sora.test/', { headers: { Cookie: cookie.split(';')[0] } });

let pass = 0;
const results: string[] = [];
function check(name: string, ok: boolean) {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) process.exitCode = 1;
  if (ok) pass += 1;
}

(async () => {
  accounts.set('uid-1', 0);
  accounts.set('uid-2', 0);

  // 1. A fresh cookie verifies and is usable.
  const first = await sessionCookieFor(db, SECRET, 'uid-1', false, false);
  const s1 = await readSession(req(first), SECRET);
  check('fresh cookie parses', !!s1 && s1.uid === 'uid-1');
  check('fresh cookie is usable', !!s1 && (await sessionUsable(db, s1)));

  // 2. Password reset: the epoch bump kills the old cookie even though its signature is still valid.
  await bumpSessionEpoch(db, 'uid-1');
  const s1b = await readSession(req(first), SECRET);
  check('old cookie still parses after reset (signature intact)', !!s1b && s1b.uid === 'uid-1');
  check('old cookie is NOT usable after reset', !!s1b && !(await sessionUsable(db, s1b)));

  // 3. Signing in again after the reset works.
  const second = await sessionCookieFor(db, SECRET, 'uid-1', false, false);
  const s2 = await readSession(req(second), SECRET);
  check('new cookie after reset is usable', !!s2 && (await sessionUsable(db, s2)));

  // 4. Logout revokes exactly the cookie that was presented.
  const other = await sessionCookieFor(db, SECRET, 'uid-2', false, false);
  const out = await handleLogout(req(second), SECRET, db);
  check('logout redirects to /login', out.status === 303 && out.headers.get('Location') === '/login');
  check('logout clears the cookie header', String(out.headers.get('Set-Cookie') || '').includes('Max-Age=0'));
  const s2b = await readSession(req(second), SECRET);
  check('logged-out cookie is NOT usable', !!s2b && !(await sessionUsable(db, s2b)));
  const otherS = await readSession(req(other), SECRET);
  check('another account session is unaffected by that logout', !!otherS && (await sessionUsable(db, otherS)));

  // 5. The epoch check is independent of logout: revocation alone is not the only mechanism.
  check('revoked list holds the logged-out signature', revoked.has(String(s2?.sig)));

  // 6. A cookie with an edited epoch fails the signature, so nobody can skip forward.
  const forged = first.replace(/sora_session=([^;]+)/, (_m, v) => {
    const p = String(v).split('.');
    p[4] = String(Number(p[4]) + 1);
    return `sora_session=${p.join('.')}`;
  });
  check('edited epoch is rejected', (await readSession(req(forged), SECRET)) === null);

  // 7. Legacy 4-piece cookies (no owner flag, no epoch) stop working once the account has a newer epoch.
  const legacy = first.replace(/sora_session=([^;]+)/, (_m, v) => {
    const p = String(v).split('.');
    return `sora_session=${p[0]}.${p[1]}.${p[2]}.${p[p.length - 1]}`;
  });
  check('legacy 4-piece cookie parses but is not usable after a reset', (await (async () => {
    const l = await readSession(req(legacy), SECRET);
    return !!l && !(await sessionUsable(db, l));
  })()));

  // 8. Expired cookies are rejected outright.
  const expired = await sessionCookie(SECRET, 'uid-1', false, false, 0);
  const expiredValue = expired.split(';')[0].replace('sora_session=', '');
  const p = expiredValue.split('.');
  p[1] = String(Math.floor(Date.now() / 1000) - 10);
  check('expired cookie is rejected', (await readSession(req(`sora_session=${p.join('.')}`), SECRET)) === null);

  // 9. Revocation expires with the cookie instead of growing forever.
  await revokeSessionSig(db, 'old-signature', Math.floor(Date.now() / 1000) - 120);
  check('expired revocations are pruned', !revoked.has('old-signature'));

  // 10. The owner password IS the signing secret (worker/entry.ts sessionSecret reads APP_PASSWORD),
  // so changing it invalidates every cookie, owner sessions included. That is the owner-rotation kill.
  const ownerCookie = await sessionCookie(SECRET, 'owner', true, true, 0);
  check('owner cookie parses under the current password', !!(await readSession(req(ownerCookie), SECRET)));
  check('owner cookie dies when the owner password changes', (await readSession(req(ownerCookie), 'a-different-owner-password')) === null);
  const userCookie = await sessionCookieFor(db, SECRET, 'uid-2', false, false);
  check('user cookies die on the same rotation', (await readSession(req(userCookie), 'a-different-owner-password')) === null);

  console.log(results.join('\n'));
  console.log(`\n${pass}/${results.length} checks passed`);
})();
