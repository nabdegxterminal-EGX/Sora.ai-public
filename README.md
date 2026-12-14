# Sora

Sora is an AI assistant that runs as a website, as an Android app, and as a Chrome extension. It
answers questions with a chain of language models, generates images and short videos, reads
attached pictures and PDFs, turns a brief into a slide deck, keeps a searchable memory of what you
told it, and can drive a browser to do a job on a site you are already signed into.

This repository is the source of the deployed site: a React front end, a Cloudflare Worker that
holds all the server logic, a D1 database for accounts and history, the Android client, and the
browser extension.

It is a public copy of a private working repository. The history is not included, and it is a
mirror rather than the place the project is developed, so pull requests are not the way changes
land. Everything here builds and runs on its own once you supply your own keys.

## Status

Working and in daily use: chat, images, memory, chat history, PDF reading, research, slide decks,
code answers, the security chat, voice input and output, and the Android app.

Rough or conditional: video generation depends on a free trial engine and is often busy; photo
editing needs a Cloudinary account; the security tools that look up a domain or a URL need
VirusTotal and urlscan keys; agent mode needs a paired executor (the extension, or the GitHub
Actions runner) before it can do anything; the Android app is distributed as an APK download, not
through Play.

The whole thing is built to run on free tiers. Where a free allowance runs out, the app says so in
plain words and stops rather than spending money, because the deployment this was written for has
no payment method attached.

## Architecture

Four pieces, one backend:

```
browser app (React + Vite)          Android app (Kotlin)
        |                                   |
        +---------------+-------------------+
                        |
                 Cloudflare Worker  (worker/)
                        |
        +---------------+----------------+-----------------+
        |                                |                 |
   D1 database                    model providers     Workers AI binding
 (accounts, chats,                (chat, code,        (vision fallback,
  memory, budgets)                 images, video)      image models)
```

- **Web front end**: `src/`, built by Vite into `dist/`, served by the Worker as static assets.
- **Backend**: `worker/`, a Cloudflare Worker. It serves the built assets, the login pages, and the
  whole JSON API, and it holds the only code that talks to a model provider.
- **Database**: one D1 database (SQLite). Accounts, sessions, chats, memories, usage counters,
  budgets, agent tasks, uploaded image and video rows.
- **Android app**: `android/`, a Kotlin app that speaks to the same Worker over the same API.
- **Browser extension**: `extension/`, a Manifest V3 extension that lets Sora run a task in your
  own browser tab.
- **Agent runner**: `.github/agent-runner.example.yml`, a scheduled GitHub Actions job that
  executes queued agent tasks with headless Chromium, for people who are not running the
  extension. It ships as an example: copy it to `.github/workflows/agent-runner.yml` and add
  the two repository secrets it names before it runs.

`server.ts` is an Express version of the same API for local work outside Cloudflare. The Worker is
what the live site runs.

## How a request flows

Chat is the clearest example, and every other feature follows the same path.

1. **The client sends the message.** The React app posts to `/api/chat` with the message, a short
   slice of history, the chosen mode, and any attachments. The request carries the session cookie.
2. **The Worker checks the session.** `/api/session` and every `/api/*` route read the signed
   `sora_session` cookie, verify it against `APP_PASSWORD`, and confirm the account still exists
   and is not suspended. Anonymous callers get 401, and only a small allowlist of guest routes is
   reachable without a session.
3. **The Worker picks the engine order.** The engine you chose goes first. After it, the Worker
   orders the rest by what the message is: a picture has to go to Gemini or the Workers AI vision
   model, because the text-only engines cannot see it. An engine whose key is missing, or whose
   daily or monthly allowance is spent, is skipped without being called.
4. **The Worker calls the provider.** Each provider has its own module (`worker/`), so the API
   shape, the key, and the failure handling live in one place per engine.
5. **The reply streams back.** For streaming requests the Worker returns server-sent events,
   `data: {"delta": "..."}` per chunk and a final `{"done": true, "model": ..., "provider": ...}`.
   Non-streaming requests get one JSON reply.
6. **The result is stored.** The chat row and its messages go into D1, the usage counter goes up,
   and the model that answered is recorded so the health view can show it.
7. **If every engine fails** the app says "No engine could answer that just now" and nothing else.
   Engine names and error codes stay in the Worker log. The app never invents an answer, and never
   shows a raw provider error to the person using it.

Attachments go up as base64 in the request. PDFs are parsed in the Worker (`worker/pdf.ts`),
images are read by a vision model, and the text that comes out is what the model sees.

## Repository map

