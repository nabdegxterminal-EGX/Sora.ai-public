// Search-engine basics for Sora: robots.txt, sitemap.xml and the head tags on the
// public sign-in / sign-up pages. Nothing here touches the app or the API.

export const SITE_ORIGIN = 'https://sora.sora-ai.workers.dev';

// Paste the token Google Search Console gives you for the "HTML tag" method here.
// It renders as <meta name="google-site-verification" content="..."> on the public pages.
export const GSC_VERIFICATION = '';

const PUBLIC_PATHS = ['/', '/login', '/signup'];

// Google Search Console HTML-file verification. Served at this exact path, byte for
// byte, and kept reachable so Google can re-check the property later.
const GSC_FILE_PATH = '/googlef0829a1514b9d8a1.html';
const GSC_FILE_BODY = 'google-site-verification: googlef0829a1514b9d8a1.html';

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const COPY = {
  en: {
    title: 'Sora - Cybersecurity Engineering Console',
    description:
      'Sora is a cybersecurity engineering console: AI chat, live port scanning, static code auditing for CWE issues, HTTP header checks, crypto tools and a hardened code vault. Sign in with email or Google.',
    locale: 'en_US',
  },
  ar: {
    title: 'سورا - منصة الهندسة الأمنية',
    description:
      'سورا منصة هندسة أمنية: محادثة ذكية، فحص منافذ مباشر، تدقيق ثابت للشيفرة مقابل ثغرات CWE، فحص ترويسات HTTP، أدوات تشفير وخزنة شيفرة محصّنة. سجّل الدخول بالبريد أو بحساب Google.',
    locale: 'ar_AR',
  },
};

export function seoHead(path: string, lang: 'en' | 'ar'): string {
  const copy = COPY[lang];
  const cleanPath = path === '/signup' ? '/signup' : '/login';
  const canonical = `${SITE_ORIGIN}${cleanPath}`;
  const altEn = `${SITE_ORIGIN}${cleanPath}?lang=en`;
  const altAr = `${SITE_ORIGIN}${cleanPath}?lang=ar`;
  const image = `${SITE_ORIGIN}/og.png`;
  const tags = [
    '<meta name="robots" content="index,follow,max-image-preview:large"/>',
    `<meta name="description" content="${esc(copy.description)}"/>`,
    `<link rel="canonical" href="${canonical}"/>`,
    `<link rel="alternate" hreflang="en" href="${altEn}"/>`,
    `<link rel="alternate" hreflang="ar" href="${altAr}"/>`,
    `<link rel="alternate" hreflang="x-default" href="${canonical}"/>`,
    `<meta property="og:type" content="website"/>`,
    `<meta property="og:site_name" content="Sora"/>`,
    `<meta property="og:title" content="${esc(copy.title)}"/>`,
    `<meta property="og:description" content="${esc(copy.description)}"/>`,
    `<meta property="og:url" content="${canonical}"/>`,
    `<meta property="og:image" content="${image}"/>`,
    `<meta property="og:locale" content="${copy.locale}"/>`,
    `<meta name="twitter:card" content="summary_large_image"/>`,
    `<meta name="twitter:title" content="${esc(copy.title)}"/>`,
    `<meta name="twitter:description" content="${esc(copy.description)}"/>`,
    `<meta name="twitter:image" content="${image}"/>`,
  ];
  if (GSC_VERIFICATION.trim()) {
    tags.push(`<meta name="google-site-verification" content="${esc(GSC_VERIFICATION.trim())}"/>`);
  }
  return tags.join('\n');
}

export function seoTitle(lang: 'en' | 'ar'): string {
  return COPY[lang].title;
}

const ROBOTS_TXT = [
  'User-agent: *',
  'Disallow: /api/',
  'Disallow: /admin',
  'Disallow: /owner',
  'Disallow: /logout',
  'Disallow: /feedback',
  'Allow: /login',
  'Allow: /signup',
  'Allow: /robots.txt',
  'Allow: /sitemap.xml',
  'Allow: /logo.png',
  'Allow: /icon-512.png',
  '',
  `Sitemap: ${SITE_ORIGIN}/sitemap.xml`,
  '',
].join('\n');

function sitemapXml(): string {
  const urls: string[] = [];
  for (const path of PUBLIC_PATHS) {
    const loc = `${SITE_ORIGIN}${path}`;
    urls.push(
      [
        '  <url>',
        `    <loc>${loc}</loc>`,
        '    <lastmod>2026-11-30</lastmod>',
        '    <changefreq>weekly</changefreq>',
        '    <priority>0.8</priority>',
        `    <xhtml:link rel="alternate" hreflang="en" href="${loc}?lang=en"/>`,
        `    <xhtml:link rel="alternate" hreflang="ar" href="${loc}?lang=ar"/>`,
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${loc}"/>`,
        '  </url>',
      ].join('\n'),
    );
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

export function seoRoute(pathname: string): Response | null {
  if (pathname === GSC_FILE_PATH) {
    return new Response(GSC_FILE_BODY, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }
  if (pathname === '/robots.txt') {
    return new Response(ROBOTS_TXT, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }
  if (pathname === '/sitemap.xml') {
    return new Response(sitemapXml(), {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }
  return null;
}
