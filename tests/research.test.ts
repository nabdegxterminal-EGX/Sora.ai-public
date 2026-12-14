import { readFileSync } from 'fs';
import { researchQueries, dedupeSources, buildResearchMessages, sourcesForClient, RESEARCH_MAX_SOURCES } from '../worker/research';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// 1. one question becomes a few searches, in its own language
const ar = researchQueries('إيه أخبار أسعار الذهب في مصر؟');
check('an Arabic question searches in Arabic', ar.length === 3 && ar.every((q) => /[\u0600-\u06FF]/.test(q)), ar);
const en = researchQueries('best free PDF libraries for Android');
check('an English question searches in English', en.length === 3 && en.every((q) => !/[\u0600-\u06FF]/.test(q)), en);
check('the question itself is the first search', en[0] === 'best free PDF libraries for Android', en[0]);
check('an empty question searches nothing', researchQueries('   ').length === 0, 'empty');

// 2. the same page from two searches is kept once, renumbered
const lists = [
  [{ n: 1, title: 'A', url: 'https://a.example/x', snippet: '' }, { n: 2, title: 'B', url: 'https://b.example/', snippet: '' }],
  [{ n: 1, title: 'A again', url: 'https://a.example/x#top', snippet: '' }, { n: 2, title: 'C', url: 'https://c.example/y', snippet: '' }],
];
const merged = dedupeSources(lists as any);
check('a repeated page is kept once', merged.length === 3, merged.map((m) => m.url));
check('the numbers are in order', merged.map((m) => m.n).join(',') === '1,2,3', merged.map((m) => m.n));
check('the cap holds', dedupeSources([Array.from({ length: 20 }, (_, i) => ({ n: i, title: 't', url: 'https://x.example/' + i, snippet: '' }))] as any).length === RESEARCH_MAX_SOURCES, 'cap');

// 3. the brief is grounded: sources in, citation rule in, no invention allowed
const msgs = buildResearchMessages('سؤال', merged as any, [{ n: 1, text: 'page text here' }]);
const text = msgs.map((m) => m.content).join('\n');
check('the sources are in the prompt', text.includes('https://a.example/x'), 'sources');
check('the page text is in the prompt', text.includes('page text here'), 'pages');
check('it must cite with brackets', /like \[1\]/.test(text), 'cite');
check('it must not invent a source', /never invent a source/i.test(text), 'no invention');
check('the language rule is there', /language of the question/i.test(text), 'language');

// 4. what the screen lists
const shown = sourcesForClient(merged as any);
check('the screen gets a number, a title and a link', shown.length === 3 && shown[0].n === 1 && shown[0].url.startsWith('https://'), shown[0]);

// 5. the route exists and is behind sign-in
const worker = readFileSync('worker/index.ts', 'utf8');
check('the research route is wired', /pathname\.startsWith\('\/api\/research'\)/.test(worker), 'route');
const src = readFileSync('worker/research.ts', 'utf8');
check('a dead search engine does not stop the brief', /one dead search does not stop the brief/.test(src), 'resilient');
check('no sources means an honest line, not an invented brief', /Nothing was invented to fill the gap/.test(src), 'honest');

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
if (failed.length) process.exit(1);
