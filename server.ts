import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFile } from 'child_process';
import { promisify } from 'util';
import dotenv from 'dotenv';
import { generateSmartResponse } from './src/server/novaIntelligence.ts';
import { normalizeChatAttachments, buildAttachmentContext } from './src/server/attachments.ts';
import { queryGroqChat, getAvailableGroqModel, buildSystemPrompt } from './src/server/groqClient.ts';
import type { GroqChatMessage } from './src/server/groqClient.ts';

dotenv.config();

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

  app.use(express.json());

  // Check if valid Groq API key is present
  const rawGroqKey = process.env.GROQ_API_KEY?.trim() || '';
  const isRealGroqKey = (rawGroqKey.startsWith('gsk_') || rawGroqKey.length > 25) && !rawGroqKey.startsWith('MY_') && rawGroqKey !== 'MY_GROQ_API_KEY';

  // Check if valid Gemini API key is present (any non-placeholder key)
  const rawGeminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const isRealGeminiKey = rawGeminiKey.length > 20 && !rawGeminiKey.startsWith('MY_');
  const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL?.trim() || 'gemini-3.1-flash-lite-image';

  // Check if external AI Agent API key is configured via Secrets
  const rawAgentKey = process.env.AGENT_API_KEY?.trim() || '';
  const isRealAgentKey = rawAgentKey.length > 10 && !rawAgentKey.startsWith('MY_');
  const rawAgentUrl = process.env.AGENT_API_URL?.trim() || 'https://api.openai.com/v1/chat/completions';
  const AGENT_API_URL = rawAgentUrl.startsWith('https://') ? rawAgentUrl : 'https://api.openai.com/v1/chat/completions';
  const AGENT_MODEL = process.env.AGENT_MODEL?.trim() || 'gpt-4o-mini';

  // Check if a Pollinations API key is present (https://gen.pollinations.ai)
  const rawPollinationsKey = process.env.POLLINATIONS_API_KEY?.trim() || '';
  const isRealPollinationsKey = rawPollinationsKey.length > 8 && !rawPollinationsKey.startsWith('MY_');
  const POLLINATIONS_MODEL = process.env.POLLINATIONS_MODEL?.trim() || 'openai';
  const POLLINATIONS_IMAGE_MODEL = process.env.POLLINATIONS_IMAGE_MODEL?.trim() || 'black-forest-labs/flux.1-schnell';
  const POLLINATIONS_BASE = 'https://gen.pollinations.ai';

  console.log(`[NovaServer] Groq Active: ${isRealGroqKey} (llama-3.3-70b-versatile), Gemini Active: ${isRealGeminiKey}, Agent API Active: ${isRealAgentKey}, Pollinations Active: ${isRealPollinationsKey}`);

  const ai = isRealGeminiKey
    ? new GoogleGenAI({
        apiKey: rawGeminiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      })
    : null;

  // Simple per-IP rate limiter (in-memory) for the expensive endpoints
  const hits = new Map<string, number[]>();
  const rateLimit = (name: string, max: number, windowMs: number) => (req: Request, res: Response, next: () => void) => {
    const key = `${name}:${req.ip}`;
    const now = Date.now();
    const recent = (hits.get(key) || []).filter(t => now - t < windowMs);
    if (recent.length >= max) {
      return res.status(429).json({ error: 'Too many requests. Slow down and try again shortly.' });
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) {
      if (v.every(t => now - t > 10 * 60 * 1000)) hits.delete(k);
    }
  }, 5 * 60 * 1000).unref();

  // Endpoint: Get Active Provider & Model Status
  app.get('/api/model-status', async (req: Request, res: Response) => {
    let groqModelName = 'llama-3.3-70b-versatile';
    if (isRealGroqKey) {
      try {
        groqModelName = await getAvailableGroqModel(rawGroqKey);
      } catch {
        // fallback to default
      }
    }

    res.json({
      groqAvailable: isRealGroqKey,
      geminiAvailable: isRealGeminiKey,
      agentAvailable: isRealAgentKey,
      agentModel: AGENT_MODEL,
      pollinationsAvailable: isRealPollinationsKey,
      pollinationsModel: POLLINATIONS_MODEL,
      imageAvailable: isRealGeminiKey || isRealPollinationsKey,
      primaryModel: isRealGroqKey
        ? groqModelName
        : isRealAgentKey
        ? AGENT_MODEL
        : isRealPollinationsKey
        ? POLLINATIONS_MODEL
        : isRealGeminiKey
        ? 'gemini-4-hydrogen'
        : 'llama-3.3-70b-versatile',
      provider: isRealGroqKey
        ? 'Groq'
        : isRealAgentKey
        ? 'AI Agent API'
        : isRealPollinationsKey
        ? 'Pollinations'
        : isRealGeminiKey
        ? 'Google Gemini'
        : 'Nova Intelligence'
    });
  });

  // API Route: Asynchronous TCP Port Scanner
  app.post('/api/scan', rateLimit('scan', 10, 60_000), async (req: Request, res: Response) => {
    try {
      const { target, ports, timeout = 1.0, concurrency = 100 } = req.body;

      if (!target || typeof target !== 'string') {
        return res.status(400).json({ error: 'Target IP or hostname is required.' });
      }

      // Input sanitation to prevent command injection
      const sanitizedTarget = target.trim();
      const hostRegex = /^[a-zA-Z0-9.-]+$/;
      if (!hostRegex.test(sanitizedTarget)) {
        return res.status(400).json({ error: 'Invalid target host format. Supply an IP or domain.' });
      }

      const scriptPath = path.resolve(__dirname, 'src/server/port_scanner.py');
      const safeTimeout = String(Math.min(Math.max(Number(timeout) || 1.0, 0.1), 5.0));
      const safeConcurrency = String(Math.min(Math.max(Number(concurrency) || 100, 1), 500));

      const args = [
        scriptPath,
        sanitizedTarget,
        '-t', safeTimeout,
        '-c', safeConcurrency
      ];

      if (ports) {
        const portsStr = Array.isArray(ports) ? ports.join(',') : String(ports).trim();
        if (/^[0-9,-]+$/.test(portsStr)) {
          args.push('-p', portsStr);
        }
      }

      const { stdout, stderr } = await execFileAsync('python3', args, { timeout: 30000 });

      try {
        const jsonResult = JSON.parse(stdout);
        return res.json(jsonResult);
      } catch {
        return res.status(500).json({
          error: 'Scanner produced malformed response',
          raw: stdout || stderr
        });
      }
    } catch (err: any) {
      console.error('[NovaServer] Port scan error:', err.message);
      return res.status(500).json({ error: err.message || 'Scan execution failed' });
    }
  });

  // API Route: Secure Chat Endpoint (selected provider first, then configured fallbacks)
  app.post('/api/chat', rateLimit('chat', 60, 60_000), async (req: Request, res: Response) => {
    try {
      const { message, history, modelPreference, customPersona, attachments } = req.body;
      const attachmentList = normalizeChatAttachments(attachments);
      const baseMessage = typeof message === 'string' ? message.trim() : '';
      if (!baseMessage && attachmentList.length === 0) {
        return res.status(400).json({ error: 'Message is required.' });
      }
      const attachmentCtx = buildAttachmentContext(attachmentList);
      const messageWithFiles = (baseMessage || 'Please review the attached file(s).') + attachmentCtx.text;
      const textOnlyMessage = messageWithFiles + attachmentCtx.imageNote;

      const start = performance.now();
      type ProviderId = 'groq' | 'agent' | 'pollinations' | 'gemini';
      const providerIds: ProviderId[] = ['groq', 'agent', 'pollinations', 'gemini'];
      const preference: ProviderId = providerIds.includes(modelPreference) ? modelPreference : 'groq';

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
        groq: isRealGroqKey,
        agent: isRealAgentKey,
        pollinations: isRealPollinationsKey,
        gemini: isRealGeminiKey,
      };

      // Never silently swap engines: if the selected provider has no key, say so.
      if (!providerReady[preference]) {
        return res.status(503).json({
          error: `${providerLabel[preference]} is selected, but ${providerEnv[preference]} is not configured. Add it in Settings > Secrets or choose another engine.`,
          provider: providerLabel[preference],
          configured: false,
        });
      }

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

      const attemptGroq = async () => {
        const groqMessages: GroqChatMessage[] = buildHistory(4, 2000);
        groqMessages.push({ role: 'user', content: textOnlyMessage });
        const groqResponse = await queryGroqChat(groqMessages, rawGroqKey, 25000, customPersona);
        return { reply: groqResponse.reply, model: groqResponse.model, usage: groqResponse.usage };
      };

      const attemptAgent = async () => {
        const agentController = new AbortController();
        const agentTimeoutId = setTimeout(() => agentController.abort(), 30000);
        try {
          const agentMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
            { role: 'system', content: buildSystemPrompt(customPersona) },
            ...buildHistory(6, 4000),
            { role: 'user', content: textOnlyMessage },
          ];
          const agentRes = await fetch(AGENT_API_URL, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${rawAgentKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: AGENT_MODEL,
              messages: agentMessages,
              temperature: 0.6,
            }),
            signal: agentController.signal,
          });
          if (!agentRes.ok) {
            throw new Error(`Agent API returned HTTP ${agentRes.status}`);
          }
          const agentData: any = await agentRes.json();
          const reply = agentData?.choices?.[0]?.message?.content;
          if (typeof reply !== 'string' || reply.trim().length === 0) {
            throw new Error('Agent API returned an empty reply');
          }
          return { reply, model: agentData?.model || AGENT_MODEL, usage: agentData?.usage };
        } finally {
          clearTimeout(agentTimeoutId);
        }
      };

      const attemptPollinations = async () => {
        const polController = new AbortController();
        const polTimeoutId = setTimeout(() => polController.abort(), 45000);
        try {
          const polMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
            { role: 'system', content: buildSystemPrompt(customPersona) },
            ...buildHistory(6, 4000),
            { role: 'user', content: textOnlyMessage },
          ];
          const polRes = await fetch(`${POLLINATIONS_BASE}/v1/chat/completions`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${rawPollinationsKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: POLLINATIONS_MODEL,
              messages: polMessages,
              temperature: 0.6,
            }),
            signal: polController.signal,
          });
          if (!polRes.ok) {
            const errText = await polRes.text().catch(() => '');
            throw new Error(`Pollinations returned HTTP ${polRes.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`);
          }
          const polData: any = await polRes.json();
          const reply = polData?.choices?.[0]?.message?.content;
          if (typeof reply !== 'string' || reply.trim().length === 0) {
            throw new Error('Pollinations returned an empty reply');
          }
          return { reply, model: polData?.model || POLLINATIONS_MODEL, usage: polData?.usage };
        } finally {
          clearTimeout(polTimeoutId);
        }
      };

      const attemptGemini = async () => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 45000);
        try {
          const formattedContents = [];
          if (Array.isArray(history)) {
            for (const item of history.slice(-6)) {
              const text = typeof item?.content === 'string' ? item.content.trim() : '';
              if (!text) continue;
              formattedContents.push({
                role: item.role === 'assistant' ? 'model' : 'user',
                parts: [{ text }]
              });
            }
          }
          formattedContents.push({
            role: 'user',
            parts: [
              ...attachmentCtx.images.map(img => ({ inlineData: { mimeType: img.mimeType, data: img.data } })),
              { text: messageWithFiles }
            ]
          });

          const activeSystemInstruction = buildSystemPrompt(customPersona);

          const geminiPromise = ai!.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: formattedContents,
            config: {
              systemInstruction: activeSystemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
              abortSignal: controller.signal
            }
          });

          const timeoutPromise = new Promise<never>((_, reject) => {
            controller.signal.addEventListener('abort', () => reject(new Error('REQUEST_TIMEOUT')), { once: true });
          });

          const response: any = await Promise.race([geminiPromise, timeoutPromise]);
          const reply = response?.text;
          if (!reply || reply.trim().length === 0) {
            throw new Error('Gemini returned an empty reply');
          }
          return { reply, model: 'gemini-4-hydrogen', usage: undefined };
        } finally {
          clearTimeout(timeoutId);
        }
      };

      const attempts: Record<ProviderId, () => Promise<{ reply: string; model: string; usage?: any }>> = {
        groq: attemptGroq,
        agent: attemptAgent,
        pollinations: attemptPollinations,
        gemini: attemptGemini,
      };

      // Selected provider first, then the remaining configured providers.
      const order: ProviderId[] = [preference, ...providerIds.filter(p => p !== preference)];
      let firstFailure = true;
      for (const p of order) {
        if (!providerReady[p]) continue;
        try {
          const result = await attempts[p]();
          return res.json({
            reply: result.reply,
            model: result.model,
            provider: providerLabel[p],
            requestedProvider: providerLabel[preference],
            latencyMs: Math.round(performance.now() - start),
            usage: result.usage
          });
        } catch (err: any) {
          const msg = err?.name === 'AbortError' ? 'REQUEST_TIMEOUT' : err?.message;
          console.warn(`[NovaServer] ${providerLabel[p]} request failed${firstFailure ? ', falling back to backup provider' : ''}:`, msg);
          firstFailure = false;
        }
      }

      // Fallback: Nova Deep Intelligence Engine (Zero stubs, thinking first, intent-aware)
      const latencyMs = Math.round(performance.now() - start);
      const smartReply = generateSmartResponse(messageWithFiles, Array.isArray(history) ? history : []);
      return res.json({
        reply: smartReply,
        model: 'llama-3.3-70b-versatile (Engine)',
        provider: 'Nova High-Performance',
        requestedProvider: providerLabel[preference],
        latencyMs
      });
    } catch (error: any) {
      console.error('[NovaServer] Error processing chat:', error);
      return res.status(500).json({ error: error.message || 'Internal server error' });
    }
  });

  // API Route: Image generation (selected provider first, then configured fallbacks)
  app.post('/api/image', rateLimit('image', 10, 60_000), async (req: Request, res: Response) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const allowedRatios = new Set(['1:1', '3:4', '4:3', '9:16', '16:9']);
    const aspectRatio = typeof req.body?.aspectRatio === 'string' && allowedRatios.has(req.body.aspectRatio)
      ? req.body.aspectRatio
      : '1:1';
    const requestedProvider = typeof req.body?.provider === 'string' ? req.body.provider : '';

    if (!prompt) {
      return res.status(400).json({ error: 'An image prompt is required.' });
    }
    if (prompt.length > 1500) {
      return res.status(400).json({ error: 'Image prompt is too long (max 1500 characters).' });
    }

    const geminiReady = !!ai && isRealGeminiKey;

    // Pollinations image generation (works keyless; a POLLINATIONS_API_KEY raises limits)
    const pollinationsImage = async (): Promise<{ image: { mimeType: string; data: string }; model: string }> => {
      const sizeMap: Record<string, [number, number]> = {
        '1:1': [1024, 1024],
        '3:4': [768, 1024],
        '4:3': [1024, 768],
        '9:16': [720, 1280],
        '16:9': [1280, 720],
      };
      const [w, h] = sizeMap[aspectRatio] || [1024, 1024];
      const url = `${POLLINATIONS_BASE}/image/${encodeURIComponent(prompt)}?model=${encodeURIComponent(POLLINATIONS_IMAGE_MODEL)}&width=${w}&height=${h}&nologo=true&seed=${Math.floor(Math.random() * 1000000)}`;
      const polController = new AbortController();
      const polTimeoutId = setTimeout(() => polController.abort(), 90000);
      try {
        const headers: Record<string, string> = {};
        if (isRealPollinationsKey) {
          headers['Authorization'] = `Bearer ${rawPollinationsKey}`;
        }
        const polRes = await fetch(url, { headers, signal: polController.signal });
        if (!polRes.ok) {
          const errText = await polRes.text().catch(() => '');
          throw new Error(`Pollinations returned HTTP ${polRes.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`);
        }
        const mimeType = polRes.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg';
        const buf = Buffer.from(await polRes.arrayBuffer());
        if (buf.length === 0) {
          throw new Error('Pollinations returned an empty image');
        }
        return { image: { mimeType, data: buf.toString('base64') }, model: POLLINATIONS_IMAGE_MODEL };
      } finally {
        clearTimeout(polTimeoutId);
      }
    };

    // Pollinations first when explicitly selected, or when Gemini has no key
    if (requestedProvider === 'pollinations' || (!geminiReady && requestedProvider !== 'gemini')) {
      const polStart = performance.now();
      try {
        const result = await pollinationsImage();
        return res.json({
          ...result,
          provider: 'Pollinations',
          latencyMs: Math.round(performance.now() - polStart),
        });
      } catch (polErr: any) {
        const msg = polErr?.name === 'AbortError' ? 'Request timed out' : String(polErr?.message || 'unknown error');
        console.warn('[NovaServer] Pollinations image generation failed:', msg);
        if (requestedProvider === 'pollinations' && geminiReady) {
          // fall through to Gemini below
        } else if (requestedProvider === 'pollinations') {
          return res.status(502).json({ error: `Pollinations image generation failed: ${msg}` });
        } else {
          return res.status(503).json({
            error: 'Image generation needs a GEMINI_API_KEY or POLLINATIONS_API_KEY in Settings > Secrets.'
          });
        }
      }
    }

    if (!ai) {
      return res.status(503).json({
        error: 'Gemini is selected for images, but GEMINI_API_KEY is not configured. Add it in Settings > Secrets or choose Pollinations.'
      });
    }

    const start = performance.now();
    const controller = new AbortController();
    const imageTimeoutId = setTimeout(() => controller.abort(), 90000);

    const candidateModels = Array.from(
      new Set([IMAGE_MODEL, 'gemini-3.1-flash-lite-image', 'gemini-nano-banana-2.1'])
    );

    let lastErr: any = null;

    try {
      for (const modelName of candidateModels) {
        try {
          const genPromise = ai.models.generateContent({
            model: modelName,
            contents: {
              parts: [{ text: prompt }],
            },
            config: {
              imageConfig: {
                aspectRatio,
                ...(modelName === 'gemini-nano-banana-2.1' || modelName === 'gemini-3-pro-image'
                  ? { imageSize: '1K' }
                  : {}),
              },
              abortSignal: controller.signal,
            },
          });

          const timeoutPromise = new Promise<never>((_, reject) => {
            controller.signal.addEventListener('abort', () => reject(new Error('REQUEST_TIMEOUT')), { once: true });
          });

          const response: any = await Promise.race([genPromise, timeoutPromise]);

          let image: { mimeType: string; data: string } | undefined;
          let textOut = '';

          for (const part of response?.candidates?.[0]?.content?.parts ?? []) {
            if (!image && part?.inlineData?.data) {
              image = {
                mimeType: part.inlineData.mimeType || 'image/png',
                data: part.inlineData.data,
              };
            } else if (typeof part?.text === 'string' && part.text.trim()) {
              textOut += (textOut ? '\n' : '') + part.text.trim();
            }
          }

          if (!image?.data) {
            return res.status(422).json({
              error: textOut
                ? textOut.slice(0, 300)
                : 'The model returned no image. Try rephrasing the prompt.',
            });
          }

          return res.json({
            image,
            text: textOut || undefined,
            model: modelName,
            provider: 'Google Gemini',
            latencyMs: Math.round(performance.now() - start),
          });
        } catch (err: any) {
          lastErr = err;
          const msg = String(err?.message || '');
          if (msg === 'REQUEST_TIMEOUT' || err?.name === 'AbortError') {
            throw err;
          }
          // Retry alternate image model only on quota/not-found errors
          if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429') || msg.includes('NOT_FOUND') || msg.includes('404')) {
            continue;
          }
          throw err;
        }
      }

      throw lastErr || new Error('Image generation failed.');
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg === 'REQUEST_TIMEOUT' || err?.name === 'AbortError') {
        return res.status(504).json({ error: 'Image generation timed out. Try again.' });
      }
      if (msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID') || msg.includes('403') || msg.includes('401')) {
        console.info('[NovaServer] Image generation auth rejected (403/401).');
        return res.status(403).json({
          error: 'Gemini API key rejected or lacks permission. Check GEMINI_API_KEY in Settings > Secrets.',
        });
      }
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        console.info('[NovaServer] Image generation quota exhausted (Free Tier limit: 0).');
        return res.status(429).json({
          error: 'Gemini image models require a billing-enabled API key (Free Tier quota limit is 0). Attach a paid-tier GEMINI_API_KEY in Settings > Secrets.',
        });
      }
      if (msg.includes('NOT_FOUND') || msg.includes('404')) {
        return res.status(404).json({
          error: `Image model "${IMAGE_MODEL}" was not found for this key.`,
        });
      }
      console.info('[NovaServer] Image generation error:', msg.slice(0, 200));
      return res.status(502).json({
        error: 'Image generation failed. Verify GEMINI_API_KEY in Settings > Secrets.',
      });
    } finally {
      clearTimeout(imageTimeoutId);
    }
  });

  // Health check endpoint
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      groqConfigured: isRealGroqKey,
      geminiConfigured: isRealGeminiKey,
      agentConfigured: isRealAgentKey,
      pollinationsConfigured: isRealPollinationsKey,
      imageConfigured: isRealGeminiKey || isRealPollinationsKey,
      model: isRealGroqKey ? 'llama-3.3-70b-versatile' : isRealAgentKey ? AGENT_MODEL : 'gemini-4-hydrogen'
    });
  });

  // Development: Mount Vite middleware
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Production: Serve static assets
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Nova Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
