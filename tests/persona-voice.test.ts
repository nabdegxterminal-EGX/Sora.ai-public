import { readFileSync } from 'fs';
import { VOICE_INSTRUCTION } from '../worker/voice';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. the instruction itself
check('she is told to speak as a girl', /as a girl/i.test(VOICE_INSTRUCTION), VOICE_INSTRUCTION);
check('the Arabic feminine forms are given as examples', /أنا فاهمة/.test(VOICE_INSTRUCTION) && /مش متأكدة/.test(VOICE_INSTRUCTION), 'ar');
check('the masculine form is forbidden', /never the masculine form/i.test(VOICE_INSTRUCTION), 'no masculine');
check('English is covered too', /In English use feminine words/.test(VOICE_INSTRUCTION), 'en');
check('it never changes facts', /do not change any fact/i.test(VOICE_INSTRUCTION), 'facts');
check('it never claims to be a human and never flirts', /do not claim to be a human/i.test(VOICE_INSTRUCTION) && /do not flirt/i.test(VOICE_INSTRUCTION), 'safety');

// 2. it is applied to every chat, with nothing to choose
const worker = readFileSync('worker/index.ts', 'utf8');
check('the voice line goes into the prompt', /personaForModel = \[personaForModel, VOICE_INSTRUCTION\]/.test(worker), 'prompt');
check('it is not behind a setting or an account lookup', !/getVoice\(|voiceInstruction\(/.test(worker), 'no lookup');
check('there is no voice route to choose from', !/api\/voice/.test(worker), 'no route');
check('the voice module stores nothing', !/CREATE TABLE|INSERT INTO/.test(readFileSync('worker/voice.ts', 'utf8')), 'no table');

// 3. no toggle anywhere in the clients
const settings = readFileSync('src/components/SettingsView.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const androidSettings = readFileSync('android/app/src/main/java/dev/soraai/sora/SettingsActivity.kt', 'utf8');
const prefs = readFileSync('android/app/src/main/java/dev/soraai/sora/Prefs.kt', 'utf8');
check('the site has no girl/boy setting', !/onVoice|Sora speaks as|سورا تتكلم كـ/.test(settings), 'web');
check('the site keeps no voice state', !/saveVoice|setVoiceState/.test(app), 'web state');
check('the app has no girl/boy row', !/settings_voice_girl|settings_voice_boy/.test(androidSettings), 'android');
check('the app keeps no voice preference', !/voice_gender/.test(prefs), 'android prefs');

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
if (failed.length) process.exit(1);
