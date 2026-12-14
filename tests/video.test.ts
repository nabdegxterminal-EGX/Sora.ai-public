import { readFileSync } from 'fs';
import {
  VIDEO_MODEL,
  VIDEO_SECONDS,
  VIDEO_SIZE,
  VIDEO_ASPECT,
  VIDEO_BUSY,
  VIDEO_UNAVAILABLE,
  VIDEO_FAILED,
  VIDEO_DAY_LIMIT,
  videoWouldSpend,
  videoCreateFailure,
  videoStatusFailure,
} from '../worker/video';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. what the engine is asked for, exactly
check('video asks for the free trial model', VIDEO_MODEL === 'agnes-video-2.5-flash', VIDEO_MODEL);
check('video is 5 seconds', VIDEO_SECONDS === 5, VIDEO_SECONDS);
check('video is 720P, the only size the engine accepts', VIDEO_SIZE === '720P', VIDEO_SIZE);
check('video is 16:9', VIDEO_ASPECT === '16:9', VIDEO_ASPECT);

// 2. a busy engine is not a broken feature
const busy429 = videoCreateFailure(429, '');
check('rate limiting reads as busy, not as broken', busy429.code === 'busy' && busy429.status === 429, busy429);
const busy503 = videoCreateFailure(503, 'video_queue_full');
check('a full queue reads as busy too', busy503.code === 'busy' && busy503.status === 429, busy503);
check('the busy line tells him what to do', /try again in a minute/i.test(VIDEO_BUSY), VIDEO_BUSY);

// 3. nothing is spent when the free trial stops being free
check('an empty balance is caught', videoWouldSpend(402, ''), 'status 402');
check('a trial that ended is caught', videoWouldSpend(403, 'free trial expired for this key'), 'trial expired');
check('an insufficient balance is caught', videoWouldSpend(400, 'Insufficient balance'), 'insufficient');
check('a full queue is not mistaken for a bill', !videoWouldSpend(503, 'video_queue_full'), 'queue full');
const paid = videoCreateFailure(402, '');
check('a would-charge answer fails closed instead of starting a paid render', paid.status === 503 && paid.code === 'unavailable', paid);
check('the fail-closed line does not promise a retry', /temporarily unavailable/i.test(VIDEO_UNAVAILABLE), VIDEO_UNAVAILABLE);
const badKey = videoCreateFailure(401, 'invalid api key');
check('a rejected key reads as unavailable', badKey.code === 'unavailable', badKey);

// 4. a real failure says what to try next
const failed = videoCreateFailure(400, 'prompt rejected');
check('a rejected prompt is a plain failure', failed.code === 'failed' && failed.status === 502, failed);
check('the failure line suggests a simpler prompt', /simpler prompt/i.test(VIDEO_FAILED), VIDEO_FAILED);

// 5. a throttled poll keeps the tab waiting instead of killing the clip
check('a throttled status poll means still running', videoStatusFailure(429, '') === null, 'status 429');
check('a queue-full status poll means still running', videoStatusFailure(503, 'video_queue_full') === null, 'status 503');
const statusDead = videoStatusFailure(401, 'invalid api key');
check('a dead key on a poll stops the wait', statusDead !== null && statusDead.code === 'unavailable', statusDead);

// 6. the worker really asks for those values, and keeps the clip
const worker = readFileSync('worker/index.ts', 'utf8');
const extras = readFileSync('worker/extras.ts', 'utf8');
check('the create call sends the shared constants', /seconds: String\(VIDEO_SECONDS\)/.test(worker) && /size: VIDEO_SIZE/.test(worker) && /aspect_ratio: VIDEO_ASPECT/.test(worker));
check('the create call asks for text-to-video', /mode: 'text'/.test(worker));
check('the clip is saved when the render starts, before the id is returned', /await videoPending\(env\.DB, uid, project, raw, VIDEO_SECONDS\);/.test(worker));
check('the finished clip is saved against the account', /await videoFinish\(env\.DB, uid, project, data\.url\)/.test(worker));
check('a failed render is recorded', /await videoFail\(env\.DB, uid, project\)/.test(worker));
check('the engine link is never handed to the browser', !/video: \{ url: data\.url \}/.test(worker));
check('the clip plays through this origin', /\/api\/videos\/\$\{encodeURIComponent\(project\)\}\/file/.test(worker));
check('the history endpoint exists', /pathname === '\/api\/videos' && req\.method === 'GET'/.test(extras));
check('the history only lists finished clips', /url IS NOT NULL ORDER BY created_at DESC/.test(extras));
check('the clip is served with range support so it can be seeked', /Accept-Ranges/.test(extras) && /Content-Range/.test(extras));
check('the clip can be deleted', /vidMatch && req\.method === 'DELETE'/.test(extras));
check('the video table belongs to the account', /CREATE TABLE IF NOT EXISTS user_videos/.test(extras) && /user_id TEXT NOT NULL/.test(extras));

// 6b. a busy engine must not eat his whole day of videos
check('the daily line says when they come back', /midnight UTC/.test(VIDEO_DAY_LIMIT), VIDEO_DAY_LIMIT);
check('the day is counted only when a render actually starts',
  /await videoPending\(env\.DB, uid, project, raw, VIDEO_SECONDS\);\s*\n\s*\/\/[^\n]*\n\s*await hitLimit\(env\.DB, uid, 'video-day'/.test(worker));
check('the route reads the day before it starts a render', /limitUsed\(env\.DB, session\.uid, 'video-day'/.test(worker));
check('a spent day gets its own answer, not "slow down"', /code: 'daily'/.test(worker));

// 7. the tab: prompt box, create, wait with a cancel, then play with a download
const view = readFileSync('src/components/ImagesView.tsx', 'utf8');
check('the tab has a create button', /Create video/.test(view) && /اعمل فيديو/.test(view));
check('the waiting state says it is generating', /Generating your video\.\.\./.test(view) && /بنجهّز الفيديو/.test(view));
check('cancel stops the polling', /const cancelGenerating = \(\) => \{\s*stopPolling\(\);/.test(view));
check('the poll stops on cancel', /if \(cancelRef\.current\) return;/.test(view));
check('the tab polls the status endpoint', /'\/api\/video\/status\?project=' \+ encodeURIComponent\(project\)/.test(view));
check('it gives up after a few minutes instead of waiting forever', /6 \* 60 \* 1000/.test(view));
check('the finished clip plays in the tab', /<video[\s\S]{0,120}src=\{videoUrl\(openVideo\)\}/.test(view));
check('there is a download button for the clip', /downloadVideo/.test(view) && /\.mp4/.test(view));
check('failures are answered in both languages', /مشغول دلوقتي/.test(view) && /temporarily unavailable/.test(view));
check('the tab answers the daily limit in both languages', /midnight UTC/.test(view) && /خلصت فيديوهات النهاردة/.test(view));
check('the old "video is not switched on" state is gone', !/Video is not switched on yet/.test(view));

for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.detail)));
const failedCount = out.filter((r) => !r.ok).length;
console.log(failedCount === 0 ? 'all ' + out.length + ' checks pass' : failedCount + ' of ' + out.length + ' failed');
if (failedCount) process.exit(1);
