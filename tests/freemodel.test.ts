// FreeModel is a last-resort provider: it must be unable to name a paid model and unable to spend.
import { FREEMODEL_FREE_MODELS, freeModelId, freemodelChat, freemodelChatAny } from '../worker/freemodel';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

(async () => {
  // 1. only the six free ids can be named
  check('a paid id is refused', freeModelId('claude-opus-5-5') === FREEMODEL_FREE_MODELS[0], freeModelId('claude-opus-5-5'));
  check('nothing named means the first free id', freeModelId() === FREEMODEL_FREE_MODELS[0], freeModelId());
  check('a free id is kept', freeModelId('grok-4.7') === 'grok-4.7', freeModelId('grok-4.7'));
  check('the allowlist is the free set, glm last', FREEMODEL_FREE_MODELS.length === 6 && FREEMODEL_FREE_MODELS[5] === 'glm-5.3-flash', FREEMODEL_FREE_MODELS);

  // 2. no key, no request
  const noKey = await freemodelChat([{ role: 'user', content: 'hi' }], '');
  check('no key means no request', noKey.ok === false && noKey.status === 0 && noKey.error === 'no key', noKey);

  // 3. the request itself
  const calls: any[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    calls.push({ url: String(url), headers: init?.headers, body: JSON.parse(String(init?.body || '{}')) });
    return { ok: true, status: 200, text: async () => JSON.stringify({ model: 'gpt-6.2-astra', choices: [{ message: { content: 'alive' } }] }) } as any;
  }) as any;
  const good = await freemodelChat([{ role: 'user', content: 'hi' }], 'test-key', { model: 'claude-opus-5-5' });
  check('it calls the documented base url', calls[0].url === 'https://freemodel.in/v1/chat/completions', calls[0].url);
  check('a paid model never reaches the wire', calls[0].body.model === FREEMODEL_FREE_MODELS[0], calls[0].body.model);
  check('the key travels as a bearer token', String(calls[0].headers.authorization).startsWith('Bearer '), 'bearer');
  check('a 200 reply comes back as text', good.ok === true && good.reply === 'alive', good);

  // 4. a spent allowance stops everything: 402 is the free plan running out, 429 is the rate limit
  for (const status of [402, 429]) {
    let n = 0;
    globalThis.fetch = (async () => { n += 1; return { ok: false, status, text: async () => '{"error":{"message":"no tokens"}}' } as any; }) as any;
    const r = await freemodelChatAny([{ role: 'user', content: 'hi' }], 'test-key');
    check(`${status} is spent and stops after one call`, r.spent === true && r.status === status && n === 1, { r, n });
  }

  // 5. a server error moves to the next free model instead of giving up
  let n = 0;
  globalThis.fetch = (async () => {
    n += 1;
    const status = n === 1 ? 503 : 200;
    return { ok: status === 200, status, text: async () => status === 200 ? JSON.stringify({ model: FREEMODEL_FREE_MODELS[1], choices: [{ message: { content: 'second' } }] }) : 'oops' } as any;
  }) as any;
  const rotated = await freemodelChatAny([{ role: 'user', content: 'hi' }], 'test-key');
  check('a 5xx rotates to the next free model', rotated.ok === true && rotated.reply === 'second' && n === 2, { rotated, n });

  // 6. a bad key stops at once; a model the plan does not include is skipped instead
  n = 0;
  globalThis.fetch = (async () => { n += 1; return { ok: false, status: 401, text: async () => 'bad key' } as any; }) as any;
  const bad = await freemodelChatAny([{ role: 'user', content: 'hi' }], 'test-key');
  check('a 401 stops at once', bad.status === 401 && n === 1, { bad, n });
  n = 0;
  globalThis.fetch = (async () => { n += 1; return { ok: false, status: 403, text: async () => '{"error":{"message":"is a paid model"}}' } as any; }) as any;
  const skipped = await freemodelChatAny([{ role: 'user', content: 'hi' }], 'test-key');
  check('a 403 on one model tries the next instead of stopping', n === FREEMODEL_FREE_MODELS.length && skipped.status === 403, { n, skipped: skipped.status });
  globalThis.fetch = realFetch;

  const failed = out.filter((r) => !r.ok);
  for (const r of out) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ' -> ' + JSON.stringify(r.detail)}`);
  console.log(`\n${out.length - failed.length}/${out.length} passed`);
  if (failed.length) process.exit(1);
})();
