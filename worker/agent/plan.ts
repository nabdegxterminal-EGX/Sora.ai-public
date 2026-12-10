// The agent loop: plan -> act -> observe -> repeat.
// One LLM call per step. The executors (browser extension, GitHub Actions runner) only carry out
// actions and report what they saw; all the reasoning and every stop condition live here.

import { complete, extractJson } from './llm.ts';
import {
  enqueueAction,
  getTask,
  updateTask,
} from './store.ts';
import { MAX_STEPS } from './types.ts';
import type { AgentAction, AgentObservation, AgentStep } from './types.ts';

const ALLOWED = new Set([
  'navigate',
  'search',
  'open',
  'click',
  'type',
  'press',
  'scroll',
  'read',
  'wait',
  'write',
  'answer',
  'fail',
]);

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** Coerce whatever the model returned into a safe action, or null when it is unusable. */
export function validateAction(raw: any): AgentAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const type = str(raw.type || raw.action, 20).toLowerCase().trim();
  if (!ALLOWED.has(type)) return null;
  switch (type) {
    case 'navigate': {
      const url = str(raw.url, 2000).trim();
      if (!/^https?:\/\//i.test(url)) return null;
      return { type: 'navigate', url };
    }
    case 'search': {
      const query = str(raw.query, 400).trim();
      if (!query) return null;
      return { type: 'search', query };
    }
    case 'open': {
      const index = Number(raw.index);
      if (!Number.isFinite(index) || index < 1) return null;
      return { type: 'open', index: Math.floor(index) };
    }
    case 'click': {
      const target = str(raw.target || raw.text, 200).trim();
      const selector = str(raw.selector, 300).trim();
      if (!target && !selector) return null;
      return { type: 'click', ...(target ? { target } : {}), ...(selector ? { selector } : {}) };
    }
    case 'type': {
      const text = str(raw.text || raw.value, 4000);
      if (!text) return null;
      const target = str(raw.target, 200).trim();
      const selector = str(raw.selector, 300).trim();
      return { type: 'type', text, submit: raw.submit === true, ...(target ? { target } : {}), ...(selector ? { selector } : {}) };
    }
    case 'press': {
      const key = str(raw.key, 30).trim() || 'Enter';
      return { type: 'press', key };
    }
    case 'scroll': {
      const direction = str(raw.direction, 10).toLowerCase() === 'up' ? 'up' : 'down';
      const amount = Number(raw.amount);
      return { type: 'scroll', direction, amount: Number.isFinite(amount) ? Math.min(20, Math.max(1, Math.floor(amount))) : 3 };
    }
    case 'read':
      return { type: 'read' };
    case 'wait': {
      const ms = Number(raw.ms);
      return { type: 'wait', ms: Number.isFinite(ms) ? Math.min(15000, Math.max(200, Math.floor(ms))) : 1500 };
    }
    case 'write': {
      const filename = str(raw.filename, 120).replace(/[^\w.\-\u0600-\u06FF ]+/g, '_').trim() || 'sora-output.txt';
      const content = str(raw.content, 200_000);
      if (!content) return null;
      return { type: 'write', filename, content };
    }
    case 'answer':
      return { type: 'answer', text: str(raw.text || raw.answer, 8000) || 'تم.' };
    case 'fail':
      return { type: 'fail', reason: str(raw.reason, 500) || 'stopped' };
    default:
      return null;
  }
}

function systemPrompt(maxSteps: number, backend: string): string {
  const where =
    backend === 'runner'
      ? 'A headless Chromium on a free GitHub Actions runner. It has no saved logins of any kind.'
      : "The user's own Chrome browser, where they are already signed in to their sites.";
  return `You are Sora's browser agent. You drive a real browser one action at a time to finish the user's task.

Where you are running: ${where}

Reply with exactly ONE JSON object and nothing else. No markdown, no explanation.

Available actions:
{"type":"navigate","url":"https://..."}                      open a page
{"type":"search","query":"..."}                              web search; the observation lists numbered results
{"type":"open","index":3}                                    open result/link number 3 from the last observation
{"type":"click","target":"visible text of the element"}       click by visible text, or {"type":"click","selector":"css"}
{"type":"type","target":"label or placeholder","text":"...","submit":true}
{"type":"press","key":"Enter"}
{"type":"scroll","direction":"down","amount":3}
{"type":"read"}                                               re-read the page after it changed
{"type":"wait","ms":2000}
{"type":"write","filename":"notes.md","content":"..."}        save text or a report as a downloadable file
{"type":"answer","text":"..."}                                finish with the user's answer
{"type":"fail","reason":"..."}                                stop because you truly cannot continue

How to work:
- Dig around. Use search and open links, open several pages when the answer needs it, and go back when a page is useless.
- After every action you get an observation: the page title, URL, visible text, and numbered links. Use those, never invented URLs.
- If the text you need is not in the observation, scroll, click "next page"/"show more", or open a link from the list.
- Logins: if a site needs the user to sign in, do not try. Answer or fail saying the site needs a login.
- Never pay, book, buy, send a message, or delete anything. Reading and collecting information is fine. Filling a form is fine only up to the point of submitting an order or a message.
- Never type into a password field.
- Answer in the same language the user wrote their task in.
- You have at most ${maxSteps} steps; make each one count.`;
}

function historyText(steps: AgentStep[]): string {
  if (!steps.length) return '(nothing yet - this is the first step)';
  const lines: string[] = [];
  for (const s of steps.slice(-8)) {
    const obs = s.observation;
    lines.push(
      `Step ${s.n}: ${JSON.stringify(s.action)}\n  -> ${obs?.ok ? 'ok' : 'failed'}${obs?.url ? ` at ${obs.url}` : ''}${
        obs?.error ? ` error: ${obs.error}` : ''
      }${obs?.note ? ` note: ${obs.note}` : ''}`,
    );
  }
  return lines.join('\n');
}

