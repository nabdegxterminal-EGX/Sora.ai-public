// PDF Intelligence: read a PDF, ask it questions, get a summary.
//
// The file itself never leaves the phone or the browser. The page text is pulled out on the
// device with pdf.js (or Tesseract.js when the PDF is a scan), and only that text is sent here.
// Every piece of text keeps the page it came from, so answers and summaries can cite pages.
import type { D1Db } from './db.ts';
import { queryGroqChat } from '../src/server/groqClient.ts';
import type { GroqChatMessage } from '../src/server/groqClient.ts';

export interface PdfEnv {
  DB: D1Db;
  AI?: { run: (model: string, input: Record<string, unknown>) => Promise<any> };
  GROQ_API_KEY?: string;
}

export const PDF_MAX_BYTES = 10 * 1024 * 1024; // 10 MB, stated in the UI before a file is picked
export const PDF_MAX_PAGES = 400;
export const PDF_MAX_CHARS = 140_000;
export const PDF_CHUNK_CHARS = 900;
export const PDF_TOP_CHUNKS = 6;
export const PDF_SCANNED_CHARS_PER_PAGE = 40;

const EMBED_MODEL = '@cf/baai/bge-small-en-v1.5';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export interface PdfPage {
  page: number;
  text: string;
}

export interface PdfChunk {
  page: number;
  idx: number;
  text: string;
}

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

function randomId(len = 12): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

// A page whose text is almost empty is a picture of a page, not text: that is what OCR is for.
export function looksScanned(pages: PdfPage[]): boolean {
  const real = pages.filter((p) => p && typeof p.text === 'string');
  if (real.length === 0) return true;
  const chars = real.reduce((sum, p) => sum + p.text.replace(/\s+/g, '').length, 0);
  return chars / real.length < PDF_SCANNED_CHARS_PER_PAGE;
}

// Split each page on its own, so a chunk never mixes two pages and every chunk knows its page.
export function pageChunks(pages: PdfPage[], chunkChars = PDF_CHUNK_CHARS): PdfChunk[] {
  const out: PdfChunk[] = [];
  let idx = 0;
  for (const page of pages) {
    if (!page || typeof page.text !== 'string') continue;
    const pageNo = Number.isFinite(page.page) && page.page > 0 ? Math.floor(page.page) : out.length + 1;
    // Some Arabic PDFs store letters in their presentation shapes. NFKC puts them back to the
    // ordinary letters, so a word he types finds the page it is on.
    const clean = page.text
      .normalize('NFKC')
      .replace(/\r/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!clean) continue;
    if (clean.length <= chunkChars) {
      out.push({ page: pageNo, idx: idx++, text: clean });
      continue;
    }
    const paras = clean.split(/\n{2,}/);
    let buffer = '';
    for (const para of paras) {
      if (para.length > chunkChars) {
        if (buffer) {
          out.push({ page: pageNo, idx: idx++, text: buffer });
          buffer = '';
        }
        for (let i = 0; i < para.length; i += chunkChars) {
          out.push({ page: pageNo, idx: idx++, text: para.slice(i, i + chunkChars) });
        }
        continue;
      }
      if ((buffer + '\n\n' + para).length > chunkChars) {
        if (buffer) out.push({ page: pageNo, idx: idx++, text: buffer });
        buffer = para;
      } else {
        buffer = buffer ? buffer + '\n\n' + para : para;
      }
    }
    if (buffer) out.push({ page: pageNo, idx: idx++, text: buffer });
  }
  return out;
}

// The pages an answer leaned on, in order, for the "page 3, page 7" line under it.
export function pageCitations(top: Array<{ page: number }>): number[] {
  const seen = new Set<number>();
  for (const c of top) if (Number.isFinite(c.page) && c.page > 0) seen.add(Math.floor(c.page));
  return [...seen].sort((a, b) => a - b);
}

// The model sometimes writes the English marker inside an Arabic answer. The page is right, the
// word is wrong, so the word is put into the answer's own language here.
export function looksArabic(text: string): boolean {
  const arabic = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const letters = (text.match(/[A-Za-z\u0600-\u06FF]/g) || []).length;
  return letters > 0 && arabic / letters >= 0.2;
}

