// HTTP surface for agent mode.
//
// Two entry points, both called from worker/index.ts:
//   handleAgentDeviceApi(req, env, url) -> executor traffic (extension + GitHub Actions runner).
//        Authenticated by device token / runner secret, so it sits before the site login gate.
//   handleAgentUi(req, env, url, session) -> the /agent console and the endpoints it calls.
//        Runs after the site session is established, so it uses the normal login.

import { advance, publicTask } from './plan.ts';
import {
  cancelActions,
  claimNextAction,
  consumePairCode,
  createDevice,
  createPairCode,
  createTask,
  deleteDevice,
  deviceByToken,
  ensureAgentSchema,
  finishAction,
  getTask,
  listDevices,
  listTasks,
  markActionTaken,
  touchDevice,
  updateTask,
} from './store.ts';
import { MAX_STEPS } from './types.ts';
import { agentPage } from './page.ts';
import { EXT_ZIP_BASE64 } from './extBundle.ts';

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-agent-runner-secret',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS },
  });
}

async function readBody(req: Request): Promise<any> {
  const text = await req.text().catch(() => '');
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function bearer(req: Request): string {
  const auth = req.headers.get('authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

function runnerSecret(env: any): string {
  return typeof env?.AGENT_RUNNER_SECRET === 'string' ? env.AGENT_RUNNER_SECRET.trim() : '';
}

/** Executor endpoints. Returns null when the request is not agent-executor traffic. */
export async function handleAgentDeviceApi(req: Request, env: any, url: URL): Promise<Response | null> {
  const path = url.pathname;
  const isPair = path === '/api/agent/pair';
  const isPoll = path === '/api/agent/poll';
  const isObserve = path === '/api/agent/observe';
  const isRunnerClaim = path === '/api/agent/runner/claim';
  const isRunnerObserve = path === '/api/agent/runner/observe';
  if (!isPair && !isPoll && !isObserve && !isRunnerClaim && !isRunnerObserve) return null;

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  await ensureAgentSchema(env.DB);

  if (isPair) {
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    const body = await readBody(req);
    const row = await consumePairCode(env.DB, String(body.code || ''));
    if (!row) return json({ error: 'الكود غلط أو انتهت صلاحيته. اعمل كود جديد من صفحة Sora.' }, 400);
    const device = await createDevice(env.DB, String(row.uid), String(body.label || 'browser'), 'extension');
    return json({ ok: true, deviceId: device.id, token: device.token });
  }

  if (isRunnerClaim || isRunnerObserve) {
    const secret = runnerSecret(env);
    const given = (req.headers.get('x-agent-runner-secret') || '').trim();
    if (!secret) {
      return json(
        {
          error: 'runner_not_configured',
          message:
            'Add AGENT_RUNNER_SECRET to the Worker (Settings > Variables and Secrets) and the same value as a GitHub Actions repository secret, then the server runner works.',
        },
        503,
      );
    }
    if (given !== secret) return json({ error: 'bad runner secret' }, 401);

    if (isRunnerClaim) {
      const claimed = await claimNextAction(env.DB, null, 'runner');
      if (!claimed) return json({ idle: true }, 200);
      const task = await getTask(env.DB, claimed.task_id);
      return json({
        task: { id: task.id, goal: task.goal, step: task.step, max_steps: task.max_steps },
        actionId: claimed.id,
        action: JSON.parse(claimed.action),
      });
    }

    const body = await readBody(req);
    const task = await getTask(env.DB, String(body.taskId || ''));
    if (!task) return json({ error: 'task not found' }, 404);
    if (body.actionId) await finishAction(env.DB, String(body.actionId), 'done');
    const result = await advance(env, env.DB, task.id, normalizeObservation(body.observation));
    if (result.actionId) await markActionTaken(env.DB, result.actionId);
    return json({ task: publicTask(result.task), next: result.queued, actionId: result.actionId || null });
  }

  // Extension endpoints: bearer device token.
  const device = await deviceByToken(env.DB, bearer(req));
  if (!device) return json({ error: 'unknown device. Re-pair from the Sora agent page.' }, 401);
  await touchDevice(env.DB, device.id);

  if (isPoll) {
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    const claimed = await claimNextAction(env.DB, device.uid, device.backend || 'extension');
    if (!claimed) return json({ idle: true }, 200);
    const task = await getTask(env.DB, claimed.task_id);
    return json({
      task: { id: task.id, goal: task.goal, step: task.step, max_steps: task.max_steps },
      actionId: claimed.id,
      action: JSON.parse(claimed.action),
    });
  }

  const body = await readBody(req);
  const task = await getTask(env.DB, String(body.taskId || ''));
  if (!task) return json({ error: 'task not found' }, 404);
  if (task.uid !== device.uid) return json({ error: 'not your task' }, 403);
  if (body.actionId) await finishAction(env.DB, String(body.actionId), 'done');
  const result = await advance(env, env.DB, task.id, normalizeObservation(body.observation));
  if (result.actionId) await markActionTaken(env.DB, result.actionId);
  return json({ task: publicTask(result.task), next: result.queued, actionId: result.actionId || null });
}

function normalizeObservation(raw: any) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'no observation' };
  const links = Array.isArray(raw.links)
    ? raw.links
        .slice(0, 40)
        .map((l: any, i: number) => ({
          index: Number(l?.index) || i + 1,
          text: String(l?.text || '').slice(0, 160),
          href: String(l?.href || '').slice(0, 500),
        }))
        .filter((l: any) => /^https?:\/\//i.test(l.href))
    : [];
  return {
    ok: raw.ok !== false,
    url: String(raw.url || '').slice(0, 800),
    title: String(raw.title || '').slice(0, 300),
    text: String(raw.text || '').slice(0, 6000),
    links,
    error: String(raw.error || '').slice(0, 500),
    note: String(raw.note || '').slice(0, 300),
  };
}

/** Console page + the endpoints it calls. `session` comes from the site login gate. */
export async function handleAgentUi(req: Request, env: any, url: URL, session: any): Promise<Response | null> {
  const path = url.pathname;
  if (path === '/agent') {
    if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 });
    return new Response(agentPage(), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
    });
  }
  if (path === '/agent/extension.zip') {
    const bytes = Uint8Array.from(atob(EXT_ZIP_BASE64), (c) => c.charCodeAt(0));
    return new Response(bytes, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="sora-agent-extension.zip"',
        'Cache-Control': 'no-store',
      },
    });
  }
  if (!path.startsWith('/api/agent/')) return null;
  if (path.startsWith('/api/agent/pair') || path.startsWith('/api/agent/poll') || path.startsWith('/api/agent/observe') || path.startsWith('/api/agent/runner/')) {
    return null;
  }

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  await ensureAgentSchema(env.DB);
  const uid = String(session.uid);

  if (path === '/api/agent/devices' && req.method === 'POST') {
    const pair = await createPairCode(env.DB, uid);
    return json({ ok: true, ...pair });
  }
  if (path === '/api/agent/devices' && req.method === 'GET') {
    const devices = await listDevices(env.DB, uid);
    return json({
      devices: devices.map((d: any) => ({
        id: d.id,
        label: d.label,
        backend: d.backend,
        created_at: d.created_at,
        last_seen: d.last_seen,
        online: !!d.last_seen && Date.now() - Number(d.last_seen) < 120_000,
      })),
    });
  }
  if (path.startsWith('/api/agent/devices/') && req.method === 'DELETE') {
    await deleteDevice(env.DB, uid, decodeURIComponent(path.slice('/api/agent/devices/'.length)));
    return json({ ok: true });
  }

  if (path === '/api/agent/tasks' && req.method === 'POST') {
    const body = await readBody(req);
    const goal = String(body.goal || '').trim();
    if (goal.length < 3) return json({ error: 'اكتب المهمة الأول.' }, 400);
    const backend = body.backend === 'runner' ? 'runner' : 'extension';
    if (backend === 'runner' && !runnerSecret(env)) {
      return json(
        {
          error: 'runner_not_configured',
          message: 'السيرفر مش متظبط لسه: محتاج AGENT_RUNNER_SECRET في إعدادات الـWorker وفي أسرار الريبو. استخدم متصفحك دلوقتي.',
        },
        400,
      );
    }
    const maxSteps = Math.min(20, Math.max(4, Number(body.maxSteps) || MAX_STEPS));
    const task = await createTask(env.DB, { uid, goal, backend, maxSteps });
    try {
      const result = await advance(env, env.DB, task.id);
      return json({ task: publicTask(result.task) });
    } catch (err: any) {
      await updateTask(env.DB, task.id, { status: 'failed', error: String(err?.message || err).slice(0, 400) });
      return json({ task: publicTask(await getTask(env.DB, task.id)) }, 200);
    }
  }
  if (path === '/api/agent/tasks' && req.method === 'GET') {
    return json({ tasks: await listTasks(env.DB, uid) });
  }
  if (path.startsWith('/api/agent/tasks/')) {
    const rest = path.slice('/api/agent/tasks/'.length);
    const [id, suffix] = rest.split('/');
    const task = await getTask(env.DB, id);
    if (!task || task.uid !== uid) return json({ error: 'not found' }, 404);
    if (suffix === 'artifact') {
      let artifact: any = null;
      try {
        artifact = task.artifact ? JSON.parse(task.artifact) : null;
      } catch {
        artifact = null;
      }
      if (!artifact) return json({ error: 'no file for this task' }, 404);
      return new Response(String(artifact.content || ''), {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${String(artifact.filename || 'sora-output.txt').replace(/"/g, '')}"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    if (suffix === 'cancel' && req.method === 'POST') {
      await updateTask(env.DB, id, { status: 'cancelled', error: 'اتلغت.' });
      await cancelActions(env.DB, id);
      return json({ task: publicTask(await getTask(env.DB, id)) });
    }
    return json({ task: publicTask(task) });
  }

  return json({ error: 'not found' }, 404);
}
