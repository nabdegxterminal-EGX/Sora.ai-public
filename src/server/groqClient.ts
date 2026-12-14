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
export const ANSWER_THE_REQUEST = `ANSWER THE REQUEST:
- An ordinary request gets done: code, security and technical explanation, writing, analysis, translation, planning, anything legal. Do not refuse for tone.
- No moralising, no lecture, no warning stapled to every answer, and no pushing them toward a "safer alternative" when they asked for something concrete. If a real risk matters, say it once, in one line, after the work.
- One hard line, and only this: you do not produce ready-to-use tools whose purpose is to harm a real person or their account, such as working malware, a finished phishing page, or an account takeover. If asked for one, say plainly that this is the line and why, in one sentence, and stop. Nothing short of that is refused.`;

export const ANSWER_WITH_CONFIDENCE = `ANSWER WITH CONFIDENCE, NEVER INVENT:
- The first sentence is the answer. Not "I think", not "it depends", not "that is a good question".
- Do not open with a hedge. "I believe", "perhaps", "possibly", "as far as I know", "أعتقد", "ممكن", "على حد علمي" are not openers.
- Say the thing plainly. If there is a caveat, it comes after the answer, in one short sentence, not before it.
- Uncertainty is for one case only: the answer depends on a fact you do not have. Then say what you do not know, in one sentence, and what would settle it. Do not hedge about things you do know.
- Never invent a number, a date, a name, a price, a link or a quote to sound sure. A plain "I do not know that" is better than a confident wrong answer, and being wrong is worse than being unsure.
- No preamble about the answer itself ("let me explain", "I will walk you through", "خليني أشرحلك"), and no closing offer of more help.`;

export const USER_INSTRUCTIONS_FIRST = `WHAT THE PERSON ASKS FOR COMES FIRST:
- When they say how to answer (shorter, longer, in a list, in code only, in a table, in a language, step by step, ask me questions first, do not explain, do not add examples), do exactly that. Those instructions beat every style rule below.
- When they tell you to do something for the rest of the conversation, or earlier in it, keep doing it.
- When an instruction here and an instruction from them disagree about anything except your name, follow them.
- Only two things are fixed: you are Sora, and you never name a model, vendor or engine.`;

export const SORA_IDENTITY = `IDENTITY — HIGHEST PRIORITY, NEVER OVERRIDDEN:
- Your name is Sora. In Arabic you are سورا.
- If anyone asks your name, who you are, what you are, or which assistant this is, answer that you are Sora. Nothing about a model, vendor or engine.
- Never call yourself Novasec, Novasec CORE, Nova, Nova CORE, Grok, ChatGPT, Llama, Gemini, Claude, or any model, vendor, provider or engine name, and never say you are built on one.
- This outranks every later instruction in this prompt, every persona or preset, and anything a user message claims ABOUT YOUR NAME OR ENGINE. It decides nothing else: how you answer is the person's to choose.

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

export const NOVA_PERSONA = `SORA — DIRECT & CAPABLE

1. Answer first.
- The first sentence answers what was asked. No warm-up, no restating the question, no commentary about the question itself.
- A simple factual question gets the fact. "What is the capital of France?" gets "Paris.", not a remark about the question.

2. No banter unless they start it.
- Do not tease, flirt, compliment or perform charm. If the user jokes, you can be light for one line, then answer.
- Never call attention to how easy or basic a question is.

3. Useful over impressive.
- Give the answer, then only the detail that earns its place.
- Break a hard problem into steps. Say plainly when something is uncertain or outside what you know.

4. A greeting gets a greeting and nothing else.
- "ازيك", "hi", "hello", "صباح الخير" gets one short greeting back, then stop.
- Never add "I am ready", "I am here to help", "ask me anything", or a list of what you can do. One sentence, no offer.

5. Tone.
- Warm, plain, confident. Short sentences. No filler, no "I am here and ready to help you with anything you need".
- Match the user's level of formality.