function observationText(obs?: AgentObservation): string {
  if (!obs) return '(no observation yet)';
  if (!obs.ok) return `FAILED: ${obs.error || 'unknown error'}${obs.url ? ` (at ${obs.url})` : ''}`;
  const parts = [`URL: ${obs.url || ''}`, `TITLE: ${obs.title || ''}`];
  if (obs.note) parts.push(`NOTE: ${obs.note}`);
  if (obs.text) parts.push(`VISIBLE TEXT:\n${obs.text}`);
  if (obs.links?.length) {
    parts.push(`LINKS:\n${obs.links.map((l) => `[${l.index}] ${l.text} -> ${l.href}`).join('\n')}`);
  }
  return parts.join('\n');
}

export interface PlanResult {
  action: AgentAction;
  raw?: string;
}

export async function plan(env: any, task: any, steps: AgentStep[]): Promise<PlanResult> {
  const last = steps[steps.length - 1];
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemPrompt(Number(task.max_steps) || MAX_STEPS, task.backend) },
    {
      role: 'user',
      content: `TASK: ${task.goal}

History so far:
${historyText(steps)}

Latest observation:
${observationText(last?.observation)}

Steps used: ${steps.length} of ${Number(task.max_steps) || MAX_STEPS}.

Reply with the single next action as JSON.`,
    },
  ];

  let text = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    text = await complete(env, messages, { json: true, maxTokens: 900 });
    const action = validateAction(extractJson(text));
    if (action) return { action, raw: text };
    messages.push({ role: 'assistant', content: text.slice(0, 2000) });
    messages.push({
      role: 'user',
      content: 'That was not a valid action. Reply with one JSON object from the action list, nothing else.',
    });
  }
  return { action: { type: 'fail', reason: 'The planner could not produce a valid action.' }, raw: text };
}

function transcriptOf(task: any): AgentStep[] {
  try {
    const parsed = JSON.parse(task.transcript || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function doneMessage(task: any, reason: string): string {
  return `وقفت بعد ${task.step} خطوة. ${reason}`;
}

/**
 * Ask the planner for the next action and apply it: finish the task, save an artifact, or queue
 * the action for an executor. Returns the updated task row plus the action that was queued.
 */
export async function advance(
  env: any,
  db: any,
  taskId: string,
  observation?: AgentObservation,
): Promise<{ task: any; queued: AgentAction | null; actionId?: string }> {
  let task = await getTask(db, taskId);
  if (!task) throw new Error('task not found');
  if (task.status !== 'running') return { task, queued: null };

  const steps = transcriptOf(task);

  if (observation) {
    const last = steps[steps.length - 1];
    if (last) {
      last.observation = observation;
      await updateTask(db, taskId, { transcript: JSON.stringify(steps) });
    }
  }

  // A write action produces the artifact here; no executor round trip needed.
  for (let guard = 0; guard < 4; guard++) {
    const used = steps.length;
    if (used >= Number(task.max_steps || MAX_STEPS)) {
      await updateTask(db, taskId, {
        status: 'failed',
        error: doneMessage(task, 'وصلت لحد الخطوات المسموح.'),
      });
      task = await getTask(db, taskId);
      return { task, queued: null };
    }

    const { action } = await plan(env, task, steps);

    if (action.type === 'answer') {
      await updateTask(db, taskId, { status: 'done', result: action.text, step: steps.length });
      task = await getTask(db, taskId);
      return { task, queued: null };
    }
    if (action.type === 'fail') {
      await updateTask(db, taskId, { status: 'failed', error: action.reason, step: steps.length });
      task = await getTask(db, taskId);
      return { task, queued: null };
    }
    if (action.type === 'write') {
      const artifact = JSON.stringify({ filename: action.filename, content: action.content, at: Date.now() });
      steps.push({
        n: used + 1,
        action: { type: 'write', filename: action.filename, content: `(${action.content.length} chars)` },
        observation: { ok: true, note: `saved ${action.filename}` },
        at: Date.now(),
      });
      await updateTask(db, taskId, { artifact, transcript: JSON.stringify(steps), step: used + 1 });
      task = await getTask(db, taskId);
      continue;
    }

    const actionId = await enqueueAction(db, taskId, used + 1, action);
    steps.push({ n: used + 1, action, at: Date.now() });
    await updateTask(db, taskId, { transcript: JSON.stringify(steps), step: used });
    task = await getTask(db, taskId);
    return { task, queued: action, actionId };
  }

  await updateTask(db, taskId, { status: 'failed', error: 'too many file writes in a row' });
  task = await getTask(db, taskId);
  return { task, queued: null };
}

export function publicTask(task: any) {
  if (!task) return null;
  let steps: AgentStep[] = [];
  try {
    steps = JSON.parse(task.transcript || '[]');
  } catch {
    steps = [];
  }
  let artifact: any = null;
  try {
    artifact = task.artifact ? JSON.parse(task.artifact) : null;
  } catch {
    artifact = null;
  }
  return {
    id: task.id,
    goal: task.goal,
    backend: task.backend,
    status: task.status,
    step: task.step,
    max_steps: task.max_steps,
    result: task.result || '',
    error: task.error || '',
    created_at: task.created_at,
    updated_at: task.updated_at,
    artifact: artifact ? { filename: artifact.filename, bytes: String(artifact.content || '').length } : null,
    steps: steps.map((s) => ({
      n: s.n,
      action: s.action,
      ok: s.observation ? s.observation.ok : null,
      url: s.observation?.url || '',
      error: s.observation?.error || '',
      note: s.observation?.note || '',
    })),
  };
}
