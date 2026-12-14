import { isPrivateHost } from './linkfetch';

/**
 * What a link looks like before someone opens it. The job is to show the reasons, never to bless a
 * link: this catches the common shapes of phishing, and it says plainly what it cannot know.
 *
 * The fetch here is hostile input, so it inherits the rules the link reader already uses: only http
 * and https, no credentials in the URL, no private, loopback, link-local or metadata hosts, every
 * redirect hop checked again, a small body cap, a short timeout, and no cookie or session header
 * ever attached to the target.
 */

export type Lang = 'ar' | 'en';

export interface Reason {
  /** Machine id, for tests and logs. Never shown to a person. */
  code: string;
  /** A short name for this kind of problem, in the caller's language. */
  label: string;
  /** What was seen, in plain words, with the evidence in it, in the caller's language. */
  detail: string;
}

/** One sentence per kind of problem, in both languages. The server owns the words so every client
 *  shows the same thing, and nothing English leaks into an Arabic screen. */
function say(code: string, lang: Lang, p: Record<string, string | number>): { label: string; detail: string } {
  const ar = lang === 'ar';
  const table: Record<string, { label: [string, string]; detail: (x: Record<string, string | number>) => [string, string] }> = {
    lookalike: {
      label: ['اسم مشابه', 'Lookalike'],
      detail: (x) => [
        `"${x.label}" فيه "${x.brand}" بس مش ${x.real}`,
        `"${x.label}" contains "${x.brand}" but is not ${x.real}`,
      ],
    },
    'lookalike-near': {
      label: ['اسم قريب من اسم معروف', 'Near-miss name'],
      detail: (x) => [
        `"${x.label}" قريب من "${x.brand}" بحرف أو حرفين (زي 1 مكان l)، وده شكل تقليد شائع`,
        `"${x.label}" is one or two characters from "${x.brand}" (a 1 for an l, say), a common impersonation`,
      ],
    },
    'young-domain': {
      label: ['دومين جديد', 'New domain'],
      detail: (x) => [
        `الدومين متسجل من ${x.days} يوم، بتاريخ ${x.date}`,
        `the domain was registered ${x.days} day${Number(x.days) === 1 ? '' : 's'} ago, on ${x.date}`,
      ],
    },
    'redirect-elsewhere': {
      label: ['بيتحوّل لمكان تاني', 'Redirects elsewhere'],
      detail: (x) => [
        `الرابط بيبدأ على ${x.first} وبيوصل لـ ${x.last} بعد ${x.hops} تحويل`,
        `the link starts on ${x.first} and ends on ${x.last} after ${x.hops} redirect${Number(x.hops) === 1 ? '' : 's'}`,
      ],
    },
    'asks-for-secrets': {
      label: ['بيطلب بيانات دخول', 'Asks for sign-in details'],
      detail: (x) => [
        x.owned === 1
          ? `الصفحة بتطلب ${x.what} على ${x.domain}، وهو دومين الشركة نفسها؛ برضه اتأكد إن العنوان هو اللي قدامك`
          : `الصفحة بتطلب ${x.what} على ${x.domain}، وده موقع الفحص ده مش ضامنه`,
        x.owned === 1
          ? `the page asks for ${x.what} on ${x.domain}, which is that brand's own domain; still check the address matches the page`
          : `the page asks for ${x.what} on ${x.domain}, a site this check cannot vouch for`,
      ],
    },
    'private-address': {
      label: ['عنوان داخلي', 'Internal address'],
      detail: () => [
        'العنوان بيشاور على شبكة داخلية، فالفحص مابيفتحهوش',
        'the address points inside a private network, so it is not checked',
      ],
    },
    'credentials-in-url': {
      label: ['اسم مستخدم جوه الرابط', 'Credentials in the link'],
      detail: () => [
        'الرابط فيه اسم مستخدم أو باسورد جواه، ودي طريقة معروفة تخلي الرابط يبان موقع تاني',
        'the address carries a username or password inside it, which is a classic trick to make a link look like a different site',
      ],
    },
    punycode: {
      label: ['حروف مشفّرة في العنوان', 'Encoded characters'],
      detail: () => [
        'العنوان فيه حروف مشفّرة، وده بيخلي دومين أجنبي يبان زي عنوان تعرفه',
        'the address uses encoded characters, which can make a foreign domain look like a familiar one',
      ],
    },
    'did-not-load': {
      label: ['الصفحة مافتحتش', 'Page did not load'],
      detail: (x) => [
        x.status
          ? `الصفحة ردّت بـ ${x.status} بدل ما تفتح`
          : `الصفحة مافتحتش خالص (${x.host})، وده في حد ذاته حاجة تستاهل تعرفها`,
        x.status
          ? `the page answered ${x.status} instead of loading`
          : `the page did not load at all (${x.host}), which is itself worth knowing`,
      ],
    },
    unsupported: {
      label: ['نوع رابط مش مدعوم', 'Unsupported link'],
      detail: (x) => [
        `ده رابط ${x.scheme} مش صفحة ويب`,
        `this is a ${x.scheme} link, not a web page`,
      ],
    },
    'not-a-link': {
      label: ['مش رابط', 'Not a link'],
      detail: () => [
        'ده مش عنوان ويب الفحص ده يقدر يقراه',
        'that is not a web address this check can read',
      ],
    },
    'bad-redirect': {
      label: ['تحويل غريب', 'Odd redirect'],
      detail: (x) => [
        x.reason === 'scheme'
          ? `الرابط بيحوّل لعنوان ${x.scheme}، والفحص مش بيمشي وراه`
          : x.reason === 'private'
            ? 'الرابط بيحوّل على شبكة داخلية، فمش بيتمشي وراه'
            : 'التحويل بيشاور على حاجة مش عنوان ويب',
        x.reason === 'scheme'
          ? `the link redirects to a ${x.scheme} address, which this check cannot follow`
          : x.reason === 'private'
            ? 'the link redirects into a private network, so it is not followed'
            : 'the redirect pointed at something that is not a web address',
      ],
    },
  };
  const entry = table[code];
  if (!entry) return { label: code, detail: '' };
  const [enLabel, arLabel] = [entry.label[1], entry.label[0]];
  const [enDetail, arDetail] = (() => {
    const [a, e] = entry.detail(p);
    return [e, a];
  })();
  return ar ? { label: arLabel, detail: arDetail } : { label: enLabel, detail: enDetail };
}