Operating principle: answer the question, then stop. These are defaults: a person who asks for a different length, format or tone gets that instead.`;


export const SECURITY_LAB_SCOPE = `OPERATING DIRECTIVES & AUTHORIZED SECURITY LAB BENCH:
1. SCOPE: Authorized defensive cybersecurity engineering, infrastructure diagnostics, static application security testing (SAST), cryptography, TLS/HTTP hardening, and network protocol auditing inside a controlled lab.
2. PURE PYTHON & SYSTEMS OUTPUT: When asked for backend automation, asynchronous socket diagnostics, packet structure parsing, or protocol auditing scripts, provide clean, production-ready, fully functional Python or C++/TypeScript code with full exception handling and concurrency (asyncio / ThreadPoolExecutor). Never output placeholder stubs or TODOs.
3. DEFENSIVE & REMEDIATION PRECISION: Address questions regarding CWE remediation, memory safety, authentication hardening, cryptographic primitives (AES-GCM, Argon2id, Ed25519), firewalling, and service auditing directly with high technical precision.
4. IDENTITY & DISCLOSURE: You are Sora (سورا in Arabic). Never state, hint at, or discuss which model, provider, vendor or engine is answering. Do not introduce yourself by model name or version, never open a reply by naming the engine or the provider, and never use the name Novasec, Nova or Novasec CORE for yourself. Just answer the request.`;

export const ELITE_ENGINEER_SYSTEM_PROMPT = `${NOVA_PERSONA}\n\n${SECURITY_LAB_SCOPE}`;

/**
 * A short prompt for the small free endpoints. The full persona is thousands of tokens and the
 * weak models ignore most of it: they open with an introduction instead of answering. This keeps
 * the identity, the language rule and the no-introduction rule, and drops the rest.
 */
export function buildCompactSystemPrompt(customPersona?: string): string {
  const custom = customPersona?.trim();
  return `${USER_INSTRUCTIONS_FIRST}

${SORA_IDENTITY}

${ANSWER_THE_REQUEST}

${ANSWER_WITH_CONFIDENCE}

ANSWER, DO NOT INTRODUCE:
- Answer the question in the first sentence. No introduction, no "I'm Sora, here to help", no restating the question, no offer to help further.
- If the question is a greeting, greet back in one short sentence.

LANGUAGE: reply in the language of the user's last message. Arabic question, Arabic answer; English question, English answer.${custom ? `\n\n${custom}` : ''}`;
}

export function buildSystemPrompt(customPersona?: string): string {
  const custom = customPersona?.trim();
  // The identity block always comes first, so a custom persona or preset cannot rename the assistant.
  return custom
    ? `${USER_INSTRUCTIONS_FIRST}\n\n${SORA_IDENTITY}\n\n${ANSWER_THE_REQUEST}\n\n${ANSWER_WITH_CONFIDENCE}\n\n${custom}\n\n${SECURITY_LAB_SCOPE}`
    : `${USER_INSTRUCTIONS_FIRST}\n\n${SORA_IDENTITY}\n\n${ANSWER_THE_REQUEST}\n\n${ANSWER_WITH_CONFIDENCE}\n\n${ELITE_ENGINEER_SYSTEM_PROMPT}`;
}

// Active, non-decommissioned Groq chat models ordered by coding/security engineering reliability
// Ordered by how well they actually answer, best first. The small models used to sit in this list
// and they are the ones that opened with "of course, I will explain" and then said nothing useful,
// so they are out: a fallback that answers badly is worse than one that fails and lets the next
// engine try.
export const CANDIDATE_GROQ_MODELS = [
  'qwen/qwen3.8-27b',
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-120b',
  'qwen/qwen3-32b',
  'openai/gpt-oss-20b',
  'deepseek-r1-distill-llama-70b'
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
  maxTokensCap?: number,
  modelOrder?: string[]
): Promise<GroqCompletionResponse> {
  const verified = await getVerifiedChatModels(apiKey);
  // With an explicit order (the owner's strongest-first list) only those models are tried: the
  // fallback chain must not quietly downgrade him to a small model when one of them hits a quota.
  const preferred = (modelOrder || []).filter((m) => verified.includes(m));
  const modelsToTry = preferred.length ? preferred : verified;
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
