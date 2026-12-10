import React from 'react';
import { ArrowRight, Monitor, Moon, Sun } from 'lucide-react';
import { langIsAr } from '../lib/appI18n';

export type ThemeMode = 'light' | 'dark' | 'system';

interface Props {
  isDark: boolean;
  mode: ThemeMode;
  onMode: (mode: ThemeMode) => void;
  fontScale: number;
  onFontScale: (scale: number) => void;
  onClose: () => void;
}

/**
 * Appearance: the theme choices as square cards, then the text size slider with a live preview,
 * the same shape as the reference screen.
 */
export default function AppearanceView({ isDark, mode, onMode, fontScale, onFontScale, onClose }: Props) {
  const ar = langIsAr();
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const card = 'rounded-2xl border ' + (isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200');

  const options: Array<{ id: ThemeMode; label: string; Icon: typeof Sun }> = [
    { id: 'light', label: ar ? 'فاتح' : 'Light', Icon: Sun },
    { id: 'dark', label: ar ? 'غامق' : 'Dark', Icon: Moon },
    { id: 'system', label: ar ? 'نظام' : 'System', Icon: Monitor },
  ];

  return (
    <div className={'fixed inset-0 z-50 flex flex-col overflow-y-auto ' + (isDark ? 'bg-[#0d0d0d] text-neutral-100' : 'bg-slate-50 text-neutral-900')}>
      <div className="flex items-center gap-3 px-4 pt-4">
        <button onClick={onClose} aria-label={ar ? 'رجوع' : 'Back'} className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10">
          <ArrowRight className={'w-5 h-5 ' + (isDark ? 'text-neutral-200' : 'text-neutral-700')} />
        </button>
        <h1 className="flex-1 text-center text-[17px] font-semibold pe-9">{ar ? 'المظهر' : 'Appearance'}</h1>
      </div>

      <div className="px-4 pt-5 pb-10 space-y-5">
        <div className="grid grid-cols-3 gap-3">
          {options.map(({ id, label, Icon }) => {
            const active = mode === id;
            return (
              <button
                key={id}
                onClick={() => onMode(id)}
                className={'flex flex-col items-center gap-2 py-5 rounded-2xl border transition-colors ' +
                  (active
                    ? (isDark ? 'bg-white text-black border-white' : 'bg-neutral-900 text-white border-neutral-900')
                    : (isDark ? 'bg-neutral-900 text-neutral-300 border-neutral-800' : 'bg-white text-neutral-700 border-neutral-200'))}
                aria-pressed={active}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[12px] font-medium">{label}</span>
              </button>
            );
          })}
        </div>

        <div>
          <p className={'text-[12px] font-medium px-4 pb-2 ' + muted}>{ar ? 'حجم النص' : 'Text size'}</p>
          <div className={'rounded-2xl border p-4 ' + (isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200')}>
            <input
              type="range"
              min={0.9}
              max={1.3}
              step={0.05}
              value={fontScale}
              onChange={(e) => onFontScale(Number(e.target.value))}
              className="w-full accent-current"
              aria-label={ar ? 'حجم النص' : 'Text size'}
            />
            <div className="mt-4 space-y-2">
              <div className={'self-end ms-auto max-w-[80%] rounded-[18px] px-3 py-2 text-[13px] ' + (isDark ? 'bg-[#1f1f1f] text-neutral-100' : 'bg-[#ececec] text-neutral-900')}>
                {ar ? 'دي معاينة لحجم النص.' : 'This is a preview of the text size.'}
              </div>
              <p className={'text-[13px] leading-relaxed ' + (isDark ? 'text-neutral-200' : 'text-neutral-800')}>
                {ar ? 'كل الكلام في التطبيق هيتكبر أو يتصغر مع السلايدر.' : 'Everything in the app grows or shrinks with this slider.'}
              </p>
            </div>
          </div>
        </div>

        <p className={'text-[11px] px-2 ' + muted}>
          {ar ? 'سورا فيها فاتح وغامق ونظام. الثيم المخصص مش موجود.' : 'Sora has light, dark and system. A custom accent theme does not exist yet.'}
        </p>
      </div>
    </div>
  );
}
