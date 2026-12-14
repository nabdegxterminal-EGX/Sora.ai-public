// A defensive look at one link: what is odd about it, and why.
//
// This only reads the link and explains the risk. It never follows it, never generates one, and never
// says "safe": the answer is a set of reasons a person can judge, with the honest caveat that a clean
// result means nothing obvious was wrong, not that the link is trustworthy.

export type FlagLevel = 'high' | 'medium' | 'low';

export interface UrlFlag {
  id: string;
  level: FlagLevel;
  message: string;
}

export interface UrlAnalysis {
  url: string;
  host: string;
  registrable: string;
  verdict: 'danger' | 'caution' | 'clean';
  flags: UrlFlag[];
}

// The brands that get imitated most in links that steal passwords.
const BRANDS = [
  'paypal', 'apple', 'icloud', 'google', 'gmail', 'microsoft', 'outlook', 'office365', 'amazon',
  'facebook', 'instagram', 'whatsapp', 'netflix', 'binance', 'coinbase', 'steam', 'telegram',
  'vodafone', 'etisalat', 'instapay', 'fawry', 'banquemisr', 'nbe', 'cib', 'sora',
];

// Two-label public suffixes that matter in the markets this app is used in. Anything else is treated
// as one label under a single suffix, which is right for the overwhelming majority of hosts.
const TWO_LABEL_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'co.jp', 'or.jp', 'ne.jp', 'com.au', 'net.au', 'org.au',
  'co.in', 'net.in', 'org.in', 'com.br', 'com.mx', 'com.tr', 'com.sa', 'com.ae', 'com.eg', 'net.eg',
  'org.eg', 'gov.eg', 'co.za', 'com.ng', 'co.ke', 'com.pk', 'com.my', 'com.sg', 'com.hk', 'co.kr',
  'com.cn', 'com.tw', 'co.id', 'com.ph', 'com.vn', 'com.qa', 'com.kw', 'com.bh', 'com.om', 'com.jo',
]);

/** The domain a person would call the site's name: example.co.uk, not co.uk. */
export function registrableDomain(host: string): string {
  const clean = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!clean || /^\[?[0-9a-f:.]+\]?$/.test(clean)) return clean;
  const labels = clean.split('.');
  if (labels.length <= 2) return clean;
  const lastTwo = labels.slice(-2).join('.');
  if (TWO_LABEL_SUFFIXES.has(lastTwo)) return labels.slice(-3).join('.');
  return lastTwo;
}

const SUSPICIOUS_PATH = /(login|signin|sign-in|verify|verification|secure|account|update|password|wallet|confirm|unlock|billing|invoice)/i;

function label(text: string): string {
  return String(text || '').trim();
}

/**
 * Reads one link. `extraBrands` lets a caller add names it cares about without editing this list.
 */
