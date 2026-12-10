import React, { useEffect, useMemo, useState } from 'react';
import { AlertOctagon, ExternalLink, RefreshCw, Siren } from 'lucide-react';
import { labGet } from '../../lib/labs';
import { PanelTitle, T, btn, card, ErrorLine, field, hint, label } from './ui';

interface CveItem {
  id: string;
  title: string;
  severity: string;
  score: number | null;
  published: string;
  kev: boolean;
  url: string;
}

const TONE: Record<string, string> = {
  critical: 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400',
  high: 'border-orange-500/40 bg-orange-500/10 text-orange-600 dark:text-orange-400',
  medium: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  low: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  exploited: 'border-red-600/50 bg-red-600/15 text-red-600 dark:text-red-400',
  unknown: 'border-slate-300/60 bg-slate-100/60 text-slate-600 dark:border-neutral-700 dark:bg-black/30 dark:text-neutral-300',
};

// Threat intel board: what was published this week, and what attackers are already using.
export const CvePanel: React.FC = () => {
  const [items, setItems] = useState<CveItem[]>([]);
  const [source, setSource] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadedAt, setLoadedAt] = useState('');

  const load = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await labGet<{ items: CveItem[]; source: string; cached: boolean }>('/api/labs/cve');
      setItems(data.items || []);
      setSource(data.source || '');
      setLoadedAt(new Date().toLocaleTimeString());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the feed.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) => (item.id + ' ' + item.title + ' ' + item.severity).toLowerCase().includes(needle));
  }, [items, query]);

  const exploited = items.filter((i) => i.kev).length;

  return (
    <div className="space-y-3">
      <div className={card}>
        <PanelTitle
          title={T('Threat intel board', 'لوحة التهديدات')}
          subtitle={T(
            'Newest CVEs from NVD, plus the vulnerabilities CISA says are being exploited right now. Refreshes hourly.',
            'أحدث ثغرات من NVD، وكمان اللي CISA بتقول إنها مستغلة فعلاً دلوقتي. بتتحدث كل ساعة.',
          )}
        />

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={T('Filter by CVE, product or severity', 'فلتر برقم الثغرة أو المنتج أو الخطورة')}
            className={field}
            dir="auto"
          />
          <button type="button" className={btn + ' shrink-0'} onClick={load} disabled={busy}>
            <RefreshCw className={'w-3 h-3 inline me-1 ' + (busy ? 'animate-spin' : '')} />
            {T('Refresh', 'تحديث')}
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className={label + ' inline-flex items-center gap-1'}>
            <Siren className="w-3 h-3 text-red-500" /> {exploited} {T('being exploited', 'مستغلة فعلاً')}
          </span>
          <span className={label}>{source}</span>
          {loadedAt ? <span className={label}>{T('as of', 'حتى')} {loadedAt}</span> : null}
        </div>

        <ErrorLine text={error} />
      </div>

      <div className="space-y-2">
        {filtered.map((item) => (
          <a
            key={item.id + item.published}
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className={
              'block rounded-xl border px-3 py-2 transition-colors hover:bg-slate-50 dark:hover:bg-neutral-900 ' +
              (TONE[item.severity] || TONE.unknown)
            }
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono font-semibold inline-flex items-center gap-1">
                {item.kev ? <AlertOctagon className="w-3 h-3" /> : null}
                {item.id}
              </span>
              <span className="text-[10px] font-mono uppercase tracking-wider">
                {item.kev ? T('exploited', 'مستغلة') : item.severity}
                {item.score !== null ? ' · ' + item.score : ''}
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-700 dark:text-neutral-300">{item.title}</p>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-[10px] font-mono opacity-70">{item.published}</span>
              <ExternalLink className="w-3 h-3 opacity-60" />
            </div>
          </a>
        ))}
        {filtered.length === 0 && !busy ? (
          <p className={hint}>{T('Nothing matches that filter.', 'مفيش حاجة مطابقة للفلتر.')}</p>
        ) : null}
      </div>
    </div>
  );
};
