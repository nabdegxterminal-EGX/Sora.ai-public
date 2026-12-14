// Deep Research: more than one search, the pages actually read, and a short brief with numbered
// sources. Everything here runs on the free route: the site's own search, plain page fetches, and
// one model call to write the brief.
import type { D1Db } from './db.ts';
import { webSearch, readPage, buildWebBlock, type Source } from './search.ts';
import { queryGroqChat } from '../src/server/groqClient.ts';
import type { GroqChatMessage } from '../src/server/groqClient.ts';

export const RESEARCH_MAX_SOURCES = 8;
export const RESEARCH_PAGES = 4;
export const RESEARCH_PAGE_CHARS = 2200;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

/**
 * The searches to run for a question. One is the question itself; the others narrow it, so the
 * brief is not built on a single result page. Pure, so it can be checked without the network.
 */
export function researchQueries(question: string): string[] {
  const q = String(question || '').replace(/\s+/g, ' ').trim().slice(0, 220);
  if (!q) return [];
  const queries = [q];
  const arabic = /[\u0600-\u06FF]/.test(q);
  if (arabic) {
    queries.push(q + ' آخر الأخبار');
    queries.push(q + ' تحليل');
  } else {
    queries.push(q + ' latest');
    queries.push(q + ' analysis');
  }
  return queries.slice(0, 3);
}

/** The same page can come back from two searches: keep the first, renumber in order. */
export function dedupeSources(lists: Source[][], limit = RESEARCH_MAX_SOURCES): Source[] {
  const seen = new Set<string>();
  const out: Source[] = [];
  for (const list of lists) {
    for (const s of list) {
      const key = String(s.url || '').split('#')[0].replace(/\/$/, '');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({ ...s, n: out.length + 1 });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export function buildResearchMessages(question: string, sources: Source[], pages: Array<{ n: number; text: string }>): GroqChatMessage[] {
  return [
    {
      role: 'system',
      content:
        'You are writing a short research brief from live web sources. Structure: one sentence saying what the answer is, ' +
        'then 3 to 6 short points, then a line naming what is still unclear or contested. Cite with the bracket number after each claim, like [1]. ' +
        'Use only these sources for facts presented as current. Never invent a source, a number, a date or a link. ' +
        'Write in the language of the question. No preamble, no restating the question.',
    },
    { role: 'user', content: buildWebBlock(sources, pages) + 'Question: ' + question },
  ];
}

/** What the screen shows under the brief: title, link and the number the brief cites. */
export function sourcesForClient(sources: Source[]): Array<{ n: number; title: string; url: string }> {
  return sources.map((s) => ({ n: s.n, title: s.title, url: s.url }));
}

async function runResearch(req: Request, env: { DB: D1Db; GROQ_API_KEY?: string }, uid: string): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { question?: string } | null;
  const question = String(body?.question || '').trim().slice(0, 400);
  if (question.length < 4) return json({ error: 'Ask a question worth researching.' }, 400);

  const searches = researchQueries(question);
  const lists: Source[][] = [];
  const engines: string[] = [];
  for (const q of searches) {
    try {
      const found = await webSearch(q, 5);
      if (found.sources.length) lists.push(found.sources);
      if (found.engine !== 'none') engines.push(found.engine);
    } catch {
      /* one dead search does not stop the brief */
    }
  }
  const sources = dedupeSources(lists);
  if (!sources.length) {
    return json({
      ok: true,
      brief: '',
      sources: [],
      engines,
      note: 'The search engines did not answer just now, so there is nothing to write a brief from. Nothing was invented to fill the gap.',
    });
  }

  const pages: Array<{ n: number; text: string }> = [];
  for (const source of sources.slice(0, RESEARCH_PAGES)) {
    const text = await readPage(source.url, RESEARCH_PAGE_CHARS);
    if (text) pages.push({ n: source.n, text });
  }

  const apiKey = (env.GROQ_API_KEY || '').trim();
  if (!apiKey) {
    return json({ ok: true, brief: '', sources: sourcesForClient(sources), engines, note: 'The writing model is not set up, so these are the sources themselves.' });
  }
  try {
    const result = await queryGroqChat(buildResearchMessages(question, sources, pages), apiKey, 45000, undefined, 1400);
    return json({ ok: true, brief: result.reply, sources: sourcesForClient(sources), engines, pagesRead: pages.length, model: result.model });
  } catch (err) {
    return json({
      ok: true,
      brief: '',
      sources: sourcesForClient(sources),
      engines,
      note: 'The writing model failed (' + (err instanceof Error ? err.message : 'unknown error') + '), so these are the sources themselves.',
    });
  }
}

export async function handleResearchApi(
  req: Request,
  env: { DB: D1Db; GROQ_API_KEY?: string },
  session: { uid: string },
  url: URL,
): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/research')) return null;
  if (url.pathname === '/api/research' && req.method === 'POST') return await runResearch(req, env, session.uid);
  return json({ error: 'Not found' }, 404);
}
