import { readFileSync } from 'fs';
import { AGENT_ROLES, roleInstruction, stepMessages, finalOf, stepTitle, type AgentStep } from '../worker/agents';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. three roles, in the order they run
check('there are three roles', AGENT_ROLES.length === 3 && AGENT_ROLES.join(',') === 'planner,builder,critic', AGENT_ROLES.join(','));

// 2. each role is told its own job, and only its own
check('the planner plans and writes no code yet', /Break the task/.test(roleInstruction('planner')) && /No code yet/.test(roleInstruction('planner')), 'planner');
check('the builder writes it in full', /every file in full/.test(roleInstruction('builder')), 'builder');
check('the builder must not claim it ran', /never claim you ran anything/.test(roleInstruction('builder')), 'builder honesty');
check('the critic reviews and fixes', /what is wrong, missing or would break/.test(roleInstruction('critic')) && /corrected final result/.test(roleInstruction('critic')), 'critic');

// 3. each step sees the task and what came before, in the asked-for language
const prior: AgentStep[] = [{ role: 'planner', title: 'The plan', text: '1. make a page' }];
const msgs = stepMessages('builder', 'a hello page', prior, 'Arabic');
const joined = msgs.map((m) => m.content).join('\n');
check('the task is in the prompt', joined.includes('a hello page'), 'task');
check('the earlier step is carried forward', joined.includes('1. make a page'), 'prior');
check('the answer language is passed', /Answer in Arabic/.test(joined), 'language');
const first = stepMessages('planner', 'a hello page', [], '');
check('the planner starts with no prior text', !first[1].content.includes('What came before'), 'clean start');

// 4. the final answer is the critic's, or the builder's before the critic runs
const builderOnly: AgentStep[] = [{ role: 'builder', title: 'The work', text: 'done' }];
check('the final answer falls back to the work', finalOf(builderOnly) === 'done', finalOf(builderOnly));
const withCritic: AgentStep[] = [...builderOnly, { role: 'critic', title: 'The review', text: 'fixed' }];
check('the final answer is the review when there is one', finalOf(withCritic) === 'fixed', finalOf(withCritic));
check('an empty critic does not erase the work', finalOf([...builderOnly, { role: 'critic', title: 'The review', text: '  ' }]) === 'done', 'fallback');

// 5. the screen names each part plainly
check('each step has a plain title', stepTitle('planner') === 'The plan' && stepTitle('critic') === 'The review', stepTitle('planner'));

// 6. the worker refuses to build on a missing plan, and says what ran when one step fails
const src = readFileSync('worker/agents.ts', 'utf8');
check('no plan means nothing is built on a guess', /nothing was built on a guess/.test(src), 'honest');
check('a failed step reports what ran', /What is above is everything that ran/.test(src), 'partial');
check('the route is wired', /pathname\.startsWith\('\/api\/agents'\)/.test(readFileSync('worker/index.ts', 'utf8')), 'route');

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
if (failed.length) process.exit(1);
