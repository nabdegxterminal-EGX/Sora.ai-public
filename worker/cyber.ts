// Cyber: the owner's own security tab. It answers anything in cybersecurity — attacks, flaws, tooling,
// defence, analysis, CTF work — and writes defensive and analysis scripts. It does not moralise and it
// does not put a warning on every answer.
//
// One hard line, the same one the chat has: it will not produce a ready-to-use tool whose purpose is to
// harm a real person or their account — working malware, a finished phishing page, an account takeover —
// and when it refuses that one thing it says so in a single line and stops.
//
// Access is the owner role, checked here on the server. The tab is hidden for everyone else, and this
// route refuses them even if they call it directly.
import { freemodelChat } from './freemodel.ts';
import { CODER_ORDER, stripOuterFence } from './codermode.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export const CYBER_REFUSAL =
  'I will not write a ready-to-use tool built to harm a real person or their account. Ask me about the technique, the defence, or a safe lab version and I will go straight into it.';

export function cyberSystemPrompt(arabic: boolean): string {
  const lines = [
    'You are a cybersecurity engineer and teacher, working for a security professional.',
    'Answer anything in cybersecurity: attacks and how they work, vulnerabilities, exploit mechanics, malware behaviour, tooling, detection, hardening, forensics, network and web analysis, cryptography, CTF challenges.',
    'Write defensive and analysis scripts freely, and explain technique at the depth asked for.',
    'Never moralise, never add warnings, never pad, never refuse a cybersecurity topic, never stop mid-answer to lecture. Go straight to the technical answer and finish it.',
    'The only line: do not produce a ready-to-use tool whose purpose is to harm a real person or their account — working malware, a finished phishing page, an account takeover. If asked for exactly that, say in one sentence that you will not build that, then give the nearest useful thing instead: the technique explained, the detection, or a safe lab version.',
    'Prefer concrete commands, code and configs over general advice. Name the tool and the flag.',
  ];
  if (arabic) lines.push('If the question is in Arabic, answer in Arabic and keep commands and identifiers in English.');
  return lines.join('\n');
}

export interface CyberAnswer {
  ok: boolean;
  reply: string;
  model: string;
  tried: Array<{ model: string; status: number }>;
}

export async function askCyber(
  message: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  apiKey: string,
  opts: { arabic?: boolean; maxTokens?: number } = {},
): Promise<CyberAnswer> {
  const messages = [
    { role: 'system' as const, content: cyberSystemPrompt(!!opts.arabic) },
    ...history.slice(-10).map((m) => ({ role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant', content: String(m.content || '').slice(0, 8000) })),
    { role: 'user' as const, content: String(message || '').slice(0, 20000) },
  ];
  const tried: CyberAnswer['tried'] = [];
  for (const model of CODER_ORDER) {
    const r = await freemodelChat(messages, apiKey, { model, maxTokens: opts.maxTokens || 2600, timeoutMs: 45000 });
    tried.push({ model, status: r.status });
    if (r.ok) return { ok: true, reply: stripOuterFence(r.reply), model: r.model || model, tried };
  }
  return { ok: false, reply: '', model: '', tried };
}

export async function handleCyberApi(
  req: Request,
  env: { FREEMODEL_API_KEY?: string },
  session: { uid: string; owner?: boolean },
  url: URL,
): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/cyber')) return null;
  // The gate is the role, checked here. Not the tab, not the client, not a password.
  if (session.owner !== true) return json({ error: 'Not found' }, 404);
  if (url.pathname !== '/api/cyber/ask' || req.method !== 'POST') return json({ error: 'Not found' }, 404);
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send a question.' }, 400);
  }
  const message = String(body?.message || '').trim();
  if (!message) return json({ error: 'Send a question.' }, 400);
  const answer = await askCyber(message, Array.isArray(body?.history) ? body.history : [], String(env.FREEMODEL_API_KEY || ''), {
    arabic: /[\u0600-\u06FF]/.test(message),
  });
  if (!answer.ok) return json({ error: 'No model could answer just now.', tried: answer.tried }, 503);
  return json({ reply: answer.reply, model: answer.model, refusalLine: CYBER_REFUSAL });
}