export function localizePageMarkers(text: string, arabic: boolean): string {
  if (!arabic || !text) return text;
  return text
    .replace(/\(\s*page\s*(\d+)\s*[,،]\s*page\s*(\d+)\s*\)/gi, '(صفحة $1، $2)')
    .replace(/\(\s*pages?\s*(\d+(?:\s*[,،]\s*\d+)*)\s*\)/gi, '(صفحة $1)');
}

function contextBlock(top: PdfChunk[]): string {
  return top.map((c) => `[page ${c.page}]\n${c.text}`).join('\n\n').slice(0, 9000);
}

export function buildAskMessages(docName: string, top: PdfChunk[], question: string): GroqChatMessage[] {
  return [
    {
      role: 'system',
      content:
        'You answer questions using only the numbered excerpts from the user document. Each excerpt starts with the page it came from, like [page 4]. ' +
        'Always name the page an answer comes from, in the language of the question: write (صفحة 4) in Arabic or (page 4) in English. ' +
        'Every sentence that states something from the document ends with its page, like (page 4), so the page sits beside the claim. ' +
        'In an Arabic answer the marker is written (صفحة 4) with the Arabic word, never the English word page. ' +
        'Quote short phrases from the excerpts when useful. If the answer is not in the excerpts, say plainly that the document does not cover it. ' +
        'Never invent facts, names or numbers. Answer in the same language as the question, and keep it tight.',
    },
    { role: 'user', content: `Document: ${docName}\n\n${contextBlock(top)}\n\nQuestion: ${question}` },
  ];
}

export function buildSummaryMessages(docName: string, top: PdfChunk[], arabic: boolean): GroqChatMessage[] {
  const shape = arabic
    ? 'اكتب الملخص بالعربية: فقرة قصيرة عن الموضوع، ثم نقاط أساسية، وكل نقطة تنتهي برقم الصفحة التي جاءت منها مثل (صفحة 5).'
    : 'Write the summary in English: a short paragraph on what the document is, then the key points, each ending with the page it came from like (page 5).';
  return [
    {
      role: 'system',
      content:
        'You summarise a document from the excerpts given. Every excerpt starts with its page, like [page 4]. ' +
        'Use only what the excerpts say and never invent facts, names, numbers or dates. ' +
        'Name the page for every point. ' + shape,
    },
    { role: 'user', content: `Document: ${docName}\n\n${contextBlock(top)}` },
  ];
}

async function embed(env: PdfEnv, texts: string[]): Promise<number[][] | null> {
  if (!env.AI || texts.length === 0) return null;
  try {
    const out = await env.AI.run(EMBED_MODEL, { text: texts });
    const data = (out as any)?.data;
    if (Array.isArray(data) && Array.isArray(data[0])) return data as number[][];
    return null;
  } catch {
    return null;
  }
}

function keywordScore(question: string, body: string): number {
  const words = question
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06FF]+/)
    .filter((w) => w.length > 2)
    .slice(0, 24);
  if (words.length === 0) return 0;
  const lower = body.toLowerCase();
  let hits = 0;
  for (const w of words) if (lower.includes(w)) hits++;
  return hits / words.length;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

let schemaReady: Promise<void> | null = null;
function ensurePdfSchema(db: D1Db): Promise<void> {
  if (!schemaReady) {
    schemaReady = db
      .batch([
        db.prepare(
          `CREATE TABLE IF NOT EXISTS pdf_docs (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             name TEXT NOT NULL,
             pages INTEGER NOT NULL,
             chars INTEGER NOT NULL,
             chunks INTEGER NOT NULL,
             created_at INTEGER NOT NULL
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_pdf_docs_user ON pdf_docs(user_id, created_at DESC)`),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS pdf_chunks (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             doc_id TEXT NOT NULL,
             user_id TEXT NOT NULL,
             idx INTEGER NOT NULL,
             page INTEGER NOT NULL,
             body TEXT NOT NULL,
             vec TEXT NOT NULL
           )`,
        ),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_pdf_chunks_doc ON pdf_chunks(doc_id)`),
      ])
      .then(() => undefined);
  }
  return schemaReady;
}

// ---------- handlers ----------

