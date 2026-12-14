import { readFileSync } from 'fs';
import {
  SPEECH_STT_MODEL,
  SPEECH_TTS_MODEL_AR,
  SPEECH_TTS_MODEL_EN,
  SPEECH_TTS_VOICE_AR,
  SPEECH_TTS_VOICE_EN,
  SPEECH_MAX_CHARS,
  SPEECH_CALLS_PER_DAY,
  SPEECH_BUSY,
  SPEECH_UNAVAILABLE,
  SPEECH_DAY_LIMIT,
  speechLang,
  ttsBody,
  speechFailure,
  clipName,
} from '../worker/speech';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. the voices that actually exist on the free tier
check('speech in uses whisper large v3', SPEECH_STT_MODEL === 'whisper-large-v3', SPEECH_STT_MODEL);
check('Arabic out uses the Arabic Orpheus model', SPEECH_TTS_MODEL_AR === 'canopylabs/orpheus-arabic-saudi', SPEECH_TTS_MODEL_AR);
check('English out uses the English Orpheus model', SPEECH_TTS_MODEL_EN === 'canopylabs/orpheus-v1-english', SPEECH_TTS_MODEL_EN);
check('the Arabic voice is one the model lists', SPEECH_TTS_VOICE_AR === 'fahad', SPEECH_TTS_VOICE_AR);
check('the English voice is one the model lists', SPEECH_TTS_VOICE_EN === 'troy', SPEECH_TTS_VOICE_EN);

// 2. the right voice for the text
check('Arabic text goes to the Arabic voice', speechLang('ازيك يا سهيل') === 'ar', speechLang('ازيك يا سهيل'));
check('English text goes to the English voice', speechLang('hello there') === 'en', speechLang('hello there'));
check('mixed text with Arabic letters counts as Arabic', speechLang('Sora ازيك') === 'ar', speechLang('Sora ازيك'));
const ar = ttsBody('الفيديو خلص');
check('an Arabic line is sent to the Arabic model and voice', ar.model === SPEECH_TTS_MODEL_AR && ar.voice === SPEECH_TTS_VOICE_AR, ar);
const en = ttsBody('Your video is ready');
check('an English line is sent to the English model and voice', en.model === SPEECH_TTS_MODEL_EN && en.voice === SPEECH_TTS_VOICE_EN, en);
check('speech out is wav', ar.response_format === 'wav', ar.response_format);
check('a very long line is cut to the cap', ttsBody('ا'.repeat(5000)).input.length === SPEECH_MAX_CHARS, ttsBody('ا'.repeat(5000)).input.length);

// 3. what he reads when the voice fails: plain words, no vendor, no codes
check('a rate limit reads as busy', speechFailure(429).code === 'busy', speechFailure(429));
check('a spent day reads as a daily limit', speechFailure(429, 'rate limit exceeded: requests per day').code === 'daily', speechFailure(429, 'per day'));
check('an oversized line says to shorten it', speechFailure(413).code === 'too_long', speechFailure(413));
check('any other failure reads as unavailable', speechFailure(500).code === 'unavailable', speechFailure(500));
for (const line of [SPEECH_BUSY, SPEECH_UNAVAILABLE, SPEECH_DAY_LIMIT]) {
  check('no vendor name reaches him: ' + line.slice(0, 24), !/groq|orpheus|whisper|canopylabs/i.test(line), line);
}
check('the busy line says what to do', /try again in a minute/i.test(SPEECH_BUSY), SPEECH_BUSY);
check('the daily line says when it comes back', /tomorrow/i.test(SPEECH_DAY_LIMIT), SPEECH_DAY_LIMIT);
check('the daily allowance matches their free tier', SPEECH_CALLS_PER_DAY === 100, SPEECH_CALLS_PER_DAY);

