import { useRef, useState } from 'react';
import { X, Link2, ShieldAlert, ShieldQuestion, Loader2 } from 'lucide-react';
import { langIsAr } from '../lib/appI18n';

interface Reason {
  /** Machine id, never shown to a person. */
  code: string;
  /** The kind of problem, in the reader's language, from the server. */
  label: string;
  detail: string;
}

interface LinkCheck {
  url: string;
  finalUrl: string;
  host: string;
  loaded: boolean;
  status?: number;
  title: string;
  chain: string[];
  reasons: Reason[];
  limits: string[];
}

/**
 * Before opening a link: what it is, and every reason to be careful. This never says a link is safe,
 * because it cannot know that; it shows what it found and says what it cannot see.
 */
export default function LinkCheckView({ isDark, onClose }: { isDark: boolean; onClose: () => void }) {
  const ar = langIsAr();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LinkCheck | null>(null);
  const [error, setError] = useState('');
  const fieldRef = useRef<HTMLInputElement | null>(null);

  const card = 'rounded-2xl ' + (isDark ? 'bg-neutral-900' : 'bg-white');
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';

  const run = async () => {
    const target = url.trim();
    if (!target || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/link-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ url: target })
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body?.error || (ar ? 'الفحص ماقدرش يكمل.' : 'The check could not finish.'));
      } else {
        setResult(body as LinkCheck);
      }
    } catch {
      setError(ar ? 'مش قادر أوصل للسيرفر دلوقتي.' : 'Could not reach the server just now.');
    } finally {
      setBusy(false);
      // Typing scrolls the field to the caret, which cuts the scheme off the start of the address and
      // makes a correct link look broken. Put it back to the beginning once the check has run.
      const field = fieldRef.current;
      if (field) {
        field.blur();
        field.scrollLeft = 0;
      }
    }
  };

  const clean = result && result.reasons.length === 0;

  return (
    <div className={'fixed inset-0 z-[60] flex flex-col overflow-y-auto ' + (isDark ? 'bg-[#0d0d0d] text-neutral-100' : 'bg-slate-50 text-neutral-900')}>
      <div className="flex items-center gap-3 px-4 pt-4">
        <button onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'} className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10">
          <X className="w-5 h-5" />
        </button>
        <h1 className="flex-1 text-center text-[17px] font-semibold pe-9">{ar ? 'افحص رابط' : 'Check a link'}</h1>
      </div>

      <div className="px-4 pt-4 pb-10 space-y-4">
        <p className={'text-[12.5px] leading-relaxed px-1 ' + muted}>
          {ar
            ? 'الصق رابط قبل ما تفتحه، وأنا أقولك هو إيه وكل حاجة مريبة فيه. الفحص ده بيمسك أغلب التصيّد، مش كله.'
            : 'Paste a link before you open it, and this says what it is and everything suspicious about it. It catches most phishing, not all of it.'}
        </p>

        <div className={card + ' p-3 flex items-center gap-2'}>
          <Link2 className={'w-4 h-4 shrink-0 ' + muted} />
          <input
            ref={fieldRef}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void run(); }}
            placeholder={ar ? 'https://…' : 'https://…'}
            dir="ltr"
            className="flex-1 bg-transparent outline-none text-[14px]"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
          />
          <button
            onClick={() => void run()}
            disabled={busy || !url.trim()}
            className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-slate-900 text-white dark:bg-white dark:text-black disabled:opacity-40 flex items-center gap-1.5"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {ar ? 'افحص' : 'Check'}
          </button>
        </div>

        {error && <p className="text-[13px] px-1" style={{ color: '#ef4444' }}>{error}</p>}

        {result && (
          <div className="space-y-3">
            <div className={card + ' p-4'}>
              <div className="flex items-start gap-2">
                {clean
                  ? <ShieldQuestion className="w-5 h-5 shrink-0 mt-0.5" style={{ color: '#f59e0b' }} />
                  : <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" style={{ color: '#ef4444' }} />}
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold">
                    {clean
                      ? (ar ? 'مفيش علامات مريبة في الفحص ده' : 'No warning signs in this check')
                      : (ar ? `${result.reasons.length} حاجة تستاهل الحذر` : `${result.reasons.length} thing${result.reasons.length === 1 ? '' : 's'} worth being careful about`)}
                  </p>
                  <p className={'text-[12.5px] mt-1 break-all ' + muted}>{result.finalUrl}</p>
                  {result.title && <p className={'text-[12.5px] mt-1 ' + muted}>{result.title}</p>}
                </div>
              </div>
            </div>

            {result.reasons.length > 0 && (
              <div className={card + ' divide-y divide-black/5 dark:divide-white/10'}>
                {result.reasons.map((r, i) => (
                  <div key={r.code + i} className="p-4">
                    <p className="text-[12.5px] font-semibold" style={{ color: '#f87171' }}>{r.label}</p>
                    <p className="text-[13.5px] leading-relaxed mt-1">{r.detail}</p>
                  </div>
                ))}
              </div>
            )}

            {result.chain.length > 1 && (
              <div className={card + ' p-4'}>
                <p className="text-[12px] font-semibold mb-2">{ar ? 'المسار' : 'Where it went'}</p>
                <ol className={'text-[12px] space-y-1 break-all ' + muted}>
                  {result.chain.map((hop, i) => <li key={hop + i}>{i + 1}. {hop}</li>)}
                </ol>
              </div>
            )}

            <div className={card + ' p-4'}>
              <p className="text-[12px] font-semibold mb-2">{ar ? 'اللي الفحص ده مايعرفهوش' : 'What this check cannot know'}</p>
              <ul className={'text-[12.5px] leading-relaxed space-y-1.5 list-disc ps-4 ' + muted}>
                {result.limits.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
