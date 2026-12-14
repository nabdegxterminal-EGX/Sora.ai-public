import { deleteChatResponse } from '../worker/chatDelete';
import { saveChat } from '../worker/db';

// A tiny chat table: id -> owner. The fake answers the two statements the delete runs.
function makeDb(rows: Array<{ id: string; uid: string }>) {
  const seen: string[] = [];
  const db: any = {
    batch: async (stmts: any[]) => {
      const results: any[] = [];
      for (const stmt of stmts) {
        const { sql, args } = stmt.__peek();
        seen.push(sql);
        if (/DELETE FROM chats/i.test(sql)) {
          const [chatId, uid] = args;
          const before = rows.length;
          for (let i = rows.length - 1; i >= 0; i -= 1) {
            if (rows[i].id === chatId && rows[i].uid === uid) rows.splice(i, 1);
          }
          results.push({ meta: { changes: before - rows.length } });
        } else {
          results.push({ meta: { changes: 0 } });
        }
      }
      return results;
    },
    prepare(sql: string) {
      return {
        bind: (...args: any[]) => ({ __peek: () => ({ sql, args }) }),
      };
    },
  };
  return { db, seen };
}

// A store that remembers which conversations the account deleted, so the save guard can be checked.
function tombDb(deletedIds: string[]) {
  const written: string[] = [];
  const db: any = {
    batch: async (stmts: any[]) => {
      for (const stmt of stmts) {
        const { sql } = stmt.__peek();
        written.push(sql);
      }
      return stmts.map(() => ({ meta: { changes: 1 } }));
    },
    prepare(sql: string) {
      return {
        bind: (...args: any[]) => ({
          __peek: () => ({ sql, args }),
          run: async () => {
            written.push(sql);
            return { meta: { changes: 1 } };
          },
          first: async () => (deletedIds.includes(String(args[1])) ? { chat_id: String(args[1]) } : null),
          all: async () => ({ results: [] }),
        }),
      };
    },
  };
  return { db, written };
}

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

(async () => {
  // 1. your own conversation is deleted, and the answer says how many rows went
  const rows = [{ id: 'chat-a', uid: 'me' }, { id: 'chat-b', uid: 'someone-else' }];
  let store = makeDb(rows);
  let res = await deleteChatResponse(store.db, 'me', 'chat-a');
  let body: any = await res.json();
  check('own chat deleted', res.status === 200 && body.ok === true && body.deleted === 1, body);
  check('only that row went', rows.length === 1 && rows[0].id === 'chat-b', rows);

  // 2. another account's conversation is refused, and nothing is removed
  store = makeDb([{ id: 'chat-b', uid: 'someone-else' }]);
  res = await deleteChatResponse(store.db, 'me', 'chat-b');
  body = await res.json();
  check('someone else\'s chat refused', res.status === 404 && body.code === 'NOT_FOUND', body);

  // 3. a conversation that is already gone is not reported as a success
  store = makeDb([]);
  res = await deleteChatResponse(store.db, 'me', 'chat-gone');
  check('already gone is a 404, not a success', res.status === 404, res.status);

  // 4. every delete statement is scoped to the account, and the delete is remembered
  store = makeDb([{ id: 'chat-a', uid: 'me' }]);
  await deleteChatResponse(store.db, 'me', 'chat-a');
  check('the delete statements are account-scoped', store.seen.filter((sql) => /user_id = \?2/.test(sql)).length === 2, store.seen);
  check('the delete is recorded as a tombstone', store.seen.some((sql) => /INSERT OR REPLACE INTO deleted_chats/i.test(sql)), store.seen);

  // 4b. a save for a deleted conversation is refused, and writes nothing
  const tomb = tombDb(['chat-deleted']);
  const refused = await saveChat(tomb.db, 'me', { id: 'chat-deleted', title: 'gone' }, [{ role: 'user', content: 'hi' }]);
  check('a deleted chat cannot be saved back', refused === false, refused);
  check('nothing was written for it', tomb.written.length === 0, tomb.written);

  // 4c. an ordinary save still goes through
  const live = tombDb([]);
  const allowed = await saveChat(live.db, 'me', { id: 'chat-live', title: 'kept' }, [{ role: 'user', content: 'hi' }]);
  check('a live chat still saves', allowed === true, allowed);

  // 5. an empty id is refused before any statement runs
  store = makeDb([]);
  res = await deleteChatResponse(store.db, 'me', '   ');
  check('empty id refused', res.status === 400 && store.seen.length === 0, res.status);

  for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.detail)));
  const failed = out.filter((r) => !r.ok).length;
  console.log(failed === 0 ? 'all ' + out.length + ' checks pass' : failed + ' of ' + out.length + ' failed');
  if (failed) process.exit(1);
})();
