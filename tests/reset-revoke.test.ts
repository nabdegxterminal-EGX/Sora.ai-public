// A successful password reset must revoke the account's sessions even when the Firebase reset
// response omits the email. worker/reset.ts falls back to looking the code up first.
import { configureFirebase } from '../worker/auth';
import { handleReset } from '../worker/reset';

const accounts = new Map<string, number>([['user@sora.test', 0]]);
const db: any = {
  exec: async () => ({ success: true }),
  batch: async (stmts: any[]) => stmts.map(() => ({ success: true })),
  prepare(sql: string) {
    const run = async (args: any[]) => {
      if (/UPDATE accounts SET session_epoch = session_epoch \+ 1 WHERE lower\(email\)/i.test(sql)) {
        const email = String(args[0]).toLowerCase();
        if (!accounts.has(email)) return { success: true, meta: { changes: 0 } };
        accounts.set(email, (accounts.get(email) || 0) + 1);
        return { success: true, meta: { changes: 1 } };
      }
      return { success: true, meta: { changes: 0 } };
    };
    return {
      bind: (...args: any[]) => ({ first: async () => null, run: () => run(args), all: async () => ({ results: [] }) }),
      first: async () => null,
      run: () => run([]),
      all: async () => ({ results: [] }),
    };
  },
};

type Mode = { resetEmail?: string; resetFails?: boolean; verifyEmail?: string };
let mode: Mode = {};

// Firebase stand-in: the endpoint decides the shape, and the body decides which call it is.
(globalThis as any).fetch = async (url: string, init: any) => {
  const body = JSON.parse(String(init?.body || '{}'));
  const isReset = Object.prototype.hasOwnProperty.call(body, 'newPassword');
  if (isReset) {
    if (mode.resetFails) return { ok: false, status: 400, json: async () => ({ error: { message: 'EXPIRED_OOB_CODE' } }) };
    return { ok: true, status: 200, json: async () => (mode.resetEmail ? { email: mode.resetEmail } : {}) };
  }
  if (!String(url).includes('accounts:resetPassword')) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => (mode.verifyEmail ? { email: mode.verifyEmail } : {}) };
};

const results: string[] = [];
function check(name: string, ok: boolean) {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) process.exitCode = 1;
}

const post = () =>
  new Request('https://sora.test/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'oobCode=test-code&password=longenough123',
  });

(async () => {
  configureFirebase('test-key', 'test-project');

  // A. The reset response carries the email: revoke on that.
  accounts.set('user@sora.test', 0);
  mode = { resetEmail: 'user@sora.test', verifyEmail: 'user@sora.test' };
  const a = await handleReset(post(), { DB: db });
  check('reset succeeds', a.status === 200);
  check('epoch bumped from the reset response', accounts.get('user@sora.test') === 1);

  // B. The reset response omits the email: the code lookup supplies it.
  accounts.set('user@sora.test', 0);
  mode = { verifyEmail: 'user@sora.test' };
  const b = await handleReset(post(), { DB: db });
  check('reset still succeeds without the email', b.status === 200);
  check('epoch bumped from the code lookup', accounts.get('user@sora.test') === 1);

  // C. Neither source knows the account: the reset works and nothing is bumped.
  accounts.set('user@sora.test', 0);
  mode = {};
  const c = await handleReset(post(), { DB: db });
  check('reset succeeds with no identity at all', c.status === 200);
  check('no bump when no account is known', accounts.get('user@sora.test') === 0);

  // D. A failed reset never revokes.
  accounts.set('user@sora.test', 0);
  mode = { resetFails: true, verifyEmail: 'user@sora.test' };
  const d = await handleReset(post(), { DB: db });
  check('expired code is reported as gone', d.status === 410);
  check('failed reset leaves sessions alone', accounts.get('user@sora.test') === 0);

  console.log(results.join('\n'));
  console.log(`\n${results.filter((r) => r.startsWith('PASS')).length}/${results.length} checks passed`);
})();
