// Coding Agent: he describes what he wants, the agent writes the files, and he gets them with their
// paths so he can copy one or save the set. It writes code; it does not run it, and it says so.
import type { D1Db } from './db.ts';
import { queryGroqChat } from '../src/server/groqClient.ts';
import type { GroqChatMessage } from '../src/server/groqClient.ts';

export const MAX_FILES = 12;
export const MAX_FILE_CHARS = 40_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export interface CodeFile {
  path: string;
  content: string;
}

/**
 * The files inside a model reply. It is asked for one fenced block per file with the path on the
 * first line; this also accepts a bare ```lang block with no path, and a JSON array, because models
 * drift. Pure, so the shapes can be tested without a model.
 */
export function parseFiles(reply: string): CodeFile[] {
  const text = String(reply || '');
  const files: CodeFile[] = [];

  // 1. a JSON array of {path, content} when the model chose that shape
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.files) ? parsed.files : [];
      for (const item of list) {
        const path = String(item?.path || item?.name || '').trim();
        const content = String(item?.content || item?.code || '');
        if (path && content) files.push({ path: safePath(path), content: content.slice(0, MAX_FILE_CHARS) });
      }
      if (files.length) return files.slice(0, MAX_FILES);
    } catch {
      /* not JSON: fall through to fenced blocks */
    }
  }

  // 2. fenced blocks, path on the first line
  const fence = /```[a-zA-Z0-9+#._-]*\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  let n = 0;
  while ((match = fence.exec(text)) !== null) {
    const body = match[1];
    const firstLine = body.split('\n')[0].trim();
    const looksLikePath = /^[\w./@-]+\.\w{1,10}$/.test(firstLine) || /^[\w./@-]+\/[\w./@-]+$/.test(firstLine);
    if (looksLikePath) {
      const content = body.slice(body.indexOf('\n') + 1);
      files.push({ path: safePath(firstLine), content: content.slice(0, MAX_FILE_CHARS) });
    } else {
      n++;
      files.push({ path: 'file-' + n + guessExt(firstLine), content: body.slice(0, MAX_FILE_CHARS) });
    }
    if (files.length >= MAX_FILES) break;
  }
  return files;
}

function guessExt(firstLine: string): string {
  if (/^(html|<!doctype)/i.test(firstLine)) return '.html';
  if (/^(def |import |from |class )/.test(firstLine)) return '.py';
  if (/^(function |const |let |import |export )/.test(firstLine)) return '.js';
  return '.txt';
}

/** A path that cannot climb out of the folder it is shown in. */
export function safePath(path: string): string {
  return String(path || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
    .join('/')
    .slice(0, 120) || 'file.txt';
}

export function buildCodeMessages(request: string, language: string): GroqChatMessage[] {
  return [
    {
      role: 'system',
      content:
        'You are a coding agent. He describes what he wants; you write the whole thing, ready to run. ' +
        'Answer with one fenced block per file, and put the file path alone on the first line inside the block, like src/app.js. ' +
        'Write every file in full: no placeholders, no "add your code here", no TODOs. ' +
        'Keep the set small and complete, then after the blocks add a short "How to run it" section of at most four lines. ' +
        'Never claim you ran it or that it works: you wrote it, he runs it. ' +
        (language ? 'Write the code comments and the explanation in ' + language + '.' : ''),
    },
    { role: 'user', content: request },
  ];
}

export function howToRun(reply: string): string {
  const at = String(reply || '').search(/how to run it/i);
  if (at < 0) return '';
  return String(reply).slice(at).replace(/^how to run it[:\s]*/i, '').trim().slice(0, 600);
}

async function runBuild(req: Request, env: { DB: D1Db; GROQ_API_KEY?: string }): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { request?: string; language?: string } | null;
  const request = String(body?.request || '').trim().slice(0, 2000);
  if (request.length < 6) return json({ error: 'Describe what you want built.' }, 400);
  const apiKey = (env.GROQ_API_KEY || '').trim();
  if (!apiKey) {
    return json({ ok: true, files: [], note: 'The writing model is not set up, so nothing was written.' });
  }
  try {
    const result = await queryGroqChat(buildCodeMessages(request, String(body?.language || '')), apiKey, 90000, undefined, 3000);
    const files = parseFiles(result.reply);
    return json({
      ok: true,
      files,
      howToRun: howToRun(result.reply),
      model: result.model,
      note: files.length ? '' : 'The model answered but no files could be read out of it. Nothing was saved.',
    });
  } catch (err) {
    return json({ ok: true, files: [], note: 'The writing model failed (' + (err instanceof Error ? err.message : 'unknown error') + '). Nothing was written.' });
  }
}

export async function handleCodingApi(
  req: Request,
  env: { DB: D1Db; GROQ_API_KEY?: string },
  session: { uid: string },
  url: URL,
): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/code')) return null;
  if (url.pathname === '/api/code/build' && req.method === 'POST') return await runBuild(req, env);
  return json({ error: 'Not found' }, 404);
}
