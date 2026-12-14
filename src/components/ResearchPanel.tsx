import React, { useState } from 'react';
import { Compass, Loader2, ExternalLink } from 'lucide-react';

// Deep Research. A question goes out to a few live searches, the pages are read, and the brief that
// comes back cites numbered sources he can open. When the model cannot write, the sources are shown
// on their own rather than a made-up summary.

interface SourceRow {
  n: number;
  title: string;
  url: string;
}

interface Result {
  brief?: string;
  sources?: SourceRow[];
  note?: string;
  engines?: string[];
  pagesRead?: number;
}

interface Props {
  isDark: boolean;
  ar: boolean;
}

export const ResearchPanel: React.FC<Props> = ({ isDark, ar }) => {
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');

  const card = isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const field =
    'w-full rounded-2xl border px-4 py-3 text-[14px] outline-none ' +
    (isDark ? 'bg-neutral-950 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900');

  const run = async () => {
    const q = question.trim();
    if (q.length < 4 || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/research', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || (ar ? 'البحث مردّش.' : 'The research did not come back.'));
      setResult(data as Result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className={'rounded-3xl border p-4 ' + card}>
        <div className="flex items-start gap-3">
          <Compass className={'w-5 h-5 mt-0.5 ' + muted} />
          <div className="flex-1">
            <p className="text-[14px] font-medium">{ar ? 'بحث معمّق' : 'Deep Research'}</p>
            <p className={'mt-1 text-[12.5px] leading-relaxed ' + muted}>
              {ar
                ? 'بيدوّر أكتر من مرة، بيقرا الصفحات نفسها، وبيرجعلك ملخص قصير بمصادر مرقّمة تفتحها. لو ملقاش مصادر بيقولك، ومش بيألف.'
                : 'It searches more than once, reads the pages themselves, and comes back with a short brief and numbered sources you can open. If it finds nothing, it says so instead of inventing.'}
            </p>
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void run();
            }}
            placeholder={ar ? 'إيه اللي عايز تبحث فيه؟' : 'What should I research?'}
            className={field}
          />
          <button
            onClick={() => void run()}
            disabled={busy || question.trim().length < 4}
            className={
              'rounded-2xl px-4 ' +
              (isDark ? 'bg-neutral-100 text-neutral-900' : 'bg-neutral-900 text-white') +
              (busy || question.trim().length < 4 ? ' opacity-60' : '')
            }
            aria-label={ar ? 'ابحث' : 'Research'}
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Compass className="w-4 h-4" />}
          </button>
        </div>
        {busy && <p className={'mt-2 text-[12px] ' + muted}>{ar ? 'بيدوّر ويقرا...' : 'Searching and reading...'}</p>}
      </div>

      {result && (
        <div className={'rounded-3xl border p-4 ' + card}>
          {result.brief && <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap">{result.brief}</p>}
          {result.note && <p className={'text-[12.5px] leading-relaxed ' + muted}>{result.note}</p>}
          {Array.isArray(result.sources) && result.sources.length > 0 && (
            <div className="mt-3 space-y-1.5">
              <p className={'text-[12px] ' + muted}>{ar ? 'المصادر' : 'Sources'}</p>
              {result.sources.map((s) => (
                <a
                  key={s.n + s.url}
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-start gap-2 text-[12.5px] leading-relaxed hover:underline"
                >
                  <span className={'shrink-0 ' + muted}>[{s.n}]</span>
                  <span className="flex-1">{s.title || s.url}</span>
                  <ExternalLink className={'w-3.5 h-3.5 mt-1 shrink-0 ' + muted} />
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {error && <p className="text-[12.5px] text-red-500 leading-relaxed">{error}</p>}
    </div>
  );
};

export default ResearchPanel;
