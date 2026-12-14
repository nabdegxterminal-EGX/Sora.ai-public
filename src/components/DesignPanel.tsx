import React, { useState } from 'react';
import { Loader2, Palette } from 'lucide-react';

// Design Studio. A brief in, a palette and a small rendered preview out. The colours are checked for
// contrast on the server, and the preview is drawn in a sandbox with no scripts allowed.

interface Swatch {
  name: string;
  hex: string;
}

interface Result {
  palette?: Swatch[];
  warnings?: string[];
  html?: string;
  type?: { heading: string; body: string };
  notes?: string;
  note?: string;
}

interface Props {
  isDark: boolean;
  ar: boolean;
}

export const DesignPanel: React.FC<Props> = ({ isDark, ar }) => {
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');

  const card = isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const field =
    'w-full rounded-2xl border px-4 py-3 text-[14px] outline-none ' +
    (isDark ? 'bg-neutral-950 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900');

  const run = async () => {
    const q = brief.trim();
    if (q.length < 6 || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/design/make', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brief: q, language: ar ? 'Arabic' : 'English' }),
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

  const palette = result?.palette || [];

  return (
    <div className="space-y-3">
      <div className={'rounded-3xl border p-4 ' + card}>
        <div className="flex items-start gap-3">
          <Palette className={'w-5 h-5 mt-0.5 ' + muted} />
          <div className="flex-1">
            <p className="text-[14px] font-medium">{ar ? 'استوديو التصميم' : 'Design Studio'}</p>
            <p className={'mt-1 text-[12.5px] leading-relaxed ' + muted}>
              {ar
                ? 'اوصف الشكل اللي في دماغك، وهو بيديك ألوان وخطوط ومعاينة صغيرة. الألوان بتتفحص للتباين، والمعاينة مش بتشغّل أي كود.'
                : 'Describe the look you want; it gives you a palette, a type pairing and a small preview. The colours are checked for contrast, and the preview runs no code.'}
            </p>
          </div>
        </div>
        <textarea
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          rows={3}
          placeholder={ar ? 'عايز تصميم إيه؟' : 'What should it look like?'}
          className={'mt-3 resize-none ' + field}
        />
        <button
          onClick={() => void run()}
          disabled={busy || brief.trim().length < 6}
          className={
            'mt-2 inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] ' +
            (isDark ? 'bg-neutral-100 text-neutral-900' : 'bg-neutral-900 text-white') +
            (busy || brief.trim().length < 6 ? ' opacity-60' : '')
          }
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Palette className="w-4 h-4" />}
          {ar ? 'صمّمه' : 'Design it'}
        </button>
        {busy && <p className={'mt-2 text-[12px] ' + muted}>{ar ? 'بيرسم...' : 'Drawing...'}</p>}
      </div>

      {palette.length > 0 && (
        <div className={'rounded-3xl border p-4 ' + card}>
          <div className="flex flex-wrap gap-2">
            {palette.map((s) => (
              <div key={s.hex + s.name} className="text-center">
                <div className="h-12 w-16 rounded-xl border border-black/10" style={{ background: s.hex }} />
                <p className="mt-1 text-[11px]">{s.name}</p>
                <p className={'text-[10.5px] ' + muted}>{s.hex}</p>
              </div>
            ))}
          </div>
          {result?.type && (result.type.heading || result.type.body) && (
            <p className={'mt-3 text-[12.5px] ' + muted}>
              {(result.type.heading || '') + (result.type.body ? ' · ' + result.type.body : '')}
            </p>
          )}
          {Array.isArray(result?.warnings) && result.warnings.length > 0 && (
            <div className="mt-2 space-y-1">
              {result.warnings.map((w) => (
                <p key={w} className="text-[12px] text-amber-500 leading-relaxed">
                  {w}
                </p>
              ))}
            </div>
          )}
          {result?.notes && <p className="mt-2 text-[12.5px] leading-relaxed">{result.notes}</p>}
        </div>
      )}

      {result?.html && (
        <div className={'overflow-hidden rounded-3xl border ' + card}>
          <iframe
            title={ar ? 'معاينة' : 'Preview'}
            srcDoc={result.html}
            sandbox=""
            className="h-[420px] w-full bg-white"
          />
        </div>
      )}

      {result?.note && <p className={'text-[12.5px] leading-relaxed ' + muted}>{result.note}</p>}
      {error && <p className="text-[12.5px] text-red-500 leading-relaxed">{error}</p>}
    </div>
  );
};

export default DesignPanel;
