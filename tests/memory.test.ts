import { readFileSync } from 'fs';
import { extractMemory, rankMemories, memoryBlock, words, MAX_FACT_CHARS, addMemory, deleteMemory } from '../worker/memory';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. only an explicit ask is a memory
check('Arabic "افتكر إن" keeps the fact', extractMemory('افتكر إن اسمي سوهيل') === 'اسمي سوهيل', extractMemory('افتكر إن اسمي سوهيل'));
check('Arabic "خلي بالك إن" works', extractMemory('خلي بالك إن أنا بحب القهوة السادة') === 'أنا بحب القهوة السادة', extractMemory('خلي بالك إن أنا بحب القهوة السادة'));
check('English "remember that" works', extractMemory('remember that I study at night') === 'I study at night', extractMemory('remember that I study at night'));
check('a plain question is not a memory', extractMemory('إيه عاصمة مصر؟') === null, extractMemory('إيه عاصمة مصر؟'));
check('a message that merely contains the word later is not a memory', extractMemory('هو انت افتكرت حاجة؟') === null, 'mid-sentence');
check('an empty ask saves nothing', extractMemory('افتكر إن') === null, 'empty');
check('a huge fact is cut to the cap', (extractMemory('remember that ' + 'x'.repeat(600)) || '').length === MAX_FACT_CHARS, 'capped');

// 2. relevance: the memories that share a word with the question come first
const items = [
  { fact: 'اسمي سوهيل', pinned: 0 },
  { fact: 'أنا بدرس هندسة في القاهرة', pinned: 0 },
  { fact: 'بحب القهوة السادة', pinned: 0 },
];
const picked = rankMemories(items, 'أنا بدرس إيه؟');
check('a question about studying picks the studying fact', picked.length === 1 && picked[0].fact.includes('بدرس'), picked.map((p) => p.fact));
check('an unrelated question picks nothing', rankMemories(items, 'hello there').length === 0, rankMemories(items, 'hello there').length);
check('a pinned fact is used to break a tie', rankMemories([{ fact: 'x y z', pinned: 1 }, { fact: 'x y z', pinned: 0 }], 'x y z')[0].pinned === 1, 'pinned');

// 3. what the model is told
const block = memoryBlock([{ fact: 'اسمي سوهيل' }]);
check('the block says what to remember', block.includes('اسمي سوهيل'), block);
check('the block says the facts are about him', /FACTS HE ASKED YOU TO REMEMBER/i.test(block), block);
check('the block forbids "I do not know" when the answer is there', /Never say you do not know/i.test(block), block);
check('the block keeps the fact lines', /- اسمي سوهيل/.test(block), block);
check('no memories means no block', memoryBlock([]) === '', 'empty');

// 4. the worker really saves and really injects
const worker = readFileSync('worker/index.ts', 'utf8');
check('an explicit ask is saved', /if \(stated\) await addMemory\(env\.DB, uid, stated, 'said'\)/.test(worker), 'saved');
check('the memory goes into the prompt', /personaForModel = \[customPersona, remembered\]/.test(worker), 'injected');
check('the prompt that reaches the model uses it', /buildSystemPrompt\(personaForModel\)/.test(worker), 'used');
check('the facts also ride in front of the message', /messageWithFiles = remembered \+ '\\n\\n' \+ messageWithFiles/.test(worker), 'message');
check('and in front of the text-only copy', /textOnlyMessage = remembered \+ '\\n\\n' \+ textOnlyMessage/.test(worker), 'textOnly');
check('the routes are wired', /pathname\.startsWith\('\/api\/memory'\)/.test(worker), 'routes');
check('words ignore short noise', words('a bb ccc dddd').join(',') === 'ccc,dddd', words('a bb ccc dddd'));

// 5. a deleted fact stays deleted, and only the automatic path is refused
function fakeMemoryDb(seed: Array<{ id: string; fact: string }> = []) {
  const rows = new Map(seed.map((r) => [r.id, { id: r.id, fact: r.fact, pinned: 0, created_at: 1 }]));
  const tombstones = new Set<string>();
  const db: any = {
    batch: async (stmts: any[]) => {
      for (const stmt of stmts) {
        const peek = (stmt as any).__peek;
        if (!peek) continue;
        const { sql, args } = peek();
        if (/INSERT OR REPLACE INTO deleted_memories/i.test(sql)) tombstones.add(String(args[1]));
        if (/DELETE FROM memories/i.test(sql)) rows.delete(String(args[0]));
      }
      return stmts.map(() => ({ meta: { changes: 1 } }));
    },
    prepare(sql: string) {
      return {
        __peek: () => ({ sql, args: [] as any[] }),
        bind: (...args: any[]) => ({
          __peek: () => ({ sql, args }),
          run: async () => {
            if (/INSERT INTO memories/i.test(sql)) {
              rows.set(String(args[0]), { id: String(args[0]), fact: String(args[2]), pinned: 0, created_at: 0 });
            }
            return { meta: { changes: 1 } };
          },
          first: async () => {
            if (/FROM deleted_memories/i.test(sql)) return tombstones.has(String(args[1])) ? { fact_key: String(args[1]) } : null;
            if (/SELECT id, fact FROM memories/i.test(sql)) {
              const row = rows.get(String(args[0]));
              return row ? { id: row.id, fact: row.fact } : null;
            }
            if (/SELECT id FROM memories WHERE id/i.test(sql)) {
              const row = rows.get(String(args[0]));
              return row ? { id: row.id } : null;
            }
            if (/lower\(fact\)/i.test(sql)) {
              for (const row of rows.values()) if (row.fact.toLowerCase() === String(args[1]).toLowerCase()) return { id: row.id };
              return null;
            }
            if (/count\(\*\)/i.test(sql)) return { n: rows.size };
            return null;
          },
          all: async () => ({ results: [...rows.values()] }),
        }),
      };
    },
  };
  return { db, rows, tombstones };
}

(async () => {
  const store = fakeMemoryDb([{ id: 'm1', fact: 'my dog is called Rex' }]);
  const removed = await deleteMemory(store.db, 'me', 'm1');
  check('a deleted fact is removed', removed === true && store.rows.size === 0, store.rows.size);
  check('and remembered as deleted', store.tombstones.has('my dog is called rex'), [...store.tombstones]);
  const back = await addMemory(store.db, 'me', 'my dog is called Rex', 'said');
  check('the chat cannot write a deleted fact back', back === null && store.rows.size === 0, back);
  const byHand = await addMemory(store.db, 'me', 'my dog is called Rex', 'added');
  check('adding it again by hand still works', !!byHand && store.rows.size === 1, byHand);
  const other = await addMemory(store.db, 'me', 'I study at night', 'said');
  check('an unrelated fact still saves', !!other, other);

  const failed = out.filter((r) => !r.ok);
  for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
  console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
  if (failed.length) process.exit(1);
})();
