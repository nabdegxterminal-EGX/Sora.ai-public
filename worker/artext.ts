// Arabic text drawn onto a generated picture.
//
// Image models garble Arabic script, so the text never goes through the model. The picture is
// generated clean, then the words are laid on top here with a real Arabic font. resvg shapes the
// text with rustybuzz (the HarfBuzz port), so letters join and the run reads right to left; the
// SVG carries direction="rtl" so the words come out in the right order.
import { Resvg, initWasm } from '@resvg/resvg-wasm';
import wasmModule from '@resvg/resvg-wasm/index_bg.wasm';

let wasmReady: Promise<void> | null = null;
let fontCache: ArrayBuffer | null = null;

export type OverlayOptions = {
  text: string;
  position?: 'bottom' | 'top' | 'center';
  size?: number; // pixels, before fitting
  color?: string; // #rrggbb
};

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function loadFont(origin: string, assets: any): Promise<ArrayBuffer> {
  if (fontCache) return fontCache;
  const res = await assets.fetch(new Request(new URL('/fonts/cairo.ttf', origin).toString()));
  if (!res.ok) throw new Error('font missing');
  fontCache = await res.arrayBuffer();
  return fontCache as ArrayBuffer;
}

/** Rough width of an Arabic run: Cairo averages about 0.52em per glyph. */
function fitSize(text: string, wanted: number, boxWidth: number): number {
  const perChar = 0.52;
  const max = Math.floor(boxWidth / Math.max(1, text.length * perChar));
  return Math.max(18, Math.min(wanted, max));
}

/**
 * Draw `opts.text` onto a PNG/JPEG already encoded in base64 and return a PNG in base64.
 * The base picture goes into the SVG as a data URI, so one render produces the finished frame.
 */
export async function drawArabicText(
  base64: string,
  mime: string,
  width: number,
  height: number,
  origin: string,
  assets: any,
  opts: OverlayOptions
): Promise<{ data: string; mimeType: string }> {
  if (!wasmReady) wasmReady = initWasm(wasmModule as any);
  await wasmReady;
  const font = await loadFont(origin, assets);

  const text = String(opts.text || '').trim();
  if (!text) throw new Error('empty text');
  const color = /^#[0-9a-fA-F]{6}$/.test(String(opts.color || '')) ? String(opts.color) : '#ffffff';
  const size = fitSize(text, Math.round(opts.size || Math.round(height / 9)), Math.round(width * 0.88));
  const pad = Math.round(height * 0.06);
  const y =
    opts.position === 'top' ? pad + size : opts.position === 'center' ? Math.round(height / 2 + size / 3) : height - pad;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <image href="data:${mime};base64,${base64}" x="0" y="0" width="${width}" height="${height}"/>
  <text x="${Math.round(width / 2)}" y="${y}" font-family="Cairo" font-size="${size}" fill="${color}"
        text-anchor="middle" direction="rtl" xml:lang="ar"
        stroke="rgba(0,0,0,0.45)" stroke-width="${Math.max(1, Math.round(size / 28))}" paint-order="stroke">${esc(text)}</text>
</svg>`;

  const png = new Resvg(svg, {
    font: { fontBuffers: [new Uint8Array(font)], loadSystemFonts: false, defaultFontFamily: 'Cairo' },
    fitTo: { mode: 'width', value: width },
  })
    .render()
    .asPng();
  let bin = '';
  const bytes = new Uint8Array(png);
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as any);
  return { data: btoa(bin), mimeType: 'image/png' };
}
