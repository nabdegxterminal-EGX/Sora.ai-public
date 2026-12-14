// Design Studio: a brief in, a palette, a type pairing and a small rendered preview out.
// The colours are checked for contrast here rather than trusted: a palette that reads badly on
// screen is not a design, whatever the model says about it.
import type { D1Db } from './db.ts';
import { queryGroqChat } from '../src/server/groqClient.ts';
import type { GroqChatMessage } from '../src/server/groqClient.ts';

export const MAX_PREVIEW_CHARS = 20_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export interface Swatch {
  name: string;
  hex: string;
}

/** #abc and #aabbcc to #aabbcc, or null when it is not a colour. */
export function normaliseHex(value: string): string | null {
  const raw = String(value || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) return '#' + raw.split('').map((c) => c + c).join('').toLowerCase();
  if (/^[0-9a-f]{6}$/i.test(raw)) return '#' + raw.toLowerCase();
  return null;
}

/** Relative luminance, the WCAG way. */
export function luminance(hex: string): number {
  const clean = normaliseHex(hex);
  if (!clean) return 0;
  const parts = [1, 3, 5].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
  const [r, g, b] = parts.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio between two colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const light = Math.max(la, lb);
  const dark = Math.min(la, lb);
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

/** AA for normal text is 4.5; large text and UI edges are allowed 3. */
export function readable(foreground: string, background: string): boolean {
  return contrastRatio(foreground, background) >= 4.5;
}

/** The colours inside a model reply, checked and repaired: anything unreadable is flagged. */
export function parsePalette(reply: string): { swatches: Swatch[]; warnings: string[] } {
  const swatches: Swatch[] = [];
  const warnings: string[] = [];
  const text = String(reply || '');
  const at = text.indexOf('{');
  if (at >= 0) {
    try {
      const parsed = JSON.parse(text.slice(at, text.lastIndexOf('}') + 1));
      const list = Array.isArray(parsed?.palette) ? parsed.palette : [];
      for (const item of list) {
        const hex = normaliseHex(String(item?.hex || ''));
        if (!hex) continue;
        swatches.push({ name: String(item?.name || 'colour').slice(0, 24), hex });
      }
    } catch {
      /* fall through to a scan */
    }
  }
  if (!swatches.length) {
    const found = text.match(/#[0-9a-f]{3,6}\b/gi) || [];
    const seen = new Set<string>();
    for (const hex of found) {
      const clean = normaliseHex(hex);
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      swatches.push({ name: 'colour ' + (swatches.length + 1), hex: clean });
      if (swatches.length >= 8) break;
    }
  }
  // The first swatch is treated as the surface: text on it has to be readable.
  if (swatches.length >= 2) {
    const surface = swatches[0].hex;
    for (const s of swatches.slice(1)) {
      if (!readable(s.hex, surface) && !readable(surface, s.hex)) {
        warnings.push(`${s.name} on ${swatches[0].name} is ${contrastRatio(s.hex, surface)}:1, below the 4.5 a normal text needs.`);
      }
    }
  }
  return { swatches, warnings };
}

export function buildDesignMessages(brief: string, language: string): GroqChatMessage[] {
  return [
    {
      role: 'system',
      content:
        'You are a design studio. From the brief, answer with one JSON object and nothing else: ' +
        '{"palette":[{"name":"...","hex":"#rrggbb"}],"type":{"heading":"font family and weight","body":"font family"},"html":"a complete small HTML document with inline CSS that shows the design","notes":"two lines at most"}. ' +
        'The palette must have 3 to 6 colours and the first one is the background. Text on the background must reach a 4.5:1 contrast. ' +
        'The html must be self-contained, no external fonts, no scripts, and must fit a phone screen. Keep it under 120 lines. ' +
        (language ? 'Write the notes and any words in the design in ' + language + '. ' : '') +
        'Never claim it was published or approved.',
    },
    { role: 'user', content: brief },
  ];
}

/** The HTML the preview renders, cut down and stripped of anything that could run. */
export function previewHtml(reply: string): string {
  const text = String(reply || '');
  let html = '';
  const at = text.indexOf('{');
  if (at >= 0) {
    try {
      const parsed = JSON.parse(text.slice(at, text.lastIndexOf('}') + 1));
      html = String(parsed?.html || '');
    } catch {
      html = '';
    }
  }
  if (!html) {
    const fence = /```html\n([\s\S]*?)```/i.exec(text);
    html = fence ? fence[1] : '';
  }
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
    .slice(0, MAX_PREVIEW_CHARS)
    .trim();
}

export function designNotes(reply: string): { type: { heading: string; body: string }; notes: string } {
  const text = String(reply || '');
  const at = text.indexOf('{');
  if (at >= 0) {
    try {
      const parsed = JSON.parse(text.slice(at, text.lastIndexOf('}') + 1));
      return {
        type: { heading: String(parsed?.type?.heading || ''), body: String(parsed?.type?.body || '') },
        notes: String(parsed?.notes || ''),
      };
    } catch {
      /* nothing to read */
    }
  }
  return { type: { heading: '', body: '' }, notes: '' };
}

async function runDesign(req: Request, env: { DB: D1Db; GROQ_API_KEY?: string }): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { brief?: string; language?: string } | null;
  const brief = String(body?.brief || '').trim().slice(0, 1200);
  if (brief.length < 6) return json({ error: 'Describe what you want designed.' }, 400);
  const apiKey = (env.GROQ_API_KEY || '').trim();
  if (!apiKey) return json({ ok: true, palette: [], warnings: [], html: '', note: 'The design model is not set up, so nothing was drawn.' });
  try {
    const result = await queryGroqChat(buildDesignMessages(brief, String(body?.language || '')), apiKey, 60000, undefined, 2200);
    const { swatches, warnings } = parsePalette(result.reply);
    const html = previewHtml(result.reply);
    const { type, notes } = designNotes(result.reply);
    return json({
      ok: true,
      palette: swatches,
      warnings,
      html,
      type,
      notes,
      model: result.model,
      note: html ? '' : 'The model answered but no preview could be read out of it.',
    });
  } catch (err) {
    return json({ ok: true, palette: [], warnings: [], html: '', note: 'The design model failed (' + (err instanceof Error ? err.message : 'unknown error') + ').' });
  }
}

export async function handleDesignApi(
  req: Request,
  env: { DB: D1Db; GROQ_API_KEY?: string },
  session: { uid: string },
  url: URL,
): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/design')) return null;
  if (url.pathname === '/api/design/make' && req.method === 'POST') return await runDesign(req, env);
  return json({ error: 'Not found' }, 404);
}