// 4. the worker wires it up
const worker = readFileSync('worker/index.ts', 'utf8');
check('there is a speech-out route', /pathname === '\/api\/speech\/tts' && req\.method === 'POST'/.test(worker));
check('there is a speech-in route', /pathname === '\/api\/speech\/stt' && req\.method === 'POST'/.test(worker));
check('speech out posts to the speech endpoint', /\/audio\/speech/.test(worker));
check('speech in posts a multipart recording', /\/audio\/transcriptions/.test(worker) && /form\.append\('file'/.test(worker));
check('both routes count against a daily allowance', (worker.match(/tts-day', SPEECH_CALLS_PER_DAY/g) || []).length === 1 && (worker.match(/stt-day', SPEECH_CALLS_PER_DAY/g) || []).length === 1);
check('both routes refuse politely when there is no key', /SPEECH_NO_KEY/.test(worker));
check('the audio comes back as wav he can play', /'Content-Type': 'audio\/wav'/.test(worker));


// 5. the visible half: the voice tab on the web and on the phone
const studio = readFileSync('src/components/ImagesView.tsx', 'utf8');
const panel = readFileSync('src/components/VoicePanel.tsx', 'utf8');
check('the web studio has a voice tab', /'images' \| 'video' \| 'voice'/.test(studio) && /setTab\('voice'\)/.test(studio));
check('the web voice tab is its own screen', /<VoicePanel/.test(studio));
check('the web screen reads a line aloud through the speech-out route', /fetch\('\/api\/speech\/tts'/.test(panel));
check('the web screen turns a recording into text through the speech-in route', /fetch\('\/api\/speech\/stt'/.test(panel));
check('the web screen keeps the audio playable and downloadable', /<audio/.test(panel) && /sora-voice-/.test(panel));
check('the web screen records from the microphone', /MediaRecorder/.test(panel) && /getUserMedia/.test(panel));
check('the web screen can take a file instead of the microphone', /accept="audio\/\*"/.test(panel));
for (const line of [panel, studio]) {
  check('no vendor name in the web voice screen', !/groq|orpheus|whisper|canopylabs/i.test(line));
}

const androidApi = readFileSync('android/app/src/main/java/dev/soraai/sora/Api.kt', 'utf8');
const androidStudio = readFileSync('android/app/src/main/java/dev/soraai/sora/ImagesActivity.kt', 'utf8');
const stringsEn = readFileSync('android/app/src/main/res/values/strings.xml', 'utf8');
const stringsAr = readFileSync('android/app/src/main/res/values-ar/strings.xml', 'utf8');
check('the phone studio has a voice tab', /"voice" to R\.string\.studio_tab_voice/.test(androidStudio));
check('the phone talks to both speech routes', /api\/speech\/tts/.test(androidApi) && /api\/speech\/stt/.test(androidApi));
check('the phone plays the audio it gets back', /MediaPlayer/.test(androidStudio));
check('the phone can share the audio it got', /EXTRA_STREAM/.test(androidStudio));
check('the phone records with the microphone', /MediaRecorder/.test(androidStudio) && /RECORD_AUDIO/.test(androidStudio));
check('the phone asks for the microphone before recording', /requestPermissions\(arrayOf\(Manifest\.permission\.RECORD_AUDIO\)/.test(androidStudio));

const keysIn = (xml: string) => (xml.match(/<string name="(voice_[a-z_]+|studio_tab_voice)"/g) || []).map((m) => m.slice(13, -1)).sort();
const enKeys = keysIn(stringsEn), arKeys = keysIn(stringsAr);
check('every voice line exists in English', enKeys.length >= 20, enKeys.length);
check('every voice line exists in Arabic too', JSON.stringify(enKeys) === JSON.stringify(arKeys), { enKeys: enKeys.length, arKeys: arKeys.length });
check('no vendor name in the phone voice lines', !/groq|orpheus|whisper|canopylabs/i.test(stringsEn + stringsAr));

// 6. the recording travels under a name that carries its format
check('a wav recording keeps its name', clipName('audio/wav') === 'clip.wav', clipName('audio/wav'));
check('an android recording is named as m4a', clipName('audio/mp4') === 'clip.m4a', clipName('audio/mp4'));
check('a browser recording stays webm', clipName('audio/webm;codecs=opus') === 'clip.webm', clipName('audio/webm'));
check('the worker names the upload by its type', /clipName\(type\)/.test(worker));

for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.detail)));
const failed = out.filter((r) => !r.ok).length;
console.log(failed === 0 ? 'all ' + out.length + ' checks pass' : failed + ' of ' + out.length + ' failed');
if (failed) process.exit(1);
