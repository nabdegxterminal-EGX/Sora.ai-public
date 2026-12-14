// Multi-Agent: three roles work the same task in order, and he sees each one's part.
// The planner breaks it down, the builder does the work, the critic finds what is wrong and the
// final answer is the critic's fix. Three model calls, no hidden step, nothing claimed as run.
import type { D1Db } from './db.ts';
import { queryGroqChat } from '../src/server/groqClient.ts';
import type { GroqChatMessage } from '../src/server/groqClient.ts';

export const AGENT_ROLES = ['planner', 'builder', 'critic'] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

export interface AgentStep {
  role: AgentRole;
  title: string;
  text: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

/** What each role is told. Short on purpose: three long prompts would cost more than the work. */
export function roleInstruction(role: AgentRole): string {
  if (role === 'planner') {
    return 'You are the planner. Break the task into the fewest steps that actually get it done. ' +
      'Number them. Say what the finished result must contain. No code yet, no essay: at most 8 short lines.';
  }
  if (role === 'builder') {
    return 'You are the builder. Do the work the plan describes and produce the result itself. ' +
      'Write every file in full with its path on the first line inside a fenced block when code is asked for. ' +
      'No placeholders, no TODOs, and never claim you ran anything.';
  }
  return 'You are the critic. Read the plan and the result. Say plainly what is wrong, missing or would break, ' +
    'then give the corrected final result in full, ready to use. If it is already right, say so and repeat it unchanged. ' +
    'Never invent facts or claim the code was run.';
}

export function stepMessages(role: AgentRole, task: string, prior: AgentStep[], language: string): GroqChatMessage[] {
  const context = prior.map((s) => `${s.role.toUpperCase()}:\n${s.text}`).join('\n\n');
  return [
    { role: 'system', content: roleInstruction(role) + (language ? ` Answer in ${language}.` : '') },
    { role: 'user', content: `Task: ${task}` + (context ? `\n\nWhat came before:\n${context}` : '') },
  ];
}

/** The final answer is the critic's text; before that, the builder's. */
export function finalOf(steps: AgentStep[]): string {
  const critic = steps.find((s) => s.role === 'critic');
  if (critic && critic.text.trim()) return critic.text.trim();
  const builder = steps.find((s) => s.role === 'builder');
  return builder ? builder.text.trim() : '';
}

const TITLES: Record<AgentRole, string> = { planner: 'The plan', builder: 'The work', critic: 'The review' };
export function stepTitle(role: AgentRole): string {
  return TITLES[role];
}

async function runAgents(req: Request, env: { DB: D1Db; GROQ_API_KEY?: string }): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { task?: string; language?: string } | null;
  const task = String(body?.task || '').trim().slice(0, 1500);
  if (task.length < 6) return json({ error: 'Describe the task first.' }, 400);
  const apiKey = (env.GROQ_API_KEY || '').trim();
  if (!apiKey) return json({ ok: true, steps: [], final: '', note: 'The model is not set up, so no agent ran.' });

  const language = String(body?.language || '');
  const steps: AgentStep[] = [];
  for (const role of AGENT_ROLES) {
    try {
      const result = await queryGroqChat(stepMessages(role, task, steps, language), apiKey, 45000, undefined, role === 'planner' ? 600 : 2000);
      const text = String(result.reply || '').trim();
      steps.push({ role, title: stepTitle(role), text });
      // A planner that failed leaves nothing to build from: stop rather than invent a plan.
      if (role === 'planner' && !text) {
        return json({ ok: true, steps, final: '', note: 'The planner did not answer, so nothing was built on a guess.' });
      }
    } catch (err) {
      return json({
        ok: true,
        steps,
        final: finalOf(steps),
        note: 'The ' + role + ' failed (' + (err instanceof Error ? err.message : 'unknown error') + '). What is above is everything that ran.',
      });
    }
  }
  return json({ ok: true, steps, final: finalOf(steps) });
}

export async function handleAgentsApi(
  req: Request,
  env: { DB: D1Db; GROQ_API_KEY?: string },
  session: { uid: string },
  url: URL,
): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/agents')) return null;
  if (url.pathname === '/api/agents/run' && req.method === 'POST') return await runAgents(req, env);
  return json({ error: 'Not found' }, 404);
}
