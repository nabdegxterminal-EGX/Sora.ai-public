import { readFileSync } from 'fs';
import { USER_INSTRUCTIONS_FIRST, ANSWER_WITH_CONFIDENCE, ANSWER_THE_REQUEST, buildSystemPrompt, buildCompactSystemPrompt } from '../src/server/groqClient';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. the person's instructions win over the style rules
check('their instructions come first', /WHAT THE PERSON ASKS FOR COMES FIRST/.test(USER_INSTRUCTIONS_FIRST), 'first');
check('only the name is fixed', /Only two things are fixed: you are Sora/.test(USER_INSTRUCTIONS_FIRST), 'scope');
check('the identity rule no longer claims everything', /It decides nothing else/.test(readFileSync('src/server/groqClient.ts', 'utf8')), 'identity scope');

// 2. confidence without inventing
check('the answer leads, no hedge openers', /Do not open with a hedge/.test(ANSWER_WITH_CONFIDENCE), 'hedge');
check('Arabic hedges are named', /أعتقد/.test(ANSWER_WITH_CONFIDENCE) && /على حد علمي/.test(ANSWER_WITH_CONFIDENCE), 'ar hedges');
check('uncertainty only for a missing fact', /Uncertainty is for one case only/.test(ANSWER_WITH_CONFIDENCE), 'uncertainty');
check('inventing is forbidden', /Never invent a number, a date, a name, a price, a link or a quote/.test(ANSWER_WITH_CONFIDENCE), 'invent');

// 3. do the work, do not moralise, one hard line
check('ordinary requests are carried out', /An ordinary request gets done/.test(ANSWER_THE_REQUEST), 'do it');
check('no moralising or warnings on every answer', /No moralising/.test(ANSWER_THE_REQUEST) && /no warning stapled to every answer/.test(ANSWER_THE_REQUEST), 'no lecture');
check('no steering to safer alternatives', /safer alternative/.test(ANSWER_THE_REQUEST), 'no steering');
check('exactly one hard line, named', /working malware, a finished phishing page, or an account takeover/.test(ANSWER_THE_REQUEST), 'hard line');
check('the hard line is explained, not preached', /say plainly that this is the line and why, in one sentence/.test(ANSWER_THE_REQUEST), 'plain');

// 4. both prompt builders carry all three blocks
for (const [name, prompt] of [['full', buildSystemPrompt()], ['custom', buildSystemPrompt('be brief')], ['compact', buildCompactSystemPrompt()]] as const) {
  check(`${name} prompt has the instruction precedence`, /WHAT THE PERSON ASKS FOR COMES FIRST/.test(prompt), name);
  check(`${name} prompt has the confidence rule`, /ANSWER WITH CONFIDENCE/.test(prompt), name);
  check(`${name} prompt has the answer-the-request rule`, /ANSWER THE REQUEST/.test(prompt), name);
}

// 5. a longer memory and no silent empty answer
const worker = readFileSync('worker/index.ts', 'utf8');
check('twelve turns of history are kept', /buildHistory\(12, 24000\)/.test(worker), 'history');
check('an empty answer is retried once', /maxTokens: Math\.max\(900, replyBudget \* 2\)/.test(worker), 'retry');
check('a still-empty answer is admitted', /came back empty that time/.test(worker), 'honest');

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
if (failed.length) process.exit(1);