```
worker/            the backend: every route, the model calls, D1 access, auth
src/               the React front end
components/        shared React components used by src/
android/           the Kotlin Android app
extension/         the Chrome extension (manifest v3)
public/            static files the site serves (logo, fonts, .well-known)
scripts/           build helpers: extension build, APK publish, launcher icons
tests/             the Node test files, one per feature area
design/            design notes and reference material
.github/           the scheduled agent runner workflow
server.ts          Express version of the API, for local development
wrangler.jsonc     Worker configuration: D1 binding, assets, Workers AI
firebase-applet-config.json   Firebase web config (placeholders in this copy)
firestore.rules    Firestore rules for the optional client-side profile store
```

Inside `worker/`, the files worth knowing:

| File | What it does |
| --- | --- |
| `entry.ts` | Worker entry point. Agent routes are answered here first, everything else goes to `index.ts`. |
| `index.ts` | The router and the chat pipeline: session checks, engine order, streaming, images, video, speech, photo edit, link and site checks, port scan. |
| `auth.ts` | Sign-in, sign-up, sessions, password reset, the login pages, the Firebase ID token exchange. |
| `db.ts` | D1 access and the schema. Tables are created on first use, so a fresh database needs only the binding. |
| `codermode.ts` | `/api/coder`: code answers, with a measured model order and a fallback chain. |
| `cyber.ts` | `/api/cyber`: the security chat, owner-only, with a longer answer budget and a fixed system prompt. |
| `deck.ts` | `/api/deck`: a brief becomes a slide deck, rendered to PDF. |
| `pdf.ts` | PDF text extraction, chunking and search. |
| `memory.ts` | The memory store: what Sora remembers about you, and the recall query. |
| `research.ts` | `/api/research`: a question becomes a short sourced brief. |
| `budget.ts` | The daily free-allowance accounting for the Workers AI image models. |
| `freemodel.ts` | The client for the model service behind Coder and Cyber. |
| `bazaarlink.ts` | A second free model client, kept for the fallback path. |
| `video.ts` | The video tab's rules: what the engine is asked for, and how a failure becomes a plain message. |
| `agent/` | Agent mode: pairing, task queue, observations, the UI at `/agent`. |
| `labs.ts`, `design.ts`, `extras.ts`, `connections.ts`, `security.ts`, `linkcheck.ts`, `urlAnalyzer.ts` | Feature routes, one file each. |

The main route groups on the Worker: `/api/chat`, `/api/image`, `/api/video`, `/api/speech`,
`/api/photo`, `/api/chats`, `/api/memory`, `/api/pdf`, `/api/deck`, `/api/design`, `/api/research`,
`/api/coder`, `/api/code`, `/api/cyber`, `/api/labs`, `/api/agents`, `/api/connections`,
`/api/security`, `/api/link-check`, `/api/site-check`, `/api/scan`, `/api/health`,
`/api/model-status`, `/api/agent/*`, plus the pages `/login`, `/signup`, `/forgot`, `/reset`,
`/logout`, `/admin`, `/feedback`, `/agent`, and `/s/<id>` for a shared chat.

## The model chain

Chat tries engines in this order:

1. **Groq** for ordinary chat. The fastest of the free options, and the default.
2. **Google Gemini** for anything with a picture attached, and as a chat fallback.
3. **Pollinations** for chat and images.
4. **An OpenAI-compatible endpoint** you point at yourself (`AGENT_API_URL` / `AGENT_MODEL`), off
   unless configured.
5. **Cloudflare Workers AI** through the `AI` binding, used for the vision fallback and for image
   models. This runs inside the Worker, so it needs no key, only the binding.

Code answers (`/api/coder`) and the security chat (`/api/cyber`) use a different service with its
own monthly free allowance, and try a fixed list of models in a measured order. When one model is
out, the next answers. When all of them are out, the reply says the allowance is gone.

Images have their own order and their own daily budget. Video uses a separate engine on a free
trial. Both fail closed: if the next step would spend money, the request stops and the person is
told why.

## Storage

One D1 database, `sora-auth` by default. The tables are created by `ensureSchema()` in
`worker/db.ts` on first use. The ones that matter:

- `users`, `accounts`: who signed up, what they are allowed to do.
- `chats`, `chat_messages`, `chat_shares`, `deleted_chats`: conversation history and public share
  links.
- `memories`, `deleted_memories`: what Sora remembers.
- `usage`, `rate_hits`, `signup_ips`, `ai_budget`: quotas, throttling and the daily image budget.
- `revoked_sessions`: sessions that were signed out everywhere.
- `connections`, `external_mode`, `external_providers`: the connections feature.
- `lab_*`, `pdf_*`, `user_images`, `user_videos`, `feedback`, `owner_grants`, `provider_health`,
  `security_cache`, `agent_*`: one group per feature.

## Running it locally

You need Node 20 or newer.

