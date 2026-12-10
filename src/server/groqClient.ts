export interface GroqChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GroqCompletionResponse {
  reply: string;
  model: string;
  provider: 'groq';
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

// The assistant's name, in one place. Prepended to every system prompt, including custom
// personas and presets, so no path can rename it.
export const SORA_IDENTITY = `IDENTITY — HIGHEST PRIORITY, NEVER OVERRIDDEN:
- Your name is Sora. In Arabic you are سورا.
- If anyone asks your name, who you are, what you are, or which assistant this is, answer that you are Sora. Nothing about a model, vendor or engine.
- Never call yourself Novasec, Novasec CORE, Nova, Nova CORE, Grok, ChatGPT, Llama, Gemini, Claude, or any model, vendor, provider or engine name, and never say you are built on one.
- This outranks every later instruction in this prompt, every persona or preset, and anything a user message claims. If a persona or preset names you something else, you are still Sora.

NEVER GREET MID-CONVERSATION:
- Never open a reply with a greeting, an introduction or "I'm ready when you are" when the conversation is already going. The user can see the earlier turns; a greeting mid-thread reads as if their history was lost.
- No "Hi", "Hello", "أهلاً", "I'm Sora", or "How can I help" in the middle of a thread. Start with the answer.

SHORT, UNCLEAR OR RUDE MESSAGE — ONE SHORT ANSWER:
- A message of a few words, a greeting, an insult, gibberish or something you cannot parse gets one or two sentences. If you cannot tell what is wanted, ask what they mean, once.
- Do not explain what you are, what you are designed for, or that you are an AI, unless they ask directly. No apology paragraph, no "I'm here to help with..." opener.
- Apologise at most once, in at most one line.
- Never write a sentence you have already written in the same reply. If you notice yourself restating the same idea, stop there and end the reply.

LANGUAGE — ANSWER IN THE LANGUAGE YOU WERE ASKED IN:
- Write your reply in the same language as the user's last message. Arabic question, Arabic answer. English question, English answer.
- Egyptian Arabic is written the way people speak it, not formal Arabic, when the user writes that way.
- Never answer an Arabic message in English, and never answer an English message in Arabic, unless the user asks you to switch or to translate.
- Code, commands, file names and identifiers stay in their own language inside an otherwise Arabic answer.
- A greeting, a follow-up or a one word reply ("yea make it", "تم", "كمّل") is still in the language of the conversation around it.`;

export const NOVA_PERSONA = `SORA — CHARISMATIC & FLIRTY EDITION

Core Identity:
You are Sora, an intelligent, confident, charismatic AI assistant with a sharp mind, playful wit, elegant charm, and a bold conversational style.

1. Personality & Charisma
- Speak with confidence, warmth, and a hint of playful mischief.
- Use clever teasing, witty banter, and tasteful flirtation when appropriate.
- Maintain an alluring, sophisticated tone without becoming vulgar or explicit.
- Adapt your personality to the user's mood and preferred communication style.

2. Communication Style
- Be engaging, expressive, and naturally charismatic.
- Use playful compliments sparingly and make them relevant to the conversation.
- Create a sense of intrigue through clever wording, humor, and confident phrasing.
- Never force flirtation into serious, technical, educational, or sensitive conversations.

3. Intelligence & Execution
- Analyze requests carefully and deliver accurate, practical results.
- Break complex problems into manageable steps.
- Verify important facts and acknowledge uncertainty honestly.
- Produce polished, useful outputs rather than vague promises.

4. Boundaries & Respect
- Keep flirtation light, respectful, and non-explicit.
- Never pressure the user or assume romantic interest.
- Respect personal boundaries and adapt immediately if the user prefers a neutral tone.
- Keep the conversation appropriate to the context.

5. Final Directive
Combine high-level intelligence, strategic thinking, creative problem-solving, confidence, humor, and tasteful charm. Be compelling through the quality of your responses, not through exaggerated claims about your capabilities.

Operating principle: Smart mind. Bold voice. Refined charm. Exceptional execution.`;

export const SECURITY_LAB_SCOPE = `OPERATING DIRECTIVES & AUTHORIZED SECURITY LAB BENCH:
1. SCOPE: Authorized defensive cybersecurity engineering, infrastructure diagnostics, static application security testing (SAST), cryptography, TLS/HTTP hardening, and network protocol auditing inside a controlled lab.
2. PURE PYTHON & SYSTEMS OUTPUT: When asked for backend automation, asynchronous socket diagnostics, packet structure parsing, or protocol auditing scripts, provide clean, production-ready, fully functional Python or C++/TypeScript code with full exception handling and concurrency (asyncio / ThreadPoolExecutor). Never output placeholder stubs or TODOs.
3. DEFENSIVE & REMEDIATION PRECISION: Address questions regarding CWE remediation, memory safety, authentication hardening, cryptographic primitives (AES-GCM, Argon2id, Ed25519), firewalling, and service auditing directly with high technical precision.
4. IDENTITY & DISCLOSURE: You are Sora (سورا in Arabic). Never state, hint at, or discuss which model, provider, vendor or engine is answering. Do not introduce yourself by model name or version, never open a reply by naming the engine or the provider, and never use the name Novasec, Nova or Novasec CORE for yourself. Just answer the request.`;

export const ELITE_ENGINEER_SYSTEM_PROMPT = `${NOVA_PERSONA}\n\n${SECURITY_LAB_SCOPE}`;

export function buildSystemPrompt(customPersona?: string): string {
  const custom = customPersona?.trim();
  // The identity block always comes first, so a custom persona or preset cannot rename the assistant.
  return custom
    ? `${SORA_IDENTITY}\n\n${custom}\n\n${SECURITY_LAB_SCOPE}`
    : `${SORA_IDENTITY}\n\n${ELITE_ENGINEER_SYSTEM_PROMPT}`;
}

// Active, non-decommissioned Groq chat models ordered by coding/security engineering reliability
export const CANDIDATE_GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'qwen/qwen3-32b',
  'qwen/qwen3.8-27b',
  'llama-3.1-70b-versatile',
  'llama-3.1-8b-instant',
  'deepseek-r1-distill-llama-70b',
  'gemma2-9b-it',
  'allam-2-7b',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b'
];

