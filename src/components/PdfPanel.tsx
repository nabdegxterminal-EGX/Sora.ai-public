import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, FileText, Loader2, Send, Sparkles, Trash2, Upload } from 'lucide-react';

// PDF Intelligence. The file is opened and read on this device: pdf.js pulls the text out of each
// page here, and only that text is sent to the server. A scan has no text layer, so it goes through
// Tesseract.js here too, which is slow and says so instead of pretending otherwise.

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PAGES = 400;
const OCR_MAX_PAGES = 8;

interface DocRow {
  id: string;
  name: string;
  pages: number;
  chars: number;
  chunks: number;
  created_at: number;
}

interface PageText {
  page: number;
  text: string;
}

interface AskResult {
  answer?: string;
  pages?: number[];
  excerpts?: Array<{ page: number; text: string; score?: number }>;
  note?: string;
}

interface Props {
  isDark: boolean;
  ar: boolean;
}

async function loadPdfjs(): Promise<any> {
  const pdfjs: any = await import('pdfjs-dist');
  try {
    const worker: any = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default || worker;
  } catch {
    /* the bundled worker is used when the separate one cannot be loaded */
  }
  return pdfjs;
}

async function openPdf(file: File) {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  return doc;
}

function pageTextOf(items: any[]): string {
  const parts: string[] = [];
  for (const item of items) {
    if (typeof item?.str === 'string' && item.str) parts.push(item.str);
  }
  // NFKC turns Arabic presentation forms back into ordinary letters before anything is sent.
  return parts.join(' ').normalize('NFKC').replace(/\s+/g, ' ').trim();
}

// Text layer only: fast, and enough for any PDF that came out of a program.
async function readTextPages(doc: any, onProgress: (done: number, total: number) => void): Promise<PageText[]> {
  const total = Math.min(doc.numPages, MAX_PAGES);
  const pages: PageText[] = [];
  for (let i = 1; i <= total; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pages.push({ page: i, text: pageTextOf(content.items) });
    onProgress(i, total);
  }
  return pages;
}

function charsWithoutSpace(pages: PageText[]): number {
  return pages.reduce((sum, p) => sum + p.text.replace(/\s+/g, '').length, 0);
}

// A scan: the pages carry no text at all, so the only way in is to look at the pixels.
function isScan(pages: PageText[]): boolean {
  if (pages.length === 0) return false;
  return charsWithoutSpace(pages) / pages.length < 40;
}

// The OCR route: draw each page and read the drawing. Slow, and it runs here, not on the server.
async function readScannedPages(
  doc: any,
  ar: boolean,
  onProgress: (done: number, total: number, seconds: number) => void,
): Promise<PageText[]> {
  const total = Math.min(doc.numPages, OCR_MAX_PAGES);
  const mod: any = await import('tesseract.js');
  const Tesseract = mod.default || mod;
  const pages: PageText[] = [];
  for (let i = 1; i <= total; i++) {
    const started = Date.now();
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    await page.render({ canvasContext: ctx, viewport }).promise;
    const out = await Tesseract.recognize(canvas, ar ? 'ara+eng' : 'eng');
    pages.push({ page: i, text: String(out?.data?.text || '').replace(/\s+/g, ' ').trim() });
    onProgress(i, total, (Date.now() - started) / 1000);
  }
  return pages;
}

// The model sometimes answers in markdown. This screen shows plain text, so the asterisks go.
function plain(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,6}\s*/gm, '');
}