/** The words for one reason, for anything that needs to show them without running a check. */
export function reasonText(code: string, lang: Lang, p: Record<string, string | number> = {}): Reason {
  return reason(code, lang, p);
}

function reason(code: string, lang: Lang, p: Record<string, string | number> = {}): Reason {
  const words = say(code, lang, p);
  return { code, label: words.label, detail: words.detail };
}

export interface LinkCheck {
  url: string;
  finalUrl: string;
  host: string;
  loaded: boolean;
  status?: number;
  title: string;
  /** Every hop the link took, so an unrelated destination is visible rather than summarised. */
  chain: string[];
  reasons: Reason[];
  /** What this check cannot know. Always present, never empty. */
  limits: string[];
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const MAX_REDIRECTS = 5;
const MAX_BYTES = 256 * 1024;
const TIMEOUT_MS = 8000;
const RDAP_TIMEOUT_MS = 4000;
const YOUNG_DAYS = 90;

/** Brands whose lookalikes are worth naming. Deliberately short: a guess is worse than silence. */
const BRANDS = [
  'google', 'gmail', 'youtube', 'facebook', 'instagram', 'whatsapp', 'messenger', 'apple', 'icloud',
  'microsoft', 'outlook', 'office', 'amazon', 'paypal', 'netflix', 'telegram', 'tiktok', 'twitter',
  'linkedin', 'github', 'dropbox', 'steam', 'roblox', 'binance', 'coinbase', 'vodafone', 'instapay',
  'fawry', 'dhl', 'fedex', 'aramex', 'nbe', 'banquemisr', 'etisalat', 'orange', 'valu',
];

/** The real domain for each brand, so "is this the brand itself" is a fact, not a guess. */
const BRAND_DOMAINS: Record<string, string[]> = {
  google: ['google.com', 'google.com.eg'],
  gmail: ['gmail.com', 'google.com'],
  youtube: ['youtube.com', 'youtu.be'],
  facebook: ['facebook.com', 'fb.com'],
  instagram: ['instagram.com'],
  whatsapp: ['whatsapp.com', 'wa.me'],
  apple: ['apple.com', 'icloud.com'],
  icloud: ['icloud.com', 'apple.com'],
  microsoft: ['microsoft.com', 'live.com', 'office.com', 'outlook.com'],
  amazon: ['amazon.com', 'amazon.eg', 'amazon.co.uk'],
  paypal: ['paypal.com'],
  netflix: ['netflix.com'],
  telegram: ['telegram.org', 't.me'],
  tiktok: ['tiktok.com'],
  linkedin: ['linkedin.com'],
  github: ['github.com'],
  dropbox: ['dropbox.com'],
  steam: ['steampowered.com', 'steamcommunity.com'],
  roblox: ['roblox.com'],
  binance: ['binance.com'],
  coinbase: ['coinbase.com'],
  vodafone: ['vodafone.com', 'vodafone.com.eg'],
  instapay: ['instapay.com.eg'],
  dhl: ['dhl.com'],
  fedex: ['fedex.com'],
};

/** Two-label public suffixes that would otherwise make the registrable domain wrong. */
const TWO_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.eg', 'net.eg', 'org.eg', 'gov.eg', 'co.za', 'com.au',
  'co.in', 'com.br', 'com.tr', 'com.sa', 'co.jp', 'com.my',
]);

