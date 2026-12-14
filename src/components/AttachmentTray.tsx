import React, { useState } from 'react';
import { X, Download, Share2, FileText, Image as ImageIcon, Paperclip, Eye, AlertTriangle } from 'lucide-react';

// Attachments carried by a chat message. Images keep their data URL so they can be
// re-rendered, downloaded and shared after a reload; text-like files also keep the
// extracted text so the model can read them without a server-side upload.
export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'file';
  dataUrl?: string;
  text?: string;
}

export const MAX_ATTACHMENTS = 4;
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024; // 8 MB per file
export const MAX_TEXT_CHARS = 20000; // characters of a text file sent to the model

const TEXT_FILE_RE = /\.(txt|md|markdown|json|ya?ml|csv|tsv|log|ini|conf|cfg|env|xml|html?|css|scss|less|jsx?|tsx?|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|sh|bash|zsh|ps1|sql|toml|lock|ipynb)$/i;

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  return `${value >= 10 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

function isImageFile(file: File): boolean {
  return /^image\//i.test(file.type) || /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(file.name);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsText(file);
  });
}

// Turn picked/dropped/pasted files into attachments, skipping the ones that break the limits.
/** True for a PDF, by extension or by type. */
export function isPdfFile(file: { name?: string; type?: string }): boolean {
  return /\.pdf$/i.test(String(file?.name || '')) || /^application\/pdf$/i.test(String(file?.type || ''));
}

/**
 * The text of a PDF, read in the browser with the same pdf.js the PDF tab uses. Only text leaves the
 * device: the file itself is never uploaded, which is why the page count is capped.
 */
export async function pdfText(file: File, maxPages = 30): Promise<string> {
  try {
    const pdfjs: any = await import('pdfjs-dist');
    try {
      const worker: any = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default || worker;
    } catch {
      // no worker: pdf.js falls back to the main thread
    }
    const data = new Uint8Array(await file.arrayBuffer());
    const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
    const pages = Math.min(doc.numPages, maxPages);
    const parts: string[] = [];
    for (let n = 1; n <= pages; n += 1) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const text = (content.items || []).map((item: any) => String(item.str || '')).join(' ').replace(/\s+/g, ' ').trim();
      if (text) parts.push(`[page ${n}] ${text}`);
    }
    const note = doc.numPages > pages ? `\n[only the first ${pages} of ${doc.numPages} pages were read]` : '';
    return (parts.join('\n\n') + note).slice(0, MAX_TEXT_CHARS);
  } catch {
    return '';
  }
}

export async function filesToAttachments(
  files: File[],
  room: number
): Promise<{ attachments: ChatAttachment[]; errors: string[] }> {
  const errors: string[] = [];
  const attachments: ChatAttachment[] = [];
  const roomLeft = Math.max(0, room);
  if (files.length > roomLeft) {
    errors.push(`You can attach up to ${MAX_ATTACHMENTS} files per message.`);
  }
  for (const file of files.slice(0, roomLeft)) {
    if (!file || !file.name) continue;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      errors.push(`${file.name} is larger than ${formatBytes(MAX_ATTACHMENT_BYTES)}.`);
      continue;
    }
    const kind: ChatAttachment['kind'] = isImageFile(file) ? 'image' : 'file';
    try {
      const dataUrl = await readAsDataUrl(file);
      let text: string | undefined;
      if (kind === 'file' && (TEXT_FILE_RE.test(file.name) || /^text\//i.test(file.type))) {
        text = (await readAsText(file)).slice(0, MAX_TEXT_CHARS);
      } else if (kind === 'file' && isPdfFile(file)) {
        // A PDF has no text to read line by line, so its pages are read here and sent as text.
        const extracted = await pdfText(file);
        if (extracted) text = extracted;
        else errors.push(`${file.name}: the pages had no readable text (a scan needs a screenshot instead).`);
      }
      attachments.push({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        mimeType: file.type || (kind === 'image' ? 'image/png' : 'application/octet-stream'),
        size: file.size,
        kind,
        dataUrl,
        text
      });
    } catch {
      errors.push(`Could not read ${file.name}.`);
    }
  }
  return { attachments, errors };
}

export function downloadHref(dataUrl: string, name: string) {
  // A data: URL in an anchor with download does nothing on Android Chrome: the
  // browser refuses top-level data: navigation, so the tap silently fails.
  // Convert to a Blob first and download from an object URL, which works.
  try {
    const match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(dataUrl);
    if (match && match[2]) {
      const binary = atob(match[3]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const blob = new Blob([bytes], { type: match[1] || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      return;
    }
  } catch {
    // fall through to the plain href below
  }
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

async function dataUrlToFile(dataUrl: string, name: string, mimeType: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], name, { type: mimeType || blob.type || 'application/octet-stream' });
}

// Share through the device share sheet when the browser supports files,
// otherwise fall back to a normal download.
export async function shareFile(opts: {
  dataUrl: string;
  name: string;
  mimeType: string;
  title?: string;
}): Promise<'shared' | 'downloaded'> {
  const { dataUrl, name, mimeType, title } = opts;
  try {
    const file = await dataUrlToFile(dataUrl, name, mimeType);
    const nav = navigator as Navigator & { canShare?: (data?: any) => boolean };
    if (typeof navigator.share === 'function' && nav.canShare && nav.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: title || name });
      return 'shared';
    }
  } catch {
    // user dismissed the sheet, or the share target failed: fall through to download
  }
  downloadHref(dataUrl, name);
  return 'downloaded';
}

export function imageAttachmentFromBase64(base64: string, mimeType: string, name: string): ChatAttachment {
  return {
    id: `img-${Date.now()}`,
    name,
    mimeType,
    size: Math.round((base64.length * 3) / 4),
    kind: 'image',
    dataUrl: `data:${mimeType};base64,${base64}`
  };
}

/* ------------------------------------------------------------------ */
/* Composer preview                                                    */
/* ------------------------------------------------------------------ */

export const AttachmentChips: React.FC<{
  attachments: ChatAttachment[];
  onRemove: (id: string) => void;
  isDark: boolean;
}> = ({ attachments, onRemove, isDark }) => {
  if (!attachments.length) return null;
  return (
    <div className="flex flex-wrap gap-2 mb-2">
      {attachments.map((att) => (
        <div
          key={att.id}
          className={`group relative flex items-center gap-2 rounded-xl border px-2 py-1.5 text-xs ${
            isDark ? 'border-slate-700 bg-[#131313] text-slate-200' : 'border-slate-300 bg-white text-slate-700'
          }`}
        >
          {att.kind === 'image' && att.dataUrl ? (
            <img src={att.dataUrl} alt={att.name} className="w-8 h-8 rounded-lg object-cover border border-slate-700/50" />
          ) : (
            <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${isDark ? 'bg-slate-800' : 'bg-slate-100'}`}>
              <FileText className="w-4 h-4 text-red-500" />
            </span>
          )}
          <span className="max-w-[9rem] truncate" title={att.name}>{att.name}</span>
          <span className={`font-mono text-[10px] ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>{formatBytes(att.size)}</span>
          <button
            type="button"
            onClick={() => onRemove(att.id)}
            className={`p-1 rounded-md transition-colors cursor-pointer ${
              isDark ? 'hover:bg-slate-800 text-slate-400 hover:text-white' : 'hover:bg-slate-100 text-slate-500 hover:text-slate-900'
            }`}
            title={`Remove ${att.name}`}
            aria-label={`Remove ${att.name}`}
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}
    </div>
  );
};

export const AttachButton: React.FC<{ onClick: () => void; disabled?: boolean; isDark: boolean }> = ({ onClick, disabled, isDark }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={`p-1.5 sm:p-2 rounded-lg transition-colors shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
      isDark ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
    }`}
    title="Attach image or file"
    aria-label="Attach image or file"
  >
    <Paperclip className="w-4 h-4" />
  </button>
);

/* ------------------------------------------------------------------ */
/* Message rendering                                                   */
/* ------------------------------------------------------------------ */

export const AttachmentList: React.FC<{ attachments: ChatAttachment[]; isDark: boolean }> = ({ attachments, isDark }) => {
  const [preview, setPreview] = useState<ChatAttachment | null>(null);
  const [note, setNote] = useState('');
  if (!attachments || !attachments.length) return null;

  const flash = (msg: string) => {
    setNote(msg);
    window.setTimeout(() => setNote(''), 2500);
  };

  const handleShare = async (att: ChatAttachment) => {
    if (!att.dataUrl) return;
    const result = await shareFile({ dataUrl: att.dataUrl, name: att.name, mimeType: att.mimeType, title: att.name });
    if (result === 'downloaded') flash('Sharing is not available here, so the file was downloaded instead.');
  };

  const images = attachments.filter((a) => a.kind === 'image' && a.dataUrl);
  const files = attachments.filter((a) => a.kind !== 'image' || !a.dataUrl);

  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 && (
        <div className={`grid gap-2 ${images.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {images.map((att) => (
            <div key={att.id} className="relative group rounded-xl overflow-hidden border border-slate-700/60">
              <button type="button" onClick={() => setPreview(att)} className="block w-full cursor-zoom-in">
                <img
                  src={att.dataUrl}
                  alt={att.name}
                  className="w-full max-h-64 object-cover"
                />
              </button>
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-black/55 px-2 py-1 text-[11px] text-white">
                <span className="truncate" title={att.name}>{att.name}</span>
                <span className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreview(att)}
                    className="p-1 rounded hover:bg-white/20 cursor-pointer"
                    title="Preview"
                    aria-label="Preview"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => att.dataUrl && downloadHref(att.dataUrl, att.name)}
                    className="p-1 rounded hover:bg-white/20 cursor-pointer"
                    title="Download"
                    aria-label="Download"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShare(att)}
                    className="p-1 rounded hover:bg-white/20 cursor-pointer"
                    title="Share"
                    aria-label="Share"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </button>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {files.map((att) => (
        <div
          key={att.id}
          className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-xs ${
            isDark ? 'border-slate-700 bg-slate-900/60 text-slate-200' : 'border-slate-300 bg-slate-50 text-slate-700'
          }`}
        >
          <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${isDark ? 'bg-slate-800' : 'bg-white'}`}>
            <FileText className="w-4 h-4 text-red-500" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium" title={att.name}>{att.name}</span>
            <span className={`block font-mono text-[10px] ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
              {formatBytes(att.size)}{att.text ? ' · text included' : ''}
            </span>
          </span>
          <button
            type="button"
            onClick={() => att.dataUrl && downloadHref(att.dataUrl, att.name)}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${isDark ? 'hover:bg-slate-800 text-slate-400 hover:text-white' : 'hover:bg-slate-200 text-slate-500 hover:text-slate-900'}`}
            title="Download"
            aria-label="Download"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleShare(att)}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${isDark ? 'hover:bg-slate-800 text-slate-400 hover:text-white' : 'hover:bg-slate-200 text-slate-500 hover:text-slate-900'}`}
            title="Share"
            aria-label="Share"
          >
            <Share2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}

      {note && (
        <div className={`flex items-center gap-1.5 text-[11px] ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
          <AlertTriangle className="w-3 h-3 shrink-0" />
          <span>{note}</span>
        </div>
      )}

      {preview && preview.dataUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex flex-col items-center justify-center p-4"
          onClick={() => setPreview(null)}
          role="dialog"
          aria-label={preview.name}
        >
          <img
            src={preview.dataUrl}
            alt={preview.name}
            className="max-h-[80vh] max-w-full rounded-xl border border-slate-700"
            onClick={(e) => e.stopPropagation()}
          />
          <div className="mt-3 flex items-center gap-3 text-xs text-slate-200">
            <span className="max-w-[16rem] truncate" title={preview.name}>{preview.name}</span>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); downloadHref(preview.dataUrl!, preview.name); }}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Download
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); void handleShare(preview); }}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" /> Share
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setPreview(null); }}
              className="px-2.5 py-1 rounded-lg bg-accent hover:bg-accent-hover flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const AttachmentHint: React.FC<{ isDark: boolean }> = ({ isDark }) => (
  <span className={`inline-flex items-center gap-1 text-[11px] ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
    <ImageIcon className="w-3 h-3" /> Images and files
  </span>
);
