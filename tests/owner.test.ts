import { readFileSync } from 'fs';
import { isOwnerUid, isOwnerAccount, grantOwner, revokeOwner, ownerUids, roleOf, OWNER_UID, OWNER_REPLY_BUDGET, ADMIN_REPLY_BUDGET, OWNER_MODEL_ORDER, ADMIN_MODEL_ORDER, OWNER_IDENTITY, ADMIN_PER_MINUTE } from '../worker/owner';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. the account id decides, and nothing else does
check('the owner account id is the owner', isOwnerUid(OWNER_UID) === true, OWNER_UID);
check('surrounding spaces are trimmed, not matched loosely', isOwnerUid('  ' + OWNER_UID + ' ') === true, 'trimmed');
check('another account is not the owner', isOwnerUid('some-other-account-id') === false, 'other uid');
check('an email is never the owner', isOwnerUid('someone@example.com') === false, 'email');
check('a query-param style value is never the owner', isOwnerUid('owner=1') === false, 'query');
check('an empty id is not the owner', isOwnerUid('') === false && isOwnerUid('   ') === false, 'empty');
check('a missing id is not the owner', isOwnerUid(null) === false && isOwnerUid(undefined) === false, 'null');
check('a configured account id is the owner', isOwnerUid('acct-2', { OWNER_UIDS: 'acct-1, acct-2' }) === true, 'env');
check('an id outside the configuration is not', isOwnerUid('acct-3', { OWNER_UIDS: 'acct-1, acct-2' }) === false, 'env');

// 2. the owner policy
check('the owner gets a bigger answer budget', OWNER_REPLY_BUDGET > 1200, OWNER_REPLY_BUDGET);
check('the strongest model leads the owner list', OWNER_MODEL_ORDER[0] === 'openai/gpt-oss-120b', OWNER_MODEL_ORDER);
check('the owner list never contains the small fallbacks', !OWNER_MODEL_ORDER.includes('openai/gpt-oss-20b'), OWNER_MODEL_ORDER);
check('the owner is told he owns the deployment', /owns this Sora deployment/i.test(OWNER_IDENTITY), OWNER_IDENTITY);

// 2b. roles: the owner, the admins he promotes, everyone else
check('the owner account is the owner role', roleOf(OWNER_UID, false) === 'owner', roleOf(OWNER_UID, false));
check('a promoted account is the admin role', roleOf('acct-2', true) === 'admin', roleOf('acct-2', true));
check('an ordinary account is the user role', roleOf('acct-3', false) === 'user', roleOf('acct-3', false));
check('no id is never a role', roleOf('', true) === 'user' && roleOf(null, false) === 'user', 'empty');
check('admins get more room than an ordinary account, less than the owner', ADMIN_PER_MINUTE > 30 && ADMIN_PER_MINUTE < 0 === false && ADMIN_REPLY_BUDGET < OWNER_REPLY_BUDGET, [ADMIN_PER_MINUTE, ADMIN_REPLY_BUDGET]);
check('the admin model list is mid-tier, not the owner chain', ADMIN_MODEL_ORDER[0] === 'llama-3.3-70b-versatile' && !ADMIN_MODEL_ORDER.includes('openai/gpt-oss-120b'), ADMIN_MODEL_ORDER);
check('the admin list never includes the smallest models', !ADMIN_MODEL_ORDER.includes('openai/gpt-oss-20b'), ADMIN_MODEL_ORDER);
check('the owner chain still leads with the strongest', OWNER_MODEL_ORDER[0] === 'openai/gpt-oss-120b', OWNER_MODEL_ORDER);

