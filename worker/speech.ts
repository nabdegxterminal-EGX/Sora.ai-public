// Voice: speech in (Whisper) and speech out (Orpheus), both on the Groq key this deployment already
// holds. The rules live here so the worker, the app and the tests share one set of facts.

export const SPEECH_STT_MODEL = 'whisper-large-v3';
export const SPEECH_TTS_MODEL_AR = 'canopylabs/orpheus-arabic-saudi';
export const SPEECH_TTS_MODEL_EN = 'canopylabs/orpheus-v1-english';
// The Arabic model has Saudi voices only. Fahad is the male one, Lulwa the female one.
export const SPEECH_TTS_VOICE_AR = 'fahad';
export const SPEECH_TTS_VOICE_EN = 'troy';

export const SPEECH_MAX_CHARS = 600; // about half a minute of speech per request
export const SPEECH_MAX_AUDIO_BYTES = 8 * 1024 * 1024;
export const SPEECH_CALLS_PER_DAY = 100; // their free tier allows 100 TTS requests a day

export const SPEECH_BUSY = 'The voice is busy right now. Try again in a minute.';
export const SPEECH_UNAVAILABLE = 'Voice is temporarily unavailable.';
export const SPEECH_DAY_LIMIT = "You have used today's voice allowance. It comes back tomorrow.";
export const SPEECH_NO_KEY = 'Voice is not switched on for this deployment.';

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** Which voice a line should be read in: Arabic text gets the Arabic voice, everything else English. */
export function speechLang(text: string): 'ar' | 'en' {
  return ARABIC_RE.test(String(text || '')) ? 'ar' : 'en';
}

export function ttsModelFor(lang: 'ar' | 'en'): string {
  return lang === 'ar' ? SPEECH_TTS_MODEL_AR : SPEECH_TTS_MODEL_EN;
}

export function ttsVoiceFor(lang: 'ar' | 'en'): string {
  return lang === 'ar' ? SPEECH_TTS_VOICE_AR : SPEECH_TTS_VOICE_EN;
}

export type SpeechFailureCode = 'busy' | 'unavailable' | 'daily' | 'too_long';

export interface SpeechFailure {
  status: number;
  error: string;
  code: SpeechFailureCode;
}

/** How a refusal from the voice API becomes a plain answer for the app. */
export function speechFailure(status: number, text = ''): SpeechFailure {
  if (status === 429) {
    if (/per day|daily|quota/i.test(text)) return { status: 429, error: SPEECH_DAY_LIMIT, code: 'daily' };
    return { status: 429, error: SPEECH_BUSY, code: 'busy' };
  }
  if (status === 413 || /too large|too long/i.test(text)) return { status: 413, error: 'That is too long to read out. Keep it shorter.', code: 'too_long' };
  if (status === 400) return { status: 400, error: 'That text could not be read out. Try different words.', code: 'unavailable' };
  return { status: 502, error: SPEECH_UNAVAILABLE, code: 'unavailable' };
}

/** The request body the voice API expects for one line of speech. */
export function ttsBody(text: string): { model: string; voice: string; input: string; response_format: string } {
  const lang = speechLang(text);
  return {
    model: ttsModelFor(lang),
    voice: ttsVoiceFor(lang),
    input: String(text || '').slice(0, SPEECH_MAX_CHARS),
    response_format: 'wav',
  };
}

/**
 * The name the recording travels under. The speech service reads the format from the name, so an
 * Android recording sent as .webm would be refused; each container keeps its own extension.
 */
export function clipName(type: string): string {
  const t = String(type || '').toLowerCase();
  if (t.includes('wav')) return 'clip.wav';
  if (t.includes('mp4') || t.includes('m4a') || t.includes('aac')) return 'clip.m4a';
  if (t.includes('mpeg') || t.includes('mp3')) return 'clip.mp3';
  if (t.includes('webm')) return 'clip.webm';
  if (t.includes('ogg') || t.includes('opus')) return 'clip.ogg';
  if (t.includes('flac')) return 'clip.flac';
  return 'clip.webm';
}
