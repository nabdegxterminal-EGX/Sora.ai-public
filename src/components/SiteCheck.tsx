import React, { useState } from 'react';
import { Globe, CheckCircle2, AlertTriangle, XCircle, Info } from 'lucide-react';
import { langIsAr } from '../lib/appI18n';

// Live header and HTTPS check for a domain the user owns. The Worker does the request.

const AR = langIsAr();
const T = (en: string, ar: string) => (AR ? ar : en);

interface Item { id: string; label: string; status: 'pass' | 'warn' | 'fail' | 'info'; value: string; advice: string }
interface Result { host: string; ip: string; score: number; total: number; items: Item[]; note?: string }

const ICON = { pass: CheckCircle2, warn: AlertTriangle, fail: XCircle, info: Info };
const WORD = {
  pass: T('Pass', 'سليم'),
  warn: T('Improve', 'يتحسن'),
  fail: T('Missing', 'ناقص'),
  info: T('Note', 'ملاحظة'),
};

export const SiteCheck: React.FC<{ onAskAssistant?: (prompt: string) => void }> = ({ onAskAssistant }) => {
  const [domain, setDomain] = useState('');
  const [owned, setOwned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  const run = async () => {
    if (busy || !domain.trim() || !owned) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/site-check', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain, owned }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || T('The check failed.', 'الفحص فشل.'));
      else setResult(data as Result);
    } catch {
      setError(T('Could not reach the server. Check your connection.', 'مقدرتش أوصل للسيرفر. اتأكد من الاتصال.'));
    } finally {
      setBusy(false);
    }
  };

  const missing = result ? result.items.filter((i) => i.status === 'fail' || i.status === 'warn') : [];

  return (
    <div className="space-y-3 mb-6" dir={AR ? 'rtl' : 'ltr'}>
      <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-widest text-slate-500 dark:text-neutral-400">
          <Globe className="w-4 h-4" /> {T('Live security check for your domain', 'فحص أمني مباشر لدومينك')}
        </div>
        <p className="text-sm text-slate-700 dark:text-neutral-300">
          {T('Enter a domain you own. Sora reads its HTTPS setup and security headers and lists what is missing.', 'اكتب دومين بتملكه. سورا هتقرأ إعداد HTTPS والـ headers وتقولك إيه الناقص.')}
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            dir="ltr"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && run()}
            placeholder="example.com"
            spellCheck={false}
            className="flex-1 rounded-xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-black/40 px-3 py-2 text-sm font-mono text-slate-900 dark:text-neutral-100 outline-none focus:border-slate-500 dark:focus:border-neutral-400 select-text"
          />
          <button
            type="button"
            onClick={run}
            disabled={busy || !domain.trim() || !owned}
            className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-on-accent text-xs font-mono font-semibold disabled:opacity-40 cursor-pointer"
          >
            {busy ? T('Checking...', 'بيفحص...') : T('Check domain', 'افحص الدومين')}
          </button>
        </div>
        <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-neutral-300 cursor-pointer">
          <input type="checkbox" checked={owned} onChange={(e) => setOwned(e.target.checked)} className="mt-0.5" />
          <span>{T('I own this domain or have permission to test it.', 'أنا مالك الدومين ده أو معايا إذن أفحصه.')}</span>
        </label>
        {error && <div className="text-xs text-slate-600 dark:text-neutral-300">{error}</div>}
      </div>

      {result && (
        <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-sm font-mono font-semibold text-slate-900 dark:text-neutral-100" dir="ltr">{result.host}</div>
            <div className="text-xs font-mono text-slate-600 dark:text-neutral-300">{result.score}/{result.total} {T('checks passed', 'فحوصات سليمة')}</div>
          </div>
          <ul className="space-y-2">
            {result.items.map((it) => {
              const Icon = ICON[it.status];
              return (
                <li key={it.id} className="rounded-xl border border-slate-200 dark:border-neutral-800 p-3 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-neutral-100">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{it.label}</span>
                    <span className="ms-auto font-mono text-[10px] uppercase text-slate-500 dark:text-neutral-400">{WORD[it.status]}</span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-neutral-400 break-all" dir="ltr">{it.value}</div>
                  <div className="mt-1 text-slate-700 dark:text-neutral-300">{it.advice}</div>
                </li>
              );
            })}
          </ul>
          {result.note && <div className="text-[11px] text-slate-500 dark:text-neutral-400">{result.note}</div>}
          {onAskAssistant && missing.length > 0 && (
            <button
              type="button"
              onClick={() => onAskAssistant(`My domain ${result.host} is missing these security items: ${missing.map((m) => m.label).join(', ')}. Show me exactly how to fix each one (nginx, Apache and Cloudflare examples).`)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-neutral-700 bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-xs font-mono text-slate-800 dark:text-neutral-200 cursor-pointer"
            >
              {T('Ask Sora how to fix these', 'اسأل سورا إزاي تصلحهم')}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
