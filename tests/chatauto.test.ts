import { readFileSync } from 'fs';
import { isTrusted, TRUST_WINDOW_MS } from '../worker/providerHealth';
import { resolveModelMode } from '../src/server/chatModes';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

const now = 1_800_000_000_000;
const ready = { groq: true, gemini: true, agent: false, pollinations: true };
const deepAsk = 'اشرحلي إزاي أتعلم بايثون من الصفر';

// 1. an engine is trusted only when it answered, last, recently
check('never answered means not trusted', !isTrusted(null, now), 'null');
check('an answer inside the window is trusted', isTrusted({ last_ok_at: now - 60_000, last_fail_at: null }, now), 'ok now');
check('an answer older than the window is not trusted', !isTrusted({ last_ok_at: now - TRUST_WINDOW_MS - 1000, last_fail_at: null }, now), 'stale');
check('a failure after the answer removes trust', !isTrusted({ last_ok_at: now - 60_000, last_fail_at: now - 30_000 }, now), 'failed after');
check('an answer after the failure restores trust', isTrusted({ last_ok_at: now - 30_000, last_fail_at: now - 60_000 }, now), 'recovered');

// 2. Auto does not pick an engine that is not answering
const autoUntrusted = resolveModelMode('auto', ready, deepAsk, false);
check('auto on an analytical ask skips an untrusted engine', autoUntrusted?.provider === 'groq', autoUntrusted);
const autoTrusted = resolveModelMode('auto', ready, deepAsk, true);
check('auto on an analytical ask uses the engine when it is answering', autoTrusted?.provider === 'gemini', autoTrusted);
const autoShallow = resolveModelMode('auto', ready, 'ازيك', true);
check('auto on a short message stays fast', autoShallow?.provider === 'groq', autoShallow);

// 3. Expert is his explicit choice, so it is not silently rewritten
const expert = resolveModelMode('expert', ready, deepAsk, false);
check('expert still goes to the engine he asked for', expert?.provider === 'gemini', expert);

// 4. and the worker really asks and records
const worker = readFileSync('worker/index.ts', 'utf8');
check('the worker reads what the engine last did', /await readHealth\(env\.DB, uid, 'gemini'\)/.test(worker), 'read');
check('the trust answer is passed into the mode choice', /resolveModelMode\(modelMode, providerReady, baseMessage, geminiTrusted\)/.test(worker), 'passed');
check('a good answer is recorded', /recordResult\(env\.DB, uid, p === 'gemini' \? 'gemini' : p, true\)/.test(worker), 'ok');
check('a failed attempt is recorded', /recordResult\(env\.DB, uid, p === 'gemini' \? 'gemini' : p, false\)/.test(worker), 'fail');
check('health is per account', /PRIMARY KEY \(user_id, provider\)/.test(readFileSync('worker/providerHealth.ts', 'utf8')), 'scoped');
check('a failed health write cannot break a reply', /catch \{\s*\/\* health is an optimisation/.test(readFileSync('worker/providerHealth.ts', 'utf8')), 'guarded');

// 5. the weak models that produced the filler are not in the fallback list at all
const models = readFileSync('src/server/groqClient.ts', 'utf8');
const listMatch = models.match(/CANDIDATE_GROQ_MODELS = \[([\s\S]*?)\];/);
const list = listMatch ? listMatch[1] : '';
check('the smallest filler-prone models are gone', !/allam-2-7b|gemma2-9b-it|llama-3\.1-8b-instant/.test(list), list.slice(0, 120));
check('the model that answers well is asked first', /'qwen\/qwen3\.8-27b'/.test(list.split('\n')[1] || ''), list.split('\n')[1]);

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
if (failed.length) process.exit(1);
