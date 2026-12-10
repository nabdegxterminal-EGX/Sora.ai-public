import React from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { langIsAr } from '../lib/appI18n';

interface Props {
  isDark: boolean;
  onClose: () => void;
}

/**
 * App language: the app preview card, the automatic option, then the full list, the same shape as
 * the reference screen. Choosing a language writes the same `lang` cookie the rest of the app reads.
 */
export default function LanguageView({ isDark, onClose }: Props) {
  const ar = langIsAr();
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const card = 'rounded-2xl border overflow-hidden ' + (isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200');
  const row = 'w-full flex items-center justify-between gap-3 px-4 py-3.5 text-[14px] cursor-pointer';
  const sep = ' border-b ' + (isDark ? 'border-neutral-800' : 'border-neutral-100');
  const label = (ar ? 'text-right' : 'text-left') + ' text-[12px] font-medium ' + muted + ' px-4 pb-2';

  const auto = (() => {
    try { return !/(?:^|;\s*)lang=/.test(document.cookie); } catch { return true; }
  })();

  const choose = (lang: 'ar' | 'en' | 'auto') => {
    if (lang === 'auto') {
      document.cookie = 'lang=; Path=/; Max-Age=0; SameSite=Lax';
    } else {
      document.cookie = `lang=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`;
    }
    window.location.reload();
  };

  return (
    <div className={'fixed inset-0 z-50 flex flex-col overflow-y-auto ' + (isDark ? 'bg-[#0d0d0d] text-neutral-100' : 'bg-slate-50 text-neutral-900')}>
      <div className="flex items-center gap-3 px-4 pt-4">
        <button onClick={onClose} aria-label={ar ? 'رجوع' : 'Back'} className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10">
          <ArrowRight className={'w-5 h-5 ' + (isDark ? 'text-neutral-200' : 'text-neutral-700')} />
        </button>
        <h1 className="flex-1 text-center text-[17px] font-semibold pe-9">{ar ? 'لغة التطبيق' : 'App language'}</h1>
      </div>

      <div className="px-4 pt-5 pb-10 space-y-5">
        <div className={'rounded-2xl border p-5 flex flex-col items-center gap-2 ' + (isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200')}>
          <div className={'w-12 h-12 rounded-2xl flex items-center justify-center text-[18px] font-bold ' + (isDark ? 'bg-white text-black' : 'bg-neutral-900 text-white')}>S</div>
          <span className="text-[14px] font-semibold">Sora</span>
        </div>

        <div>
          <p className={label}>{ar ? 'اللغات المقترحة' : 'Suggested'}</p>
          <div className={card}>
            <button onClick={() => choose('auto')} className={row}>
              <span>{ar ? 'الإعداد التلقائي للنظام' : 'Automatic (system)'}</span>
              {auto && <Check className="w-4 h-4" style={{ color: '#3b82f6' }} />}
            </button>
          </div>
        </div>

        <div>
          <p className={label}>{ar ? 'جميع اللغات' : 'All languages'}</p>
          <div className={card}>
            <button onClick={() => choose('ar')} className={row + sep}>
              <span>العربية</span>
              {!auto && ar && <Check className="w-4 h-4" style={{ color: '#3b82f6' }} />}
            </button>
            <button onClick={() => choose('en')} className={row}>
              <span>English</span>
              {!auto && !ar && <Check className="w-4 h-4" style={{ color: '#3b82f6' }} />}
            </button>
          </div>
        </div>

        <p className={'text-[11px] px-2 ' + muted}>
          {ar ? 'سورا فيها لغتين دلوقتي: العربية والإنجليزي.' : 'Sora has two languages today: Arabic and English.'}
        </p>
      </div>
    </div>
  );
}