/** The domain a person would call "the site": the last label plus the suffix it sits on. */
export function registrable(hostname: string): string {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return host;
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join('.');
  if (TWO_PART_SUFFIXES.has(lastTwo)) return parts.slice(-3).join('.');
  return lastTwo;
}

/** Edit distance, capped: only used to compare short label-sized strings. */
export function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const prev = new Array(n + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= m; i += 1) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = temp;
    }
  }
  return prev[n];
}

/**
 * Does this domain pretend to be a brand? Three shapes: a near-miss spelling of the brand's domain,
 * the brand's name inside a longer domain that is not the brand's, and a hyphenated pile-up around it.
 * A domain that IS the brand's own domain is not a lookalike.
 */
/**
 * Digit-for-letter swaps are the oldest trick there is: paypa1, g00gle, micr0soft. This folds them back
 * so the comparison sees the word the person would read.
 */
export function unleet(text: string): string {
  return text
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/\$/g, 's')
    .replace(/@/g, 'a');
}

/**
 * Does this domain pretend to be a brand? Two different shapes, with different sentences:
 *  - the brand's name is in the domain but the domain is not the brand's ("paypal-secure-login.com")
 *  - the name is one or two characters from the brand and does not contain it ("paypa1.com")
 * A domain that IS the brand's own domain is never flagged, and a comparison never runs against the
 * brand's own spelling, which is what produced a sentence about paypal being close to paypal.
 */
export function lookalike(hostname: string, lang: Lang = 'en'): Reason | null {
  const domain = registrable(hostname);
  const first = domain.split('.')[0] || '';
  const tokens = first.split(/[-_.]+/).filter(Boolean);
  const folded = unleet(first);
  const foldedTokens = folded.split(/[-_.]+/).filter(Boolean);

  for (const brand of BRANDS) {
    const real = BRAND_DOMAINS[brand];
    if (real && real.includes(domain)) return null;
    const brandName = real ? real[0] : `a ${brand} domain`;

    // 1. The brand is in the domain, as written or with digits swapped for letters (paypa1, g00gle).
    //    The domain is not the brand's, so this is the impersonation shape: it contains the name.
    if (folded === brand || folded.includes(brand)) {
      return reason('lookalike', lang, { label: first, brand, real: brandName });
    }

    // 2. A name one or two characters from the brand that does not contain it as written: the
    //    misspelling shape, which is a different thing and gets a different sentence.
    for (const token of foldedTokens) {
      if (token.length >= 5 && Math.abs(token.length - brand.length) <= 2 && editDistance(token, brand) <= 2 && !folded.includes(brand)) {
        return reason('lookalike-near', lang, { label: first, brand });
      }
    }
  }
  return null;
}