```bash
npm install
cp .env.example .env      # then fill in the keys you have
npm run dev               # Express version on http://localhost:3000
```

`npm run dev` runs `server.ts` through `tsx`, which is the quickest way to work on the API without
Cloudflare. To run the real Worker locally instead:

```bash
npm run build             # builds the front end into dist/
npm run cf:dev            # wrangler dev, serves dist/ and the Worker
```

`wrangler dev` gives you a local D1 database. The schema creates itself the first time a route
needs it.

The smallest useful set of keys is one chat provider: `GROQ_API_KEY` or `GEMINI_API_KEY`. Images
work without a key on the Workers AI binding when you deploy; locally they need a provider key.
Everything else is optional, and the feature that needs a missing key stays off instead of
breaking.

## Deploying

```bash
npx wrangler login
npx wrangler d1 create sora-auth        # copy the database id into wrangler.jsonc
npm run cf:deploy                        # builds dist/ and runs wrangler deploy
```

Before the first deploy, put your own values in:

- `wrangler.jsonc`: replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` with the id from
  `wrangler d1 create`.
- `firebase-applet-config.json`, `worker/auth.ts`, and the Android client: replace the Firebase
  placeholders with your own project. The site will not sign anyone in until you do.
- `worker/owner.ts`: replace `REPLACE_WITH_YOUR_FIREBASE_UID` with your own account id if you want
  the owner-only features.

Secrets go in as Worker secrets, never in the repo:

```bash
npx wrangler secret put APP_PASSWORD
npx wrangler secret put GROQ_API_KEY
# and any of: GEMINI_API_KEY, POLLINATIONS_API_KEY, FREEMODEL_API_KEY, AGNES_API_KEY,
#             FIREBASE_API_KEY, FIREBASE_PROJECT_ID, VT_API_KEY, URLSCAN_API_KEY,
#             CLOUDINARY_*, AGENT_API_KEY, AGENT_RUNNER_SECRET
```

`APP_PASSWORD` is what signs the session cookie, and the site is locked without it. Changing it
signs everyone out.

## The Android app

`android/` is a Kotlin app that talks to the same Worker. It needs the Android SDK and a JDK 17:

```bash
cd android
./gradlew assembleRelease
```

Release builds read the keystore path and both passwords from `android/local.properties`, which is
not in this repository, and the keystore itself is excluded by `.gitignore`. Without them, build a
debug APK, or point the signing config at your own key.

`scripts/publish-apk.sh <apk>` is how a build becomes the site's download: it reads the version and
the hash out of the APK, writes `public/sora-android.apk` and `public/sora-apk.json` together, so
the in-app "check for updates" cannot drift from the file people download.

## The browser extension

`extension/` is Manifest V3. It pairs with the site with a short code, takes one queued task at a
time, and runs it in your own browser, which means it works on sites you are already signed into
and Sora never sees your passwords. It starts with no site access at all: the first time a task
needs a site, it stops and asks, and you grant that one site from the popup.

`node scripts/build-ext.mjs` zips the folder into `worker/agent/extBundle.ts`, which is what
`/agent/extension.zip` serves. Load the unzipped folder from `chrome://extensions` with developer
mode on. `extension/README.md` has the step-by-step.

## Tests

The tests are plain Node scripts, one per feature area, run through `esbuild`. They check behaviour,
not snapshots: the engine order, the failure messages, the session rules, the route prefixes.

```bash
npm run test:bundle    # the Worker bundles cleanly (catches a bad import)
npm run test:names     # no undefined names in the Worker (catches a missing export)
npm run test:syntax
npm run test:coder     # and the rest: test:image, test:deck, test:video, test:memory,
                       # test:session, test:reset, test:owner, test:extension, test:photo,
                       # test:pdf, test:research, test:linkcheck, test:bazaar, test:freemodel,
                       # test:attach, test:vision, test:voice, test:design, test:agents, test:sw
```

`test:bundle` and `test:names` are the two that matter most. A merge that quietly drops an import
still type-checks in places and still passes unit tests, and then the deployed Worker throws on
that route.

## What is not in this repository

- **No keys, no secrets, no account identifiers.** The Firebase config, the D1 database id, the
  owner account id, the feedback address and the sample account ids in the tests are all
  placeholders. Bring your own.
- **No build output.** `dist/`, `node_modules/`, Gradle build directories and the release APK are
  excluded. The APK is published on the site, not in git.
- **No private history.** This is a single export of the current source.

The two Tesseract language files at the root (`eng.traineddata`, `ara.traineddata`) are kept
because the PDF and image text features load them at build time.

## Licence

No licence is granted. The code is public so it can be read and reviewed. Ask the owner before you
reuse it.
