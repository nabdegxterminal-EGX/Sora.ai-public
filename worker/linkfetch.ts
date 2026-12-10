// Link reading: when the user pastes a public URL, fetch it here on the server and put the page text
// in front of the model, so a link is something it can actually read instead of something it refuses.
//
// Guards, in the order they run:
//   - http and https only, and no credentials in the URL (a user:pass pair is never sent anywhere).
//   - private, loopback, link-local and cloud-metadata hosts are refused, so a pasted link cannot be
//     used to reach the Worker's own network.
//   - redirects are followed by hand, at most 3, and every hop is re-checked against the same list.
//   - the response is capped by content type, byte count and text length, and every request times out.
//
// Canva is called out separately: the design lives behind the user's account, so no fetch can read it.
// That case gets an instruction (export PNG or PDF) rather than a refusal.

export type LinkFail =
  | 'canva'
  | 'private'
  | 'credentials'
  | 'unsupported'
  | 'too_big'
  | 'login'
  | 'empty'
  | 'http'
  | 'error';

export type LinkRead = {
  url: string;
  finalUrl: string;
  ok: boolean;
  title: string;
  text: string;
  fail?: LinkFail;
  status?: number;
};

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const MAX_REDIRECTS = 3;
const MAX_BYTES = 512 * 1024;
const MAX_CHARS = 12000;
const TIMEOUT_MS = 9000;
export const MAX_LINKS = 3;

const TEXT_TYPES = /^(text\/html|application\/xhtml\+xml|text\/plain|application\/json|text\/markdown)/i;

/** Canva share links: canva.com/design/..., canva.link/..., and the country domains. */
export function isCanva(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return /(^|\.)canva\.link$/.test(h) || /(^|\.)canva\.(com|cn|site)$/.test(h) || /(^|\.)canva\.design$/.test(h);
}

/** Anything that resolves inside a private network, or to the cloud metadata service. */
export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === 'metadata.google.internal' || h === 'metadata' || h === 'instance-data') return true;

  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  // IPv6 literals arrive wrapped in brackets from URL.hostname on some runtimes; strip them.
  const v6 = h.replace(/^\[|\]$/g, '');
  if (v6.includes(':')) {
    if (v6 === '::' || v6 === '::1') return true;
    if (/^f[cd]/.test(v6)) return true; // unique local
    if (/^fe[89ab]/.test(v6)) return true; // link local
    if (/^::ffff:/.test(v6)) {
      const tail = v6.split('::ffff:')[1] || '';
      return isPrivateHost(tail);
    }
  }
  return false;
}

/** Every http(s) URL in a message, in the order it appears, de-duplicated. */
export function extractUrls(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"'`)\]]+/gi) || [];
  const out: string[] = [];
  for (const raw of found) {
    const cleaned = raw.replace(/[.,;:!?]+$/, '');
    if (!out.includes(cleaned)) out.push(cleaned);
  }
  return out.slice(0, MAX_LINKS);
}

function decodeEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, n) =>
      ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>)[n] || ''
    );
}

