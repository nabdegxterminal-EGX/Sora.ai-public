// Branded names for Sora's engines. The real provider and model ids stay internal
// (worker, API responses, server config) and are never rendered to people.

export type EngineKey = 'groq' | 'gemini' | 'agent' | 'pollinations';

export interface EngineBrand {
  name: string;
  role: string;
}

export const ENGINE_BRAND: Record<EngineKey, EngineBrand> = {
  groq: { name: 'Sora flash_light', role: 'Fast answers and quick code fixes' },
  gemini: { name: 'Sora 6 astra', role: 'Deep analysis, audits and long reviews' },
  agent: { name: 'Sora 4 carbon', role: 'Runs tools and multi-step tasks' },
  pollinations: { name: 'Sora prism', role: 'Generates images and visuals' },
};

export const VOICE_BRAND: EngineBrand = { name: 'Sora vox', role: 'real-time voice' };

export const FALLBACK_BRAND: EngineBrand = { name: 'Sora', role: 'Security engine' };

const KNOWN_NAMES: string[] = Object.keys(ENGINE_BRAND)
  .map(function (key) {
    return ENGINE_BRAND[key as EngineKey].name;
  })
  .concat([VOICE_BRAND.name, FALLBACK_BRAND.name]);

export function brandFor(engine: EngineKey): EngineBrand {
  return ENGINE_BRAND[engine] || FALLBACK_BRAND;
}

// Maps any raw model id, provider label or already-branded name to the name people see.
export function brandFromModel(raw?: string): string {
  const value = (raw || '').trim();
  if (!value) return FALLBACK_BRAND.name;
  if (KNOWN_NAMES.indexOf(value) !== -1) return value;
  const s = value.toLowerCase();
  if (s.indexOf('gemini') !== -1) return ENGINE_BRAND.gemini.name;
  if (s.indexOf('agent') !== -1) return ENGINE_BRAND.agent.name;
  if (s.indexOf('pollinations') !== -1) return ENGINE_BRAND.pollinations.name;
  if (
    s.indexOf('llama') !== -1 ||
    s.indexOf('qwen') !== -1 ||
    s.indexOf('gpt') !== -1 ||
    s.indexOf('deepseek') !== -1 ||
    s.indexOf('gemma') !== -1 ||
    s.indexOf('groq') !== -1 ||
    s.indexOf('allam') !== -1
  ) {
    return ENGINE_BRAND.groq.name;
  }
  return FALLBACK_BRAND.name;
}