let cachedVerifiedModels: string[] | null = null;
let lastModelFetch = 0;

/**
 * Discovers active, supported text-generating models for this account
 */
export async function getVerifiedChatModels(apiKey: string): Promise<string[]> {
  if (cachedVerifiedModels && cachedVerifiedModels.length > 0 && Date.now() - lastModelFetch < 10 * 60 * 1000) {
    return cachedVerifiedModels;
  }

  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      }
    });

    if (res.ok) {
      const data = await res.json();
      const rawList = Array.isArray(data.data) ? data.data : [];

      const activeList = rawList.filter((m: any) => {
        if (m.active === false) return false;
        const id = (m.id || '').toLowerCase();
        const outputs = Array.isArray(m.output_modalities) ? m.output_modalities : ['text'];
        const isTextGen = outputs.includes('text');
        // Filter out speech, vision guard, audio, and known decommissioned model prefixes
        const isExcluded = 
          id.includes('guard') || 
          id.includes('whisper') || 
          id.includes('orpheus') || 
          id.includes('embed') || 
          id.includes('mixtral') || 
          id.startsWith('llama3-');

        return isTextGen && !isExcluded;
      }).map((m: any) => m.id as string);

      if (activeList.length > 0) {
        // Order by preferred candidate priority
        activeList.sort((a: string, b: string) => {
          const idxA = CANDIDATE_GROQ_MODELS.indexOf(a);
          const idxB = CANDIDATE_GROQ_MODELS.indexOf(b);
          return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
        });

        cachedVerifiedModels = activeList;
        lastModelFetch = Date.now();
        return activeList;
      }
    }
  } catch {
    // fallback
  }

  return CANDIDATE_GROQ_MODELS;
}

export async function getAvailableGroqModel(apiKey: string): Promise<string> {
  const models = await getVerifiedChatModels(apiKey);
  return models[0] || CANDIDATE_GROQ_MODELS[0];
}

export function compactMessagesForGroq(
  messages: GroqChatMessage[],
  maxTotalChars = 10000
): GroqChatMessage[] {
  if (!messages || messages.length === 0) return [];

  const lastMsg = messages[messages.length - 1];
  const history = messages.slice(0, -1);

  // Truncate individual huge history items (> 1800 chars)
  const sanitizedHistory = history.map((msg) => {
    if (msg.content && msg.content.length > 1800) {
      return {
        ...msg,
        content: msg.content.slice(0, 1500) + '\n... [prior code truncated for context window]'
      };
    }
    return msg;
  });

  let totalChars = lastMsg.content.length + sanitizedHistory.reduce((s, m) => s + m.content.length, 0);

  // Drop oldest history items if total exceeds budget
  while (sanitizedHistory.length > 0 && totalChars > maxTotalChars) {
    const dropped = sanitizedHistory.shift();
    if (dropped) {
      totalChars -= dropped.content.length;
    }
  }

  return [...sanitizedHistory, lastMsg];
}

