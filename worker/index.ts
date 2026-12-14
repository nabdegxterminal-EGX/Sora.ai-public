// Cloudflare Worker entry: serves the same /api/* routes as server.ts.
// The built UI (dist/) is served by Workers Static Assets; only /api/* reaches this code.
import { connect } from 'cloudflare:sockets';
import { normalizeChatAttachments, buildAttachmentContext } from '../src/server/attachments.ts';
import {
  SPEECH_STT_MODEL,
  SPEECH_TTS_MODEL_AR,
  clipName,
  SPEECH_MAX_CHARS,
  SPEECH_MAX_AUDIO_BYTES,
  SPEECH_CALLS_PER_DAY,
  SPEECH_NO_KEY,
  SPEECH_DAY_LIMIT,
  speechFailure,
  ttsBody,
} from './speech.ts';
import {
  PHOTO_MAX_BYTES,
  PHOTO_EDITS_PER_DAY,
  PHOTO_NOT_ON,
  PHOTO_TOO_BIG,
  PHOTO_UNAVAILABLE,
  PHOTO_DAY_LIMIT,
  PHOTO_NOT_A_PICTURE,
  photoKeys,
  signParams,
  uploadEndpoint,
  downloadEndpoint,
  basicAuth,
  transformationFor,
  countsFor,
  photoPublicId,
  photoByteSize,
  base64Payload,
  mimeOf,
} from './cloudinary.ts';
import { queryGroqChat, getAvailableGroqModel, buildSystemPrompt, buildCompactSystemPrompt, openGroqStream } from '../src/server/groqClient.ts';
import { readHealth, recordResult, isTrusted } from './providerHealth.ts';
import { handleAgentsApi } from './agents.ts';
import { handleDesignApi } from './design.ts';
import { handleDeckApi } from './deck.ts';
import { extractMemory, addMemory, memoryContext, handleMemoryApi } from './memory.ts';
import { handleResearchApi } from './research.ts';
import { handleCodingApi } from './coding.ts';
import { normalizeChatMode, modePrefix, normalizeModelMode, modelModePrefix, resolveModelMode } from '../src/server/chatModes.ts';
import { webSearch, readPage, buildWebBlock, type Source } from './search.ts';
import { extractUrls, readLink, buildLinkBlock, linkFix } from './linkfetch';
import { checkLink } from './linkcheck';
import type { GroqChatMessage } from '../src/server/groqClient.ts';
import { readSession, sessionUsable, sessionCookieFor, langOf, configureFirebase, handleAuthPage, handleSignIn, handleSignUp, handleOwner, handleLogout, misconfigured, checkQuota } from './auth.ts';
import { handleReset } from './reset.ts';
import { deleteChatResponse } from './chatDelete.ts';
import type { D1Db } from './db.ts';
import { handleConnectionsApi } from './connections.ts';
import { handleSecurityApi } from './security.ts';
import { handleExternalApi, runChain } from './external.ts';
import { drawArabicText } from './artext.ts';
import { ensureSchema, ensureSessionEpoch, findUserById, getAccount, upsertAccount, listChats, saveChat, getChat, deleteChat, hitLimit } from './db.ts';
import { verifyIdToken } from './firebase.ts';
import { DAILY_NEURONS, NEURON, kleinNeurons, schnellNeurons, planAttempts, readBudget, spend, spendQuietly, canAfford, msUntilReset, allowanceMessage, editUnavailable, type BudgetState, type Engine } from './budget.ts';
import { logoResponse } from './logo.ts';
import { seoRoute } from './seo.ts';
import { pwaRoute } from './pwa.ts';
import { handleAdminPage, handleAdminAction, handleAdminApi, suspendedPage } from './admin.ts';
import { handleExtrasApi, handleSharedChat, videoPending, videoFinish, videoFail } from './extras.ts';
import { limitUsed } from './db.ts';
import {
  VIDEO_MODEL,
  VIDEO_SECONDS,
  VIDEO_SIZE,
  VIDEO_ASPECT,
  VIDEO_BUSY,
  VIDEO_UNAVAILABLE,
  VIDEO_FAILED,
  VIDEO_DAY_LIMIT,
  videoCreateFailure,
  videoStatusFailure,
} from './video.ts';
import { handleFeedbackApi, handleFeedbackPage, handleFeedbackDelete } from './feedback.ts';
import { handleIntentApi, stripBakedText } from './intent.ts';
import { cutRepetition } from './repeat.ts';
import { classifyTask, orderBuiltInEngines, type Task } from './route.ts';
import { handleLabsApi } from './labs.ts';
import { handlePdfApi } from './pdf.ts';
import { consumeGuestMessage, createGuest, guestRemaining, guestTrialEnd, readGuest, GUEST_LIMITS } from './guest.ts';
import { VOICE_INSTRUCTION } from './voice.ts';
import { analyzeUrl } from './urlAnalyzer.ts';
import { bazaarChat, bazaarChatAny } from './bazaarlink.ts';
import { freemodelChatAny } from './freemodel.ts';
import { handleCoderApi } from './codermode.ts';
import { handleCyberApi } from './cyber.ts';
import { ADMIN_DAILY_CHAT_MULTIPLIER, ADMIN_MODEL_ORDER, ADMIN_PER_MINUTE, ADMIN_REPLY_BUDGET, OWNER_IDENTITY, OWNER_MODEL_ORDER, OWNER_REPLY_BUDGET, isOwnerAccount, isOwnerUid, ownerUids, roleOf } from './owner.ts';
export interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  AI?: { run: (model: string, input: Record<string, unknown>) => Promise<any> };
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_IMAGE_MODEL?: string;
  AGENT_API_KEY?: string;
  AGENT_API_URL?: string;
  AGENT_MODEL?: string;
  POLLINATIONS_API_KEY?: string;
  POLLINATIONS_MODEL?: string;
  POLLINATIONS_IMAGE_MODEL?: string;
  AIHORDE_API_KEY?: string;
  AIHORDE_MODEL?: string;
  AGNES_API_KEY?: string;
  APP_PASSWORD?: string;
  FIREBASE_API_KEY?: string;
  FIREBASE_PROJECT_ID?: string;
  OWNER_EMAILS?: string;
  VT_API_KEY?: string;
  URLSCAN_API_KEY?: string;
  DB: D1Db;
}

type ProviderId = 'groq' | 'agent' | 'pollinations' | 'gemini';
type ChatResult = { reply: string; model: string; usage?: any };

const DAILY_CHAT = 150; // per account, per UTC day
// A message is not capped on our side. One model call carries up to 120k characters (about 30k
// tokens), so a 100k-character paste goes in whole. Anything past that is read in parts and the
// reply says so; past 24 parts the request is refused with the real number instead of trimming.
const LONG_MESSAGE_CHARS = 120000;
const LONG_MESSAGE_MAX_PARTS = 24;
const LONG_MESSAGE_BATCH = 4; // parts read at once, so a huge paste does not take minutes
const DAILY_IMAGE = 20; // per account, per UTC day
const DAILY_VIDEO = 20; // per account, per UTC day
// Klein 4B is the primary engine: it makes a picture and it edits one he sends, and it is billed per
// tile with no step charge, so a 1024x1024 picture costs about 104 of the 10,000 free neurons a day.
// FLUX.2 [dev] at 12 steps cost about 1,800 for the same picture: five pictures a day.
const IMAGE_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const IMAGE_MODEL_CHEAP = '@cf/black-forest-labs/flux-1-schnell'; // fallback, and the cheap path
const CHEAP_STEPS = 4;
// The vision model is llama 3.2 now: llava-1.5-7b-hf is deprecated on Workers AI (11/20/2026).
const VISION_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
const AIHORDE_BASE = 'https://aihorde.net/api/v2';
const AIHORDE_MODEL = 'Flux.1-Schnell fp8 (Compact)'; // works on the anonymous key, no account needed
const AIHORDE_MAX_WAIT = 20; // seconds of predicted queue wait worth sitting through
const AIHORDE_BUDGET_MS = 22000; // hard cap on submit-and-poll, so a slow queue falls through
const POLLINATIONS_BASE = 'https://gen.pollinations.ai';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
// The free tier gives 20 requests a day per model, so the model id matters: gemini-4-hydrogen was
// spent after a handful of calls, while this one has its own daily allowance and answers in ~2s.
const GEMINI_CHAT_MODEL = 'gemini-3.5-flash';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });

// Best-effort per-isolate rate limiter (each Worker isolate keeps its own counters).
const hits = new Map<string, number[]>();
function limited(name: string, ip: string, max: number, windowMs: number): boolean {
  const key = `${name}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) || []).filter(t => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (v.every(t => now - t > 10 * 60 * 1000)) hits.delete(k);
  }
  return false;
}
const tooMany = () => json({ error: 'Too many requests. Slow down and try again shortly.' }, 429);

async function readJson(req: Request): Promise<any> {
  try {
    const body = await req.json();
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

function keys(env: Env) {
  const groq = env.GROQ_API_KEY?.trim() || '';
  const gemini = env.GEMINI_API_KEY?.trim() || '';
  const agent = env.AGENT_API_KEY?.trim() || '';
  const pol = env.POLLINATIONS_API_KEY?.trim() || '';
  const agnes = env.AGNES_API_KEY?.trim() || '';
  const agentUrl = env.AGENT_API_URL?.trim() || '';
  return {
    groqKey: groq,
    geminiKey: gemini,
    agentKey: agent,
    polKey: pol,
    isGroq: (groq.startsWith('gsk_') || groq.length > 25) && !groq.startsWith('MY_'),
    isGemini: gemini.length > 20 && !gemini.startsWith('MY_'),
    isAgent: agent.length > 10 && !agent.startsWith('MY_'),
    isPol: pol.length > 8 && !pol.startsWith('MY_'),
    agnesKey: agnes,
    isAgnes: agnes.length > 10 && !agnes.startsWith('MY_'),
    agentUrl: agentUrl.startsWith('https://') ? agentUrl : 'https://api.openai.com/v1/chat/completions',
    agentModel: env.AGENT_MODEL?.trim() || 'gpt-4o-mini',
    polModel: env.POLLINATIONS_MODEL?.trim() || 'openai',
    polImageModel: env.POLLINATIONS_IMAGE_MODEL?.trim() || 'flux',
    imageModel: env.GEMINI_IMAGE_MODEL?.trim() || 'gemini-3.1-flash-lite-image',
  };
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

// ---------- /api/model-status, /api/health ----------
async function modelStatus(env: Env): Promise<Response> {
  const k = keys(env);
  let groqModelName = 'llama-3.3-70b-versatile';
  if (k.isGroq) {
    try {
      groqModelName = await getAvailableGroqModel(k.groqKey);
    } catch {
      // keep default
    }
  }
  return json({
    groqAvailable: k.isGroq,
    geminiAvailable: k.isGemini,
    agentAvailable: k.isAgent,
    agentModel: k.agentModel,
    pollinationsAvailable: k.isPol,
    pollinationsModel: k.polModel,
    imageAvailable: k.isGemini || k.isPol,
    // What the model sheet may offer: heavy needs the agent provider, the rest have a key today.
    modes: { fast: k.isGroq || k.isGemini, expert: k.isGemini || k.isGroq, heavy: k.isAgent, build: k.isGemini || k.isGroq, auto: k.isGroq || k.isGemini },
    primaryModel: k.isGroq ? groqModelName : k.isAgent ? k.agentModel : k.isPol ? k.polModel : k.isGemini ? GEMINI_CHAT_MODEL : 'llama-3.3-70b-versatile',
    provider: k.isGroq ? 'Groq' : k.isAgent ? 'AI Agent API' : k.isPol ? 'Pollinations' : k.isGemini ? 'Google Gemini' : 'Nova Intelligence',
  });
}

function health(env: Env): Response {
  const k = keys(env);
  return json({
    status: 'ok',
    runtime: 'cloudflare-workers',
    groqConfigured: k.isGroq,
    geminiConfigured: k.isGemini,
    agentConfigured: k.isAgent,
    pollinationsConfigured: k.isPol,
    imageConfigured: k.isGemini || k.isPol,
    model: k.isGroq ? 'llama-3.3-70b-versatile' : k.isAgent ? k.agentModel : GEMINI_CHAT_MODEL,
  });
}

// ---------- streaming helpers ----------
async function* sseDeltas(res: Response, kind: 'openai' | 'gemini'): AsyncGenerator<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const j = JSON.parse(payload);
        const t =
          kind === 'gemini'
            ? (j?.candidates?.[0]?.content?.parts ?? []).map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('')
            : j?.choices?.[0]?.delta?.content;
        if (typeof t === 'string' && t) yield t;
      } catch {
        // partial or non-JSON line: skip
      }
    }
  }
}

// Drops <think>...</think> blocks some reasoning models put in their output, even when split across chunks.
function makeThinkFilter() {
  let buf = '';
  let inThink = false;
  return (chunk: string, flush: boolean): string => {
    buf += chunk;
    let out = '';
    for (;;) {
      if (inThink) {
        const i = buf.indexOf('</think>');
        if (i < 0) {
          buf = flush ? '' : buf.slice(-8);
          return out;
        }
        buf = buf.slice(i + 8).replace(/^\s+/, '');
        inThink = false;
        continue;
      }
      const i = buf.indexOf('<think>');
      if (i >= 0) {
        out += buf.slice(0, i);
        buf = buf.slice(i + 7);
        inThink = true;
        continue;
      }
      const keep = flush ? 0 : 6;
      const cut = Math.max(0, buf.length - keep);
      out += buf.slice(0, cut);
      buf = buf.slice(cut);
      return out;
    }
  };
}

// Image reading when Gemini is not available: Workers AI vision (free allowance), first image only, up to ~3 MB.
async function visionFallback(env: Env, img: { mimeType: string; data: string }, prompt: string): Promise<string | null> {
  if (!env.AI || (img.data.length * 3) / 4 > 3 * 1024 * 1024) return null;
  const bin = atob(img.data);
  const bytes = new Array<number>(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const ai = env.AI;
  // The model answers in English by default, whatever language the question was in. Ask for his own
  // language explicitly when he wrote Arabic, so an Arabic question gets an Arabic answer without him
  // having to ask for it.
  const ask = ARABIC_RE.test(prompt)
    ? 'Answer in Arabic, in plain everyday words. ' + prompt
    : prompt;
  const run = () => ai.run(VISION_MODEL, { image: bytes, prompt: ask.slice(0, 1800), max_tokens: 700 });
  let out: any;
  try {
    out = await run();
  } catch (err: any) {
    // The model asks for a one-time licence acceptance on the first call of an account.
    if (!/agree|licen[cs]e|5016/i.test(String(err?.message || err))) throw err;
    await ai.run(VISION_MODEL, { prompt: 'agree' });
    out = await run();
  }
  const text = typeof out?.description === 'string' ? out.description : typeof out?.response === 'string' ? out.response : '';
  if (text.trim()) spendQuietly(env.DB, NEURON.visionCall);
  return text.trim() || null;
}


// ---------- /api/chat ----------

/**
 * Split text on paragraph breaks into pieces no longer than `size`, hard-splitting a single
 * oversized paragraph. Nothing is dropped: the pieces join back into the original text.
 */
function splitForModel(text: string, size: number): string[] {
  if (text.length <= size) return [text];
  const out: string[] = [];
  let buf = '';
  for (const para of text.split(/\n{2,}/)) {
    const piece = para.trim();
    if (!piece) continue;
    if (piece.length > size) {
      if (buf) { out.push(buf); buf = ''; }
      for (let i = 0; i < piece.length; i += size) out.push(piece.slice(i, i + size));
      continue;
    }
    if (buf.length + piece.length + 2 > size) { out.push(buf); buf = piece; }
    else buf = buf ? buf + '\n\n' + piece : piece;
  }
  if (buf) out.push(buf);
  return out.length ? out : [text];
}

async function chat(req: Request, env: Env, uid?: string, staffRole: 'owner' | 'admin' | 'user' = 'user'): Promise<Response> {
  /**
   * Every engine failed. Say that plainly. Answering from a canned script and labelling it as a model
   * reply would be a fabricated answer, so this path never pretends an engine answered.
   */
  // What he reads when nothing could answer. Plain words in the language he wrote in; the engine names
  // and error codes go to the server log, where they are useful and where he never has to see them.
  const noEngineReply = (details: string[], arabic = false) => {
    if (details.length) console.warn('[Nova] no engine answered:', details.join(' | ').slice(0, 500));
    return arabic
      ? 'مفيش محرك قدر يرد دلوقتي. جرّب تاني بعد لحظة.'
      : 'No engine could answer that just now. Try again in a moment.';
  };
  try {
    const { message, history, modelPreference, customPersona, attachments, mode: rawMode, modelMode: rawModelMode, stream: rawStream, web: rawWeb } = await readJson(req);
    const chatMode = normalizeChatMode(rawMode);
    const wantsWeb = rawWeb === true;
    const wantsStream = rawStream === true;
    const attachmentList = normalizeChatAttachments(attachments);
    const baseMessage = typeof message === 'string' ? message.trim() : '';
    if (!baseMessage && attachmentList.length === 0) {
      return json({ error: 'Message is required.' }, 400);
    }
    // Attachments are capped already; the words themselves need a ceiling too, or one request can
    // carry a multi-megabyte prompt to a paid provider.
    const attachmentCtx = buildAttachmentContext(attachmentList);
    // Pasted links: fetch them here and put the page text in front of the model. A link the model
    // cannot open is worse than no link at all, so a failure is reported with the fix.
    const pastedLinks = extractUrls(baseMessage);
    const isArabic = /[\u0600-\u06FF]/.test(baseMessage);
    let linkBlock = '';
    if (pastedLinks.length) {
      const reads = await Promise.all(pastedLinks.map(readLink));
      // A bare Canva link cannot be read by anyone but its owner. Answer that directly instead of
      // spending a model call on a refusal it would have to invent.
      const onlyCanva = reads.every(r => r.fail === 'canva');
      const leftover = baseMessage.replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
      if (onlyCanva && leftover.length < 40) {
        return json({
          reply: linkFix(reads[0], isArabic),
          model: 'none',
          provider: 'Link reader',
          requestedProvider: 'Link reader',
          latencyMs: 0,
        });
      }
      linkBlock = buildLinkBlock(reads, isArabic);
    }
    // Text the model reads: the user's words plus any attached file contents.
    const modelMode = normalizeModelMode(rawModelMode);
    let messageWithFiles = linkBlock + modelModePrefix(modelMode) + modePrefix(chatMode) + (baseMessage || 'Please review the attached file(s).') + attachmentCtx.text;
    // Same text for providers that cannot see images, with a note naming them.
    let textOnlyMessage = messageWithFiles + attachmentCtx.imageNote;

    // Live web search: real fetched sources, put in front of the message so every engine sees them.
    let sources: Source[] = [];
    let searchEngine = '';
    if (wantsWeb) {
      try {
        const found = await webSearch(baseMessage || 'latest news', 5);
        sources = found.sources;
        searchEngine = found.engine;
        const pages: Array<{ n: number; text: string }> = [];
        for (const hit of sources.slice(0, 2)) {
          const text = await readPage(hit.url, 1500);
          if (text) pages.push({ n: hit.n, text });
        }
        const block = buildWebBlock(sources, pages);
        messageWithFiles = block + messageWithFiles;
        textOnlyMessage = block + textOnlyMessage;
      } catch (err: any) {
        console.warn('[Nova] web search failed:', err?.message);
      }
    }
    const sourcePayload = sources.map(hit => ({ n: hit.n, title: hit.title, url: hit.url }));
    const k = keys(env);
    const start = Date.now();
    const providerIds: ProviderId[] = ['groq', 'agent', 'pollinations', 'gemini'];
    let preference: ProviderId = providerIds.includes(modelPreference) ? modelPreference : 'groq';
    const providerEnv: Record<ProviderId, string> = {
      groq: 'GROQ_API_KEY',
      agent: 'AGENT_API_KEY',
      pollinations: 'POLLINATIONS_API_KEY',
      gemini: 'GEMINI_API_KEY',
    };
    const providerLabel: Record<ProviderId, string> = {
      groq: 'Groq',
      agent: 'AI Agent API',
      pollinations: 'Pollinations',
      gemini: 'Google Gemini',
    };
    const providerReady: Record<ProviderId, boolean> = {
      groq: k.isGroq,
      agent: k.isAgent,
      pollinations: k.isPol,
      gemini: k.isGemini,
    };

    const buildHistory = (maxItems: number, maxLen: number) => {
      const msgs: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      if (Array.isArray(history)) {
        for (const item of history.slice(-maxItems)) {
          const text = typeof item?.content === 'string' ? item.content.trim() : '';
          if (!text) continue;
          msgs.push({
            role: item.role === 'assistant' ? 'assistant' : 'user',
            content: text.length > maxLen ? text.slice(0, maxLen - 200) + '\n...[prior code truncated for context window]' : text,
          });
        }
      }
      return msgs;
    };


    // The model sheet's mode decides the engine when one is sent. A mode whose own provider has no
    // key still answers, on the closest engine that does, and the reply carries a notice saying so.
    // Memory 2.0: an explicit "remember that ..." is saved, and the few facts that matter for this
    // message go in front of the model. Nothing is inferred from ordinary messages.
    let personaForModel = customPersona;
    if (uid) {
      const stated = extractMemory(baseMessage);
      if (stated) await addMemory(env.DB, uid, stated, 'said').catch(() => null);
      const remembered = await memoryContext(env.DB, uid, baseMessage);
      if (remembered) {
        // In the system prompt, and also in front of the message itself. The message path is the one
        // that already carries search results and file text, so the facts are read by every engine
        // and by every retry in the chain, not only by the attempt that built this prompt.
        personaForModel = [customPersona, remembered].filter(Boolean).join('\n\n');
        messageWithFiles = remembered + '\n\n' + messageWithFiles;
        textOnlyMessage = remembered + '\n\n' + textOnlyMessage;
      }
    }

    // Auto should not hand the question to an engine that is not answering. The answer is read from
    // what each engine actually did last, so a dead provider is never chosen in the first place.
    const geminiTrusted = uid ? isTrusted(await readHealth(env.DB, uid, 'gemini'), Date.now()) : false;
    const modePick = resolveModelMode(modelMode, providerReady, baseMessage, geminiTrusted);
    if (modePick) preference = modePick.provider;
    // What the message asks for decides which engine answers, not only how fast it is.
    const task: Task = classifyTask(baseMessage);
    // A few words gets a few words: the token budget follows the question, so a one-line message
    // cannot come back as an essay (or as that essay repeated).
    const shortAsk = baseMessage.length > 0 && baseMessage.split(/\s+/).filter(Boolean).length <= 8;
    // Decided once by the route from the signed session, then used here: the role never comes from
    // the request body, the query string or the words of the message.
    const ownerAccount = staffRole === 'owner';
    const adminAccount = staffRole === 'admin';
    // How she refers to herself: always as a girl, for every account, in both languages.
    personaForModel = [personaForModel, VOICE_INSTRUCTION].filter(Boolean).join('\n\n');
    // The role, not the words: the model is told who it is talking to because the account says so.
    // Only the owner is told he owns the deployment; an admin is never told that.
    if (ownerAccount) personaForModel = [personaForModel, OWNER_IDENTITY].filter(Boolean).join('\n\n');
    // The owner and the admins he promotes get room for a real answer and only the strongest models
    // on the key; everyone else keeps the ordinary budget and the ordinary chain.
    const replyBudget = ownerAccount ? OWNER_REPLY_BUDGET : adminAccount ? ADMIN_REPLY_BUDGET : shortAsk ? 260 : 1200;
    // Three tiers: the owner's strongest chain, the admin's mid-tier, and the ordinary chain.
    const modelOrder = ownerAccount ? OWNER_MODEL_ORDER : adminAccount ? ADMIN_MODEL_ORDER : undefined;
    const modeNotice = modePick?.notice ?? null;
    const modeFields = { mode: modelMode, modeNotice };

    // The app and the site both send the chosen mode; every path below follows it.
    const chainMode: 'fast' | 'expert' | 'auto' = modelMode === 'expert' || modelMode === 'fast' ? modelMode : 'auto';
    if (uid) {
      try {
        const systemMsg = { role: 'system' as const, content: buildSystemPrompt(personaForModel) };
        // Twelve turns, not six: an instruction given a few messages ago was being dropped, which
        // reads to the person as the assistant ignoring what they asked for.
        const prior = buildHistory(12, 24000).map((m: any) => ({
          role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
          content: String(m.content ?? ''),
        }));
        const parts = splitForModel(textOnlyMessage, LONG_MESSAGE_CHARS);

        if (parts.length > LONG_MESSAGE_MAX_PARTS) {
          const maxWords = Math.round((LONG_MESSAGE_MAX_PARTS * LONG_MESSAGE_CHARS) / 6);
          return json(
            {
              error:
                `That message is about ${textOnlyMessage.length.toLocaleString()} characters. ` +
                `The most one message can carry is ${(LONG_MESSAGE_MAX_PARTS * LONG_MESSAGE_CHARS).toLocaleString()} characters, roughly ${maxWords.toLocaleString()} words. ` +
                `Nothing was sent and nothing was trimmed. Split it into two or three messages and I will read every part.`,
              chars: textOnlyMessage.length,
              maxChars: LONG_MESSAGE_MAX_PARTS * LONG_MESSAGE_CHARS,
            },
            413
          );
        }

        if (parts.length === 1) {
          const messagesForChain = [systemMsg, ...prior, { role: 'user' as const, content: textOnlyMessage }];
          let chained = await runChain(env as any, uid, messagesForChain, { mode: chainMode, maxTokens: replyBudget, task });
          // A thinking model can spend the whole budget before it writes anything. An empty answer is
          // not an answer: one retry with room, and if that is empty too, say so instead of nothing.
          if (chained.ok && !String(chained.reply || '').trim()) {
            chained = await runChain(env as any, uid, messagesForChain, { mode: chainMode, maxTokens: Math.max(900, replyBudget * 2), task });
          }
          if (chained.ok && !String(chained.reply || '').trim()) {
            return json({ reply: isArabic ? 'الموديل رجع فاضي المرة دي. جرّب تبعت تاني أو تسأل بطريقة تانية.' : 'The model came back empty that time. Send it again, or ask another way.', model: chained.model, provider: 'Sora', requestedProvider: 'Sora', latencyMs: Date.now() - start, empty: true });
          }
          if (chained.ok) {
            const guarded = cutRepetition(chained.reply);
            return json({ reply: guarded.text, model: chained.model, provider: 'Sora', requestedProvider: 'Sora', latencyMs: chained.ms, chain: true, parts: 1, ...(guarded.cut ? { cutLoop: guarded.removed } : {}) });
          }
        } else {
          const notes: string[] = new Array(parts.length).fill('');
          const started = Date.now();
          for (let i = 0; i < parts.length; i += LONG_MESSAGE_BATCH) {
            const batch = parts.slice(i, i + LONG_MESSAGE_BATCH);
            const results = await Promise.all(
              batch.map((chunk, j) =>
                runChain(
                  env as any,
                  uid,
                  [
                    { role: 'system' as const, content: 'You are reading one part of a single long message. Write terse notes: key facts, questions asked, anything the user wants done. No preamble, no commentary.' },
                    { role: 'user' as const, content: `Part ${i + j + 1} of ${parts.length}.\n\n${chunk}` },
                  ],
                  { mode: chainMode, maxTokens: 700 }
                ).catch(() => ({ ok: false as const, error: 'part failed', attempts: 0, tried: [] }))
              )
            );
            results.forEach((r, j) => { if ((r as any).ok) notes[i + j] = (r as any).reply; });
          }
          const read = notes.filter(Boolean).length;
          if (read === 0) {
            return json({ error: 'The message was split into ' + parts.length + ' parts and none of them could be read just now. Nothing was answered rather than answering a part.', parts: parts.length }, 502);
          }
          const missing = notes.map((n, i) => (n ? '' : String(i + 1))).filter(Boolean);
          const combined = await runChain(
            env as any,
            uid,
            [
              systemMsg,
              ...prior,
              {
                role: 'user' as const,
                content:
                  `The user sent one long message, which was read in ${parts.length} parts. Notes from each part follow.` +
                  (missing.length ? ` Parts ${missing.join(', ')} could not be read.` : '') +
                  `\n\n${notes.map((n, i) => `[part ${i + 1}] ${n || '(not read)'}`).join('\n\n')}\n\n` +
                  `Answer the user's message now, using these notes. Be clear and complete. If any part could not be read, say so in the answer.`,
              },
            ],
            { mode: chainMode, maxTokens: 1600 }
          );
          const note =
            `(Long message: ${textOnlyMessage.length.toLocaleString()} characters, read in ${parts.length} parts` +
            (missing.length ? `, but part${missing.length > 1 ? 's' : ''} ${missing.join(', ')} could not be read` : '') +
            `.)\n\n`;
          if (combined.ok) {
            return json({ reply: note + combined.reply, model: combined.model, provider: 'Sora', requestedProvider: 'Sora', latencyMs: Date.now() - started, chain: true, parts: parts.length, partsRead: read });
          }
          return json({ reply: note + notes.map((n, i) => (n ? `Part ${i + 1}: ${n}` : '')).filter(Boolean).join('\n\n'), model: 'chain', provider: 'Sora', requestedProvider: 'Sora', latencyMs: Date.now() - started, chain: true, parts: parts.length, partsRead: read }, 200);
        }
      } catch {
        /* fall through to the built-in engines */
      }
    }


    // FreeModel, same deal: reachable by name, free models only, dormant without its secret.
    if (String(modelPreference || '').toLowerCase() === 'freemodel') {
      const fk = String((env as any).FREEMODEL_API_KEY || '').trim();
      if (!fk) return json({ error: 'FreeModel is not configured yet.', provider: 'FreeModel', configured: false }, 503);
      if (attachmentCtx.images.length > 0) return json({ error: 'FreeModel is text only here. Choose Google Gemini for a picture.', provider: 'FreeModel', configured: true }, 400);
      const fm = await freemodelChatAny(
        [
          { role: 'system', content: buildSystemPrompt(personaForModel) },
          ...buildHistory(12, 24000).map((m: any) => ({ role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant', content: String(m.content || '').slice(0, 6000) })),
          { role: 'user', content: textOnlyMessage.slice(0, 40000) },
        ],
        fk,
        { maxTokens: replyBudget, timeoutMs: 45000 },
      );
      if (fm.ok) {
        const guarded = cutRepetition(fm.reply);
        return json({ reply: guarded.text, model: fm.model, provider: 'FreeModel', requestedProvider: 'FreeModel', latencyMs: Date.now() - start, sources: sourcePayload, ...modeFields });
      }
      return json({ reply: noEngineReply([`FreeModel: ${fm.error || 'failed'}`], ARABIC_RE.test(baseMessage || '')), model: 'none', provider: 'FreeModel', requestedProvider: 'FreeModel', degraded: true, upstreamStatus: fm.status, upstreamError: fm.error || null, latencyMs: Date.now() - start }, fm.spent ? 429 : 502);
    }

    // BazaarLink is last in the chain, so naming it explicitly is the only way to reach it first.
    // Same free-model rule as the fallback: a spent quota is a refusal, never a paid request.
    if (String(modelPreference || '').toLowerCase() === 'bazaarlink') {
      const bk = String((env as any).BAZAARLINK_API_KEY || '').trim();
      if (!bk) return json({ error: 'BazaarLink is not configured yet.', provider: 'BazaarLink', configured: false }, 503);
      if (attachmentCtx.images.length > 0) return json({ error: 'BazaarLink cannot read images. Choose Google Gemini for a picture.', provider: 'BazaarLink', configured: true }, 400);
      const picked = await bazaarChatAny(
        [
          { role: 'system', content: buildSystemPrompt(personaForModel) },
          ...buildHistory(12, 24000).map((m: any) => ({ role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant', content: String(m.content || '').slice(0, 6000) })),
          { role: 'user', content: textOnlyMessage.slice(0, 40000) },
        ],
        bk,
        { maxTokens: replyBudget, timeoutMs: 45000 },
      );
      if (picked.ok) {
        const guarded = cutRepetition(picked.reply);
        return json({ reply: guarded.text, model: picked.model, provider: 'BazaarLink', requestedProvider: 'BazaarLink', latencyMs: Date.now() - start, sources: sourcePayload, ...modeFields });
      }
      return json({ reply: noEngineReply([`BazaarLink: ${picked.error || 'failed'}${picked.spent ? ' (free quota spent)' : ''}`], ARABIC_RE.test(baseMessage || '')), model: 'none', provider: 'BazaarLink', requestedProvider: 'BazaarLink', degraded: true, upstreamStatus: picked.status, upstreamError: picked.error || null, latencyMs: Date.now() - start }, picked.spent ? 429 : 502);
    }

    // Never silently swap engines: if the selected provider has no key, say so.
    if (!providerReady[preference]) {
      return json(
        {
          error: 'This engine is unavailable right now. Choose another engine.',
          provider: providerLabel[preference],
          configured: false,
        },
        503
      );
    }

    const openAiStyle = async (
      label: string,
      url: string,
      key: string,
      model: string,
      timeoutMs: number
    ): Promise<ChatResult> => {
      // A built-in engine has a smaller window than a user's own provider, so a very long message is
      // clipped here rather than sent and rejected. The reply says how much was sent.
      const ENGINE_TEXT_LIMIT = 40000;
      const clipped = textOnlyMessage.length > ENGINE_TEXT_LIMIT;
      const messages = [
        { role: 'system', content: buildSystemPrompt(personaForModel) },
        ...buildHistory(6, 12000),
        { role: 'user', content: clipped ? textOnlyMessage.slice(0, ENGINE_TEXT_LIMIT) : textOnlyMessage },
      ];
      const r = await fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, messages, temperature: 0.6, max_tokens: replyBudget }),
        },
        timeoutMs
      );
      if (!r.ok) {
        const errText = await r.text().catch(() => '');
        throw new Error(`${label} returned HTTP ${r.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`);
      }
      const data: any = await r.json();
      const reply = data?.choices?.[0]?.message?.content;
      if (typeof reply !== 'string' || reply.trim().length === 0) {
        throw new Error(`${label} returned an empty reply`);
      }
      const clippedNote = clipped
        ? `(Only the first ${ENGINE_TEXT_LIMIT.toLocaleString()} of ${textOnlyMessage.length.toLocaleString()} characters were sent to this engine. Connect your own model to have the whole message read.)\n\n`
        : '';
      return { reply: clippedNote + reply, model: data?.model || model, usage: data?.usage };
    };

    const attempts: Record<ProviderId, () => Promise<ChatResult>> = {
      groq: async () => {
        const msgs: GroqChatMessage[] = buildHistory(4, 2000);
        msgs.push({ role: 'user', content: textOnlyMessage });
        const r = await queryGroqChat(msgs, k.groqKey, 25000, customPersona, replyBudget, modelOrder);
        return { reply: r.reply, model: r.model, usage: r.usage };
      },
      agent: () => openAiStyle('Agent API', k.agentUrl, k.agentKey, k.agentModel, 30000),
      pollinations: () =>
        openAiStyle('Pollinations', `${POLLINATIONS_BASE}/v1/chat/completions`, k.polKey, k.polModel, 45000),
      gemini: async () => {
        const contents: Array<{ role: string; parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }> = [];
        if (Array.isArray(history)) {
          for (const item of history.slice(-6)) {
            const text = typeof item?.content === 'string' ? item.content.trim() : '';
            if (!text) continue;
            contents.push({ role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text }] });
          }
        }
        contents.push({
          role: 'user',
          parts: [
            ...attachmentCtx.images.map(img => ({ inlineData: { mimeType: img.mimeType, data: img.data } })),
            { text: messageWithFiles }
          ]
        });
        const r = await fetchWithTimeout(
          `${GEMINI_BASE}/models/${GEMINI_CHAT_MODEL}:generateContent`,
          {
            method: 'POST',
            headers: { 'x-goog-api-key': k.geminiKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: buildSystemPrompt(personaForModel) }] },
              contents,
            }),
          },
          45000
        );
        if (!r.ok) {
          const errText = await r.text().catch(() => '');
          throw new Error(`Gemini returned HTTP ${r.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`);
        }
        const data: any = await r.json();
        const reply = (data?.candidates?.[0]?.content?.parts ?? [])
          .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
          .join('');
        if (!reply.trim()) throw new Error('Gemini returned an empty reply');
        return { reply, model: GEMINI_CHAT_MODEL };
      },
    };

    // Selected provider first, then the remaining configured providers.
    // Only Gemini can see images, so an attached image goes there first when it is available.
    const first: ProviderId = attachmentCtx.images.length > 0 && providerReady.gemini ? 'gemini' : preference;
    // Ordered by what the message is, with the chosen engine kept in front when it can do the job.
    const taskOrder = orderBuiltInEngines(task, providerReady, chainMode);
    const order: ProviderId[] = taskOrder.length
      ? [first, ...taskOrder.filter(p => p !== first)]
      : [first, ...providerIds.filter(p => p !== first)];
    const hasImages = attachmentCtx.images.length > 0;
    const imageErrors: string[] = [];
    let visionTried = false;
    const tryVision = async (): Promise<ChatResult | null> => {
      if (!hasImages || visionTried) return null;
      visionTried = true;
      try {
        const text = await visionFallback(env, attachmentCtx.images[0], messageWithFiles);
        if (!text) imageErrors.push(env.AI ? 'Workers AI vision returned an empty answer' : 'Workers AI binding (AI) is not available');
        return text ? { reply: text, model: 'vision' } : null;
      } catch (err: any) {
        console.warn('[Nova] vision fallback failed:', err?.message);
        imageErrors.push('Workers AI vision: ' + String(err?.message || err).slice(0, 200));
        return null;
      }
    };
    // A text-only model must never answer about an image it cannot see. He gets one plain line in the
    // language he wrote in, and the engines' names and codes stay in the log.
    const imageFailureReply = () => {
      if (imageErrors.length) console.warn('[Nova] image read failed:', imageErrors.join(' | ').slice(0, 500));
      return ARABIC_RE.test(baseMessage || messageWithFiles)
        ? 'مقدرتش أقرا الصورة دي. جرّب صورة تانية، أو ابعت سؤالك في رسالة لوحده.'
        : "I couldn't read this image. Try another picture, or send your question as its own message.";
    };

    // ----- Streaming: send the reply as server-sent events, token by token -----
    if (wantsStream) {
      const enc = new TextEncoder();
      const { readable, writable } = new TransformStream();
      const writer = writable.getWriter();
      const send = (o: unknown) => writer.write(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
      const finish = (model: string, p: ProviderId) =>
        send({ done: true, model, provider: providerLabel[p], requestedProvider: providerLabel[preference], latencyMs: Date.now() - start, ...modeFields });

      const openStream = async (p: ProviderId): Promise<{ res: Response; kind: 'openai' | 'gemini'; model: string }> => {
        if (p === 'groq') {
          const msgs: GroqChatMessage[] = buildHistory(4, 2000);
          msgs.push({ role: 'user', content: textOnlyMessage });
          const s = await openGroqStream(msgs, k.groqKey, personaForModel);
          return { res: s.res, kind: 'openai', model: s.model };
        }
        if (p === 'agent' || p === 'pollinations') {
          const url = p === 'agent' ? k.agentUrl : `${POLLINATIONS_BASE}/v1/chat/completions`;
          const key = p === 'agent' ? k.agentKey : k.polKey;
          const model = p === 'agent' ? k.agentModel : k.polModel;
          const r = await fetchWithTimeout(
            url,
            {
              method: 'POST',
              headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                model,
                messages: [
                  // The free endpoints ignore the long persona and open with an introduction, so
                  // they get the short one: answer first, same language, no "I'm Sora, here to help".
                  { role: 'system', content: buildCompactSystemPrompt(personaForModel) },
                  ...buildHistory(6, 4000),
                  { role: 'user', content: textOnlyMessage },
                ],
                temperature: 0.6,
                stream: true,
              }),
            },
            // A chat reply that has not started in 12 seconds is not coming; the next provider
            // answers instead of leaving him waiting half a minute for a generic line.
            12000
          );
          if (!r.ok || !r.body) throw new Error(`${providerLabel[p]} stream returned HTTP ${r.status}`);
          return { res: r, kind: 'openai', model };
        }
        const contents: Array<{ role: string; parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }> = [];
        if (Array.isArray(history)) {
          for (const item of history.slice(-6)) {
            const text = typeof item?.content === 'string' ? item.content.trim() : '';
            if (!text) continue;
            contents.push({ role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text }] });
          }
        }
        contents.push({
          role: 'user',
          parts: [
            ...attachmentCtx.images.map(img => ({ inlineData: { mimeType: img.mimeType, data: img.data } })),
            { text: messageWithFiles },
          ],
        });
        const r = await fetchWithTimeout(
          `${GEMINI_BASE}/models/${GEMINI_CHAT_MODEL}:streamGenerateContent?alt=sse`,
          {
            method: 'POST',
            headers: { 'x-goog-api-key': k.geminiKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ systemInstruction: { parts: [{ text: buildSystemPrompt(personaForModel) }] }, contents }),
          },
          15000
        );
        if (!r.ok || !r.body) {
          const errText = await r.text().catch(() => '');
          throw new Error(`Gemini stream returned HTTP ${r.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`);
        }
        return { res: r, kind: 'gemini', model: GEMINI_CHAT_MODEL };
      };

      const streamOrder: ProviderId[] = hasImages ? (['gemini'] as ProviderId[]) : order;
      (async () => {
        try {
          if (wantsWeb) await send({ sources: sourcePayload, searchEngine });
          if (hasImages && !providerReady.gemini) {
            const v = await tryVision();
            if (v) {
              await send({ delta: v.reply });
              await finish('vision', preference);
              return;
            }
          }
          for (const p of streamOrder) {
            if (!providerReady[p]) continue;
            let got = false;
            try {
              const s = await openStream(p);
              const filter = makeThinkFilter();
              // Everything this engine has said so far, so a loop can be caught while it is being
              // written instead of after the user has already seen three screens of it.
              let acc = '';
              let sentChars = 0;
              let looped = false;
              for await (const d of sseDeltas(s.res, s.kind)) {
                const t = filter(d, false);
                if (!t) continue;
                got = true;
                acc += t;
                if (acc.length >= 180) {
                  const guarded = cutRepetition(acc);
                  if (guarded.cut) {
                    const add = guarded.text.slice(sentChars);
                    if (add) await send({ delta: add });
                    looped = true;
                    break;
                  }
                }
                await send({ delta: t });
                sentChars = acc.length;
              }
              if (!looped) {
                const rest = filter('', true);
                if (rest) {
                  got = true;
                  acc += rest;
                  const guarded = cutRepetition(acc);
                  const add = guarded.cut ? guarded.text.slice(sentChars) : rest;
                  if (add) await send({ delta: add });
                  looped = guarded.cut;
                }
              }
              if (got) {
                if (uid) void recordResult(env.DB, uid, p === 'gemini' ? 'gemini' : p, true);
                await finish(looped ? 'cut-loop' : s.model, p);
                return;
              }
            } catch (err: any) {
              console.warn(`[Nova] ${providerLabel[p]} stream failed:`, err?.name === 'AbortError' ? 'REQUEST_TIMEOUT' : err?.message);
              if (uid) void recordResult(env.DB, uid, p === 'gemini' ? 'gemini' : p, false);
              if (hasImages) imageErrors.push(`${providerLabel[p]}: ` + (err?.name === 'AbortError' ? 'timed out' : String(err?.message || err).slice(0, 220)));
              if (got) {
                // Part of the answer already reached the user: end it here instead of repeating it from another engine.
                await finish('partial', p);
                return;
              }
            }
          }
          const v = await tryVision();
          const reply = v
            ? v.reply
            : hasImages
              ? imageFailureReply()
              : noEngineReply(imageErrors, ARABIC_RE.test(baseMessage || ''));
          await send({ delta: reply });
          await send({ done: true, model: 'none', provider: 'No engine available', degraded: true, requestedProvider: providerLabel[preference], latencyMs: Date.now() - start });
        } catch (err: any) {
          await send({ error: err?.message || 'Stream failed' }).catch(() => {});
        } finally {
          await writer.close().catch(() => {});
        }
      })();
      return new Response(readable, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    if (hasImages && !providerReady.gemini) {
      const v = await tryVision();
      if (v) {
        return json({ reply: v.reply, model: v.model, provider: providerLabel[preference], requestedProvider: providerLabel[preference], latencyMs: Date.now() - start, ...modeFields });
      }
    }
    for (const p of hasImages ? (['gemini'] as ProviderId[]) : order) {
      if (!providerReady[p]) continue;
      try {
        const result = await attempts[p]();
        const guarded = cutRepetition(result.reply);
        return json({
          reply: guarded.text,
          model: result.model,
          provider: providerLabel[p],
          requestedProvider: providerLabel[preference],
          latencyMs: Date.now() - start,
          usage: result.usage,
          sources: sourcePayload,
        });
      } catch (err: any) {
        const msg = err?.name === 'AbortError' ? 'REQUEST_TIMEOUT' : err?.message;
        console.warn(`[Nova] ${providerLabel[p]} call failed:`, msg);
        if (hasImages) imageErrors.push(`${providerLabel[p]}: ` + String(msg || 'failed').slice(0, 220));
      }
    }

    const visionLast = await tryVision();
    if (visionLast) {
      return json({ reply: visionLast.reply, model: visionLast.model, provider: providerLabel[preference], requestedProvider: providerLabel[preference], latencyMs: Date.now() - start, ...modeFields });
    }
    if (hasImages) {
      return json({ reply: imageFailureReply(), model: 'none', provider: providerLabel[preference], requestedProvider: providerLabel[preference], latencyMs: Date.now() - start });
    }

    // FreeModel is tried before BazaarLink: BazaarLink's rate limiter refuses Cloudflare's Worker
    // addresses, so it is kept behind the one that answers. Free models only, and a spent allowance
    // comes back as 402 or 429 rather than a charge.
    const fmKey = String((env as any).FREEMODEL_API_KEY || '').trim();
    if (fmKey && !hasImages) {
      const fm = await freemodelChatAny(
        [{ role: 'system', content: buildSystemPrompt(personaForModel) },
         ...buildHistory(12, 24000).map((m: any) => ({ role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant', content: String(m.content || '').slice(0, 6000) })),
         { role: 'user', content: textOnlyMessage.slice(0, 40000) }],
        fmKey,
        { maxTokens: replyBudget, timeoutMs: 40000 },
      );
      if (fm.ok) {
        const guarded = cutRepetition(fm.reply);
        return json({
          reply: guarded.text,
          model: fm.model,
          provider: 'FreeModel',
          requestedProvider: providerLabel[preference],
          latencyMs: Date.now() - start,
          sources: sourcePayload,
        });
      }
      console.warn('[Nova] FreeModel failed:', fm.status, fm.error, fm.spent ? '(free allowance spent)' : '');
      if (fm.spent) imageErrors.push('FreeModel: free allowance spent');
    }

    // BazaarLink is the last provider tried, after Google and Groq have both failed or run out. Its
    // free models only, and a spent free quota comes back as 429 rather than a paid charge.
    const bazaarKey = String((env as any).BAZAARLINK_API_KEY || '').trim();
    if (bazaarKey && !hasImages) {
      const bazaar = await bazaarChatAny(
        [{ role: 'system', content: buildSystemPrompt(personaForModel) },
         ...buildHistory(12, 24000).map((m: any) => ({ role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant', content: String(m.content || '').slice(0, 6000) })),
         { role: 'user', content: textOnlyMessage.slice(0, 40000) }],
        bazaarKey,
        { maxTokens: replyBudget, timeoutMs: 40000 },
      );
      if (bazaar.ok) {
        const guarded = cutRepetition(bazaar.reply);
        return json({
          reply: guarded.text,
          model: bazaar.model,
          provider: 'BazaarLink',
          requestedProvider: providerLabel[preference],
          latencyMs: Date.now() - start,
          sources: sourcePayload,
        });
      }
      console.warn('[Nova] BazaarLink failed:', bazaar.status, bazaar.error, bazaar.spent ? '(free quota spent)' : '');
      if (bazaar.spent) imageErrors.push('BazaarLink: free quota spent');
    }

    // Last resort: say no engine answered, rather than answering from a canned script.
    return json({
      reply: noEngineReply(imageErrors, ARABIC_RE.test(baseMessage || '')),
      model: 'none',
      provider: 'No engine available',
      degraded: true,
      requestedProvider: providerLabel[preference],
      latencyMs: Date.now() - start,
    });
  } catch (error: any) {
    console.error('[Nova] chat error:', error);
    return json({ error: error?.message || 'Internal server error' }, 500);
  }
}

// ---------- prompt expansion ----------
// He types a short ask ("spider in a forest"); the model writes the detailed prompt the picture
// needs, in the style his reference showed: subject, setting, light, lens, depth of field, detail, mood.
// The fp8-fast build does the same rewriting for about a sixth of the neurons of the plain 8B.
const EXPAND_MODEL = '@cf/meta/llama-3.1-8b-instruct-fp8-fast';
const EXPAND_SYSTEM =
  'You turn a short image request into one detailed image-generation prompt. ' +
  'Write 45 to 70 words as a single paragraph. No preamble, no quotes, no lists, no markdown. ' +
  'Cover the subject, the setting, the light, the camera and lens, the depth of field, the level of detail and the mood. ' +
  'Keep the subject exactly as asked and add nothing that changes it. ' +
  'Always answer in English, whatever language the request uses.';

/**
 * A picture that has to carry words fails for one reason: the words were never spelled out to the
 * image model, so it invents letter shapes. Pull the exact text out of the request and state it as
 * typography the model must reproduce, instead of hoping it reads minds.
 */
/**
 * Words inside a generated picture come out wrong: the model invents letter shapes, drops letters and
 * adds captions nobody asked for (a logo asked for "TAQWA" came back reading "TAW" with the words
 * "for the name TAQWA" printed beside it). So the image model is never given words at all. Any text the
 * user wants is drawn by us, after the fact, where the glyphs are real.
 */
function noTextNote(): string {
  return (
    ' Absolutely no text of any kind: no letters, no words, no numbers, no captions, no labels, ' +
    'no watermark, no signature, no logo lettering. If the subject is a logo or a monogram, draw the ' +
    'shape only, with no characters inside it.'
  );
}

async function expandImagePrompt(env: Env, ask: string): Promise<string> {
  const fallback = () =>
    `${ask}, single clear subject centred in the frame, natural light with soft shadows, 50mm lens at f/2.8, ` +
    'shallow depth of field, crisp focus, rich texture and fine detail, high resolution, cinematic colour grading, calm mood';
  if (ask.length > 240) return ask;
  try {
    const out: any = await env.AI!.run(EXPAND_MODEL, {
      messages: [
        { role: 'system', content: EXPAND_SYSTEM },
        { role: 'user', content: ask },
      ],
      max_tokens: 220,
    });
    const raw = typeof out === 'string' ? out : out?.response || '';
    const text = String(raw).replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s+/g, ' ').trim();
    if (text.length < 40) return fallback();
    spendQuietly(env.DB, NEURON.expandCall);
    return text.slice(0, 900);
  } catch {
    return fallback();
  }
}

// ---------- /api/image ----------
function base64Bytes(data: string): ArrayBuffer {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}


// Any Arabic that reaches an image model is wasted: the engine has no idea what it says and draws
// something unrelated. So the prompt is checked, and if it still holds Arabic it is translated to
// English first: the user's own model first, the deployment's model second. If neither can do it,
// the request stops with a plain reason instead of returning a picture that ignores the brief.
// A logo brief run through a photo pipeline comes back as a photo of a cup. Graphic briefs skip the
// photographic wording and ask for a flat mark instead.
const GRAPHIC_RE = /logo|logotype|icon|emblem|badge|symbol|wordmark|شعار|لوجو|لوغو|أيقونة|ايقونة|رمز/i;
const GRAPHIC_SUFFIX =
  ', flat vector logo, centred on a plain white background, bold simple shapes, thick clean lines, ' +
  'no text or lettering inside the image, high contrast, crisp edges, print ready, symmetrical';

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

async function ensureEnglishPrompt(env: Env, uid: string | undefined, text: string): Promise<{ prompt: string; translated: boolean }> {
  if (!ARABIC_RE.test(text)) return { prompt: text, translated: false };
  const messages = [
    {
      role: 'system' as const,
      content:
        'Translate the image request into one English image-generation prompt. Keep every subject, colour, style and constraint exactly as written and add nothing that changes it. Answer with the English prompt only: one paragraph, 45 to 70 words, no preamble, no quotes, no lists.',
    },
    { role: 'user' as const, content: text },
  ];
  if (uid) {
    // A thinking model can answer with notes only, so the translation gets two tries before the
    // request is refused; refusing is better than drawing a picture that ignores the brief.
    for (const mode of ['auto', 'fast'] as const) {
      try {
        const r = await runChain(env as any, uid, messages, { mode, maxTokens: 600 });
        const clean = r.ok ? r.reply.replace(/\s+/g, ' ').trim() : '';
        if (clean.length > 12 && !ARABIC_RE.test(clean)) return { prompt: clean, translated: true };
      } catch {
        /* try the next pass, then the deployment's own model */
      }
    }
  }
  // The deployment's own keys, so an Arabic brief still works for someone who never saved an external
  // provider. Groq first because it answers in a second; Workers AI after it when the binding exists.
  const k = keys(env);
  if (k.isGroq) {
    try {
      const r = await queryGroqChat(messages as any, k.groqKey, 25000);
      const clean = tidyTranslation(r?.reply || '');
      if (clean) return { prompt: clean, translated: true };
    } catch {
      /* fall through to the Workers AI binding */
    }
  }
  try {
    const out: any = await env.AI!.run(EXPAND_MODEL, { messages, max_tokens: 300 });
    const t = tidyTranslation(String(typeof out === 'string' ? out : out?.response || ''));
    if (t) return { prompt: t, translated: true };
  } catch {
    /* nothing else to try */
  }
  return { prompt: text, translated: false };
}

/**
 * A translation has to come back as one English prompt and nothing else. Models like to add "Sure,
 * here is…" or a note under it, so the answer is cut down to the sentence that carries no Arabic.
 */
function tidyTranslation(raw: string): string {
  const text = String(raw || '')
    .replace(/```[a-z]*\n?/gi, ' ')
    .replace(/^\s*(?:sure|here(?:'s| is)|certainly|okay|ok)[^:\n]{0,40}:?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length < 12) return '';
  if (!ARABIC_RE.test(text)) return text.slice(0, 900);
  // Keep the English part when the model answered bilingually.
  const english = text
    .split(/(?<=[.!?])\s+/)
    .filter((part) => part.length > 8 && !ARABIC_RE.test(part))
    .join(' ')
    .trim();
  return english.length >= 12 ? english.slice(0, 900) : '';
}

async function image(req: Request, env: Env, uid?: string): Promise<Response> {
  const body = await readJson(req);
  const k = keys(env);
  // Anything that names words ("for the name TAQWA", 'the text "SORA"') is taken out here: those words
  // would otherwise be handed to the image model to spell, which is exactly how they come back wrong.
  const rawAsk = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const arabicBrief = ARABIC_RE.test(rawAsk);
  const ask = stripBakedText(rawAsk);
  let prompt = ask;
  const allowedRatios = new Set(['1:1', '3:4', '4:3', '9:16', '16:9']);
  const aspectRatio = typeof body.aspectRatio === 'string' && allowedRatios.has(body.aspectRatio) ? body.aspectRatio : '1:1';
  const requestedProvider = typeof body.provider === 'string' ? body.provider : '';

  // A picture sent with the request turns this into an edit: it becomes the starting point instead
  // of a blank canvas. Anything that is not a real, reasonably sized image is ignored rather than
  // handed to the model.
  const sourceRaw = body.sourceImage as { mimeType?: unknown; data?: unknown } | undefined;
  const sourceMimeRaw = typeof sourceRaw?.mimeType === 'string' ? sourceRaw.mimeType.toLowerCase() : '';
  const sourceData = typeof sourceRaw?.data === 'string' ? sourceRaw.data.replace(/^data:[^,]*,/, '').trim() : '';
  const edit = !!sourceData && /^image\/(png|jpe?g|webp)$/.test(sourceMimeRaw) && sourceData.length <= 8 * 1024 * 1024;
  const sourceImage = edit ? { mimeType: sourceMimeRaw === 'image/jpg' ? 'image/jpeg' : sourceMimeRaw, data: sourceData } : null;

  if (!ask) return json({ error: 'An image prompt is required.' }, 400);
  if (ask.length > 1500) return json({ error: 'Image prompt is too long (max 1500 characters).' }, 400);

  // The picture is generated from the expanded prompt, and that prompt goes back with the result
  // so both the site and the app can show what was actually used.
  const isGraphic = GRAPHIC_RE.test(ask);
  // A long graphic brief is usually a whole design description pasted back at us ("turn the logo you
  // just described into an image"). Expanding it compacts it into one prompt instead of sending a page.
  const longBrief = ask.length > 220;
  // An edit is an instruction about his own picture, not a scene to invent: expanding it would swap
  // his instruction for a description of something else.
  const rawExpanded = edit || (isGraphic && !longBrief) || body.expand === false ? ask : await expandImagePrompt(env, ask);
  const guarded = await ensureEnglishPrompt(env, uid, rawExpanded);
  if (ARABIC_RE.test(guarded.prompt)) {
    return json(
      {
        error:
          // The brief was in Arabic, so the answer is too: an English refusal to someone writing
          // Arabic is the same mistake as answering their question in English.
          arabicBrief
            ? 'الطلب ده بالعربي ومعرفتش أحوّله لوصف إنجليزي دلوقتي، فالصورة كانت هتطلع مش زي اللي طلبته. مفيش صورة اتعملت. جرّب تاني بعد شوية.'
            : 'That brief is in Arabic and it could not be turned into an English prompt just now, so the picture would not match it. Nothing was generated. Try again in a moment.',
        translated: false,
      },
      502
    );
  }
  const expandedPrompt = isGraphic ? guarded.prompt + GRAPHIC_SUFFIX : guarded.prompt;
  // Words in the picture are a typography problem, not decoration: state them exactly.
  prompt = expandedPrompt + noTextNote();

  // One size per aspect ratio, shared by every engine. Workers AI accepts 256-1920 per side.
  const sizeMap: Record<string, [number, number]> = {
    '1:1': [1024, 1024],
    '3:4': [768, 1024],
    '4:3': [1024, 768],
    '9:16': [720, 1280],
    '16:9': [1280, 720],
  };
  const [w, h] = sizeMap[aspectRatio] || [1024, 1024];

  const pollinationsImage = async (model: string, keyless = false) => {
    const base = keyless ? 'https://image.pollinations.ai/prompt' : `${POLLINATIONS_BASE}/image`;
    const url = `${base}/${encodeURIComponent(prompt)}?model=${encodeURIComponent(model)}&width=${w}&height=${h}&nologo=true&seed=${Math.floor(Math.random() * 1000000)}`;
    const headers: Record<string, string> = {};
    if (k.isPol && !keyless) headers['Authorization'] = `Bearer ${k.polKey}`;
    const r = await fetchWithTimeout(url, { headers }, 60000);
    if (!r.ok) {
      const errText = await r.text().catch(() => '');
      console.warn('[Nova] image provider HTTP', r.status, model, errText.slice(0, 160));
      throw Object.assign(new Error('upstream'), { status: r.status });
    }
    const mimeType = r.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg';
    const buf = await r.arrayBuffer();
    if (buf.byteLength === 0) throw Object.assign(new Error('empty'), { status: 502 });
    return { image: { mimeType, data: toBase64(buf) }, model };
  };

  // Engines that run inside the Worker: no external key, part of the free Workers AI allowance.
  const cleanBase64 = (value: unknown): string => {
    const s = typeof value === 'string' ? value : '';
    const i = s.indexOf('base64,');
    return (i >= 0 ? s.slice(i + 7) : s).trim();
  };
  // Engines hand back base64 without saying which image format it is.
  const sniffMime = (data: string): string => {
    if (data.startsWith('/9j/')) return 'image/jpeg';
    if (data.startsWith('iVBOR')) return 'image/png';
    if (data.startsWith('UklGR')) return 'image/webp';
    if (data.startsWith('R0lGOD')) return 'image/gif';
    return 'image/jpeg';
  };

  // Klein 4B: the primary engine, and the only one here that can take his picture as the starting
  // point. Cloudflare takes multipart form data even for a prompt-only request, so the fields go in
  // a FormData body. It is billed per tile, so no step count is sent.
  const kleinImage = async (source: { mimeType: string; data: string } | null) => {
    const bytes = source ? base64Bytes(source.data) : null;
    const makeForm = (field: string) => {
      const form = new FormData();
      form.append('prompt', prompt);
      form.append('width', String(w));
      form.append('height', String(h));
      if (source && bytes) {
        const ext = source.mimeType === 'image/png' ? 'png' : source.mimeType === 'image/webp' ? 'webp' : 'jpg';
        form.append(field, new Blob([bytes], { type: source.mimeType }), `source.${ext}`);
      }
      return form;
    };
    const run = async (form: FormData) => {
      const formRequest = new Request('https://sora.internal/image', { method: 'POST', body: form });
      const out: any = await env.AI!.run(IMAGE_MODEL, {
        multipart: {
          body: formRequest.body,
          contentType: formRequest.headers.get('content-type') || 'multipart/form-data',
        },
      });
      const data = cleanBase64(out?.image);
      if (!data) throw Object.assign(new Error('empty'), { status: 502 });
      return data;
    };
    let data: string;
    try {
      data = await run(makeForm('input_image'));
    } catch (err) {
      // The name of the field that carries the source picture is the one part of this model's
      // contract Cloudflare does not publish. The other name the same API uses is tried once.
      if (!source) throw err;
      data = await run(makeForm('image'));
    }
    return { image: { mimeType: sniffMime(data), data }, model: IMAGE_MODEL };
  };

  // The cheap engine: one 1024x1024 picture costs about 43 neurons against Klein's 104, so it is the
  // fallback when Klein refuses and the first choice once most of the day's allowance is gone.
  const schnellImage = async () => {
    const out: any = await env.AI!.run(IMAGE_MODEL_CHEAP, { prompt, width: w, height: h, steps: CHEAP_STEPS });
    const data = cleanBase64(out?.image);
    if (!data) throw Object.assign(new Error('empty'), { status: 502 });
    return { image: { mimeType: sniffMime(data), data }, model: IMAGE_MODEL_CHEAP };
  };

  // AI Horde: volunteers' GPUs, genuinely free and usable with no account at all (the
  // anonymous key is 0000000000). Its queue is shared, so the predicted wait is the honest
  // signal: submit, look at it, and leave quickly instead of parking the request in a queue.
  const aiHordeImage = async () => {
    const hordeKey = env.AIHORDE_API_KEY?.trim() || '0000000000';
    const hordeHeaders = { 'Content-Type': 'application/json', apikey: hordeKey, 'Client-Agent': 'sora-app:1.0' };
    // Horde wants multiples of 64, and the anonymous key is capped at 8 steps and 1024 per side.
    const snap = (v: number) => Math.min(1024, Math.max(64, Math.round(v / 64) * 64));
    const submit = await fetchWithTimeout(
      `${AIHORDE_BASE}/generate/async`,
      {
        method: 'POST',
        headers: hordeHeaders,
        body: JSON.stringify({
          prompt,
          params: { width: snap(w), height: snap(h), steps: 6, cfg_scale: 1, sampler_name: 'k_euler', n: 1 },
          models: [env.AIHORDE_MODEL?.trim() || AIHORDE_MODEL],
          r2: true,
          nsfw: false,
          censor_nsfw: true,
        }),
      },
      15000,
    );
    if (!submit.ok) throw Object.assign(new Error('upstream'), { status: submit.status });
    const job = (await submit.json().catch(() => null)) as any;
    const id = typeof job?.id === 'string' ? job.id : '';
    if (!id) throw Object.assign(new Error('upstream'), { status: 502 });
    const drop = () =>
      fetchWithTimeout(`${AIHORDE_BASE}/generate/status/${id}`, { method: 'DELETE', headers: hordeHeaders }, 8000).catch(() => {});
    const deadline = Date.now() + AIHORDE_BUDGET_MS;
    let done = false;
    while (Date.now() < deadline) {
      await new Promise((res) => setTimeout(res, 1500));
      const check = await fetchWithTimeout(`${AIHORDE_BASE}/generate/check/${id}`, { headers: hordeHeaders }, 10000);
      const state = check.ok ? ((await check.json().catch(() => null)) as any) : null;
      if (!state) {
        await drop();
        throw Object.assign(new Error('upstream'), { status: 502 });
      }
      if (state.done) {
        done = true;
        break;
      }
      if (Number(state.wait_time) > AIHORDE_MAX_WAIT) {
        await drop();
        throw Object.assign(new Error('queue'), { status: 408 });
      }
    }
    if (!done) {
      await drop();
      throw Object.assign(new Error('queue'), { status: 408 });
    }
    const finished = await fetchWithTimeout(`${AIHORDE_BASE}/generate/status/${id}`, { headers: hordeHeaders }, 15000);
    if (!finished.ok) throw Object.assign(new Error('upstream'), { status: finished.status });
    const data = (await finished.json().catch(() => null)) as any;
    const gen = (data?.generations || [])[0] || {};
    const img = typeof gen.img === 'string' ? gen.img : '';
    let base64 = '';
    if (img.startsWith('http')) {
      const file = await fetchWithTimeout(img, {}, 20000);
      if (!file.ok) throw Object.assign(new Error('upstream'), { status: file.status });
      base64 = toBase64(await file.arrayBuffer());
    } else {
      base64 = cleanBase64(img);
    }
    if (!base64) throw Object.assign(new Error('empty'), { status: 502 });
    return { image: { mimeType: sniffMime(base64), data: base64 }, model: 'aihorde' };
  };

  // Order matters: the best free engine first, then the free volunteer network (which leaves
  // fast when its queue is long), then the cheap in-Worker backup, then the Pollinations
  // account (its own credit) and finally the keyless endpoint, so an image request never
  // hard-fails. Error text stays generic: no vendor or secret names reach the client.
  const t0 = Date.now();
  const models = Array.from(new Set([k.polImageModel, 'flux', 'turbo']));
  // Arabic words are drawn here, never asked of the model: a picture with Arabic script in it comes
  // back garbled. The picture is generated clean and the text goes on top with a real Arabic font.
  const arText = typeof body.arText === 'string' ? body.arText.trim().slice(0, 120) : '';
  const arPos = body.arPosition === 'top' || body.arPosition === 'center' ? body.arPosition : 'bottom';
  const arSize = Number(body.arSize) > 0 ? Math.min(160, Math.max(18, Number(body.arSize))) : 0;
  const arColor = typeof body.arColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.arColor) ? body.arColor : '#ffffff';
  const withText = async (result: { image: { mimeType: string; data: string }; model: string }) => {
    if (!arText) return result;
    const drawn = await drawArabicText(result.image.data, result.image.mimeType, w, h, req.url, env.ASSETS, {
      text: arText,
      position: arPos,
      size: arSize,
      color: arColor,
    });
    return { ...result, image: drawn };
  };

  // The day's free allowance decides the order, not a fixed list: the best engine first while the
  // allowance is healthy, the cheap one first once most of it is gone, and only the engines that
  // cost no neurons once it is spent. An edit has no substitute, so it never falls through to a
  // plain generation that would ignore the picture he sent.
  const budget: BudgetState = await readBudget(env.DB).catch(() => ({
    used: 0,
    limit: DAILY_NEURONS,
    level: 'full' as const,
    resetsInMs: msUntilReset(),
  }));
  const allowanceOf = (state: BudgetState) => ({
    used: state.used,
    limit: state.limit,
    level: state.level,
    resetsInMs: state.resetsInMs,
  });

  type Attempt = { label: string; run: () => Promise<{ image: { mimeType: string; data: string }; model: string }>; cost: number };
  const attempts: Attempt[] = [];
  let skippedForCost = false;
  for (const engine of planAttempts({ edit, level: budget.level, ai: !!env.AI }) as Engine[]) {
    if (engine === 'klein') {
      const cost = kleinNeurons(w, h, edit);
      if (!canAfford(budget, cost)) { skippedForCost = true; continue; }
      attempts.push({ label: edit ? 'klein-edit' : 'klein', run: () => kleinImage(sourceImage), cost });
    } else if (engine === 'schnell') {
      const cost = schnellNeurons(w, h, CHEAP_STEPS);
      if (!canAfford(budget, cost)) { skippedForCost = true; continue; }
      attempts.push({ label: 'schnell', run: schnellImage, cost });
    } else if (engine === 'horde') {
      attempts.push({ label: 'aihorde', run: aiHordeImage, cost: 0 });
    } else if (engine === 'pollinations') {
      if (k.isPol) for (const m of models) attempts.push({ label: m, run: () => pollinationsImage(m, false), cost: 0 });
    } else {
      for (const m of ['flux', 'turbo']) attempts.push({ label: m + '-keyless', run: () => pollinationsImage(m, true), cost: 0 });
    }
  }

  const budgetNow = () => readBudget(env.DB).catch(() => budget);
  if (!attempts.length) {
    const state = await budgetNow();
    if (state.level === 'spent') {
      return json({ error: allowanceMessage(arabicBrief, state.resetsInMs), code: 'ALLOWANCE_SPENT', allowance: allowanceOf(state) }, 429);
    }
    if (edit) return json({ error: editUnavailable(arabicBrief), code: 'EDIT_UNAVAILABLE', allowance: allowanceOf(state) }, 503);
    return json({ error: allowanceMessage(arabicBrief, state.resetsInMs), code: 'ALLOWANCE_SPENT', allowance: allowanceOf(state) }, 429);
  }

  let lastStatus = 0;
  let timedOut = false;
  for (const a of attempts) {
    for (let retry = 0; retry < 2; retry++) {
      try {
        const result = await withText(await a.run());
        // Counted only after the call worked: a refused request costs nothing.
        if (a.cost > 0) await spend(env.DB, a.cost, true).catch(() => {});
        const after = await budgetNow();
        return json({
          ...result,
          model: 'prism',
          provider: 'Sora',
          prompt: expandedPrompt,
          ask,
          translated: guarded.translated,
          arText: arText || null,
          latencyMs: Date.now() - t0,
          edited: edit || undefined,
          allowance: allowanceOf(after),
        });
      } catch (err: any) {
        console.warn('[Nova] image attempt failed', a.label, err?.name, err?.message);
        if (err?.name === 'AbortError') { timedOut = true; break; }
        lastStatus = Number(err?.status) || 502;
        // Busy or server error: wait briefly and retry the same option once.
        if (retry === 0 && (lastStatus === 429 || lastStatus >= 500)) {
          await new Promise((res) => setTimeout(res, 2500));
          continue;
        }
        break;
      }
    }
  }
  // Every engine failed, and at least one was skipped because the day's neurons ran out: say that,
  // with the time it comes back, instead of a generic failure.
  if (skippedForCost) {
    const state = await budgetNow();
    if (state.level === 'spent') {
      return json({ error: allowanceMessage(arabicBrief, state.resetsInMs), code: 'ALLOWANCE_SPENT', allowance: allowanceOf(state) }, 429);
    }
  }
  if (timedOut && !lastStatus) return json({ error: 'Image generation timed out. Try again.' }, 504);
  if (lastStatus === 429) return json({ error: 'Image generation is busy right now. Try again in a minute.' }, 429);
  return json({ error: edit ? editUnavailable(arabicBrief) : 'Image generation is unavailable right now.' }, edit ? 503 : 502);
}

// ---------- /api/video ----------
// Short clips are rendered by an external engine from the prompt text: create answers with a project
// id at once, and the client asks /api/video/status for one poll per call. Responses stay generic:
// no vendor or secret names, details only in the server log. The rules live in worker/video.ts.
const VIDEO_ENGINE_BASE = 'https://apihub.agnes-ai.com';

async function videoCreate(req: Request, env: Env, uid: string): Promise<Response> {
  const body = await readJson(req);
  const k = keys(env);
  const raw = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!raw) return json({ error: 'A video prompt is required.' }, 400);
  if (raw.length > 1000) return json({ error: 'Video prompt is too long (max 1000 characters).' }, 400);
  if (!k.isAgnes) return json({ error: VIDEO_UNAVAILABLE, code: 'unavailable' }, 503);
  // The engine reads English only; an Arabic brief is translated first, and kept as written if that
  // fails. The history keeps the person's own words.
  const english = await ensureEnglishPrompt(env, uid, raw);
  try {
    const r = await fetchWithTimeout(`${VIDEO_ENGINE_BASE}/v1/videos`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${k.agnesKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: VIDEO_MODEL,
        prompt: english.prompt,
        mode: 'text',
        seconds: String(VIDEO_SECONDS),
        size: VIDEO_SIZE,
        aspect_ratio: VIDEO_ASPECT,
      }),
    }, 20000);
    if (!r.ok) {
      const errText = await r.text().catch(() => '');
      console.warn('[Nova] video provider HTTP', r.status, errText.slice(0, 160));
      const fail = videoCreateFailure(r.status, errText);
      return json({ error: fail.error, code: fail.code }, fail.status);
    }
    const data = (await r.json().catch(() => null)) as any;
    const project = typeof data?.video_id === 'string' ? data.video_id : typeof data?.id === 'string' ? data.id : '';
    if (!project) return json({ error: VIDEO_UNAVAILABLE, code: 'unavailable' }, 502);
    // The row is written now, so a clip still reaches the history when the tab is closed mid-render.
    await videoPending(env.DB, uid, project, raw, VIDEO_SECONDS);
    // Counted now, because this attempt actually became a render.
    await hitLimit(env.DB, uid, 'video-day', DAILY_VIDEO, 86_400_000);
    return json({ project, seconds: VIDEO_SECONDS, provider: 'Sora', model: 'prism' });
  } catch (err: any) {
    if (err?.name === 'AbortError') return json({ error: 'Video generation timed out. Try again.', code: 'timeout' }, 504);
    console.warn('[Nova] video create failed', String(err).slice(0, 160));
    return json({ error: VIDEO_UNAVAILABLE, code: 'unavailable' }, 502);
  }
}

async function videoStatus(req: Request, env: Env, url: URL, uid: string): Promise<Response> {
  const k = keys(env);
  const project = (url.searchParams.get('project') || '').trim();
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(project)) return json({ error: 'A valid project id is required.' }, 400);
  if (!k.isAgnes) return json({ error: VIDEO_UNAVAILABLE, code: 'unavailable' }, 503);
  try {
    const r = await fetchWithTimeout(`${VIDEO_ENGINE_BASE}/agnesapi?video_id=${encodeURIComponent(project)}&model_name=${VIDEO_MODEL}`, {
      headers: { Authorization: `Bearer ${k.agnesKey}` },
    }, 20000);
    if (!r.ok) {
      const errText = await r.text().catch(() => '');
      console.warn('[Nova] video status HTTP', r.status, errText.slice(0, 160));
      const fail = videoStatusFailure(r.status, errText);
      if (!fail) return json({ status: 'running' });
      return json({ error: fail.error, code: fail.code }, fail.status);
    }
    const data = (await r.json().catch(() => null)) as any;
    const status = typeof data?.status === 'string' ? data.status : 'running';
    if (status === 'completed' && typeof data?.url === 'string' && data.url.startsWith('https://')) {
      await videoFinish(env.DB, uid, project, data.url);
      // The clip plays from this origin, so the player can seek and the download button can save it.
      return json({ status: 'done', video: { url: `/api/videos/${encodeURIComponent(project)}/file` }, provider: 'Sora', model: 'prism' });
    }
    if (status === 'failed') {
      console.warn('[Nova] video render failed', typeof data?.error === 'string' ? data.error.slice(0, 160) : '');
      await videoFail(env.DB, uid, project);
      return json({ status: 'error', error: VIDEO_FAILED, code: 'failed' });
    }
    return json({ status: 'running' });
  } catch (err: any) {
    if (err?.name === 'AbortError') return json({ status: 'running' });
    return json({ error: VIDEO_UNAVAILABLE, code: 'unavailable' }, 502);
  }
}

// ---------- /api/speech ----------
// Speech out and speech in on the Groq key this deployment already holds: Orpheus reads a reply aloud
// (Arabic voice for Arabic text, English voice otherwise) and Whisper turns a recording into text.
// Nothing here names the vendor in a response; details stay in the server log.
const SPEECH_BASE = 'https://api.groq.com/openai/v1';

async function speechTts(req: Request, env: Env, uid: string): Promise<Response> {
  const body = await readJson(req);
  const k = keys(env);
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) return json({ error: 'Nothing to read out.' }, 400);
  if (text.length > SPEECH_MAX_CHARS) return json({ error: 'That is too long to read out. Keep it shorter.', code: 'too_long' }, 413);
  if (!k.isGroq) return json({ error: SPEECH_NO_KEY, code: 'unavailable' }, 503);
  const payload = ttsBody(text);
  try {
    const r = await fetchWithTimeout(`${SPEECH_BASE}/audio/speech`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${k.groqKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }, 30000);
    if (!r.ok) {
      const errText = await r.text().catch(() => '');
      console.warn('[Nova] speech out HTTP', r.status, errText.slice(0, 160));
      const fail = speechFailure(r.status, errText);
      return json({ error: fail.error, code: fail.code }, fail.status);
    }
    const audio = await r.arrayBuffer();
    if (!audio.byteLength) return json({ error: 'The voice returned nothing. Try again.', code: 'unavailable' }, 502);
    return new Response(audio, {
      headers: {
        'Content-Type': 'audio/wav',
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
        'X-Speech-Lang': payload.model === SPEECH_TTS_MODEL_AR ? 'ar' : 'en',
      },
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') return json({ error: 'The voice took too long. Try again.', code: 'unavailable' }, 504);
    console.warn('[Nova] speech out failed', String(err).slice(0, 160));
    return json({ error: speechFailure(502).error, code: 'unavailable' }, 502);
  }
}

async function speechStt(req: Request, env: Env): Promise<Response> {
  const k = keys(env);
  if (!k.isGroq) return json({ error: SPEECH_NO_KEY, code: 'unavailable' }, 503);
  const buf = await req.arrayBuffer().catch(() => null);
  if (!buf || !buf.byteLength) return json({ error: 'No recording was sent.' }, 400);
  if (buf.byteLength > SPEECH_MAX_AUDIO_BYTES) return json({ error: 'That recording is too large.', code: 'too_long' }, 413);
  const type = (req.headers.get('Content-Type') || 'audio/webm').split(';')[0].trim() || 'audio/webm';
  const form = new FormData();
  form.append('file', new File([buf], clipName(type), { type }));
  form.append('model', SPEECH_STT_MODEL);
  form.append('response_format', 'json');
  try {
    const r = await fetchWithTimeout(`${SPEECH_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${k.groqKey}` },
      body: form,
    }, 60000);
    if (!r.ok) {
      const errText = await r.text().catch(() => '');
      console.warn('[Nova] speech in HTTP', r.status, errText.slice(0, 160));
      const fail = speechFailure(r.status, errText);
      return json({ error: fail.error, code: fail.code }, fail.status);
    }
    const data = (await r.json().catch(() => null)) as any;
    const text = typeof data?.text === 'string' ? data.text.trim() : '';
    if (!text) return json({ error: 'I could not make out any words in that recording.', code: 'empty' }, 422);
    return json({ text });
  } catch (err: any) {
    if (err?.name === 'AbortError') return json({ error: 'That recording took too long to read.', code: 'unavailable' }, 504);
    console.warn('[Nova] speech in failed', String(err).slice(0, 160));
    return json({ error: speechFailure(502).error, code: 'unavailable' }, 502);
  }
}


// ---------- /api/photo ----------
// One edit, one transformation. The picture goes up as an authenticated asset, so no plain link
// reaches it, and the edited version is pulled back with the key and secret and handed to the app
// as bytes. The upload is destroyed straight after, so the account holds nothing.
async function photoEdit(req: Request, env: Env, uid: string): Promise<Response> {
  const k = photoKeys(env as unknown as Record<string, unknown>);
  if (!k.ready) return json({ error: PHOTO_NOT_ON, code: 'off' }, 503);
  const body = await readJson(req);
  const op = typeof body.op === 'string' ? body.op : '';
  const data = typeof body.data === 'string' ? body.data : '';
  const transformation = transformationFor(op, { width: body.width, height: body.height });
  if (!transformation) return json({ error: PHOTO_UNAVAILABLE, code: 'bad_op' }, 400);
  const bytes = photoByteSize(data);
  if (!bytes) return json({ error: PHOTO_NOT_A_PICTURE }, 400);
  if (bytes > PHOTO_MAX_BYTES) return json({ error: PHOTO_TOO_BIG, code: 'too_big' }, 413);

  const mime = mimeOf(data);
  // Always come back as PNG: removing a background produces transparency, and a JPEG would
  // flatten it onto white. The edited picture is stored as a PNG in his own pictures.
  const format = 'png';
  const publicId = photoPublicId(uid, Date.now());
  const timestamp = String(Math.floor(Date.now() / 1000));
  const params = { timestamp, type: 'authenticated', public_id: publicId };

  try {
    const signature = await signParams(params, k.secret);
    const form = new FormData();
    form.append('file', 'data:' + mime + ';base64,' + base64Payload(data));
    form.append('api_key', k.key);
    form.append('signature', signature);
    form.append('timestamp', timestamp);
    form.append('type', 'authenticated');
    form.append('public_id', publicId);

    const up = await fetchWithTimeout(uploadEndpoint(k.cloud), { method: 'POST', body: form }, 60000);
    if (!up.ok) {
      const errText = await up.text().catch(() => '');
      console.warn('[Nova] photo upload HTTP', up.status, errText.slice(0, 160));
      return json({ error: PHOTO_UNAVAILABLE, code: 'unavailable' }, 502);
    }

    const down = await fetchWithTimeout(
      downloadEndpoint(k.cloud, publicId, format, transformation),
      { headers: { Authorization: basicAuth(k.key, k.secret) } },
      60000
    );
    if (!down.ok) {
      const errText = await down.text().catch(() => '');
      console.warn('[Nova] photo edit HTTP', down.status, errText.slice(0, 160));
      return json({ error: PHOTO_UNAVAILABLE, code: 'unavailable' }, 502);
    }
    const edited = await down.arrayBuffer();
    if (!edited.byteLength) return json({ error: PHOTO_UNAVAILABLE, code: 'unavailable' }, 502);

    // The original is not needed once the edit is done: destroy it so nothing sits in the account.
    void (async () => {
      try {
        const destroyTs = String(Math.floor(Date.now() / 1000));
        const destroyParams = { timestamp: destroyTs, type: 'authenticated', public_id: publicId };
        const destroySig = await signParams(destroyParams, k.secret);
        const destroyForm = new FormData();
        destroyForm.append('api_key', k.key);
        destroyForm.append('signature', destroySig);
        destroyForm.append('timestamp', destroyTs);
        destroyForm.append('type', 'authenticated');
        destroyForm.append('public_id', publicId);
        await fetchWithTimeout('https://api.cloudinary.com/v1_1/' + k.cloud + '/image/destroy', { method: 'POST', body: destroyForm }, 20000);
      } catch (err) {
        console.warn('[Nova] photo cleanup failed', String(err).slice(0, 120));
      }
    })();

    return new Response(edited, {
      headers: {
        'Content-Type': down.headers.get('Content-Type') || 'image/png',
        'Cache-Control': 'no-store',
        'X-Photo-Counts': String(countsFor(op)),
      },
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') return json({ error: PHOTO_UNAVAILABLE, code: 'unavailable' }, 504);
    console.warn('[Nova] photo edit failed', String(err).slice(0, 160));
    return json({ error: PHOTO_UNAVAILABLE, code: 'unavailable' }, 502);
  }
}

// ---------- /api/scan (TCP scanner on Workers connect() sockets) ----------
const COMMON_SERVICES: Record<number, string> = {
  21: 'FTP', 22: 'SSH', 23: 'Telnet', 25: 'SMTP', 53: 'DNS', 80: 'HTTP', 110: 'POP3', 111: 'RPCBind',
  135: 'MSRPC', 139: 'NetBIOS', 143: 'IMAP', 443: 'HTTPS', 445: 'SMB', 993: 'IMAPS', 995: 'POP3S',
  1433: 'MSSQL', 1521: 'Oracle', 3000: 'Node/Dev', 3306: 'MySQL', 3389: 'RDP', 5000: 'Flask/Dev',
  5432: 'PostgreSQL', 5900: 'VNC', 6379: 'Redis', 8000: 'HTTP-Alt', 8080: 'HTTP-Proxy', 8443: 'HTTPS-Alt',
  9000: 'SonarQube/PHP', 9200: 'Elasticsearch', 27017: 'MongoDB',
};
const DEFAULT_PORTS = [21, 22, 23, 25, 53, 80, 110, 111, 135, 139, 143, 443, 445, 993, 995, 1433, 1521, 3000, 3306, 3389, 5000, 5432, 5900, 6379, 8000, 8080, 8443, 9200, 27017];
// Free-plan Workers allow 50 subrequests per request (one is used for DNS) and 6 open connections at once.
const MAX_PORTS_PER_SCAN = 45;
const MAX_CONCURRENCY = 6;

function parsePorts(spec: string): number[] {
  const ports = new Set<number>();
  for (const raw of spec.split(',')) {
    const item = raw.trim();
    if (item.includes('-')) {
      const [a, b] = item.split('-', 2).map(s => parseInt(s.trim(), 10));
      if (Number.isFinite(a) && Number.isFinite(b) && b >= a && b - a < 100000) {
        for (let p = a; p <= b && ports.size <= MAX_PORTS_PER_SCAN + 1; p++) ports.add(p);
      }
    } else if (/^\d+$/.test(item)) {
      ports.add(parseInt(item, 10));
    }
  }
  const valid = [...ports].filter(p => p >= 1 && p <= 65535).sort((x, y) => x - y);
  return valid.length ? valid : DEFAULT_PORTS;
}

function isPrivateOrReserved(ip: string): boolean {
  const m = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return true;
  const [a, b] = [parseInt(m[1], 10), parseInt(m[2], 10)];
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

async function resolveHost(host: string): Promise<string> {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host;
  const r = await fetchWithTimeout(
    `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
    { headers: { Accept: 'application/dns-json' } },
    4000
  );
  if (!r.ok) throw new Error(`DNS lookup failed (HTTP ${r.status})`);
  const data: any = await r.json();
  const rec = (data?.Answer ?? []).find((a: any) => a?.type === 1 && typeof a?.data === 'string');
  if (!rec) throw new Error(`no IPv4 address found`);
  return rec.data;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
}

async function probePort(ip: string, port: number, timeoutMs: number) {
  const t0 = Date.now();
  let socket: ReturnType<typeof connect> | null = null;
  try {
    socket = connect({ hostname: ip, port }, { secureTransport: 'off', allowHalfOpen: false });
    await withTimeout(socket.opened, timeoutMs);
    const latency = Math.round((Date.now() - t0) * 100) / 100;
    let banner = '';
    try {
      const trigger = [80, 3000, 5000, 8000, 8080, 8443].includes(port) ? 'HEAD / HTTP/1.0\r\n\r\n' : '\r\n';
      const writer = socket.writable.getWriter();
      await writer.write(new TextEncoder().encode(trigger));
      writer.releaseLock();
      const reader = socket.readable.getReader();
      const chunk = await withTimeout(reader.read(), 800);
      if (chunk.value && chunk.value.length) {
        banner = new TextDecoder().decode(chunk.value.subarray(0, 1024)).trim().split(/\r?\n/)[0].slice(0, 120);
      }
    } catch {
      banner = '';
    }
    return { port, state: 'open', service: COMMON_SERVICES[port] || 'Unknown', latency_ms: latency, banner };
  } catch {
    return null;
  } finally {
    try { await socket?.close(); } catch { /* ignore */ }
  }
}

async function scan(req: Request): Promise<Response> {
  try {
    const { target, ports, timeout = 1.0, concurrency = 100 } = await readJson(req);
    if (!target || typeof target !== 'string') {
      return json({ error: 'Target IP or hostname is required.' }, 400);
    }
    const host = target.trim();
    if (!/^[a-zA-Z0-9.-]+$/.test(host)) {
      return json({ error: 'Invalid target host format. Supply an IP or domain.' }, 400);
    }
    const timeoutMs = Math.min(Math.max(Number(timeout) || 1.0, 0.1), 5.0) * 1000;
    const conc = Math.min(Math.max(Math.floor(Number(concurrency) || 100), 1), MAX_CONCURRENCY);
    const portStr = Array.isArray(ports) ? ports.join(',') : typeof ports === 'string' ? ports.trim() : '';
    const portList = portStr && /^[0-9,\s-]+$/.test(portStr) ? parsePorts(portStr) : DEFAULT_PORTS;
    if (portList.length > MAX_PORTS_PER_SCAN) {
      return json({ error: `This Cloudflare deployment scans up to ${MAX_PORTS_PER_SCAN} ports per request (free plan limit). Narrow the port list.` }, 400);
    }

    const t0 = Date.now();
    let ip: string;
    try {
      ip = await resolveHost(host);
    } catch (e: any) {
      return json({ success: false, target: host, error: `Failed to resolve host '${host}': ${e?.message || 'unknown error'}` });
    }
    if (isPrivateOrReserved(ip)) {
      return json({ error: 'Scanning private, loopback or reserved addresses is not supported from Cloudflare Workers.' }, 400);
    }

    const results: Array<NonNullable<Awaited<ReturnType<typeof probePort>>>> = [];
    const queue = [...portList];
    const worker = async () => {
      while (queue.length) {
        const p = queue.shift()!;
        const r = await probePort(ip, p, timeoutMs);
        if (r) results.push(r);
      }
    };
    await Promise.all(Array.from({ length: conc }, worker));
    results.sort((a, b) => a.port - b.port);
    return json({
      success: true,
      target: host,
      ip,
      scanned_ports: portList.length,
      open_count: results.length,
      elapsed_seconds: Math.round((Date.now() - t0)) / 1000,
      open_ports: results,
    });
  } catch (err: any) {
    return json({ error: err?.message || 'Scan execution failed' }, 500);
  }
}


// ---- Public-destination guard for /api/site-check ----
function expandIPv6(ip: string): number[] | null {
  let a = ip.toLowerCase().split('%')[0];
  const v4 = a.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const n = v4.slice(1).map(Number);
    if (n.some(x => x > 255)) return null;
    a = a.slice(0, a.length - v4[0].length) + ((n[0] << 8) | n[1]).toString(16) + ':' + ((n[2] << 8) | n[3]).toString(16);
  }
  const halves = a.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const parts = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  if (parts.length !== 8) return null;
  const out = parts.map(x => (/^[0-9a-f]{1,4}$/.test(x) ? parseInt(x, 16) : NaN));
  return out.some(Number.isNaN) ? null : out;
}

// Only global unicast IPv6 (2000::/3) is allowed, minus documentation, 6to4, Teredo and benchmarking space.
function isPublicIPv6(ip: string): boolean {
  const g = expandIPv6(ip);
  if (!g) return false;
  if ((g[0] & 0xe000) !== 0x2000) return false;
  if (g[0] === 0x2001 && (g[1] === 0x0db8 || g[1] === 0x0000 || (g[1] & 0xfff0) === 0x0010 || g[1] === 0x0002)) return false;
  if (g[0] === 0x2002) return false;
  if (g[0] === 0x3fff) return false;
  return true;
}

async function dohRecords(host: string, type: 'A' | 'AAAA'): Promise<string[]> {
  const r = await fetchWithTimeout(
    `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
    { headers: { Accept: 'application/dns-json' } },
    4000
  );
  if (!r.ok) throw new Error(`DNS lookup failed (HTTP ${r.status})`);
  const data: any = await r.json();
  const want = type === 'A' ? 1 : 28;
  return (data?.Answer ?? []).filter((a: any) => a?.type === want && typeof a?.data === 'string').map((a: any) => a.data as string);
}

// Resolves A and AAAA. Every address must be public; a single private, loopback, link-local,
// metadata or reserved address rejects the whole domain. Returns a sorted, comparable set.
async function resolvePublicOnly(host: string): Promise<string[]> {
  const [a, aaaa] = await Promise.all([dohRecords(host, 'A'), dohRecords(host, 'AAAA')]);
  const all = [...a, ...aaaa];
  if (!all.length) throw new Error('no address found');
  for (const ip of a) if (isPrivateOrReserved(ip)) throw new Error('PRIVATE');
  for (const ip of aaaa) if (!isPublicIPv6(ip)) throw new Error('PRIVATE');
  return all.sort();
}

// Workers cannot pin the connection to a validated IP, so this re-resolves right before each
// request and again after it, and drops the result if the answer changed (DNS rebinding).
async function guardedFetch(host: string, scheme: 'https' | 'http', before: string[], ms: number): Promise<Response> {
  const now = await resolvePublicOnly(host);
  if (now.join(',') !== before.join(',')) throw new Error('REBIND');
  const res = await fetchWithTimeout(`${scheme}://${host}/`, {
    method: 'GET',
    redirect: 'manual', // never follow: a redirect target is only displayed, never fetched
    credentials: 'omit' as any,
    headers: { 'User-Agent': 'SoraSiteCheck/1.0' },
  }, ms);
  const after = await resolvePublicOnly(host);
  if (after.join(',') !== before.join(',')) { try { await res.body?.cancel(); } catch { /* ignore */ } throw new Error('REBIND'); }
  try { await res.body?.cancel(); } catch { /* ignore */ }
  return res;
}

// ---------- /api/site-check ----------
// Reads the security headers a public site sends. The caller must confirm they own the domain.
type CheckStatus = 'pass' | 'warn' | 'fail' | 'info';
interface SiteCheckItem { id: string; label: string; status: CheckStatus; value: string; advice: string }

async function siteCheck(req: Request): Promise<Response> {
  try {
    const body: any = await readJson(req);
    if (body?.owned !== true) {
      return json({ error: 'Confirm that you own or are allowed to test this domain.' }, 400);
    }
    const raw = typeof body?.domain === 'string' ? body.domain.trim().toLowerCase() : '';
    const host = raw.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!host || host.length > 253 || !/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) {
      return json({ error: 'Enter a domain name such as example.com (no IP addresses or ports).' }, 400);
    }
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return json({ error: 'Local and internal names are not supported.' }, 400);
    }
    let addrs: string[];
    try {
      addrs = await resolvePublicOnly(host);
    } catch (e: any) {
      if (e?.message === 'PRIVATE') return json({ error: 'That domain points to a private or reserved address.' }, 400);
      return json({ error: `Could not resolve ${host}: ${e?.message || 'DNS error'}` }, 400);
    }

    const items: SiteCheckItem[] = [];
    const add = (id: string, label: string, status: CheckStatus, value: string, advice: string) =>
      items.push({ id, label, status, value, advice });

    // HTTPS reachability. Workers validate the certificate chain, so a failure here means
    // the TLS handshake or the certificate was rejected. Expiry dates are not readable from a Worker.
    let res: Response | null = null;
    try {
      res = await guardedFetch(host, 'https', addrs, 8000);
      add('tls', 'HTTPS and certificate', 'pass', `HTTPS answered with HTTP ${res.status}`, 'The TLS handshake and certificate chain were accepted.');
    } catch (e: any) {
      if (e?.message === 'REBIND' || e?.message === 'PRIVATE') return json({ error: 'The domain changed its DNS answer or points to a non-public address, so the check was stopped.' }, 400);
      add('tls', 'HTTPS and certificate', 'fail', 'Could not complete an HTTPS request', 'Check that the certificate is valid, not expired, matches the domain, and that port 443 is open.');
    }

    // Plain HTTP should redirect to HTTPS.
    try {
      const r = await guardedFetch(host, 'http', addrs, 6000);
      const loc = r.headers.get('location') || '';
      if (r.status >= 300 && r.status < 400 && /^https:\/\//i.test(loc)) add('redirect', 'HTTP to HTTPS redirect', 'pass', `${r.status} to ${loc.slice(0, 120)}`, 'Visitors on http:// are sent to https://.');
      else add('redirect', 'HTTP to HTTPS redirect', 'fail', `HTTP answered ${r.status} without redirecting to https`, 'Redirect all http:// traffic to https:// (301) at the server or CDN.');
    } catch (e: any) {
      if (e?.message === 'REBIND' || e?.message === 'PRIVATE') return json({ error: 'The domain changed its DNS answer or points to a non-public address, so the check was stopped.' }, 400);
      add('redirect', 'HTTP to HTTPS redirect', 'info', 'Port 80 did not answer', 'Fine if the site is HTTPS only, but a redirect helps visitors who type http://.');
    }

    if (res) {
      const h = res.headers;
      const hsts = h.get('strict-transport-security');
      if (!hsts) add('hsts', 'Strict-Transport-Security', 'fail', 'Missing', 'Add: Strict-Transport-Security: max-age=31536000; includeSubDomains');
      else {
        const age = parseInt((hsts.match(/max-age=(\d+)/i) || [])[1] || '0', 10);
        add('hsts', 'Strict-Transport-Security', age >= 15552000 ? 'pass' : 'warn', hsts.slice(0, 160), age >= 15552000 ? 'HSTS is on with a long lifetime.' : 'Raise max-age to at least 15552000 (6 months), ideally 31536000.');
      }
      const csp = h.get('content-security-policy');
      if (!csp) add('csp', 'Content-Security-Policy', 'fail', 'Missing', "Add a CSP, for example: default-src 'self'; object-src 'none'; frame-ancestors 'none'");
      else add('csp', 'Content-Security-Policy', /unsafe-inline|unsafe-eval|\*/.test(csp) ? 'warn' : 'pass', csp.slice(0, 200), /unsafe-inline|unsafe-eval|\*/.test(csp) ? 'The policy allows unsafe-inline, unsafe-eval or wildcards, which weakens XSS protection.' : 'A CSP is set.');
      const xfo = h.get('x-frame-options');
      const fa = csp && /frame-ancestors/i.test(csp);
      if (!xfo && !fa) add('frame', 'Clickjacking protection', 'fail', 'No X-Frame-Options or frame-ancestors', 'Add X-Frame-Options: DENY or CSP frame-ancestors.');
      else add('frame', 'Clickjacking protection', 'pass', xfo || 'CSP frame-ancestors', 'Framing is restricted.');
      const nos = h.get('x-content-type-options');
      add('nosniff', 'X-Content-Type-Options', nos && /nosniff/i.test(nos) ? 'pass' : 'fail', nos || 'Missing', nos ? 'MIME sniffing is disabled.' : 'Add: X-Content-Type-Options: nosniff');
      const rp = h.get('referrer-policy');
      add('referrer', 'Referrer-Policy', rp ? 'pass' : 'warn', rp || 'Missing', rp ? 'Referrer leakage is controlled.' : 'Add: Referrer-Policy: strict-origin-when-cross-origin');
      const pp = h.get('permissions-policy');
      add('permissions', 'Permissions-Policy', pp ? 'pass' : 'warn', pp ? pp.slice(0, 160) : 'Missing', pp ? 'Browser features are restricted.' : 'Add a Permissions-Policy that turns off camera, microphone and geolocation if unused.');
      const server = h.get('server');
      const powered = h.get('x-powered-by');
      if (powered || (server && /\d/.test(server))) add('leak', 'Version disclosure', 'warn', [server, powered].filter(Boolean).join(' | ').slice(0, 160), 'Hide server and framework version numbers.');
      else add('leak', 'Version disclosure', 'pass', server || 'No version headers', 'No obvious version leak.');
      const cookies: string[] = typeof (h as any).getSetCookie === 'function' ? (h as any).getSetCookie() : [];
      if (cookies.length) {
        const bad = cookies.filter((c) => !/;\s*secure/i.test(c) || !/;\s*httponly/i.test(c) || !/;\s*samesite=/i.test(c)).length;
        add('cookies', 'Cookie flags', bad ? 'warn' : 'pass', `${cookies.length} cookie(s), ${bad} missing Secure, HttpOnly or SameSite`, bad ? 'Set Secure, HttpOnly and SameSite on session cookies.' : 'Cookies carry the recommended flags.');
      }
    }

    const score = items.reduce((n, i) => n + (i.status === 'pass' ? 1 : 0), 0);
    const total = items.filter((i) => i.status !== 'info').length;
    return json({ host, ip: addrs[0], score, total, items, note: 'Certificate expiry dates cannot be read from a Cloudflare Worker, so only certificate validity is checked.' });
  } catch (err: any) {
    return json({ error: err?.message || 'Check failed' }, 500);
  }
}

// ---------- router ----------
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    const { pathname } = url;

    // Accounts: email + password on D1, with the owner password (APP_PASSWORD) as an admin escape hatch.
    const secret = env.APP_PASSWORD?.trim() || '';
    if (!secret) return misconfigured();

    if (pathname === '/logo.png') return logoResponse();

    // Search-engine basics: robots.txt + sitemap.xml are public, no session needed.
    const seo = seoRoute(pathname);
    if (seo) return seo;

    // PWA: web manifest, install icons and the service worker.
    const pwa = await pwaRoute(pathname, env.ASSETS);
    if (pwa) return pwa;
    if (pathname === '/logout') return await handleLogout(req, secret, env.DB);
    if (pathname === '/forgot' || pathname === '/reset') {
      return handleReset(req, env);
    }
    if (pathname === '/login' || pathname === '/signup') {
      if (req.method === 'POST') {
        return pathname === '/login' ? handleSignIn(req, secret, env.DB, ip) : handleSignUp(req, secret, env.DB, ip);
      }
      return handleAuthPage(req);
    }
    if (pathname === '/owner' && req.method === 'POST') return handleOwner(req, secret, ip, env.DB);

    configureFirebase(env.FIREBASE_API_KEY, env.FIREBASE_PROJECT_ID);

    // Make sure the D1 schema exists before any account lookup (memoised per isolate).
    try {
      await ensureSchema(env.DB);
      // Adds session_epoch to databases created before revocation existed (once per isolate).
      await ensureSessionEpoch(env.DB);
    } catch {
      // A schema hiccup must not take the static assets down.
    }

    // Public read-only shared chats.
    if (pathname.startsWith('/s/') && req.method === 'GET') return await handleSharedChat(env.DB, pathname);

    // Exchange a Firebase ID token for our signed session cookie.
    if (pathname === '/api/session' && req.method === 'POST') {
      if (limited('session', ip, 30, 60_000)) return tooMany();
      const body = (await req.json().catch(() => null)) as { idToken?: string; next?: unknown } | null;
      const fbUser = body?.idToken ? await verifyIdToken(String(body.idToken), env.FIREBASE_PROJECT_ID || 'your-firebase-project') : null;
      if (!fbUser) return json({ error: 'Sign in again: the Firebase token was not accepted.' }, 401);
      // Owners come from configuration only, the same rule as worker/admin.ts.
      const owners = (env.OWNER_EMAILS || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const isOwner = !!fbUser.email && owners.includes(fbUser.email.toLowerCase());
      const acct = await upsertAccount(env.DB, fbUser);
      if (acct.suspended) return json({ error: 'Account suspended.' }, 403);
      const target = typeof body?.next === 'string' && body.next.startsWith('/') && !body.next.startsWith('//') ? body.next : '/';
      return json({ ok: true, redirect: target }, 200, {
        'Set-Cookie': await sessionCookieFor(env.DB, secret, fbUser.uid, isOwner || acct.is_admin === 1, isOwner),
      });
    }

    let session = await readSession(req, secret);
    // A valid signature is not enough: the cookie must still match the account epoch and must not be
    // one that was logged out. This single check covers every authenticated request.
    if (session && !(await sessionUsable(env.DB, session))) session = null;
    // Ownership is decided here, from the account id the signed session already carries, so it is
    // correct on the very next request without anyone signing in again, and no request field can set it.
    if (session) session.owner = await isOwnerAccount(env.DB, session.uid, env as any);
    let guestId: string | null = null;
    let guestCookie: string | null = null;

    // The header asks this on load so a signed-in owner never sees the guest buttons.
    if (pathname === '/api/session' && req.method === 'GET' && session) {
      return json({ authenticated: true, owner: session.owner === true, admin: session.admin === true, limits: GUEST_LIMITS });
    }
    // What this session is: its own account id and its own role, nothing about anyone else. The app
    // uses it for the badge, and it is the only place the server tells a caller its own id.
    if (pathname === '/api/me' && req.method === 'GET' && session) {
      return json({ ok: true, uid: session.uid, role: session.owner ? 'owner' : roleOf(session.uid, session.admin === true, env as any) });
    }

    // The Android APK download is for signed-in accounts only; guests are sent to sign in.
    if (!session && (pathname === '/sora-android.apk' || pathname === '/download/sora.apk')) {
      return new Response(null, { status: 302, headers: { Location: '/login', 'Cache-Control': 'no-store' } });
    }

    // One stable download route: it always serves the newest published build, as a file the phone
    // installs, with the version and size taken from the build's own metadata.
    if (pathname === '/download/sora.apk' || pathname === '/sora-android.apk') {
      const assetUrl = (p: string) => new Request(new URL(p, req.url).toString(), { method: 'GET' });
      let meta: { fileName?: string; version?: string } = {};
      try {
        const metaRes = await env.ASSETS.fetch(assetUrl('/sora-apk.json'));
        if (metaRes.ok) meta = (await metaRes.json()) as { fileName?: string; version?: string };
      } catch {
        // No metadata is not fatal: the file still downloads, only the name falls back.
      }
      const file = await env.ASSETS.fetch(assetUrl('/sora-android.apk'));
      if (!file.ok) {
        return new Response('The Android build is not published yet.', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      const headers = new Headers();
      headers.set('Content-Type', 'application/vnd.android.package-archive');
      headers.set('Content-Disposition', `attachment; filename="${meta.fileName || 'sora.apk'}"`);
      headers.set('Cache-Control', 'no-store');
      const length = file.headers.get('content-length');
      if (length) headers.set('Content-Length', length);
      return new Response(file.body, { status: 200, headers });
    }

    // Guest mode: a first-time visitor gets 5 minutes and a few messages before signing in.
    if (!session) {
      if (
        pathname === '/admin' || pathname === '/admin/suspend' || pathname === '/admin/role' ||
        pathname === '/feedback' || pathname === '/feedback/delete'
      ) {
        // Owner-only pages must never fall through to the app shell for a signed-out visitor.
        return new Response(null, {
          status: 302,
          headers: {
            Location: `/login?next=${encodeURIComponent(pathname)}`,
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        });
      }
      if (pathname === '/api/session' && req.method === 'GET') {
        const existing = await readGuest(req, secret);
        if (!existing) return json({ authenticated: false, guest: null, limits: GUEST_LIMITS });
        const remaining = await guestRemaining(env.DB, existing.id);
        const trialEndsAt = await guestTrialEnd(env.DB, existing.id);
        return json({ authenticated: false, guest: { remaining, expiresAt: trialEndsAt }, limits: GUEST_LIMITS });
      }
      if (pathname.startsWith('/api/')) {
        const guestPaths = ['/api/health', '/api/model-status', '/api/chat', '/api/session', '/api/feedback', '/api/intent'];
        const allowed = guestPaths.includes(pathname) || pathname.startsWith('/api/labs/');
        if (!allowed) return json({ error: 'Sign in to use this.', code: 'SIGN_IN_REQUIRED' }, 401);
        if (limited('guest-ip', ip, 40, 60_000)) return tooMany();
        let existing = await readGuest(req, secret);
        if (!existing) {
          const created = await createGuest(env.DB, ip, secret);
          if (!created) {
            return json({ error: 'Too many guest sessions from this network. Sign in to keep going.', code: 'GUEST_LIMIT' }, 429);
          }
          existing = created.guest;
          guestCookie = created.cookie;
        }
        const remaining = await guestRemaining(env.DB, existing.id);
        if (remaining <= 0) {
          return json({ error: 'The guest trial is over. Sign in to keep chatting.', code: 'GUEST_EXPIRED' }, 401);
        }
        guestId = existing.id;
        session = { uid: 'guest:' + existing.id, admin: false, exp: existing.exp };
      } else {
        // Pages load for guests so they can look around; the app shows the sign-in banner.
        const existing = await readGuest(req, secret);
        const asset = await env.ASSETS.fetch(req);
        if (existing) return asset;
        const created = await createGuest(env.DB, ip, secret);
        if (!created) return asset;
        const headers = new Headers(asset.headers);
        headers.append('Set-Cookie', created.cookie);
        return new Response(asset.body, { status: asset.status, headers });
      }
    }

    // Suspended accounts lose pages and API calls immediately (owner sessions skip the lookup).
    if (!guestId && !session.admin && pathname !== '/api/health') {
      let row = await getAccount(env.DB, session.uid);
      if (!row) {
        // Accounts created before the Firebase move live in `users`; mirror them on first request.
        const legacy = await findUserById(env.DB, session.uid);
        if (legacy) row = await upsertAccount(env.DB, { uid: legacy.id, email: legacy.email, name: legacy.name });
      }
      if (!row) {
        if (pathname.startsWith('/api/')) return json({ error: 'Authentication required.' }, 401);
        return new Response(null, { status: 302, headers: { Location: '/login', 'Set-Cookie': 'sora_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0', 'Cache-Control': 'no-store' } });
      }
      if (row.suspended) {
        if (pathname.startsWith('/api/')) return json({ error: 'Account suspended.' }, 403);
        return suspendedPage(langOf(req));
      }
    }

    if (pathname.startsWith('/api/admin/')) {
      const adminApi = await handleAdminApi(req, env, session, url);
      if (adminApi) return adminApi;
    }
    if (pathname === '/admin') {
      const adminPage = await handleAdminPage(req, env, session);
      const adminHeaders = new Headers(adminPage.headers);
      adminHeaders.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(adminPage.body, { status: adminPage.status, headers: adminHeaders });
    }
    if ((pathname === '/admin/suspend' || pathname === '/admin/role') && req.method === 'POST') {
      return await handleAdminAction(req, env, session);
    }

    // Owner reads what people say about Sora here.
    if (pathname === '/feedback' || pathname === '/feedback/delete') {
      const page =
        pathname === '/feedback/delete' && req.method === 'POST'
          ? await handleFeedbackDelete(req, env, session)
          : await handleFeedbackPage(req, env, session);
      const headers = new Headers(page.headers);
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(page.body, { status: page.status, headers });
    }

    if (pathname.startsWith('/api/')) {
      const extras = await handleExtrasApi(req, env.DB, session, url);
      if (extras) return extras;
      const feedback = await handleFeedbackApi(req, env.DB, session, url);
      if (feedback) return feedback;
      if (pathname === '/api/intent' && req.method === 'POST') return await handleIntentApi(req);
      if (pathname.startsWith('/api/labs/')) {
        const labs = await handleLabsApi(req, env, session, url);
        if (labs) return labs;
      }
      // PDF Intelligence: the file stays on the device; only page text arrives here.
      if (pathname.startsWith('/api/coder')) {
        const coder = await handleCoderApi(req, env as any, session, url);
        if (coder) return coder;
      }
      // '/api/coder' starts with '/api/code': the coder route is matched first on purpose.
      if (pathname.startsWith('/api/code')) {
        const code = await handleCodingApi(req, env, session, url);
        if (code) return code;
      }
      if (pathname.startsWith('/api/research')) {
        const research = await handleResearchApi(req, env, session, url);
        if (research) return research;
      }
      if (pathname.startsWith('/api/cyber')) {
        const cyber = await handleCyberApi(req, env as any, session, url);
        if (cyber) return cyber;
      }
      if (pathname.startsWith('/api/deck')) {
        const deck = await handleDeckApi(req, env as any, session, url);
        if (deck) return deck;
      }
      if (pathname.startsWith('/api/design')) {
        const design = await handleDesignApi(req, env, session, url);
        if (design) return design;
      }
      if (pathname.startsWith('/api/agents')) {
        const agents = await handleAgentsApi(req, env, session, url);
        if (agents) return agents;
      }
      if (pathname.startsWith('/api/memory')) {
        const mem = await handleMemoryApi(req, env, session, url);
        if (mem) return mem;
      }
      if (pathname.startsWith('/api/pdf/')) {
        const pdf = await handlePdfApi(req, env, session, url);
        if (pdf) return pdf;
      }
      if (pathname.startsWith('/api/connections')) {
        const conn = await handleConnectionsApi(req, env, session, url);
        if (conn) return conn;
      }
      if (pathname.startsWith('/api/security')) {
        const sec = await handleSecurityApi(req, env, session, url);
        if (sec) return sec;
      }
      if (pathname.startsWith('/api/external-model')) {
        const ext = await handleExternalApi(req, env, session, url);
        if (ext) return ext;
      }
      if (pathname === '/api/health' && req.method === 'GET') return health(env);
      if (pathname === '/api/model-status' && req.method === 'GET') return modelStatus(env);
      if (pathname === '/api/chat' && req.method === 'POST') {
        if (limited('chat', ip, 60, 60_000)) return tooMany();
        await ensureSchema(env.DB);
        const staffRole = session.owner ? 'owner' : roleOf(session.uid, session.admin === true, env as any);
        const owner = staffRole === 'owner';
        // The owner is not throttled per account and has no daily ceiling: the limits exist to keep
        // one shared key usable, and he is the one paying for it. Admins he promotes get more room
        // than an ordinary account, not the owner's unlimited access.
        const perMinute = owner ? 0 : staffRole === 'admin' ? ADMIN_PER_MINUTE : 30;
        if (perMinute > 0 && (await hitLimit(env.DB, session.uid, 'chat', perMinute))) return tooMany();
        if (guestId) {
          const used = await consumeGuestMessage(env.DB, guestId);
          if (!used.ok) return json({ error: 'The guest trial is over. Sign in to keep chatting.', code: 'GUEST_EXPIRED' }, 401);
        }
        if (!owner) {
          const ceiling = staffRole === 'admin' ? DAILY_CHAT * ADMIN_DAILY_CHAT_MULTIPLIER : DAILY_CHAT;
          const quota = await checkQuota(env.DB, session, 'chat', ceiling);
          if (!quota.ok) return json({ error: quota.message }, 429);
        }
        return chat(req, env, session.uid, staffRole);
      }
      if (pathname === '/api/image' && req.method === 'POST') {
        if (limited('image', ip, 10, 60_000)) return tooMany();
        await ensureSchema(env.DB);
        if (await hitLimit(env.DB, session.uid, 'image', 6)) return tooMany();
        const quota = await checkQuota(env.DB, session, 'image', DAILY_IMAGE);
        if (!quota.ok) return json({ error: quota.message }, 429);
        return image(req, env, session.uid);
      }
      if (pathname === '/api/video' && req.method === 'POST') {
        if (limited('video', ip, 5, 60_000)) return tooMany();
        await ensureSchema(env.DB);
        if (await hitLimit(env.DB, session.uid, 'video', 3)) return tooMany();
        // The day's allowance is counted when a render actually starts, not on every attempt: a busy
        // engine must not eat his whole day of videos.
        if ((await limitUsed(env.DB, session.uid, 'video-day', 86_400_000)) >= DAILY_VIDEO) {
          return json({ error: VIDEO_DAY_LIMIT, code: 'daily' }, 429);
        }
        return videoCreate(req, env, session.uid);
      }
      if (pathname === '/api/video/status' && req.method === 'GET') {
        if (limited('video-status', ip, 40, 60_000)) return tooMany();
        return videoStatus(req, env, url, session.uid);
      }
      if (pathname === '/api/speech/tts' && req.method === 'POST') {
        if (limited('tts', ip, 10, 60_000)) return tooMany();
        await ensureSchema(env.DB);
        if (await hitLimit(env.DB, session.uid, 'tts-day', SPEECH_CALLS_PER_DAY, 86_400_000)) {
          return json({ error: SPEECH_DAY_LIMIT, code: 'daily' }, 429);
        }
        return speechTts(req, env, session.uid);
      }
      if (pathname === '/api/photo/edit' && req.method === 'POST') {
        if (limited('photo', ip, 8, 60_000)) return tooMany();
        await ensureSchema(env.DB);
        if (await hitLimit(env.DB, session.uid, 'photo-day', PHOTO_EDITS_PER_DAY, 86_400_000)) {
          return json({ error: PHOTO_DAY_LIMIT, code: 'daily' }, 429);
        }
        return photoEdit(req, env, session.uid);
      }
      if (pathname === '/api/speech/stt' && req.method === 'POST') {
        if (limited('stt', ip, 6, 60_000)) return tooMany();
        await ensureSchema(env.DB);
        if (await hitLimit(env.DB, session.uid, 'stt-day', SPEECH_CALLS_PER_DAY, 86_400_000)) {
          return json({ error: SPEECH_DAY_LIMIT, code: 'daily' }, 429);
        }
        return speechStt(req, env);
      }
      if (pathname === '/api/chats' && req.method === 'GET') {
        await ensureSchema(env.DB);
        return json({ chats: await listChats(env.DB, session.uid) });
      }
      if (pathname === '/api/chats' && req.method === 'POST') {
        await ensureSchema(env.DB);
        if (limited('chats', ip, 120, 60_000)) return tooMany();
        if (await hitLimit(env.DB, session.uid, 'chats', 60)) return tooMany();
        const body = (await req.json().catch(() => null)) as
          | { id?: string; title?: string; createdAt?: number; updatedAt?: number; messages?: any[] }
          | null;
        if (!body?.id || typeof body.id !== 'string') return json({ error: 'Chat id is required.' }, 400);
        const msgs = Array.isArray(body.messages) ? body.messages.slice(-100) : [];
        const saved = await saveChat(env.DB, session.uid, { id: body.id.slice(0, 120), title: body.title, createdAt: body.createdAt, updatedAt: body.updatedAt }, msgs);
        // Refused because the account deleted this conversation: say so, so the client drops its copy
        // instead of showing a chat that no longer exists anywhere.
        if (!saved) return json({ ok: true, deleted: true });
        return json({ ok: true });
      }
      if (pathname.startsWith('/api/chats/') && req.method === 'GET') {
        await ensureSchema(env.DB);
        const id = decodeURIComponent(pathname.slice('/api/chats/'.length)).slice(0, 120);
        const found = await getChat(env.DB, session.uid, id);
        if (!found.chat) return json({ error: 'Not found' }, 404);
        return json(found);
      }
      if (pathname.startsWith('/api/chats/') && req.method === 'DELETE') {
        await ensureSchema(env.DB);
        const id = decodeURIComponent(pathname.slice('/api/chats/'.length)).slice(0, 120);
        // Answers 404 when nothing was removed: "not yours" and "already gone" are not successes.
        return await deleteChatResponse(env.DB, session.uid, id);
      }
      // Before opening a link: what it is, and every reason to be careful. Never a verdict of "safe".
      if (pathname === '/api/link-check' && req.method === 'POST') {
        if (limited('link-check', ip, 8, 60_000)) return tooMany();
        const body = await readJson(req);
        const link = typeof body.url === 'string' ? body.url.trim().slice(0, 2000) : '';
        if (!link) return json({ error: 'A link is required.' }, 400);
        const lang = langOf(req) === 'ar' ? 'ar' : 'en';
        const base = await checkLink(link, lang);
        // The link itself, read before anything is fetched: the reasons are put in front of the page
        // findings so the shape of the address is never hidden by a page that loaded fine.
        const analysis = analyzeUrl(link, [], lang);
        const levelLabel = (level: string) =>
          lang === 'ar'
            ? level === 'high' ? 'خطر' : level === 'medium' ? 'تحذير' : 'ملاحظة'
            : level === 'high' ? 'Risk' : level === 'medium' ? 'Warning' : 'Note';
        // Worst first: the top line a person reads should be the serious finding, not whichever
        // check happened to run first.
        const rank = { high: 0, medium: 1, low: 2 } as Record<string, number>;
        const orderedFlags = [...analysis.flags].sort((a, b) => (rank[a.level] ?? 3) - (rank[b.level] ?? 3));
        const reasons = [
          ...orderedFlags.map((f) => ({ code: f.id, label: levelLabel(f.level), detail: f.message })),
          ...((base as any).reasons || []),
        ];
        return json({ ...(base as any), reasons, urlAnalysis: analysis });
      }
      if (pathname === '/api/site-check' && req.method === 'POST') {
        return limited('site-check', ip, 6, 60_000) ? tooMany() : siteCheck(req);
      }
      if (pathname === '/api/scan' && req.method === 'POST') {
        return limited('scan', ip, 10, 60_000) ? tooMany() : scan(req);
      }
      return json({ error: 'Not found' }, 404);
    }
    return env.ASSETS.fetch(req);
  },
};