export function analyzeUrl(input: string, extraBrands: string[] = [], lang: 'en' | 'ar' = 'en'): UrlAnalysis {
  const raw = label(input);
  const ar = lang === 'ar';
  const t = (en: string, arText: string) => (ar ? arText : en);
  const flags: UrlFlag[] = [];
  let parsed: URL | null = null;
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'http://' + raw);
  } catch {
    return {
      url: raw,
      host: '',
      registrable: '',
      verdict: 'danger',
      flags: [{ id: 'unreadable', level: 'high', message: t('That is not a link the browser can read at all.', 'ده مش لينك المتصفح يقدر يقراه أصلاً.') }],
    };
  }

  const scheme = parsed.protocol.replace(':', '').toLowerCase();
  // The address bar hides the scheme, so a plain-http login page is a real risk on its own.
  if (scheme !== 'http' && scheme !== 'https') {
    flags.push({ id: 'scheme', level: 'high', message: t(`The link uses ${scheme}, which is not a web address.`, `اللينك بيستخدم ${scheme}، وده مش عنوان ويب.`) });
  } else if (scheme === 'http') {
    flags.push({ id: 'no-tls', level: 'medium', message: t('It is a plain http link with no encryption. Anything typed on it travels in the open.', 'لينك http بدون تشفير. أي حاجة تتكتب فيه بتتنقل مكشوفة.') });
  }

  const host = parsed.hostname.toLowerCase();
  const registrable = registrableDomain(host);
  const labels = host.split('.').filter(Boolean);

  // IPv6 arrives in brackets; the URL parser already strips them from hostname.
  const isIPv6 = host.includes(':');
  const isIPv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  if (isIPv4) {
    flags.push({ id: 'raw-ip', level: 'medium', message: t('The link uses a raw IP address instead of a name, which hides whose site it is.', 'اللينك بيستخدم IP خام بدل اسم، وده بيخفي صاحب الموقع.') });
  }
  if (isIPv6) {
    flags.push({ id: 'raw-ipv6', level: 'medium', message: t('The link uses a raw IPv6 address instead of a name, which hides whose site it is.', 'اللينك بيستخدم عنوان IPv6 خام بدل اسم، وده بيخفي صاحب الموقع.') });
  }

  // Homographs: non-Latin letters that look like Latin ones, and punycode that hides them. The URL
  // parser converts the letters to punycode, so the raw address is what has to be read for this.
  const rawHost = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0].split('@').pop() || '';
  const nonAscii = /[^\x00-\x7f]/.test(rawHost);
  if (nonAscii) {
    flags.push({ id: 'idn', level: 'medium', message: t('The name contains non-Latin characters. That is how a look-alike domain imitates a real one.', 'الاسم فيه حروف مش لاتينية. دي طريقة الدومينات المشابهة إنها تقلد الحقيقي.') });
  }
  if (host.includes('xn--')) {
    flags.push({ id: 'punycode', level: 'medium', message: t('The name is punycode-encoded (xn--), which can hide look-alike letters.', 'الاسم مشفّر بصيغة xn-- اللي بتخفي حروف مشابهة.') });
  }

  // Depth and hyphens: cheap ways to look like a real brand at a glance.
  const depth = labels.length - registrable.split('.').length;
  if (depth >= 3) {
    flags.push({ id: 'depth', level: 'low', message: t(`The name has ${depth} subdomains stacked in front of ${registrable}, which is unusual for a real login page.`, `الاسم فيه ${depth} دومينات فرعية متراكبة قبل ${registrable}، وده غير معتاد في صفحة دخول حقيقية.`) });
  }
  const hyphens = (host.match(/-/g) || []).length;
  if (hyphens >= 3) {
    flags.push({ id: 'hyphens', level: 'low', message: t(`The name has ${hyphens} hyphens, a common shape for a copycat domain.`, `الاسم فيه ${hyphens} شرطة، وده شكل شائع للدومينات المقلدة.`) });
  }

  // http://google.com@evil.com sends the browser to evil.com.
  if (parsed.username || parsed.password || raw.split('?')[0].includes('@')) {
    flags.push({ id: 'userinfo', level: 'high', message: t('The link has a username part before the host (an @ in the address). Everything before the @ is decoration: the browser goes to the host after it.', 'اللينك فيه جزء باسم مستخدم قبل الدومين (علامة @). كل اللي قبل @ ديكور، والمتصفح بيروح للدومين اللي بعدها.') });
  }

  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    flags.push({ id: 'port', level: 'low', message: t(`It points at port ${parsed.port}, which is not a normal web port.`, `اللينك بيشاور على بورت ${parsed.port}، وده مش بورت ويب معتاد.`) });
  }

  // A brand name that is not that brand's own domain. This compares the registrable domain, so
  // mypaypal.com and paypal.secure-login.com are both caught, while paypal.com is not.
  const brands = [...BRANDS, ...extraBrands.map((b) => b.toLowerCase())].filter(Boolean);
  const hostWithoutSuffix = registrable.split('.').slice(0, -1).join('.');
  for (const brand of brands) {
    if (!host.includes(brand)) continue;
    const ownsIt = hostWithoutSuffix === brand || hostWithoutSuffix === 'www' + brand;
    if (!ownsIt) {
      flags.push({
        id: 'brand-' + brand,
        level: 'high',
        message: t(`The name mentions "${brand}" but the site it actually belongs to is ${registrable}, not ${brand}'s own domain.`, `الاسم فيه "${brand}" بس الموقع الحقيقي بتاعه ${registrable}، مش دومين ${brand} نفسه.`),
      });
      break;
    }
  }

  // Words that ask for a password or a payment, on a host that is not that brand.
  const pathAndQuery = parsed.pathname + parsed.search;
  if (SUSPICIOUS_PATH.test(pathAndQuery) && registrable.split('.').length >= 2) {
    const brandOwned = brands.some((b) => hostWithoutSuffix === b);
    if (!brandOwned) {
      flags.push({ id: 'path-words', level: 'medium', message: t('The path asks for a login, a password or a payment on a site that is not the brand itself.', 'المسار بيطلب دخول أو باسورد أو دفع على موقع مش تابع للبراند نفسه.') });
    }
  }

  if (labels.length && labels[0].length > 40) {
    flags.push({ id: 'long-label', level: 'low', message: t('One part of the name is unusually long, which is often padding to push the real domain out of sight.', 'جزء من الاسم طويل بشكل غير معتاد، وده غالباً حشو عشان يبعّد الدومين الحقيقي عن النظر.') });
  }

  const verdict: UrlAnalysis['verdict'] = flags.some((f) => f.level === 'high')
    ? 'danger'
    : flags.some((f) => f.level === 'medium')
    ? 'caution'
    : 'clean';

  return { url: raw, host, registrable, verdict, flags };
}