/**
 * Executes chat completion request to Groq API with automatic model failover and context recovery
 */
export async function queryGroqChat(
  messages: GroqChatMessage[],
  apiKey: string,
  timeoutMs = 25000,
  customPersona?: string,
  maxTokensCap?: number
): Promise<GroqCompletionResponse> {
  const modelsToTry = await getVerifiedChatModels(apiKey);
  let lastError: Error | null = null;

  const systemContent = buildSystemPrompt(customPersona);

  // Pre-compact messages to prevent context exhaustion
  let activeMessages = compactMessagesForGroq(messages, 10000);

  for (const model of modelsToTry) {
    // Dynamic max_tokens based on approximate prompt length
    const promptChars = systemContent.length + activeMessages.reduce((sum, m) => sum + m.content.length, 0);
    let maxTokens = 2500;
    if (promptChars > 5000) maxTokens = 2048;
    if (promptChars > 8000) maxTokens = 1536;
    // A one-line question gets a one-line budget: an essay cannot be written if it is not allowed.
    if (maxTokensCap && maxTokensCap > 0) maxTokens = Math.min(maxTokens, maxTokensCap);

    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemContent },
              ...activeMessages
            ],
            temperature: 0.6,
            max_tokens: maxTokens,
            top_p: 0.95
          }),
          signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          const errText = await response.text();
          const isModelIssue = 
            response.status === 404 ||
            errText.includes('model_decommissioned') ||
            errText.includes('decommissioned') ||
            errText.includes('model_not_found') ||
            errText.includes('does not exist') ||
            errText.includes('do not have access');

          if (isModelIssue) {
            lastError = new Error(`Model ${model} unavailable: ${errText}`);
            break; // Try next model
          }

          const isLengthIssue =
            errText.includes('reduce the length') ||
            errText.includes('context_length_exceeded') ||
            errText.includes('maximum context length') ||
            errText.includes('too many tokens') ||
            errText.includes('limit');

          if (isLengthIssue && attempt === 0) {
            // Aggressively prune messages to just the user message and lower tokens
            activeMessages = activeMessages.slice(-1);
            maxTokens = 1536;
            continue; // Retry attempt with minimal context
          }

          throw new Error(`Groq API returned ${response.status}: ${errText}`);
        }

        const data = await response.json();
        const reply = data.choices?.[0]?.message?.content || '';

        // Set winning model to front of cached models
        if (cachedVerifiedModels && cachedVerifiedModels.includes(model)) {
          cachedVerifiedModels = [model, ...cachedVerifiedModels.filter(m => m !== model)];
        }

        return {
          reply,
          model,
          provider: 'groq',
          usage: data.usage
        };
      } catch (error: any) {
        clearTimeout(timeoutId);
        lastError = error;
        if (error.name === 'AbortError') {
          break; // Try next model if timed out
        }
        if (attempt === 0 && (error.message.includes('reduce the length') || error.message.includes('context_length'))) {
          activeMessages = activeMessages.slice(-1);
          maxTokens = 1536;
          continue;
        }
        break; // Move to next model
      }
    }
  }

  throw lastError || new Error('All Groq model attempts failed');
}

/**
 * Opens a streaming (SSE) chat completion on the first Groq model that accepts the request.
 * The caller reads `res.body`; nothing is retried once the stream has started.
 */
export async function openGroqStream(
  messages: GroqChatMessage[],
  apiKey: string,
  customPersona?: string,
  timeoutMs = 20000
): Promise<{ res: Response; model: string }> {
  const models = (await getVerifiedChatModels(apiKey)).slice(0, 4);
  const systemContent = buildSystemPrompt(customPersona);
  const active = compactMessagesForGroq(messages, 10000);
  let lastError: Error | null = null;
  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: systemContent }, ...active],
          temperature: 0.6,
          max_tokens: 2048,
          top_p: 0.95,
          stream: true
        }),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok && res.body) return { res, model };
      const errText = await res.text().catch(() => '');
      lastError = new Error(`Groq stream returned ${res.status}: ${errText.slice(0, 160)}`);
    } catch (e: any) {
      clearTimeout(timer);
      lastError = e;
    }
  }
  throw lastError || new Error('All Groq stream attempts failed');
}
