// BazaarLink is the last provider in the chain and must be unable to spend money.
import { BAZAARLINK_FREE_MODELS, freeModel, bazaarChat, bazaarChatAny } from '../worker/bazaarlink';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

(async () => {
  // 1. only free ids can be named
  check('a paid id is refused', freeModel('deepseek/deepseek-v4.1-flash') === BAZAARLINK_FREE_MODELS[0], freeModel('deepseek/deepseek-v4.1-flash'));
  check('an abliterated id is refused', freeModel('glm-5.3-flash-abliterated') === BAZAARLINK_FREE_MODELS[0], freeModel('glm-5.3-flash-abliterated'));
  check('nothing named means the first free id', freeModel() === BAZAARLINK_FREE_MODELS[0], freeModel());
  check('a free id is kept', freeModel('qwen/qwen3.7-flash') === 'qwen/qwen3.7-flash', freeModel('qwen/qwen3.7-flash'));
  // the documented free set, copied here by hand: the allowlist may only ever shrink from it, never grow past it
  const DOCUMENTED_FREE = ['deepseek/deepseek-flash-free', 'qwen/qwen3.7-flash', 'reflection/beam-contributor', 'stealth/glyph-cluster', 'nvidia/nemotron-3.5-lightning-free', 'deepseek/deepseek-v4-flash-0731free'];
  check('every listed id is a documented free model', BAZAARLINK_FREE_MODELS.every(m => DOCUMENTED_FREE.includes(m)), BAZAARLINK_FREE_MODELS);

  // 2. no key, no call, and it says so instead of throwing
  const noKey = await bazaarChat([{ role: 'user', content: 'hi' }], '');
  check('no key means no request', noKey.ok === false && noKey.status === 0 && noKey.error === 'no key', noKey);

  // 3. the free-fallback header is on the wire, and a 429 is reported as spent, not retried
  const calls: any[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    calls.push({ url: String(url), headers: init?.headers, body: JSON.parse(String(init?.body || '{}')) });
    const status = calls.length === 1 ? 429 : 200;
    return {
      ok: status === 200,
      status,
      text: async () => status === 200 ? JSON.stringify({ model: 'deepseek/deepseek-flash-free', choices: [{ message: { content: 'alive' } }] }) : '{"error":{"message":"limit"}}',
    } as any;
  }) as any;
  const spent = await bazaarChat([{ role: 'user', content: 'hi' }], 'test-key', { model: 'deepseek/deepseek-v4.1-flash' });
  const wire = calls[0];
  check('header stops the paid fallback', wire.headers['X-Free-Fallback'] === 'false', wire.headers['X-Free-Fallback']);
  check('it calls the documented base url', wire.url === 'https://api.bazaarlink.ai/v1/chat/completions', wire.url);
  check('a paid model never reaches the wire', wire.body.model === BAZAARLINK_FREE_MODELS[0], wire.body.model);
  check('429 is spent, not ok', spent.ok === false && spent.spent === true && spent.status === 429, spent);
  const good = await bazaarChat([{ role: 'user', content: 'hi' }], 'test-key');
  check('a 200 reply comes back as text', good.ok === true && good.reply === 'alive', good);
  check('the key travels as a bearer token', String(calls[1].headers.authorization).startsWith('Bearer '), 'bearer');
  // 4. rotation: a 5xx on the first free model moves to the next instead of giving up
  let n = 0;
  globalThis.fetch = (async () => {
    n += 1;
    const status = n === 1 ? 503 : 200;
    return {
      ok: status === 200,
      status,
      text: async () => status === 200 ? JSON.stringify({ model: BAZAARLINK_FREE_MODELS[1], choices: [{ message: { content: 'second model answered' } }] }) : '{"error":{"message":"rate limited"}}',
    } as any;
  }) as any;
  const rotated = await bazaarChatAny([{ role: 'user', content: 'hi' }], 'test-key');
  check('a 5xx rotates to the next free model', rotated.ok === true && rotated.reply === 'second model answered' && n === 2, { rotated, n });
  // 5. a 429 stops at once: four more calls to a pool asking us to slow down is the wrong answer
  n = 0;
  globalThis.fetch = (async () => { n += 1; return { ok: false, status: 429, text: async () => '{"error":{"message":"slow down"}}' } as any; }) as any;
  const capped = await bazaarChatAny([{ role: 'user', content: 'hi' }], 'test-key');
  check('a 429 stops instead of trying every model', capped.spent === true && n === 1, { capped, n });
  globalThis.fetch = realFetch;

  const failed = out.filter(r => !r.ok);
  for (const r of out) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ' -> ' + JSON.stringify(r.detail)}`);
  console.log(`\n${out.length - failed.length}/${out.length} passed`);
  if (failed.length) process.exit(1);
})();
