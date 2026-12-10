# Sora agent mode

Sora can take a task in plain words, plan the steps, and carry them out on real websites.

```
 user task
    |
    v
 /agent console  ──>  Worker: agent loop (plan -> act -> observe)  ──>  D1 (tasks, action queue)
                                 |                          ^
                     action      |                          |  observation
                                 v                          |
              ┌──────────────────┴───────────────────┐
              |                                      |
   browser extension (your Chrome,          GitHub Actions runner
   your logins, instant)                    (headless Chromium, no logins,
              |                              free tier, picks up within 30 min)
              └────────────── both use the same action schema ─────────────┘
```

## Pieces

| Path | What it is |
| --- | --- |
| `worker/entry.ts` | Entry point. Routes `/agent` and `/api/agent/*`, then hands everything else to the existing app in `worker/index.ts`. |
| `worker/agent/routes.ts` | HTTP endpoints for the console, the extension, and the runner. |
| `worker/agent/plan.ts` | The loop: prompt, action validation, step limit, artifacts, final answer. |
| `worker/agent/llm.ts` | Planner model calls. Groq first, Gemini as fallback, both free tiers. |
| `worker/agent/store.ts` | D1 tables: `agent_devices`, `agent_pair_codes`, `agent_tasks`, `agent_actions`. |
| `worker/agent/page.ts` | The `/agent` console page (one self-contained HTML page). |
| `worker/agent/extBundle.ts` | Base64 zip of `extension/`, served at `/agent/extension.zip`. |
| `extension/` | Manifest V3 extension: the user's own browser as the executor. |
| `.github/workflows/agent-runner.yml` | The free server-side runner. |
| `scripts/agent-runner.mjs` | Playwright executor used by that workflow. |

Nothing here needs a paid plan, and no new Cloudflare resource is created: it reuses the existing
Worker, the D1 database, and the existing `GROQ_API_KEY` / `GEMINI_API_KEY` secrets.

## Endpoints

Executor (device token, no site cookie):

- `POST /api/agent/pair` `{code, label}` -> `{token}` - a paired browser.
- `POST /api/agent/poll` `{}` -> `{task, actionId, action}` or `{idle:true}`
- `POST /api/agent/observe` `{taskId, actionId, observation}` -> `{task, next, actionId}`
- `POST /api/agent/runner/claim` / `POST /api/agent/runner/observe` - same, for the GitHub runner,
  authenticated with `x-agent-runner-secret`.

Console (site session):

- `GET /agent` - the console.
- `POST /api/agent/devices` - mint a pairing code; `GET` lists devices; `DELETE /api/agent/devices/:id`.
- `POST /api/agent/tasks` `{goal, backend}`; `GET /api/agent/tasks`; `GET /api/agent/tasks/:id`;
  `POST /api/agent/tasks/:id/cancel`; `GET /api/agent/tasks/:id/artifact`.
- `GET /agent/extension.zip` - the extension, ready to unzip and load.

## Action schema

The planner replies with one JSON action per step. Executors implement the same set:

`navigate`, `search`, `open`, `click`, `type`, `press`, `scroll`, `read`, `wait`, `write`, `answer`, `fail`.

`write` and `answer` are handled inside the Worker (no round trip). `write` stores the text as a
downloadable artifact; `answer` ends the task with the reply shown in the console.

Each observation returns the URL, title, up to 6000 characters of visible text, and up to 40 links.
The loop stops after `max_steps` (12 by default) and says why it stopped.

## Enabling the server-side runner (optional, free)

1. Pick a long random secret.
2. Cloudflare dashboard -> Workers & Pages -> `sora` -> Settings -> Variables and Secrets ->
   add secret `AGENT_RUNNER_SECRET` with that value.
3. GitHub -> repo -> Settings -> Secrets and variables -> Actions -> new repository secret
   `AGENT_RUNNER_SECRET` with the same value, and `SORA_WORKER_URL` = `https://sora.sora-ai.workers.dev`.
4. Actions tab -> "Sora agent runner" -> Run workflow.

Until the secret exists, the console keeps the "سيرفر GitHub" option off and says what is missing.
The workflow also wakes every 30 minutes on its own, which is the free-plan-friendly cadence: each
run bills at least a minute, and a private repo gets 2000 free minutes a month.

## Limits that are deliberate

- No passwords: typing into a password field is refused in both executors, and the loop is told to
  stop and report when a site needs a login.
- No purchases or messages: the prompt forbids paying, booking, buying, sending and deleting.
- No cookies or storage leave the browser: executors send visible text and links only.
- The planner gets one action per step, so a runaway task stops at the step limit instead of
  looping forever.
