// Worker entry point for Sora.
//
// Agent mode lives in its own module so the chat app in worker/index.ts stays untouched:
// every request passes through here first, agent routes are answered here, and everything else is
// handed to the existing worker unchanged.

import worker from './index.ts';
import { readSession, sessionUsable } from './auth.ts';
import { handleAgentDeviceApi, handleAgentUi } from './agent/routes.ts';

function sessionSecret(env: any): string {
  return String(env?.APP_PASSWORD || '').trim();
}

function unauthorized(): Response {
  return new Response(JSON.stringify({ error: 'Authentication required.' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(req: Request, env: any, ctx: any): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const isAgentApi = path.startsWith('/api/agent/');
    const isAgentPage = path === '/agent' || path === '/agent/extension.zip';

    if (isAgentApi || isAgentPage) {
      // Executors (paired browser, GitHub runner) authenticate with their own token/secret.
      const device = await handleAgentDeviceApi(req, env, url).catch(() => null);
      if (device) return device;

      // Everything else on /agent uses the normal site login.
      const secret = sessionSecret(env);
      let session: any = null;
      if (secret) {
        try {
          session = await readSession(req, secret);
          if (session && !(await sessionUsable(env.DB, session))) session = null;
        } catch {
          session = null;
        }
      }
      if (!session) {
        if (isAgentApi) return unauthorized();
        return new Response(null, {
          status: 302,
          headers: { Location: `/login?next=${encodeURIComponent(path)}`, 'Cache-Control': 'no-store' },
        });
      }
      const ui = await handleAgentUi(req, env, url, session);
      if (ui) return ui;
    }

    // The Worker type declares two arguments; the runtime passes ExecutionContext as the third.
    return (worker.fetch as (r: Request, e: unknown, c: unknown) => Promise<Response>)(req, env, ctx);
  },
};