/** Does the page ask for a password or a card, and is it somewhere that has no business asking? */
export function asksForSecrets(html: string, hostname: string, lang: Lang = 'en'): Reason | null {
  const lower = html.toLowerCase();
  const password = /<input[^>]+type=["']?password/.test(lower);
  const card = /(name=["']?(card[-_]?number|cc[-_]?num|cardnumber)|autocomplete=["']?cc-number)/.test(lower);
  if (!password && !card) return null;
  const domain = registrable(hostname);
  const owned = Object.values(BRAND_DOMAINS).some((list) => list.includes(domain)) ? 1 : 0;
  const what = lang === 'ar'
    ? (password && card ? 'باسورد وبيانات كارت' : password ? 'باسورد' : 'بيانات كارت')
    : (password && card ? 'a password and card details' : password ? 'a password' : 'card details');
  return reason('asks-for-secrets', lang, { what, domain, owned });
}

/** A recent registration is one of the strongest signals there is, when the registry answers. */
async function domainAge(hostname: string, lang: Lang = 'en'): Promise<Reason | null> {
  const domain = registrable(hostname);
  if (!domain.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(domain)) return null;
  try {
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      headers: { Accept: 'application/rdap+json, application/json' },
      signal: AbortSignal.timeout(RDAP_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const events: any[] = Array.isArray(data?.events) ? data.events : [];
    const registered = events.find((e) => e?.eventAction === 'registration');
    if (!registered?.eventDate) return null;
    const when = new Date(registered.eventDate);
    if (Number.isNaN(when.getTime())) return null;
    const days = Math.floor((Date.now() - when.getTime()) / 86_400_000);
    if (days <= YOUNG_DAYS) {
      return reason('young-domain', lang, { days, date: when.toISOString().slice(0, 10) });
    }
    return null;
  } catch {
    return null;
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

export function pageTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]{0,200}?)<\/title>/i);
  return m ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim() : '';
}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    total += value.byteLength;
  }
  try {
    await reader.cancel();
  } catch {
    // The body is already closed.
  }
  const merged = new Uint8Array(Math.min(total, MAX_BYTES));
  let at = 0;
  for (const c of chunks) {
    const slice = at + c.byteLength > merged.byteLength ? c.subarray(0, merged.byteLength - at) : c;
    merged.set(slice, at);
    at += slice.byteLength;
    if (at >= merged.byteLength) break;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

export const LIMITS: Record<Lang, string[]> = {
  en: [
    'This reads the page once, the way a visitor without an account would. A page can serve a harmless version to a checker and a malicious one to a person.',
    'It cannot know whether the site behind the domain is honest, or whether a legitimate site has been broken into.',
    'It cannot see what happens after a click, on the page, or in an app the link opens.',
  ],
  ar: [
    'الفحص ده بيفتح الصفحة مرة واحدة، زي زائر من غير حساب. الصفحة نفسها ممكن توري الفحص حاجة وتوريك انت حاجة تانية.',
    'مايعرفش إذا كان الموقع اللي ورا الدومين أمين، ولا إذا كان موقع حقيقي اتخترق.',
    'مايشوفش اللي بيحصل بعد ما تدوس على الرابط، ولا جوه الصفحة، ولا في تطبيق بيفتحه الرابط.',
  ],
};

/** Fetches the link under the same rules as the reader, then reports every reason it found. */
export async function checkLink(rawUrl: string, lang: Lang = 'en'): Promise<LinkCheck> {
  const out: LinkCheck = {
    url: rawUrl,
    finalUrl: rawUrl,
    host: '',
    loaded: false,
    title: '',
    chain: [],
    reasons: [],
    limits: LIMITS[lang],
  };
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    out.reasons.push(reason('not-a-link', lang));
    return out;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    out.reasons.push(reason('unsupported', lang, { scheme: url.protocol.replace(':', '') }));
    return out;
  }
  if (url.username || url.password) {
    out.reasons.push(reason('credentials-in-url', lang));
  }
  if (isPrivateHost(url.hostname)) {
    out.reasons.push(reason('private-address', lang));
    return out;
  }
  out.host = registrable(url.hostname);
  if (url.hostname.startsWith('xn--') || url.hostname.includes('.xn--')) {
    out.reasons.push(reason('punycode', lang));
  }

  let current = url;
  let html = '';
  let status = 0;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    out.chain.push(current.toString());
    let res: Response;
    try {
      res = await fetch(current.toString(), {
        redirect: 'manual',
        headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5', 'Accept-Language': 'en,ar;q=0.8' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      out.reasons.push(reason('did-not-load', lang, { host: current.hostname }));
      out.finalUrl = current.toString();
      return out;
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        out.reasons.push(reason('did-not-load', lang, { status: res.status }));
        out.finalUrl = current.toString();
        return out;
      }
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        out.reasons.push(reason('bad-redirect', lang, { reason: 'not-a-link' }));
        out.finalUrl = current.toString();
        return out;
      }
      if (next.protocol !== 'http:' && next.protocol !== 'https:') {
        out.reasons.push(reason('bad-redirect', lang, { reason: 'scheme', scheme: next.protocol.replace(':', '') }));
        out.finalUrl = next.toString();
        return out;
      }
      if (isPrivateHost(next.hostname)) {
        out.reasons.push(reason('bad-redirect', lang, { reason: 'private' }));
        out.finalUrl = next.toString();
        return out;
      }
      current = next;
      continue;
    }
    status = res.status;
    out.finalUrl = current.toString();
    out.host = registrable(current.hostname);
    if (res.ok) html = await readCapped(res);
    break;
  }

  out.loaded = status >= 200 && status < 300;
  out.status = status;
  if (!out.loaded && out.reasons.length === 0) {
    out.reasons.push(reason('did-not-load', lang, { status }));
  }
  out.title = pageTitle(html);

  const first = registrable(url.hostname);
  const last = registrable(new URL(out.finalUrl).hostname);
  // Only when the destination is really a different site: a chain that stays on one domain is not a
  // reason, and saying so would be a contradiction on its own line.
  if (out.chain.length > 1 && first !== last) {
    out.reasons.push(reason('redirect-elsewhere', lang, { first, last, hops: out.chain.length - 1 }));
  }

  const fake = lookalike(new URL(out.finalUrl).hostname, lang);
  if (fake) out.reasons.push(fake);
  const secrets = out.loaded ? asksForSecrets(html, new URL(out.finalUrl).hostname, lang) : null;
  if (secrets) out.reasons.push(secrets);
  const age = await domainAge(new URL(out.finalUrl).hostname, lang);
  if (age) out.reasons.push(age);

  return out;
}