export const PdfPanel: React.FC<Props> = ({ isDark, ar }) => {
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [activeId, setActiveId] = useState('');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [question, setQuestion] = useState('');
  const [ask, setAsk] = useState<AskResult | null>(null);
  const [summary, setSummary] = useState('');
  const [copied, setCopied] = useState(false);
  const [scanPages, setScanPages] = useState<PageText[] | null>(null);
  const [fileName, setFileName] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const pickedRef = useRef<File | null>(null);

  const card = isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const field =
    'w-full rounded-2xl border px-4 py-3 text-[14px] outline-none ' +
    (isDark ? 'bg-neutral-950 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900');

  const refresh = async () => {
    try {
      const res = await fetch('/api/pdf/docs', { credentials: 'include' });
      const data = await res.json();
      const list: DocRow[] = Array.isArray(data?.docs) ? data.docs : [];
      setDocs(list);
      if (!activeId && list.length) setActiveId(list[0].id);
    } catch {
      setError(ar ? 'مش قادر أجيب ملفاتك.' : 'Could not load your documents.');
    }
  };

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const post = async (path: string, body: unknown) => {
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || (ar ? 'السيرفر مردّش.' : 'The server did not answer.'));
    return data;
  };

  const ingest = async (pages: PageText[], name: string, usedOcr: boolean) => {
    setBusy('ingest');
    setProgress(ar ? 'بعت النص للسيرفر...' : 'Sending the text to the server...');
    try {
      const data = await post('/api/pdf/ingest', { name, pages, ocr: usedOcr });
      const id = data?.doc?.id ? String(data.doc.id) : '';
      await refresh();
      if (id) setActiveId(id);
      setNote(
        ar
          ? 'الملف اتقرا على جهازك، والنص بس اللي اتبعت. اسأل براحتك.'
          : 'The file was read on your device and only the text was sent. Ask away.',
      );
      setScanPages(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
      setProgress('');
    }
  };

  const onPick = async (file: File | null) => {
    if (!file) return;
    setError('');
    setNote('');
    setAsk(null);
    setSummary('');
    if (file.size > MAX_BYTES) {
      setError(
        ar
          ? 'الملف أكبر من ١٠ ميجا. صغّره أو اقسمه وجرّب تاني.'
          : 'That file is over 10 MB. Make it smaller or split it, then try again.',
      );
      return;
    }
    setFileName(file.name);
    pickedRef.current = file;
    setBusy('read');
    try {
      setProgress(ar ? 'بفتح الملف على جهازك...' : 'Opening the file on your device...');
      const doc = await openPdf(file);
      const pages = await readTextPages(doc, (done, total) =>
        setProgress(ar ? `بقرا صفحة ${done} من ${total}` : `Reading page ${done} of ${total}`),
      );
      if (isScan(pages)) {
        setScanPages(pages);
        setBusy('');
        setProgress('');
        // The box below already says all of this, so the note stays empty here.
        return;
      }
      const usable = pages.filter((p) => p.text.length > 0);
      if (usable.length === 0) {
        setScanPages(pages);
        setBusy('');
        setProgress('');
        setNote(ar ? 'مفيش نص في الملف خالص. جرّب OCR.' : 'There is no text in that file at all. Try OCR.');
        return;
      }
      await ingest(usable, file.name, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy('');
      setProgress('');
    }
  };

  const runOcr = async () => {
    setError('');
    setBusy('ocr');
    try {
      const picked = pickedRef.current;
      if (!picked) throw new Error(ar ? 'اختار الملف تاني.' : 'Pick the file again.');
      const doc = await openPdf(picked);
      const pages = await readScannedPages(doc, ar, (done, total, seconds) =>
        setProgress(
          ar
            ? `OCR صفحة ${done} من ${total}، الصفحة دي خدت ${seconds.toFixed(1)} ثانية`
            : `OCR page ${done} of ${total}, that page took ${seconds.toFixed(1)}s`,
        ),
      );
      const usable = pages.filter((p) => p.text.length > 0);
      if (usable.length === 0) {
        setError(ar ? 'OCR ملقاش نص. جرّب صورة أوضح.' : 'OCR found no text. Try a clearer scan.');
        setBusy('');
        setProgress('');
        return;
      }
      await ingest(usable, fileName || 'scan.pdf', true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy('');
      setProgress('');
    }
  };

  const askDoc = async () => {
    const q = question.trim();
    if (!activeId || q.length < 2) return;
    setBusy('ask');
    setError('');
    try {
      const data = await post('/api/pdf/ask', { docId: activeId, question: q });
      setAsk(data as AskResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  };

  const summarise = async () => {
    if (!activeId) return;
    setBusy('summary');
    setError('');
    try {
      const data = await post('/api/pdf/summary', { docId: activeId, lang: ar ? 'ar' : 'en' });
      setSummary(String(data?.summary || ''));
      if (!data?.summary && data?.note) setNote(String(data.note));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  };

  const removeDoc = async (id: string) => {
    try {
      await post('/api/pdf/docs/delete', { docId: id });
      setDocs((prev) => prev.filter((d) => d.id !== id));
      if (activeId === id) {
        setActiveId('');
        setAsk(null);
        setSummary('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setError(ar ? 'مش قادر أنسخ. علّم على النص وانسخه بإيدك.' : 'Could not copy. Select the text and copy it yourself.');
    }
  };

  const active = docs.find((d) => d.id === activeId) || null;

  return (
    <div className="space-y-3">
      <div className={'rounded-3xl border p-4 ' + card}>
        <div className="flex items-start gap-3">
          <FileText className={'w-5 h-5 mt-0.5 ' + muted} />
          <div className="flex-1">
            <p className="text-[14px] font-medium">{ar ? 'افتح ملف PDF' : 'Open a PDF'}</p>
            <p className={'mt-1 text-[12.5px] leading-relaxed ' + muted}>
              {ar
                ? 'حد أقصى ١٠ ميجا. الملف بيتقرا على جهازك، والنص بس اللي بيتبعت للسيرفر. الإجابات بتيجي بأرقام الصفحات.'
                : 'Up to 10 MB. The file is read on your device and only the text is sent to the server. Answers come with page numbers.'}
            </p>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => void onPick(e.target.files?.[0] || null)}
            />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={Boolean(busy)}
              className={
                'mt-3 inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] ' +
                (isDark ? 'bg-neutral-100 text-neutral-900' : 'bg-neutral-900 text-white') +
                (busy ? ' opacity-60' : '')
              }
            >
              {busy === 'read' || busy === 'ingest' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              {ar ? 'اختار ملف' : 'Choose a file'}
            </button>
            {progress && <p className={'mt-2 text-[12px] ' + muted}>{progress}</p>}
          </div>
        </div>

        {scanPages && (
          <div className={'mt-3 rounded-2xl border p-3 ' + card}>
            <p className="text-[12.5px] leading-relaxed">
              {ar
                ? 'الصفحات دي صور مش نص، فمفيش كلام أقراه. OCR بيشتغل على جهازك: حوالي ثانية للصفحة على جهاز سريع، وأطول على الموبايل. هقرا أول ٨ صفحات.'
                : 'These pages are pictures, not text, so there is nothing to read yet. OCR runs on your device: about a second a page on a fast machine, longer on a phone. I will read the first 8 pages.'}
            </p>
            <button
              onClick={() => void runOcr()}
              disabled={Boolean(busy)}
              className={
                'mt-2 inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] border ' +
                card +
                (busy ? ' opacity-60' : '')
              }
            >
              {busy === 'ocr' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {ar ? 'جرّب OCR' : 'Try OCR'}
            </button>
          </div>
        )}
      </div>

      {docs.length > 0 && (
        <div className={'rounded-3xl border p-4 ' + card}>
          <p className="text-[13px] font-medium">{ar ? 'ملفاتك' : 'Your documents'}</p>
          <div className="mt-2 space-y-1.5">
            {docs.map((d) => (
              <div
                key={d.id}
                className={
                  'flex items-center gap-2 rounded-2xl px-3 py-2 text-[12.5px] ' +
                  (d.id === activeId ? (isDark ? 'bg-neutral-800' : 'bg-neutral-100') : '')
                }
              >
                <button onClick={() => { setActiveId(d.id); setAsk(null); setSummary(''); }} className="flex-1 text-start truncate">
                  {d.name}
                  <span className={'ms-2 ' + muted}>
                    {d.pages} {ar ? 'صفحة' : 'pages'}
                  </span>
                </button>
                <button onClick={() => void removeDoc(d.id)} className={muted} aria-label={ar ? 'امسح' : 'Delete'}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {active && (
        <div className={'rounded-3xl border p-4 ' + card}>
          <div className="flex gap-2">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void askDoc();
              }}
              placeholder={ar ? 'اسأل عن الملف...' : 'Ask about the document...'}
              className={field}
            />
            <button
              onClick={() => void askDoc()}
              disabled={busy === 'ask' || question.trim().length < 2}
              className={
                'rounded-2xl px-4 ' + (isDark ? 'bg-neutral-100 text-neutral-900' : 'bg-neutral-900 text-white') +
                (busy === 'ask' || question.trim().length < 2 ? ' opacity-60' : '')
              }
              aria-label={ar ? 'اسأل' : 'Ask'}
            >
              {busy === 'ask' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </div>

          <button
            onClick={() => void summarise()}
            disabled={busy === 'summary'}
            className={'mt-2 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-[12.5px] ' + card + (busy === 'summary' ? ' opacity-60' : '')}
          >
            {busy === 'summary' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {ar ? 'لخّص الملف' : 'Summarise it'}
          </button>

          {ask && (ask.answer || ask.note) && (
            <div className="mt-3">
              {ask.answer && <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap">{plain(ask.answer)}</p>}
              {ask.note && <p className={'mt-1 text-[12px] ' + muted}>{ask.note}</p>}
              {Array.isArray(ask.pages) && ask.pages.length > 0 && (
                <p className={'mt-2 text-[12px] ' + muted}>
                  {(ar ? 'الصفحات: ' : 'Pages: ') + ask.pages.join(ar ? '، ' : ', ')}
                </p>
              )}
            </div>
          )}

          {summary && (
            <div className="mt-3">
              <div className="flex items-center justify-between">
                <p className="text-[13px] font-medium">{ar ? 'الملخص' : 'Summary'}</p>
                <button onClick={() => void copy(summary)} className={'inline-flex items-center gap-1 text-[12px] ' + muted}>
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? (ar ? 'اتنسخ' : 'Copied') : ar ? 'انسخ' : 'Copy'}
                </button>
              </div>
              <p className="mt-1 text-[13.5px] leading-relaxed whitespace-pre-wrap">{plain(summary)}</p>
            </div>
          )}
        </div>
      )}

      {note && <p className={'text-[12px] leading-relaxed ' + muted}>{note}</p>}
      {error && <p className="text-[12.5px] text-red-500 leading-relaxed">{error}</p>}
    </div>
  );
};

export default PdfPanel;
