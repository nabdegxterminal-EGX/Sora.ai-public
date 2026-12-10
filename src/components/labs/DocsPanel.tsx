import React, { useEffect, useState } from 'react';
import { BookOpen, FileText, Loader2, Send, Trash2, Upload } from 'lucide-react';
import { labGet, labPost } from '../../lib/labs';
import { PanelTitle, T, btn, btnPrimary, card, ErrorLine, field, hint, label, NoteLine } from './ui';

interface DocRow {
  id: string;
  name: string;
  chars: number;
  chunks: number;
  created_at: number;
}

interface AskResult {
  answer?: string;
  model?: string;
  excerpts?: Array<{ idx: number; text: string; score: number }>;
  note?: string;
}

async function extractPdfText(file: File): Promise<string> {
  const pdfjs: any = await import('pdfjs-dist');
  try {
    const worker: any = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default || worker;
  } catch {
    /* falls back to the bundled worker */
  }
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const pages = Math.min(doc.numPages, 250);
  const parts: string[] = [];
  for (let i = 1; i <= pages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const text = content.items.map((item: any) => (typeof item.str === 'string' ? item.str : '')).join(' ');
    parts.push(text.replace(/\s+/g, ' ').trim());
  }
  return parts.filter(Boolean).join('\n\n');
}

// Ask a document: upload a PDF or text file, then question it. Answers come only from its own text.
export const DocsPanel: React.FC = () => {
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [activeDoc, setActiveDoc] = useState<string>('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<AskResult | null>(null);

  const refresh = async () => {
    try {
      const data = await labGet<{ docs: DocRow[] }>('/api/labs/docs');
      setDocs(data.docs || []);
      if (!activeDoc && data.docs && data.docs.length) setActiveDoc(data.docs[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your documents.');
    }
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const upload = async (file: File) => {
    setBusy('Reading ' + file.name);
    setError('');
    setNote('');
    try {
      let text = '';
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
        text = await extractPdfText(file);
      } else {
        text = await file.text();
      }
      if (text.trim().length < 200) throw new Error('No readable text in that file. Scanned PDFs need OCR first.');
      setBusy('Splitting and embedding ' + file.name);
      const data = await labPost<{ doc: DocRow; embedded: boolean }>('/api/labs/docs', { name: file.name, text });
      setActiveDoc(data.doc.id);
      if (!data.embedded) setNote('Stored without embeddings, so answers use keyword search only. The AI binding did not answer.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy('');
    }
  };

  const ask = async () => {
    if (!activeDoc || !question.trim()) return;
    setBusy('Reading the document');
    setError('');
    setNote('');
    setAnswer(null);
    try {
      const data = await labPost<AskResult>('/api/labs/docs/ask', { docId: activeDoc, question });
      setAnswer(data);
      if (data.note) setNote(data.note);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The question failed.');
    } finally {
      setBusy('');
    }
  };

  const remove = async (id: string) => {
    try {
      await fetch('/api/labs/docs/' + id, { method: 'DELETE', credentials: 'same-origin' });
      setDocs((prev) => prev.filter((d) => d.id !== id));
      if (activeDoc === id) {
        setActiveDoc('');
        setAnswer(null);
      }
    } catch {
      setError('Could not delete that document.');
    }
  };

  return (
    <div className="space-y-3">
      <div className={card}>
        <PanelTitle
          title={T('Ask a document', 'اسأل كتاب')}
          subtitle={T(
            'Upload a PDF or text file. Sora splits it, remembers it, and answers from its own text with the passages it used.',
            'ارفع PDF أو ملف نص. سورا بيقسّمه ويحفظه، ويجاوب من نصه هو ويوريك المقاطع اللي استخدمها.',
          )}
        />

        <label className={btn + ' inline-flex items-center gap-1.5'}>
          <Upload className="w-3.5 h-3.5" />
          {T('Choose a file', 'اختار ملف')}
          <input
            type="file"
            accept=".pdf,.txt,.md,.csv,application/pdf,text/plain"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files && e.target.files[0];
              if (file) upload(file);
              e.target.value = '';
            }}
          />
        </label>

        {busy ? (
          <div className="mt-3 flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-neutral-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> {busy}
          </div>
        ) : null}

        <ErrorLine text={error} />
        <NoteLine text={note} />

        <div className="mt-4 space-y-2">
          {docs.map((doc) => (
            <div
              key={doc.id}
              className={
                'flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ' +
                (activeDoc === doc.id
                  ? 'border-red-500/40 bg-red-500/10'
                  : 'border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-black/30')
              }
            >
              <button
                type="button"
                className="flex items-center gap-2 text-start min-w-0 flex-1 cursor-pointer"
                onClick={() => {
                  setActiveDoc(doc.id);
                  setAnswer(null);
                }}
              >
                <FileText className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-neutral-400" />
                <span className="truncate text-[11px] text-slate-800 dark:text-neutral-200">{doc.name}</span>
                <span className={label + ' shrink-0'}>{doc.chunks} {T('pieces', 'جزء')}</span>
              </button>
              <button type="button" className="text-slate-400 hover:text-red-500 cursor-pointer" onClick={() => remove(doc.id)} title={T('Delete', 'حذف')}>
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {docs.length === 0 && !busy ? (
            <p className={hint}>{T('No documents yet.', 'لسه مفيش مستندات.')}</p>
          ) : null}
        </div>
      </div>

      {activeDoc ? (
        <div className={card}>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') ask();
              }}
              placeholder={T('What does chapter 3 say about buffer overflows?', 'الفصل الثالث بيقول إيه عن buffer overflow؟')}
              className={field}
              dir="auto"
            />
            <button type="button" className={btnPrimary + ' shrink-0'} onClick={ask} disabled={!question.trim() || !!busy}>
              <Send className="w-3.5 h-3.5 inline me-1" />
              {T('Ask', 'اسأل')}
            </button>
          </div>

          {answer?.answer ? (
            <div className="mt-3 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-black/30 p-3">
              <div className={label}>{T('Answer from the document', 'إجابة من المستند')}</div>
              <p className="mt-1 text-[12px] leading-relaxed whitespace-pre-wrap text-slate-800 dark:text-neutral-200 select-text" dir="auto">
                {answer.answer}
              </p>
            </div>
          ) : null}

          {answer?.excerpts && answer.excerpts.length ? (
            <details className="mt-3">
              <summary className={label + ' cursor-pointer inline-flex items-center gap-1'}>
                <BookOpen className="w-3 h-3" /> {T('Passages used', 'المقاطع المستخدمة')}
              </summary>
              <div className="mt-2 space-y-2">
                {answer.excerpts.map((ex) => (
                  <div key={ex.idx} className="rounded-lg border border-slate-200 dark:border-neutral-800 bg-white dark:bg-black/40 p-2">
                    <div className={label}>#{ex.idx + 1} · {ex.score}</div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-neutral-400" dir="auto">
                      {ex.text}
                    </p>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