async function ingestPdf(req: Request, env: PdfEnv, uid: string): Promise<Response> {
  await ensurePdfSchema(env.DB);
  const body = (await req.json().catch(() => null)) as { name?: string; pages?: PdfPage[]; ocr?: boolean } | null;
  const name = String(body?.name || 'Document').slice(0, 120);
  const pages = Array.isArray(body?.pages) ? body!.pages.slice(0, PDF_MAX_PAGES) : [];
  const usable = pages.filter((p) => p && typeof p.text === 'string' && p.text.trim().length > 0);
  if (usable.length === 0) {
    return json({ error: 'That file has no readable text on any page. If it is a scan, run it through OCR first.' }, 400);
  }

  let budget = PDF_MAX_CHARS;
  const clipped: PdfPage[] = [];
  for (const page of usable) {
    if (budget <= 0) break;
    const text = page.text.slice(0, budget);
    budget -= text.length;
    clipped.push({ page: Number(page.page) || clipped.length + 1, text });
  }

  const chunks = pageChunks(clipped);
  if (chunks.length === 0) return json({ error: 'Could not split that document into readable pieces.' }, 400);

  const chars = clipped.reduce((sum, p) => sum + p.text.length, 0);
  const docId = randomId();
  const vecs: Array<number[] | null> = [];
  for (let i = 0; i < chunks.length; i += 24) {
    const batch = chunks.slice(i, i + 24).map((c) => c.text);
    const got = await embed(env, batch);
    for (let j = 0; j < batch.length; j++) vecs.push(got?.[j] || null);
  }

  await env.DB.prepare(
    'INSERT INTO pdf_docs (id, user_id, name, pages, chars, chunks, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)',
  )
    .bind(docId, uid, name, usable.length, chars, chunks.length, nowSec())
    .run();

  const statements = chunks.map((c, idx) =>
    env.DB.prepare('INSERT INTO pdf_chunks (doc_id, user_id, idx, page, body, vec) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(
      docId,
      uid,
      idx,
      c.page,
      c.text,
      JSON.stringify(vecs[idx] || []),
    ),
  );
  for (let i = 0; i < statements.length; i += 40) await env.DB.batch(statements.slice(i, i + 40));

  return json({
    ok: true,
    doc: { id: docId, name, pages: usable.length, chars, chunks: chunks.length, createdAt: nowSec() },
    ocr: Boolean(body?.ocr),
  });
}

async function loadDoc(env: PdfEnv, uid: string, docId: string) {
  const doc = await env.DB.prepare('SELECT id, name, pages, chunks FROM pdf_docs WHERE id = ?1 AND user_id = ?2')
    .bind(docId, uid)
    .first<{ id: string; name: string; pages: number; chunks: number }>();
  if (!doc) return null;
  const rows = await env.DB.prepare('SELECT idx, page, body, vec FROM pdf_chunks WHERE doc_id = ?1 AND user_id = ?2 ORDER BY idx ASC LIMIT 500')
    .bind(docId, uid)
    .all<{ idx: number; page: number; body: string; vec: string }>();
  return { doc, chunks: rows.results || [] };
}

async function askPdf(req: Request, env: PdfEnv, uid: string): Promise<Response> {
  await ensurePdfSchema(env.DB);
  const body = (await req.json().catch(() => null)) as { docId?: string; question?: string } | null;
  const docId = String(body?.docId || '');
  const question = String(body?.question || '').trim().slice(0, 600);
  if (!docId || question.length < 2) return json({ error: 'Pick a document and type a question.' }, 400);

  const loaded = await loadDoc(env, uid, docId);
  if (!loaded) return json({ error: 'That document is not in your library.' }, 404);
  if (loaded.chunks.length === 0) return json({ error: 'That document has no stored text.' }, 404);

  const qvec = (await embed(env, [question]))?.[0] || null;
  const scored = loaded.chunks.map((row) => {
    let vec: number[] = [];
    try {
      vec = JSON.parse(row.vec);
    } catch {
      vec = [];
    }
    const semantic = qvec && vec.length ? cosine(qvec, vec) : 0;
    const keyword = keywordScore(question, row.body);
    return { page: row.page, idx: row.idx, text: row.body, score: semantic * 0.75 + keyword * 0.25 };
  });
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, PDF_TOP_CHUNKS);
  const pages = pageCitations(top);
  const excerpts = top.map((c) => ({ page: c.page, idx: c.idx, text: c.text.slice(0, 600), score: Math.round(c.score * 1000) / 1000 }));

  const apiKey = (env.GROQ_API_KEY || '').trim();
  if (!apiKey) {
    return json({ ok: true, answer: '', pages, excerpts, note: 'The answer model is not set up, so these are the closest passages, with their pages.' });
  }

  try {
    const result = await queryGroqChat(buildAskMessages(loaded.doc.name, top, question), apiKey, 22000);
    const answer = localizePageMarkers(result.reply, looksArabic(result.reply));
    return json({ ok: true, answer, model: result.model, pages, excerpts });
  } catch (err) {
    return json({
      ok: true,
      answer: '',
      pages,
      excerpts,
      note: 'The answer model failed (' + (err instanceof Error ? err.message : 'unknown error') + '), so these are the closest passages.',
    });
  }
}

