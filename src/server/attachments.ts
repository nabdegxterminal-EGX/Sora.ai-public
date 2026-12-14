// Chat attachments: normalising what the browser sends, and turning it into
// model input. Shared by the Cloudflare Worker (worker/index.ts) and the local
// dev server (server.ts) so both answer the same way.

export type AttachmentKind = 'image' | 'file';

export interface ChatImagePart {
  mimeType: string;
  data: string;
}

export interface ChatAttachment {
  name: string;
  mimeType: string;
  kind: AttachmentKind;
  /** Present for images the model can actually see (base64, no data: prefix). */
  image?: ChatImagePart;
  /** Present for text-like files, already truncated. */
  text?: string;
}

export const MAX_CHAT_ATTACHMENTS = 4;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_FILE_TEXT_CHARS = 20000;
const MAX_TOTAL_TEXT_CHARS = 60000;
const IMAGE_MIME_RE = /^image\/(png|jpe?g|webp|gif)$/i;

export function parseImageDataUrl(dataUrl: unknown): ChatImagePart | null {
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const data = match[2].replace(/\s+/g, '');
  if (!IMAGE_MIME_RE.test(mimeType)) return null;
  if ((data.length * 3) / 4 > MAX_IMAGE_BYTES) return null;
  return { mimeType, data };
}

export function normalizeChatAttachments(raw: unknown): ChatAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatAttachment[] = [];
  for (const item of raw.slice(0, MAX_CHAT_ATTACHMENTS)) {
    if (!item || typeof item !== 'object') continue;
    const source = item as Record<string, unknown>;
    const kind: AttachmentKind = source.kind === 'image' ? 'image' : 'file';
    const name = String(source.name || 'attachment').slice(0, 160);
    const declaredMime = String(source.mimeType || 'application/octet-stream').slice(0, 100);
    const image = kind === 'image' ? parseImageDataUrl(source.dataUrl) : null;
    const text =
      kind === 'file' && typeof source.text === 'string' && source.text.trim()
        ? source.text.slice(0, MAX_FILE_TEXT_CHARS)
        : undefined;
    out.push({
      name,
      mimeType: image ? image.mimeType : declaredMime,
      kind,
      image: image || undefined,
      text,
    });
  }
  return out;
}

export interface AttachmentContext {
  /** Fenced file contents to append to the user message. */
  text: string;
  /** Short note naming images, for providers that cannot see them. */
  imageNote: string;
  /** Inline image parts for vision-capable providers. */
  images: ChatImagePart[];
}

export function buildAttachmentContext(attachments: ChatAttachment[]): AttachmentContext {
  if (!attachments.length) return { text: '', imageNote: '', images: [] };
  const images = attachments.filter(a => a.image).map(a => a.image as ChatImagePart);
  const withText = attachments.filter(a => a.text);
  let text = '';
  for (const file of withText) {
    const block = `\n\n[Attached file: ${file.name}]\n\`\`\`\n${file.text}\n\`\`\``;
    if (text.length + block.length > MAX_TOTAL_TEXT_CHARS) break;
    text += block;
  }
  const imageNames = attachments.filter(a => a.image).map(a => a.name);
  const skippedImages = attachments.filter(a => a.kind === 'image' && !a.image).map(a => a.name);
  // A file with no text in it is not silently ignored: the model is told, so it can ask for another
  // form instead of answering as if nothing was attached.
  const unreadable = attachments.filter(a => a.kind === 'file' && !a.text).map(a => a.name);
  const notes: string[] = [];
  if (imageNames.length) notes.push(`${imageNames.length} image attachment(s): ${imageNames.join(', ')}`);
  if (skippedImages.length) notes.push(`could not read image(s): ${skippedImages.join(', ')}`);
  if (unreadable.length) notes.push(`attached but could not be read: ${unreadable.join(', ')} (ask for it as text or a screenshot)`);
  const imageNote = notes.length ? `\n\n[${notes.join('; ')}]` : '';
  return { text, imageNote, images };
}