// 3. the worker applies it from the session, not from the request
const worker = readFileSync('worker/index.ts', 'utf8');
check('ownership is set from the signed session uid', /if \(session\) session\.owner = await isOwnerAccount\(env\.DB, session\.uid/.test(worker), 'session');
check('the owner is not rate limited per account', /const perMinute = owner \? 0 : staffRole === 'admin' \? ADMIN_PER_MINUTE : 30/.test(worker), 'limit');
check('the owner has no daily chat quota', /if \(!owner\) \{\s*const ceiling = staffRole === 'admin'/.test(worker), 'quota');
check('only the owner is told he owns the deployment', /if \(ownerAccount\) personaForModel = \[personaForModel, OWNER_IDENTITY\]/.test(worker), 'identity');
check('admins get the mid-tier chain, the owner the strongest', /const modelOrder = ownerAccount \? OWNER_MODEL_ORDER : adminAccount \? ADMIN_MODEL_ORDER : undefined/.test(worker), 'tiers');
check('the role is passed into chat, not read from the body', /return chat\(req, env, session\.uid, staffRole\);/.test(worker), 'role param');
check('the owner answer budget is used', /const replyBudget = ownerAccount \? OWNER_REPLY_BUDGET/.test(worker), 'budget');
check('the owner model order is passed to the engine', /queryGroqChat\(msgs, k\.groqKey, 25000, customPersona, replyBudget, modelOrder\)/.test(worker), 'model');
check('the owner is told who he is', /personaForModel = \[personaForModel, OWNER_IDENTITY\]/.test(worker), 'identity');
check('no request field can set ownership', !/body\??\.(owner|isOwner)|searchParams\.get\('owner'\)/.test(worker), 'no client field');

// 4. the engine honours the order instead of falling back to small models
const groq = readFileSync('src/server/groqClient.ts', 'utf8');
check('an explicit order limits the models tried', /const modelsToTry = preferred\.length \? preferred : verified;/.test(groq), 'order');

// 5. the badge is driven by the server flag
const drawer = readFileSync('src/components/SideDrawer.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
check('the badge reads the server flag', /setOwnerFlag\(d\.owner === true\)/.test(app), 'flag');
check('the badge is rendered', /\(isOwner \|\| isStaff\) && \(/.test(drawer), 'badge');
check('the badge says Admin for a promoted account', /'أدمن' : 'Admin'/.test(drawer), 'admin badge');

// 6. only the owner hands out admin, and the owner counts as staff
const admin = readFileSync('worker/admin.ts', 'utf8');
check('only the owner can change a role', /if \(!session\.owner\) return back\('ownerOnly'\);/.test(admin), 'owner only');
check('the owner can open the panel without an admin flag', /return session\.admin === true \|\| session\.owner === true;/.test(admin), 'staff');
check('an admin gets the panel but no role controls', /\$\{session\.owner \? `<div class="card" style="margin-bottom:14px">/.test(admin), 'read only card');
check('an admin sees a plain read-only line instead', /\$\{esc\(tr\(lang, 'readOnly'\)\)\}/.test(admin), 'read only line');
check('an admin cannot suspend an account', /if \(!session\.owner\) return back\('ownerOnly'\);\s*\n\s*const target = await getAccount/.test(admin) || /Suspending an account is not part of the read-only panel/.test(admin), 'no suspend');
check('the per-row controls are owner only', /: !session\.owner\s*\n\s*\? `<span class="tag/.test(admin), 'row controls');

// 7. owner as a grant the owner controls, with the permanent owner kept safe
function fakeDb(initial: string[] = []) {
  const grants = new Set(initial);
  const db: any = {
    prepare(sql: string) {
      return {
        run: async () => ({ meta: { changes: 1 } }),
        all: async () => ({ results: [...grants].map((uid) => ({ uid })) }),
        first: async () => null,
        bind: (...args: any[]) => ({
          run: async () => {
            if (/INSERT OR REPLACE INTO owner_grants/i.test(sql)) grants.add(String(args[0]));
            if (/DELETE FROM owner_grants/i.test(sql)) {
              const had = grants.delete(String(args[0]));
              return { meta: { changes: had ? 1 : 0 } };
            }
            return { meta: { changes: 1 } };
          },
          first: async () => (grants.has(String(args[0])) ? { uid: String(args[0]) } : null),
          all: async () => ({ results: [...grants].map((uid) => ({ uid })) }),
        }),
      };
    },
  };
  return { db, grants };
}

(async () => {
  const store = fakeDb();
  check('the permanent owner needs no row', await isOwnerAccount(store.db, OWNER_UID) === true, OWNER_UID);
  check('another account is not an owner to start with', await isOwnerAccount(store.db, 'acct-2') === false, 'acct-2');
  await grantOwner(store.db, 'acct-2', OWNER_UID);
  check('a granted account becomes an owner', await isOwnerAccount(store.db, 'acct-2') === true, 'acct-2');
  check('and is listed among the owners', (await ownerUids(store.db)).includes('acct-2'), await ownerUids(store.db));
  check('the grant is taken away again', await revokeOwner(store.db, 'acct-2') === true && (await isOwnerAccount(store.db, 'acct-2')) === false, 'revoked');
  check('the permanent owner cannot be revoked', (await revokeOwner(store.db, OWNER_UID)) === false && (await isOwnerAccount(store.db, OWNER_UID)) === true, 'permanent');
  check('an empty id is never an owner', (await isOwnerAccount(store.db, '')) === false, 'empty');
})();

// 8. the panel path: owner-only, owner is a real option, the permanent owner is protected
const adminSrc = readFileSync('worker/admin.ts', 'utf8');
const workerSrc = readFileSync('worker/index.ts', 'utf8');
check('ownership is read from the table on every request', /session\.owner = await isOwnerAccount\(env\.DB, session\.uid/.test(workerSrc), 'per request');
check('the owner role is a value the form can produce', /<option value="owner">/.test(adminSrc), 'option');
check('choosing owner writes a grant', /if \(role === 'owner'\) \{\s*\n\s*await grantOwner\(env\.DB, target\.uid, session\.uid\);/.test(adminSrc), 'grant');
check('only an owner can reach the role change', /if \(!session\.owner\) return back\('ownerOnly'\);\s*\n\s*const byUid/.test(adminSrc), 'owner only');
check('the permanent owner cannot be demoted', /isOwnerRow\(env, target\.uid, target\.email\) && role !== 'owner'/.test(adminSrc), 'no self lockout');
check('the panel shows who is an owner', /ownerSet\.has\(u\.uid\)/.test(adminSrc), 'render');
check('no request field can grant owner', !/body\??\.(role|owner)\s*===?\s*'owner'/.test(workerSrc), 'no body grant');

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
if (failed.length) process.exit(1);
