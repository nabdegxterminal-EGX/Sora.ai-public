import { readFileSync } from 'fs';
import {
  DAILY_NEURONS,
  kleinNeurons,
  schnellNeurons,
  levelFor,
  planAttempts,
  canAfford,
  msUntilReset,
  allowanceMessage,
  editUnavailable,
} from '../worker/budget';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. what a picture costs, from Cloudflare's published per-tile prices
check('a 1024 square on Klein is 4 output tiles', kleinNeurons(1024, 1024) === Math.ceil(4 * 26.05), kleinNeurons(1024, 1024));
check('an edit adds the input tiles', kleinNeurons(1024, 1024, true) === Math.ceil(4 * 26.05 + 4 * 5.37), kleinNeurons(1024, 1024, true));
check('Klein is cheaper than the old dev model per picture', kleinNeurons(1024, 1024) < 1800, kleinNeurons(1024, 1024));
check('Schnell is cheaper than Klein', schnellNeurons(1024, 1024, 4) < kleinNeurons(1024, 1024), [schnellNeurons(1024, 1024, 4), kleinNeurons(1024, 1024)]);
check('a tall picture costs tiles by the grid', kleinNeurons(720, 1280) === Math.ceil(2 * 3 * 26.05), kleinNeurons(720, 1280));

// 2. how many pictures fit in the free day
const perDay = Math.floor(DAILY_NEURONS / kleinNeurons(1024, 1024));
check('Klein gives dozens of pictures a day, not a handful', perDay >= 80, perDay);

// 3. the three states of the day
check('a fresh day is full', levelFor(0) === 'full', levelFor(0));
check('most of the day gone is tight', levelFor(DAILY_NEURONS * 0.7) === 'tight', levelFor(DAILY_NEURONS * 0.7));
check('nearly gone is spent', levelFor(DAILY_NEURONS * 0.95) === 'spent', levelFor(DAILY_NEURONS * 0.95));
check('a spent day cannot afford a picture', !canAfford({ used: DAILY_NEURONS, limit: DAILY_NEURONS, level: 'spent', resetsInMs: 1 }, 105), 'spent');

// 4. the engine order follows the allowance
const gen = (level: 'full' | 'tight' | 'spent') => planAttempts({ edit: false, level, ai: true });
check('Klein goes first on a full day', gen('full')[0] === 'klein', gen('full'));
check('Schnell goes first when the day is tight', gen('tight')[0] === 'schnell', gen('tight'));
check('Klein is still there as a last Worker option when tight', gen('tight').includes('klein'), gen('tight'));
check('a spent day uses no neuron engine', !gen('spent').some((e) => e === 'klein' || e === 'schnell'), gen('spent'));
check('a spent day still has the free engines', gen('spent').includes('horde') && gen('spent').includes('keyless'), gen('spent'));
check('no AI binding means no Worker engines', !planAttempts({ edit: false, level: 'full', ai: false }).some((e) => e === 'klein' || e === 'schnell'), planAttempts({ edit: false, level: 'full', ai: false }));

// 5. an edit never falls through to a fresh picture that ignores his photo
check('an edit only ever uses Klein', planAttempts({ edit: true, level: 'full', ai: true }).join() === 'klein', planAttempts({ edit: true, level: 'full', ai: true }));
check('an edit has no substitute when the allowance is spent', planAttempts({ edit: true, level: 'spent', ai: true }).length === 0, planAttempts({ edit: true, level: 'spent', ai: true }));
check('an edit has no substitute without the binding', planAttempts({ edit: true, level: 'full', ai: false }).length === 0, planAttempts({ edit: true, level: 'full', ai: false }));

// 6. the line he reads when the day is spent
const soon = allowanceMessage(false, 3 * 3600_000 + 12 * 60_000);
check('the allowance line says it comes back at midnight UTC', /midnight UTC/.test(soon), soon);
check('the allowance line says how long', /3h 12m/.test(soon), soon);
check('the allowance line does not name a vendor', !/cloudflare|workers ai|neuron|flux/i.test(soon), soon);
const soonAr = allowanceMessage(true, 90 * 60_000);
check('the allowance line answers in Arabic when he wrote Arabic', /[\u0600-\u06FF]/.test(soonAr) && !/[a-z]{4}/.test(soonAr), soonAr);
const editLine = editUnavailable(false);
check('the edit line says nothing was generated', /Nothing was generated/.test(editLine), editLine);

// 7. the reset is within a day, and it is a real clock
const untilReset = msUntilReset();
check('the reset lands inside the next 24 hours', untilReset > 0 && untilReset <= 86_400_000, untilReset);

// 8. the models the app actually calls, read from the source
const worker = readFileSync('worker/index.ts', 'utf8');
check('generation uses Klein 4B', /const IMAGE_MODEL = '@cf\/black-forest-labs\/flux-2-klein-4b'/.test(worker));
check('the cheap path is Schnell', /const IMAGE_MODEL_CHEAP = '@cf\/black-forest-labs\/flux-1-schnell'/.test(worker));
check('no call still asks for the deprecated llava model', !/'@cf\/llava-hf/.test(worker));
check('vision is llama 3.2', /const VISION_MODEL = '@cf\/meta\/llama-3\.2-11b-vision-instruct'/.test(worker));
check('prompt expansion uses the fp8-fast model', /const EXPAND_MODEL = '@cf\/meta\/llama-3\.1-8b-instruct-fp8-fast'/.test(worker));
check('no call still asks for the old dev model', !/flux-2-dev/.test(worker));

for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.detail)));
const failed = out.filter((r) => !r.ok).length;
console.log(failed === 0 ? 'all ' + out.length + ' checks pass' : failed + ' of ' + out.length + ' failed');
if (failed) process.exit(1);
