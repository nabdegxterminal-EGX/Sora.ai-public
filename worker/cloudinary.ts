// Photos: an edit is one transformation, and the picture never becomes a public link.
//
// The picture is uploaded as an authenticated asset, so no plain URL reaches it, and the edited
// version is pulled back through the Admin API with the key and secret. The app only ever sees
// bytes from our own worker, and the secret never leaves the server.
//
// Every rule that matters lives here so the worker, the screens and the tests share one set of
// facts: the endpoints, the signature, what each edit costs, and the lines we say when we cannot.

export const PHOTO_MAX_BYTES = 10 * 1024 * 1024; // the free plan's ceiling per picture
export const PHOTO_EDITS_PER_DAY = 40;

export const PHOTO_NOT_ON = 'The photo editor is not switched on for this deployment.';
export const PHOTO_TOO_BIG = 'That picture is bigger than 10 MB. Pick a smaller one.';
export const PHOTO_BUSY = 'The editor is busy right now. Try again in a minute.';
export const PHOTO_UNAVAILABLE = 'That edit did not work. Try another one.';
export const PHOTO_DAY_LIMIT = "You have used today's photo allowance. It comes back tomorrow.";
export const PHOTO_NOT_A_PICTURE = 'That file is not a picture I can edit.';

export interface PhotoKeys {
  cloud: string;
  key: string;
  secret: string;
  ready: boolean;
}

/** What the deployment holds: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET. */
export function photoKeys(env: Record<string, unknown> | undefined): PhotoKeys {
  const e = (env || {}) as Record<string, string | undefined>;
  const cloud = String(e.CLOUDINARY_CLOUD_NAME || '').trim();
  const key = String(e.CLOUDINARY_API_KEY || '').trim();
  const secret = String(e.CLOUDINARY_API_SECRET || '').trim();
  const ready = !!cloud && !!key && !!secret && !cloud.startsWith('MY_') && secret.length > 12;
  return { cloud, key, secret, ready };
}

/**
 * The signature the upload endpoint expects: every parameter except the file and the key, in
 * alphabetical order as key=value pairs joined by &, then the secret, then SHA-1.
 */
export async function signParams(params: Record<string, string | number>, secret: string): Promise<string> {
  const pairs = Object.keys(params)
    .filter((k) => k !== 'file' && k !== 'api_key' && k !== 'resource_type' && k !== 'signature')
    .sort()
    .map((k) => k + '=' + String(params[k]));
  return sha1Hex(pairs.join('&') + secret);
}

async function sha1Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function uploadEndpoint(cloud: string): string {
  return 'https://api.cloudinary.com/v1_1/' + cloud + '/image/upload';
}

/** Where the edited picture comes back from, with the key and secret in the request header. */
export function downloadEndpoint(cloud: string, publicId: string, format: string, transformation: string): string {
  const q = new URLSearchParams({
    public_id: publicId,
    format: format || 'png',
    type: 'authenticated',
    transformation,
  });
  return 'https://api.cloudinary.com/v1_1/' + cloud + '/image/download?' + q.toString();
}

export function basicAuth(key: string, secret: string): string {
  return 'Basic ' + btoa(key + ':' + secret);
}

export interface PhotoEdit {
  transformation: string;
  /** Transformation counts this edit costs, from the published counting table. */
  counts: number;
}

/**
 * What each edit does, and what it costs. The counts are the ones Cloudinary publishes for these
 * effects; one credit is a thousand counts, so removing a background is 0.075 of a credit.
 */
export const PHOTO_EDITS: Record<string, PhotoEdit> = {
  'remove-bg': { transformation: 'e_background_removal', counts: 75 },
  'replace-bg': { transformation: 'e_gen_background_replace', counts: 230 },
  erase: { transformation: 'e_gen_remove', counts: 50 },
  restore: { transformation: 'e_gen_restore', counts: 100 },
  enhance: { transformation: 'e_enhance', counts: 100 },
  upscale: { transformation: 'e_upscale', counts: 100 },
  sharpen: { transformation: 'e_sharpen:80', counts: 1 },
  brighten: { transformation: 'e_brightness:20', counts: 1 },
  grayscale: { transformation: 'e_grayscale', counts: 1 },
};

export const PHOTO_OP_NAMES = Object.keys(PHOTO_EDITS);

/**
 * The transformation for one edit, or null when the name is not one we offer. A crop carries its
 * own size, so it is built here rather than listed above.
 */
export function transformationFor(op: string, opts: { width?: number; height?: number } = {}): string | null {
  if (op === 'crop') {
    const w = Math.round(Number(opts.width) || 0);
    const h = Math.round(Number(opts.height) || 0);
    if (!w || !h || w > 6000 || h > 6000) return null;
    return 'c_fill,w_' + w + ',h_' + h;
  }
  const edit = PHOTO_EDITS[String(op || '')];
  return edit ? edit.transformation : null;
}

/** How many counts an edit costs, for the line the screen shows before he spends it. */
export function countsFor(op: string): number {
  if (op === 'crop') return 1;
  const edit = PHOTO_EDITS[String(op || '')];
  return edit ? edit.counts : 0;
}

/**
 * A public id that cannot collide and carries nothing about the person: a short non-reversible
 * digest of the account id, never the id itself, plus the time.
 */
export function photoPublicId(seed: string, at: number): string {
  let hash = 0x811c9dc5;
  const text = String(seed || '');
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return 'sora-photo-' + hash.toString(16).padStart(8, '0') + '-' + at;
}

/** The size in bytes a base64 picture actually is, without decoding it. Named so it cannot be
 *  mistaken for the byte-decoder of the same shape that already lives in worker/index.ts. */
export function photoByteSize(data: string): number {
  const clean = String(data || '').replace(/^data:[^,]*,/, '');
  if (!clean) return 0;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

/** The picture part of a data URI, or the string itself when it is already bare base64. */
export function base64Payload(data: string): string {
  return String(data || '').replace(/^data:[^,]*,/, '');
}

/** The mime type a data URI carries, defaulting to png. */
export function mimeOf(data: string): string {
  const m = /^data:([^;,]+)/.exec(String(data || ''));
  const type = (m && m[1]) || 'image/png';
  return /^image\/(png|jpeg|jpg|webp)$/i.test(type) ? type : 'image/png';
}
