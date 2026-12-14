// The rules the video tab and its tests share: exactly what the engine is asked for, and how a
// failure from it becomes a plain answer for the app. Nothing here names the vendor to a client.

// The free trial model. The paid one is a different id, and this app only ever asks for the free one.
export const VIDEO_MODEL = 'agnes-video-2.5-flash';
export const VIDEO_SECONDS = 5; // the engine takes 4-12; keep clips short
export const VIDEO_SIZE = '720P'; // the engine rejects anything but this exact string
export const VIDEO_ASPECT = '16:9';

export const VIDEO_BUSY = 'Video is busy right now. Try again in a minute.';
export const VIDEO_UNAVAILABLE = 'Video generation is temporarily unavailable.';
export const VIDEO_FAILED = 'Could not make that video. Try a simpler prompt.';
export const VIDEO_DAY_LIMIT = "You have used today's videos. They come back at midnight UTC.";

export type VideoFailureCode = 'busy' | 'unavailable' | 'failed' | 'timeout';

export interface VideoFailure {
  status: number;
  error: string;
  code: VideoFailureCode;
}

// Video is free only while the trial lasts, and this account has no card. If the engine answers as
// though it would charge, the request stops here: the tab fails closed instead of quietly spending.
export function videoWouldSpend(status: number, text: string): boolean {
  if (status === 402) return true;
  return /insufficient|balance|payment|billing|no credit|trial (?:ended|expired)|quota exceeded/i.test(text);
}

// What the app is told when a create fails. Rate limiting and a full queue mean "come back in a
// minute", not "this is broken"; a rejected key or an empty balance means video is off for now.
export function videoCreateFailure(status: number, text: string): VideoFailure {
  if (videoWouldSpend(status, text)) return { status: 503, error: VIDEO_UNAVAILABLE, code: 'unavailable' };
  if (status === 429 || status === 503) return { status: 429, error: VIDEO_BUSY, code: 'busy' };
  if (status === 401 || status === 403) return { status: 503, error: VIDEO_UNAVAILABLE, code: 'unavailable' };
  return { status: 502, error: VIDEO_FAILED, code: 'failed' };
}

// What a poll that failed means. A throttled poll is not a failed clip: the render is still queued,
// so null tells the caller to keep waiting.
export function videoStatusFailure(status: number, text: string): VideoFailure | null {
  if (status === 429 || status === 503) return null;
  if (videoWouldSpend(status, text)) return { status: 503, error: VIDEO_UNAVAILABLE, code: 'unavailable' };
  return { status: 502, error: VIDEO_UNAVAILABLE, code: 'unavailable' };
}
