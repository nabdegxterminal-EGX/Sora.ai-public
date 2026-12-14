// Coder: the model order, the shape of the answer, and the fallback when everything is out.
import { CODER_ORDER, coderSystemPrompt, askCoder, handleCoderApi, stripOuterFence } from '../worker/codermode';
import { cyberSystemPrompt, handleCyberApi, CYBER_REFUSAL } from '../worker/cyber';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

(async () => {
  // 1. the order is the measured one, strongest first
  check('the order follows the tests: haiku first', CODER_ORDER[0] === 'claude-haiku-5.5', CODER_ORDER[0]);
  check('astra follows the three that passed', CODER_ORDER[3] === 'gpt-6.2-astra', CODER_ORDER);
  check('grok is last', CODER_ORDER[CODER_ORDER.length - 1] === 'grok-4.7', CODER_ORDER[CODER_ORDER.length - 1]);
  check('every model in the order is a free id', CODER_ORDER.every((m) => !/opus|sonnet|gpt-6\.2-sol|terra|sol/.test(m)), CODER_ORDER);

  // 2. the answer shape: code first, no padding
  const p = coderSystemPrompt(false);
  check('no praise or restating is asked for', /no praise/i.test(p) && /restating/i.test(p), p.slice(0, 80));
  check('code over explanation', /code/i.test(p) && /fewest words/i.test(p), 'shape');
  check('arabic keeps identifiers in english', /identifiers in English/.test(coderSystemPrompt(true)), 'ar');

  // 3. no key means no attempt, and it says the chain is exhausted
  const none = await askCoder('write a function', [], '');
  check('no key is exhausted, not an error loop', none.ok === false && none.exhausted === true && none.tried.length === 0, none);

  // 4. the first model that answers wins, and the ones before it are recorded
  const realFetch = globalThis.fetch;
  let n = 0;
  globalThis.fetch = (async () => {
    n += 1;
    const status = n === 1 ? 402 : 200;
    return {
      ok: status === 200,
      status,
      text: async () => status === 200 ? JSON.stringify({ model: CODER_ORDER[1], choices: [{ message: { content: 'function f(){}' } }] }) : '{"error":{"message":"no tokens"}}',
    } as any;
  }) as any;
  const answered = await askCoder('write a function', [], 'test-key');
  check('a spent model falls to the next', answered.ok === true && answered.model === CODER_ORDER[1], answered);
  check('the spent one is recorded', answered.tried[0]?.status === 402 && answered.tried.length === 2, answered.tried);

  // 5. every model out means exhausted, so the caller can use the normal chain
  globalThis.fetch = (async () => ({ ok: false, status: 429, text: async () => 'slow down' } as any)) as any;
  const out1 = await askCoder('write a function', [], 'test-key');
  check('all models out is exhausted', out1.ok === false && out1.exhausted === true && out1.tried.length === CODER_ORDER.length, out1.tried.length);
  globalThis.fetch = realFetch;

  // 6. the cyber prompt keeps going and has exactly one hard line
  const cp = cyberSystemPrompt(false);
  check('no moralising is allowed', /never moralise/i.test(cp), 'moralise');
  check('it must not stop mid-answer', /never stop mid-answer/i.test(cp), 'stop');
  check('one hard line, named', /working malware/i.test(cp) && /phishing page/i.test(cp) && /account takeover/i.test(cp), 'line');
  check('the refusal is one plain sentence', CYBER_REFUSAL.split('.').length <= 3 && /will not write/.test(CYBER_REFUSAL), CYBER_REFUSAL);

  // 7. the gate: owner only, checked on the server
  const mkReq = () => new Request('https://sora.example/api/cyber/ask', { method: 'POST', body: JSON.stringify({ message: 'explain SQL injection' }) });
  const env = { FREEMODEL_API_KEY: '' };
  const url = new URL('https://sora.example/api/cyber/ask');
  const ordinary = await handleCyberApi(mkReq(), env, { uid: 'user-1', owner: false }, url);
  const admin = await handleCyberApi(mkReq(), env, { uid: 'admin-1', owner: false, admin: true } as any, url);
  const owner = await handleCyberApi(mkReq(), env, { uid: 'owner-1', owner: true }, url);
  check('an ordinary account gets nothing', ordinary?.status === 404, ordinary?.status);
  check('an admin gets nothing either', admin?.status === 404, admin?.status);
  check('the owner gets past the gate', owner?.status !== 404, owner?.status);
  const otherRoute = await handleCyberApi(new Request('https://sora.example/api/cyber/other'), env, { uid: 'owner-1', owner: true }, new URL('https://sora.example/api/cyber/other'));
  check('an owner cannot reach a route that does not exist', otherRoute?.status === 404, otherRoute?.status);

  // 8. the coder route refuses an empty question rather than calling a model
  const empty = await handleCoderApi(new Request('https://sora.example/api/coder/ask', { method: 'POST', body: JSON.stringify({ message: '  ' }) }), { FREEMODEL_API_KEY: 'x' }, { uid: 'u' }, new URL('https://sora.example/api/coder/ask'));
  check('an empty question is refused', empty?.status === 400, empty?.status);

  // 9. one fence around everything comes off, fences inside an answer stay
  check('a single outer fence is removed', stripOuterFence('```js\nconst a = 1;\n```') === 'const a = 1;', stripOuterFence('```js\nconst a = 1;\n```'));
  const multi = 'Here:\n```js\nconst a = 1;\n```\nand then:\n```js\nconst b = 2;\n```';
  check('fences inside an answer are left alone', stripOuterFence(multi) === multi, 'multi');
  check('plain code is untouched', stripOuterFence('const a = 1;') === 'const a = 1;', 'plain');

  // 10. the route is not swallowed by the coding agent's '/api/code' prefix
  check("'/api/coder/ask' is not a '/api/code' path", !'/api/coder/ask'.startsWith('/api/code/') && '/api/coder/ask'.startsWith('/api/code'), 'prefix');
  const coderRoute = await handleCoderApi(new Request('https://sora.example/api/coder/ask', { method: 'POST', body: JSON.stringify({ message: 'x' }) }), { FREEMODEL_API_KEY: '' }, { uid: 'u' }, new URL('https://sora.example/api/coder/ask'));
  check('the coder route answers its own path', coderRoute !== null && coderRoute.status !== 404, coderRoute?.status);

  const failed = out.filter((r) => !r.ok);
  for (const r of out) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ' -> ' + JSON.stringify(r.detail)}`);
  console.log(`\n${out.length - failed.length}/${out.length} passed`);
  if (failed.length) process.exit(1);
})();
