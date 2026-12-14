import React, { useState } from 'react';
import { Check, Code2, Copy, Loader2 } from 'lucide-react';

// Coding Agent. He describes what he wants, the agent writes every file in full, and he gets them
// with their paths to copy or save. It writes code; it never claims to have run it.

interface CodeFile {
  path: string;
  content: string;
}

interface Result {
  files?: CodeFile[];
  howToRun?: string;
  note?: string;
}

interface Props {
  isDark: boolean;
  ar: boolean;
}

export const CodePanel: React.FC<Props> = ({ isDark, ar }) => {
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState('');
  const [error, setError] = useState('');

  const card = isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const field =
    'w-full rounded-2xl border px-4 py-3 text-[14px] outline-none ' +
    (isDark ? 'bg-neutral-950 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900');

  const run = async () => {
    const q = request.trim();
    if (q.length < 6 || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    setActive(0);
    try {
      const res = await fetch('/api/code/build', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request: q, language: ar ? 'Arabic' : 'English' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || (ar ? 'مفيش رد.' : 'Nothing came back.'));
      setResult(data as Result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(''), 1500);
    } catch {
      setError(ar ? 'مش قادر أنسخ.' : 'Could not copy.');
    }
  };

  const files = result?.files || [];
  const shown = files[active];

  return (
    <div className="space-y-3">
      <div className={'rounded-3xl border p-4 ' + card}>
        <div className="flex items-start gap-3">
          <Code2 className={'w-5 h-5 mt-0.5 ' + muted} />
          <div className="flex-1">
            <p className="text-[14px] font-medium">{ar ? 'وكيل الكود' : 'Coding Agent'}</p>
            <p className={'mt-1 text-[12.5px] leading-relaxed ' + muted}>
              {ar
                ? 'اوصف اللي عايزه، وهو بيكتب الملفات كاملة بمساراتها وتنسخها. بيكتب الكود ومش بيشغّله.'
                : 'Describe what you want; it writes the files in full with their paths and you copy them. It writes code, it does not run it.'}
            </p>
          </div>
        </div>
        <textarea
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          rows={3}
          placeholder={ar ? 'عايز أعمل إيه بالظبط؟' : 'What should it build?'}
          className={'mt-3 resize-none ' + field}
        />
        <button
          onClick={() => void run()}
          disabled={busy || request.trim().length < 6}
          className={
            'mt-2 inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] ' +
            (isDark ? 'bg-neutral-100 text-neutral-900' : 'bg-neutral-900 text-white') +
            (busy || request.trim().length < 6 ? ' opacity-60' : '')
          }
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Code2 className="w-4 h-4" />}
          {ar ? 'اكتبه' : 'Write it'}
        </button>
        {busy && <p className={'mt-2 text-[12px] ' + muted}>{ar ? 'بيكتب...' : 'Writing...'}</p>}
      </div>

      {result && files.length > 0 && (
        <div className={'rounded-3xl border p-4 ' + card}>
          <div className="flex flex-wrap gap-1.5">
            {files.map((f, i) => (
              <button
                key={f.path}
                onClick={() => setActive(i)}
                className={
                  'rounded-full px-3 py-1 text-[12px] ' +
                  (i === active ? (isDark ? 'bg-neutral-100 text-neutral-900' : 'bg-neutral-900 text-white') : muted)
                }
              >
                {f.path}
              </button>
            ))}
          </div>
          {shown && (
            <>
              <div className="mt-2 flex items-center justify-between">
                <p className={'text-[12px] ' + muted}>{shown.path}</p>
                <button onClick={() => void copy(shown.content, shown.path)} className={'inline-flex items-center gap-1 text-[12px] ' + muted}>
                  {copied === shown.path ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied === shown.path ? (ar ? 'اتنسخ' : 'Copied') : ar ? 'انسخ' : 'Copy'}
                </button>
              </div>
              <pre className={'mt-1 max-h-[45vh] overflow-auto rounded-2xl p-3 text-[11.5px] leading-relaxed ' + (isDark ? 'bg-neutral-950' : 'bg-neutral-50')}>
                <code>{shown.content}</code>
              </pre>
            </>
          )}
          {result.howToRun && (
            <div className="mt-2">
              <p className={'text-[12px] ' + muted}>{ar ? 'إزاي تشغّله' : 'How to run it'}</p>
              <p className="mt-1 text-[12.5px] leading-relaxed whitespace-pre-wrap">{result.howToRun}</p>
            </div>
          )}
        </div>
      )}

      {result?.note && <p className={'text-[12.5px] leading-relaxed ' + muted}>{result.note}</p>}
      {error && <p className="text-[12.5px] text-red-500 leading-relaxed">{error}</p>}
    </div>
  );
};

export default CodePanel;