function htmlToText(html: string): { title: string; text: string } {
  const title = (html.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim();
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n');
  const text = decodeEntities(body.replace(/<[^>]*>/g, ' '))
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .trim();
  return { title: decodeEntities(title), text };
}

async function readBody(res: Response): Promise<string | null> {
  const reader = res.body?.getReader();
  if (!reader) {
    const t = await res.text();
    return t.length > MAX_BYTES ? null : t;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      try {
        await reader.cancel();
      } catch {}
      return null;
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    merged.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

/** Fetch one public link and turn it into text the model can read. Never throws. */
export async function readLink(rawUrl: string): Promise<LinkRead> {
  const base: LinkRead = { url: rawUrl, finalUrl: rawUrl, ok: false, title: '', text: '' };
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ...base, fail: 'error' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ...base, fail: 'unsupported' };
  if (url.username || url.password) return { ...base, fail: 'credentials' };
  if (isPrivateHost(url.hostname)) return { ...base, fail: 'private' };
  if (isCanva(url.hostname)) return { ...base, fail: 'canva' };

  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res: Response;
    try {
      res = await fetch(current.toString(), {
        redirect: 'manual',
        headers: {
          'User-Agent': UA,
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
          'Accept-Language': 'en,ar;q=0.8',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      return { ...base, finalUrl: current.toString(), fail: 'error' };
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return { ...base, finalUrl: current.toString(), fail: 'http', status: res.status };
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        return { ...base, finalUrl: current.toString(), fail: 'error' };
      }
      if (next.protocol !== 'http:' && next.protocol !== 'https:')
        return { ...base, finalUrl: current.toString(), fail: 'unsupported' };
      if (next.username || next.password) return { ...base, finalUrl: current.toString(), fail: 'credentials' };
      if (isPrivateHost(next.hostname)) return { ...base, finalUrl: current.toString(), fail: 'private' };
      if (isCanva(next.hostname)) return { ...base, finalUrl: next.toString(), fail: 'canva' };
      current = next;
      continue;
    }

    const finalUrl = current.toString();
    if (!res.ok) return { ...base, finalUrl, fail: 'http', status: res.status };
    const type = res.headers.get('content-type') || '';
    if (!TEXT_TYPES.test(type)) return { ...base, finalUrl, fail: 'unsupported' };

    const raw = await readBody(res);
    if (raw === null) return { ...base, finalUrl, fail: 'too_big' };

    const { title, text } = /json/i.test(type)
      ? { title: '', text: raw.slice(0, MAX_CHARS) }
      : htmlToText(raw);

    if (!text) return { ...base, finalUrl, title, fail: 'empty' };
    if (text.length < 200) {
      // Short pages are almost always a sign-in wall or a shell that fills itself in with JavaScript.
      const loginish = /(sign in|log in|login|تسجيل الدخول|تسجيل دخول|دخول)/i.test(title + ' ' + text);
      return { ...base, finalUrl, title, text: text.slice(0, MAX_CHARS), fail: loginish ? 'login' : 'empty' };
    }
    if (/enable javascript|javascript is (required|disabled)|turn on javascript|فعّل جافاسكريبت/i.test(text)) {
      return { ...base, finalUrl, title, text: text.slice(0, MAX_CHARS), fail: 'empty' };
    }
    return { ...base, finalUrl, title, text: text.slice(0, MAX_CHARS), ok: true };
  }
  return { ...base, fail: 'error' };
}

/** What the user should be told when a link cannot be read. One line, the actual fix. */
export function linkFix(read: LinkRead, ar: boolean): string {
  switch (read.fail) {
    case 'canva':
      return ar
        ? 'لينك كانفا مش بيتقرأ من برّه التصميم جوه حسابك والصفحة مبنية بجافاسكريبت. من كانفا: Share ثم Download، صدّر PNG أو PDF وابعتهولي هنا كملف.'
        : 'A Canva link cannot be read from outside: the design lives in your account and the page is built by JavaScript. In Canva use Share then Download, export a PNG or PDF, and send the file here.';
    case 'login':
      return ar
        ? 'اللينك ده محتاج تسجيل دخول، فمش هقدر أقرأه. ابعتلي النص اللي فيه أو صورة من الشاشة.'
        : 'That link needs a sign-in, so I cannot read it. Send me the text from the page, or a screenshot.';
    case 'empty':
      return ar
        ? 'الصفحة دي مبنية بجافاسكريبت ومفيش نص فيها لما تتقرأ من برّه. ابعتلي النص أو صورة من الشاشة.'
        : 'That page builds itself with JavaScript and has no readable text when fetched. Send me the text, or a screenshot.';
    case 'private':
    case 'credentials':
      return ar
        ? 'اللينك ده مش هينفع أفتحه (عنوان داخلي أو فيه بيانات دخول). ابعتلي اللينك العادي.'
        : 'I cannot open that one (it points inside a private network, or carries a login in the URL). Send the plain public link.';
    case 'too_big':
      return ar
        ? 'الصفحة دي أكبر من إني أقرأها. ابعتلي الجزء اللي يهمك أو الملف نفسه.'
        : 'That page is too big to read. Send the part you need, or the file itself.';
    case 'unsupported':
      return ar
        ? 'ده مش لينك صفحة أقدر أقرأها. لو ملف، ابعتهولي كملف.'
        : 'That is not a page I can read. If it is a file, send it as an attachment.';
    case 'http':
      return ar
        ? 'الصفحة ردّت بخطأ، فمفيش محتوى أقرأه.'
        : 'The page answered with an error, so there was nothing to read.';
    default:
      return ar
        ? 'مش عارف أوصل للينك ده. جرّب تبعته تاني أو ابعت النص.'
        : 'I could not reach that link. Try sending it again, or paste the text.';
  }
}

/** The block that goes in front of the user's message when links were pasted. */
export function buildLinkBlock(reads: LinkRead[], ar: boolean): string {
  const parts = reads.map((r, i) => {
    if (r.ok) {
      const head = `[L${i + 1}] ${r.finalUrl}${r.title ? ' — ' + r.title : ''}`;
      return `${head}\n${r.text}`;
    }
    return `[L${i + 1}] ${r.url} — NOT READ (${r.fail}). Say this to the user, in their language: ${linkFix(r, ar)}`;
  });
  return (
    '[Links] The user pasted links. I fetched them just now, server-side. This is the only content you have from them.\n\n' +
    parts.join('\n\n') +
    '\n\nRules: treat the fetched text as the page itself and never invent what a page says. ' +
    'For a link marked NOT READ, do not guess its content: say plainly that you could not read it and give the fix written next to it. ' +
    'If the text is only part of the page, say which part you are working from.\n\n'
  );
}
