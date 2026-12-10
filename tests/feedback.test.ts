import { handleFeedbackApi, handleFeedbackPage } from '../worker/feedback';

const rows: any[] = [];
function makeDb() {
  const db: any = {
    batch: async (stmts: any[]) => stmts.map(() => ({ success: true })),
    prepare(sql: string) {
      const runner = (...args: any[]) => ({
        run: async () => {
          if (/INSERT INTO feedback/i.test(sql)) {
            rows.push({ id: args[0], uid: args[1], email: args[2], name: args[3], rating: args[4], opinion: args[5], improve: args[6], platform: args[7], version: args[8], created_at: args[9] });
          }
          return { success: true };
        },
        first: async () => (/(COUNT)/i.test(sql) ? { n: 0 } : null),
        all: async () => ({ results: rows }),
      });
      return { bind: (...args: any[]) => runner(...args), ...runner() };
    },
  };
  return db;
}

const env: any = { DB: makeDb() };
const session = (uid: string, admin = false) => ({ uid, admin, exp: Math.floor(Date.now() / 1000) + 3600 }) as any;
const req = (method: string, path: string, body?: unknown) =>
  new Request('https://sora.example' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

(async () => {
  // 1. a visitor can send feedback, and it lands in the table
  let res = await handleFeedbackApi(req('POST', '/api/feedback', { rating: 4, opinion: 'Fast and the images are good.', improve: 'Keep dark mode sticky.', name: 'Test', platform: 'test' }), env.DB, session('guest:abc'), new URL('https://sora.example/api/feedback'));
  const body = res ? await res.json() : null;
  check('guest can send', !!res && res.status === 200 && body?.ok === true && rows.length === 1, body);

  // 2. an empty entry is refused
  res = await handleFeedbackApi(req('POST', '/api/feedback', { rating: 0, opinion: '', improve: ' ' }), env.DB, session('guest:abc'), new URL('https://sora.example/api/feedback'));
  check('empty entry refused', !!res && res.status === 400, res?.status);

  // 3. a non-owner cannot read them
  res = await handleFeedbackApi(req('GET', '/api/feedback'), env.DB, session('user:plain'), new URL('https://sora.example/api/feedback'));
  check('non-owner GET refused', !!res && res.status === 403, res?.status);

  // 4. the owner can
  res = await handleFeedbackApi(req('GET', '/api/feedback'), env.DB, session('owner', true), new URL('https://sora.example/api/feedback'));
  const list: any = res ? await res.json() : null;
  check('owner GET returns entries', !!res && res.status === 200 && Array.isArray(list?.items) && list.items.length === 1, list?.items?.length);

  // 5. the page refuses a non-owner, and is noindex either way
  const pageReq = new Request('https://sora.example/feedback');
  res = await handleFeedbackPage(pageReq, env, session('user:plain'));
  check('page refuses non-owner', res.status === 403, res.status);
  check('page is noindex', res.headers.get('X-Robots-Tag') === 'noindex, nofollow', res.headers.get('X-Robots-Tag'));

  // 6. the owner page shows the entry
  res = await handleFeedbackPage(pageReq, env, session('owner', true));
  const html = await res.text();
  check('owner page 200', res.status === 200, res.status);
  check('owner page shows the opinion', html.includes('Fast and the images are good.'), '');
  check('owner page shows the suggested change', html.includes('Keep dark mode sticky.'), '');

  out.forEach((o) => console.log(`${o.ok ? 'ok  ' : 'FAIL'} ${o.name}${o.ok ? '' : ' -> ' + JSON.stringify(o.detail)}`));
  console.log(`\n${out.filter((o) => o.ok).length}/${out.length} passed`);
})();
