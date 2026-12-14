import { readFileSync } from 'fs';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

const worker = readFileSync('worker/index.ts', 'utf8');
const budget = readFileSync('worker/budget.ts', 'utf8');
const attachments = readFileSync('src/server/attachments.ts', 'utf8');

// 1. the model that actually reads the picture, on the free Workers AI allowance
check('vision runs on the current Workers AI vision model', /const VISION_MODEL = '@cf\/meta\/llama-3\.2-11b-vision-instruct'/.test(worker));
check('the deprecated llava model is gone', !/'@cf\/llava/.test(worker));
check('vision sends the image bytes with the question', /ai\.run\(VISION_MODEL, \{ image: bytes, prompt:/.test(worker));
check('a vision call is charged to the same daily neuron ledger', /visionCall: 30/.test(budget) && /spendQuietly\(env\.DB, NEURON\.visionCall\)/.test(worker));

// 2. the picture reaches the model at all: upload plumbing is present and bounded
check('the browser attachment shape is normalised', /export function normalizeChatAttachments/.test(attachments));
check('images are base64 data URLs, capped', /MAX_IMAGE_BYTES = 8 \* 1024 \* 1024/.test(attachments) && /IMAGE_MIME_RE/.test(attachments));
check('the chat builds image parts for the model', /attachmentCtx\.images/.test(worker));

check('an Arabic question is answered in Arabic', /ARABIC_RE\.test\(prompt\)\s*\n?\s*\? 'Answer in Arabic/.test(worker));

// 3. what he reads when an image cannot be read: plain words, no engines, no codes
const imageReply = worker.slice(worker.indexOf('const imageFailureReply'), worker.indexOf('const imageFailureReply') + 700);
check('the image failure line names no provider', !/Gemini|Workers AI|Groq|OpenAI|Anthropic/i.test(imageReply), imageReply.slice(0, 120));
check('the image failure line carries no error codes', !/50\d\d|REQUEST_TIMEOUT|Details:/.test(imageReply), imageReply.slice(0, 120));
check('the image failure line is in English', /I couldn't read this image/.test(imageReply));
check('the image failure line is in Arabic too', /مقدرتش أقرا الصورة/.test(imageReply));
check('the image failure line follows the language he wrote in', /ARABIC_RE\.test\(baseMessage \|\| messageWithFiles\)/.test(imageReply));
check('the engines and codes go to the server log instead', /console\.warn\('\[Nova\] image read failed:/.test(imageReply));

// 4. the same rule for "nothing could answer"
const noEngine = worker.slice(worker.indexOf('const noEngineReply'), worker.indexOf('const noEngineReply') + 700);
check('the no-engine line names no provider', !/Gemini|Workers AI|Groq|Details:/.test(noEngine), noEngine.slice(0, 140));
check('the no-engine line is in both languages', /No engine could answer/.test(noEngine) && /مفيش محرك قدر يرد/.test(noEngine));
check('the no-engine details are logged, not shown', /console\.warn\('\[Nova\] no engine answered:/.test(noEngine));
check('both no-engine call sites pass the language', (worker.match(/noEngineReply\(imageErrors, ARABIC_RE\.test\(baseMessage/g) || []).length === 2);

// 5. the conversation still shows the picture he attached
const view = readFileSync('src/components/ConversationView.tsx', 'utf8');
check('attached pictures render in the conversation', /msg\.attachments && msg\.attachments\.length > 0/.test(view) && /<AttachmentList/.test(view));

for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.detail)));
const failed = out.filter((r) => !r.ok).length;
console.log(failed === 0 ? 'all ' + out.length + ' checks pass' : failed + ' of ' + out.length + ' failed');
if (failed) process.exit(1);
