// The deck as a PDF, written by hand: one landscape 16:9 page per slide. This module is pure and has
// no imports, so the worker and the browser build the same file from the same code.
export interface PdfDeckSlide { title: string; bullets: string[]; notes?: string; }
export interface PdfDeck { title: string; subtitle: string; slides: PdfDeckSlide[]; }

// One landscape page per slide, 960x540 (16:9), written by hand so the deck does not depend on a
// library, a font file or a network call. Helvetica is a base PDF font: Latin text only, which is why
// hasArabic() blocks the export instead of printing boxes.

const PAGE_W = 960;
const PAGE_H = 540;

const escapePdfText = (s: string) =>
  String(s || '')
    .replace(/[\\()]/g, (c) => '\\' + c)
    // Anything outside printable Latin-1 cannot be drawn in Helvetica: drop it rather than corrupt.
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Rough Helvetica width: enough to keep a line inside the page. */
const textWidth = (s: string, size: number) => s.length * size * 0.5;

export function wrapLine(text: string, size: number, maxWidth: number): string[] {
  const words = escapePdfText(text).split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? line + ' ' + word : word;
    if (textWidth(next, size) > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** The deck as PDF bytes: a title slide, then one page per slide with its bullets. */
export function deckToPdf(deck: PdfDeck): Uint8Array {
  const pages: string[] = [];
  const pushPage = (ops: string[]) => pages.push(ops.join('\n'));

  // Title page
  const titleOps: string[] = ['0.06 0.06 0.08 rg', `0 0 ${PAGE_W} ${PAGE_H} re f`, '1 1 1 rg'];
  let y = 340;
  for (const line of wrapLine(deck.title, 44, PAGE_W - 160)) {
    titleOps.push(`BT /F1 44 Tf 80 ${y} Td (${line}) Tj ET`);
    y -= 56;
  }
  if (deck.subtitle) {
    titleOps.push('0.75 0.78 0.85 rg');
    for (const line of wrapLine(deck.subtitle, 20, PAGE_W - 160)) {
      titleOps.push(`BT /F1 20 Tf 80 ${y - 10} Td (${line}) Tj ET`);
      y -= 26;
    }
  }
  pushPage(titleOps);

  deck.slides.forEach((slide, index) => {
    const ops: string[] = ['1 1 1 rg', `0 0 ${PAGE_W} ${PAGE_H} re f`, '0.06 0.06 0.08 rg'];
    let cy = PAGE_H - 110;
    if (slide.title) {
      for (const line of wrapLine(slide.title, 32, PAGE_W - 160)) {
        ops.push(`BT /F1 32 Tf 80 ${cy} Td (${line}) Tj ET`);
        cy -= 42;
      }
    }
    cy -= 16;
    ops.push('0.15 0.15 0.18 rg');
    for (const bullet of slide.bullets) {
      const lines = wrapLine(bullet, 20, PAGE_W - 200);
      ops.push('0.35 0.35 0.4 rg', `80 ${cy + 6} m 88 ${cy + 6} l S`, '0.15 0.15 0.18 rg');
      for (const line of lines) {
        ops.push(`BT /F1 20 Tf 108 ${cy} Td (${line}) Tj ET`);
        cy -= 28;
      }
      cy -= 10;
    }
    // The slide number, so a printed deck can be put back in order.
    ops.push('0.55 0.55 0.6 rg', `BT /F1 14 Tf ${PAGE_W - 80} 50 Td (${index + 1}) Tj ET`);
    pushPage(ops);
  });

  const objects: string[] = [];
  const pageCount = pages.length;
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(`<< /Type /Pages /Count ${pageCount} /Kids [${kids}] >>`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  pages.forEach((content, i) => {
    const streamId = 5 + i * 2;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${streamId} 0 R >>`,
    );
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += String(off).padStart(10, '0') + ' 00000 n \n';
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
