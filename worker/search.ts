// Real web search with no API key: Bing's public result page first, DuckDuckGo's lite page as a
// fallback, and Wikipedia's API when both are blocked. Everything here is a live fetch, so a
// failure is reported as "no results" rather than filled in from memory.

export type Source = { n: number; title: string; url: string; snippet: string };

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#x27': "'", '#34': '"', '#x2F': '/'
};

function decodeEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&([a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);/g, (m, name) => ENTITIES[name] ?? m);
}

function stripTags(input: string): string {
  return decodeEntities(input.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeBingRedirect(href: string): string {
  try {
    if (!/bing\.com\/ck\/a/.test(href)) return href;
    const u = new URL(href);
    const raw = u.searchParams.get('u') || '';
    const b64 = raw.startsWith('a1') ? raw.slice(2) : raw;
    if (!b64) return href;
    const padded = b64.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(padded + '==='.slice((padded.length + 3) % 4));
    return /^https?:\/\//.test(decoded) ? decoded : href;
  } catch {
    return href;
  }
}

function decodeDdgRedirect(href: string): string {
  try {
    const i = href.indexOf('uddg=');
    if (i < 0) return href;
    const raw = href.slice(i + 5).split('&')[0];
    const decoded = decodeURIComponent(raw);
    return /^https?:\/\//.test(decoded) ? decoded : href;
  } catch {
    return href;
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

async function getText(url: string, timeoutMs: number, headers: Record<string, string> = {}): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': UA,
        'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
        Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        ...headers
      }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

const STOPWORDS = new Set([
  'the','a','an','is','are','was','were','of','in','on','for','to','and','or','what','who','when','where','how','why','today','now','current','latest','في','من','على','عن','ما','هو','هي','اليوم','الآن','إلى','و','او','أو'
]);

function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(t => t.length > 1 && !STOPWORDS.has(t));
}

function relevant(query: string, hit: Source): boolean {
  const q = tokens(query);
  if (q.length === 0) return true;
  const hay = new Set(tokens(hit.title + ' ' + hit.snippet));
  const overlap = q.filter(t => hay.has(t)).length;
  return overlap >= Math.min(2, q.length);
}

function tidy(list: Source[], count: number, query = ''): Source[] {
  const seen = new Set<string>();
  const out: Source[] = [];
  for (const hit of list) {
    if (!hit.url || !/^https?:\/\//.test(hit.url)) continue;
    const host = hostOf(hit.url);
    if (!host || seen.has(host + hit.title.toLowerCase())) continue;
    if (query && !relevant(query, hit)) continue;
    seen.add(host + hit.title.toLowerCase());
    out.push({ ...hit, title: hit.title || host, snippet: hit.snippet.slice(0, 400) });
    if (out.length >= count) break;
  }
  return out.map((hit, i) => ({ ...hit, n: i + 1 }));
}

const ARABIC = /[\u0600-\u06FF]/;

async function bingSearch(query: string, count: number): Promise<Source[]> {
  const arabic = ARABIC.test(query);
  const market = arabic ? 'ar-EG' : 'en-US';
  const html = await getText(
    'https://www.bing.com/search?q=' +
      encodeURIComponent(query) +
      '&setlang=' + (arabic ? 'ar' : 'en') +
      '&mkt=' + market +
      '&adlt=strict&count=' + count,
    8000
  );
  const blocks = html.split(/<li class="b_algo"/).slice(1);
  const hits: Source[] = [];
  for (const block of blocks) {
    const link = /<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    if (!link) continue;
    const snippetMatch = /<p[^>]*>([\s\S]*?)<\/p>/.exec(block) || /class="b_caption"[^>]*>([\s\S]*?)<\/div>/.exec(block);
    hits.push({
      n: 0,
      title: stripTags(link[2]),
      url: decodeBingRedirect(decodeEntities(link[1])),
      snippet: snippetMatch ? stripTags(snippetMatch[1]) : ''
    });
  }
  return tidy(hits, count, query);
}

async function ddgSearch(query: string, count: number): Promise<Source[]> {
  const html = await getText('https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(query), 8000);
  const hits: Source[] = [];
  const rows = html.split(/<a rel="nofollow"/).slice(1);
  for (const row of rows) {
    const link = /href="([^"]+)"[^>]*class='result-link'[^>]*>([\s\S]*?)<\/a>/.exec(row) || /href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(row);
    if (!link) continue;
    const snippet = /class='result-snippet'>([\s\S]*?)<\/td>/.exec(row);
    hits.push({
      n: 0,
      title: stripTags(link[2]),
      url: decodeDdgRedirect(decodeEntities(link[1])),
      snippet: snippet ? stripTags(snippet[1]) : ''
    });
  }
  return tidy(hits, count, query);
}


function decodeNewsLink(href: string): string {
  try {
    const m = /[?&]url=([^&]+)/.exec(href);
    if (m) {
      const real = decodeURIComponent(m[1]);
      if (/^https?:\/\//.test(real)) return real;
    }
    return href;
  } catch {
    return href;
  }
}

/** Bing News RSS: plain XML, no key, and it keeps the query's own language. */
async function bingNewsSearch(query: string, count: number): Promise<Source[]> {
  const xml = await getText(
    'https://www.bing.com/news/search?q=' + encodeURIComponent(query) + '&format=RSS&count=' + count,
    8000
  );
  const items = xml.split('<item>').slice(1);
  const hits: Source[] = [];
  for (const item of items) {
    const title = /<title>([\s\S]*?)<\/title>/.exec(item);
    const link = /<link>([\s\S]*?)<\/link>/.exec(item);
    const desc = /<description>([\s\S]*?)<\/description>/.exec(item);
    if (!title || !link) continue;
    hits.push({
      n: 0,
      title: decodeEntities(title[1].replace(/<!\[CDATA\[|\]\]>/g, '')),
      url: decodeNewsLink(decodeEntities(link[1].trim())),
      snippet: desc ? stripTags(desc[1].replace(/<!\[CDATA\[|\]\]>/g, '')) : ''
    });
  }
  return tidy(hits, count, query);
}

async function arabicWikipediaSearch(query: string, count: number): Promise<Source[]> {
  const url =
    'https://ar.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=' +
    count +
    '&srsearch=' +
    encodeURIComponent(query);
  const raw = await getText(url, 7000);
  const data = JSON.parse(raw) as { query?: { search?: Array<{ title: string; snippet: string }> } };
  const rows = data.query?.search || [];
  return tidy(
    rows.map(row => ({
      n: 0,
      title: row.title,
      url: 'https://ar.wikipedia.org/wiki/' + encodeURIComponent(row.title.replace(/ /g, '_')),
      snippet: stripTags(row.snippet)
    })),
    count,
    query
  );
}

async function wikipediaSearch(query: string, count: number): Promise<Source[]> {
  const url =
    'https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=' +
    count +
    '&srsearch=' +
    encodeURIComponent(query);
  const raw = await getText(url, 7000);
  const data = JSON.parse(raw) as { query?: { search?: Array<{ title: string; snippet: string }> } };
  const rows = data.query?.search || [];
  return tidy(
    rows.map(row => ({
      n: 0,
      title: row.title,
      url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(row.title.replace(/ /g, '_')),
      snippet: stripTags(row.snippet)
    })),
    count,
    query
  );
}

/** Search the live web. Tries each engine in turn and returns the first set of real results. */
export async function webSearch(query: string, count = 5): Promise<{ sources: Source[]; engine: string }> {
  const trimmed = query.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!trimmed) return { sources: [], engine: 'none' };
  const arabic = ARABIC.test(trimmed);
  // Bing's HTML page mangles non-Latin queries, so Arabic goes to the RSS feeds first, which keep
  // the query's own language. Latin queries start with the normal result page.
  const engines: Array<{ name: string; run: () => Promise<Source[]> }> = arabic
    ? [
        { name: 'bing-news', run: () => bingNewsSearch(trimmed, count) },
        { name: 'ar-wikipedia', run: () => arabicWikipediaSearch(trimmed, count) },
        { name: 'bing', run: () => bingSearch(trimmed, count) },
        { name: 'duckduckgo', run: () => ddgSearch(trimmed, count) }
      ]
    : [
        { name: 'bing', run: () => bingSearch(trimmed, count) },
        { name: 'bing-news', run: () => bingNewsSearch(trimmed, count) },
        { name: 'duckduckgo', run: () => ddgSearch(trimmed, count) },
        { name: 'wikipedia', run: () => wikipediaSearch(trimmed, count) }
      ];
  for (const engine of engines) {
    try {
      const sources = await engine.run();
      if (sources.length) return { sources, engine: engine.name };
    } catch {
      // try the next engine
    }
  }
  return { sources: [], engine: 'none' };
}

/** The text a page says, trimmed to what a model can use. Used to ground the answer, not to copy it. */
export async function readPage(url: string, limit = 2500): Promise<string> {
  try {
    const html = await getText(url, 7000);
    const body = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n');
    return stripTags(body).slice(0, limit);
  } catch {
    return '';
  }
}

/** The block that goes in front of the user's message: numbered sources plus the citation rule. */
export function buildWebBlock(sources: Source[], pages: Array<{ n: number; text: string }>): string {
  if (!sources.length) {
    return '[Web search] I ran a live web search for this and got no usable results. Say plainly that you could not find sources, and do not present anything as a searched fact.\n\n';
  }
  const lines = sources.map(s => `[${s.n}] ${s.title} — ${s.url}\n${s.snippet ? '    ' + s.snippet : ''}`.trimEnd());
  const pageText = pages
    .filter(p => p.text)
    .map(p => `[${p.n}] page text: ${p.text}`)
    .join('\n\n');
  return (
    '[Web search] Live results from the web, fetched just now. This is your only source of current facts for this answer.\n' +
    lines.join('\n') +
    (pageText ? '\n\nRead from the pages:\n' + pageText : '') +
    '\n\nRules: cite with the bracket number after each claim, like [1]. Use only these sources for facts you present as current. ' +
    'If they do not answer the question, say what is missing. Never invent a source, a number or a link.\n\n'
  );
}