async function summarizePdf(req: Request, env: PdfEnv, uid: string): Promise<Response> {
  await ensurePdfSchema(env.DB);
  const body = (await req.json().catch(() => null)) as { docId?: string; lang?: string } | null;
  const docId = String(body?.docId || '');
  if (!docId) return json({ error: 'Pick a document first.' }, 400);

  const loaded = await loadDoc(env, uid, docId);
  if (!loaded) return json({ error: 'That document is not in your library.' }, 404);
  if (loaded.chunks.length === 0) return json({ error: 'That document has no stored text.' }, 404);

  // A summary has to see the whole document, not the closest chunks to a question, so take
  // evenly spaced pieces from start to end and let the model stitch them together.
  const all = loaded.chunks;
  const want = Math.min(12, all.length);
  const step = all.length / want;
  const picked: PdfChunk[] = [];
  for (let i = 0; i < want; i++) {
    const row = all[Math.min(all.length - 1, Math.floor(i * step))];
    picked.push({ page: row.page, idx: row.idx, text: row.body });
  }
  const pages = pageCitations(picked);

  const apiKey = (env.GROQ_API_KEY || '').trim();
  if (!apiKey) {
    return json({ ok: true, summary: '', pages, note: 'The summary model is not set up, so here is the document in its own words, page by page.' });
  }
  const arabic = String(body?.lang || '').toLowerCase().startsWith('ar');
  try {
    const result = await queryGroqChat(buildSummaryMessages(loaded.doc.name, picked, arabic), apiKey, 22000);
    const summary = localizePageMarkers(result.reply, arabic || looksArabic(result.reply));
    return json({ ok: true, summary, model: result.model, pages, name: loaded.doc.name });
  } catch (err) {
    return json({ ok: true, summary: '', pages, note: 'The summary model failed (' + (err instanceof Error ? err.message : 'unknown error') + ').' });
  }
}

async function listPdfs(env: PdfEnv, uid: string): Promise<Response> {
  await ensurePdfSchema(env.DB);
  const rows = await env.DB.prepare('SELECT id, name, pages, chars, chunks, created_at FROM pdf_docs WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 50')
    .bind(uid)
    .all();
  return json({ docs: rows.results || [] });
}

async function deletePdf(req: Request, env: PdfEnv, uid: string): Promise<Response> {
  await ensurePdfSchema(env.DB);
  const body = (await req.json().catch(() => null)) as { docId?: string } | null;
  const docId = String(body?.docId || '');
  if (!docId) return json({ error: 'Which document?' }, 400);
  await env.DB.prepare('DELETE FROM pdf_chunks WHERE doc_id = ?1 AND user_id = ?2').bind(docId, uid).run();
  await env.DB.prepare('DELETE FROM pdf_docs WHERE id = ?1 AND user_id = ?2').bind(docId, uid).run();
  return json({ ok: true });
}

export async function handlePdfApi(
  req: Request,
  env: PdfEnv,
  session: { uid: string },
  url: URL,
): Promise<Response | null> {
  const pathname = url.pathname;
  if (!pathname.startsWith('/api/pdf/')) return null;
  const uid = session.uid;
  if (pathname === '/api/pdf/ingest' && req.method === 'POST') return await ingestPdf(req, env, uid);
  if (pathname === '/api/pdf/ask' && req.method === 'POST') return await askPdf(req, env, uid);
  if (pathname === '/api/pdf/summary' && req.method === 'POST') return await summarizePdf(req, env, uid);
  if (pathname === '/api/pdf/docs' && req.method === 'GET') return await listPdfs(env, uid);
  if (pathname === '/api/pdf/docs/delete' && req.method === 'POST') return await deletePdf(req, env, uid);
  return json({ error: 'Not found' }, 404);
}
