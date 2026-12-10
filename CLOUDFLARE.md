# Running Sora.ai on Cloudflare Workers

The Express server (`server.ts`) is unchanged and still works for AI Studio / Node.
`worker/index.ts` is the Cloudflare version of the same API; the built UI (`dist/`) is served as static assets.

## Deploy
Connect the repo in Cloudflare (Workers & Pages > Create > Import a repository), or run `npm run cf:deploy`.
Build command: `npm run build`. Deploy command: `npx wrangler deploy`.

## Secrets (Worker > Settings > Variables and Secrets)
APP_PASSWORD (required: the site is locked without it), GROQ_API_KEY, GEMINI_API_KEY, POLLINATIONS_API_KEY, optional AGENT_API_KEY / AGENT_API_URL / AGENT_MODEL,
POLLINATIONS_MODEL, POLLINATIONS_IMAGE_MODEL, GEMINI_IMAGE_MODEL.

## Differences from the Express server
- `/api/scan` uses Workers TCP sockets instead of the Python script. Limits on the free plan: 45 ports per scan,
  6 connections at a time, public IPv4 targets only (hostnames resolved with DNS over HTTPS).
- Gemini is called over REST instead of the SDK.
- Rate limiting is per Worker instance (best effort).
- Password gate: every page and API route needs a login (signed HttpOnly cookie, 7 days, 5 wrong tries per IP then 15 min lockout, best effort per Worker instance; add a Cloudflare rate-limit rule on /login for a hard limit). Change APP_PASSWORD to sign everyone out. `/logout` signs out.
