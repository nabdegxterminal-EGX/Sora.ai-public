import React from 'react';
import { langIsAr } from '../../lib/appI18n';

// Shared look for every Labs panel, so the new tools match the rest of Sora.

export const AR = langIsAr();
export const T = (en: string, ar: string) => (AR ? ar : en);

export const card = 'rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 p-4 sm:p-5';
export const field =
  'w-full rounded-xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-black/40 px-3 py-2 text-xs font-mono text-slate-900 dark:text-neutral-100 outline-none focus:border-slate-500 dark:focus:border-neutral-400 select-text';
export const btn =
  'px-3 py-1.5 rounded-lg border border-slate-300 dark:border-neutral-700 bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-xs font-mono text-slate-800 dark:text-neutral-200 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';
export const btnPrimary =
  'px-3 py-1.5 rounded-lg border border-red-500/40 bg-red-600/15 hover:bg-red-600/25 text-xs font-mono text-red-600 dark:text-red-400 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';
export const label = 'text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-neutral-400';
export const hint = 'text-[11px] leading-relaxed text-slate-500 dark:text-neutral-400';

export function PanelTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-3">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">{title}</h3>
      {subtitle ? <p className={hint + ' mt-1'}>{subtitle}</p> : null}
    </div>
  );
}

export function ErrorLine({ text }: { text: string }) {
  if (!text) return null;
  return <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-600 dark:text-red-400">{text}</div>;
}

export function NoteLine({ text }: { text: string }) {
  if (!text) return null;
  return <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-400">{text}</div>;
}

export function CopyInline({ text }: { text: string }) {
  const [done, setDone] = React.useState(false);
  return (
    <button
      type="button"
      className={btn + ' shrink-0'}
      disabled={!text}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {done ? T('Copied', 'تم النسخ') : T('Copy', 'نسخ')}
    </button>
  );
}
