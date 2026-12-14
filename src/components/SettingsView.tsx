import React, { useEffect, useState } from 'react';
import { ChevronRight, Download, Globe, Languages, LogOut, MessageSquare, Moon, RefreshCw, Smartphone, Sparkles, Sun, Trash2, X } from 'lucide-react';
import { RELEASE } from '../release';
import { langIsAr } from '../lib/appI18n';

interface Props {
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenAppearance?: () => void;
  onOpenLanguage?: () => void;
  onClose: () => void;
  onSignOut?: () => void;
  onOpenFeedback?: () => void;
  email?: string;
  version?: string;
  modelPreference?: 'groq' | 'gemini' | 'agent' | 'pollinations';
  onModelPreference?: (id: 'groq' | 'gemini' | 'agent' | 'pollinations') => void;
  webSearch?: boolean;
  onWebSearch?: (on: boolean) => void;
}

/**
 * Settings, in the same shape as the app's screen: the account card first, then one rounded card
 * per section with a leading icon and a trailing value or chevron, a red sign-out card, and the
 * version centred at the bottom. Only rows that really do something.
 */
export default function SettingsView({ isDark, onToggleTheme, onOpenAppearance, onOpenLanguage, onClose, onSignOut, onOpenFeedback, email, version, modelPreference, onModelPreference, webSearch, onWebSearch }: Props) {
  const ar = langIsAr();
  const [note, setNote] = useState('');
  const [licences, setLicences] = useState(false);
  const [apk, setApk] = useState<{ version?: string; versionCode?: number; bytes?: number; url?: string } | null>(null);
  const [updateNote, setUpdateNote] = useState('');

  // The download card shows the version and size the build actually published, never a hand-typed one.
  useEffect(() => {
    let alive = true;
    fetch('/sora-apk.json', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive && d) setApk(d); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const apkSize = apk?.bytes ? (apk.bytes / (1024 * 1024)).toFixed(1) + ' MB' : '';

  const setLang = (lang: 'ar' | 'en') => {
    document.cookie = `lang=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`;
    window.location.reload();
  };

  const clearLocal = () => {
    try {
      localStorage.removeItem('sora_pinned_chats');
      localStorage.removeItem('sora_projects');
      localStorage.removeItem('sora_theme');
    } catch {
      // storage may be unavailable
    }
    setNote(ar ? 'اتمسحت البيانات المحلية' : 'Local data cleared');
  };

  const modelLabel = (id: 'groq' | 'gemini' | 'agent' | 'pollinations') => {
    if (id === 'gemini') return ar ? 'خبير' : 'Expert';
    if (id === 'agent') return ar ? 'وكيل' : 'Agent';
    return ar ? 'سريع' : 'Fast';
  };

  const card = 'rounded-2xl overflow-hidden ' + (isDark ? 'bg-neutral-900' : 'bg-white');
  const rowBase = 'w-full flex items-center gap-3 px-4 min-h-[52px] py-3 text-[14px] cursor-pointer transition-colors';
  const rowHover = isDark ? ' hover:bg-white/5' : ' hover:bg-black/5';
  const sep = 'border-b ' + (isDark ? 'border-white/10' : 'border-black/5');
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const header = (ar ? 'text-right' : 'text-left') + ' text-[11px] font-medium tracking-wide ' + muted + ' px-4 pb-2';
  const icon = 'w-[19px] h-[19px] shrink-0 ' + muted;
  const chevron = 'w-4 h-4 shrink-0 ' + muted;
  const value = 'text-[13px] ' + muted;

  return (
    <div className={'fixed inset-0 z-50 flex flex-col overflow-y-auto ' + (isDark ? 'bg-[#0d0d0d] text-neutral-100' : 'bg-slate-50 text-neutral-900')}>
      <div className="flex items-center gap-3 px-4 pt-4">
        <button onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'} className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10">
          <X className={'w-5 h-5 ' + (isDark ? 'text-neutral-200' : 'text-neutral-700')} />
        </button>
        <h1 className="flex-1 text-center text-[17px] font-semibold pe-9">{ar ? 'الإعدادات' : 'Settings'}</h1>
      </div>

      <div className="px-4 pt-4 pb-10 space-y-6">
        {/* The signed-in account, in the same card language as everything below it. */}
        {email && (
          <div className={card + ' flex items-center gap-3 px-4 py-4'}>
            <span className={'w-11 h-11 rounded-full flex items-center justify-center text-[17px] ' + (isDark ? 'bg-white/10' : 'bg-black/5')}>
              {email.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block text-[16px] truncate">{email.split('@')[0]}</span>
              <span className={'block text-[13px] truncate ' + muted}>{email}</span>
            </span>
          </div>
        )}

        {/* App */}
        <div>
          <p className={header}>{ar ? 'تطبيق' : 'App'}</p>
          <div className={card}>
            <button onClick={() => (onOpenAppearance ? onOpenAppearance() : onToggleTheme())} className={rowBase + rowHover + ' ' + sep}>
              {isDark ? <Moon className={icon} /> : <Sun className={icon} />}
              <span className="flex-1 text-start">{ar ? 'المظهر' : 'Appearance'}</span>
              <span className={value}>{isDark ? (ar ? 'غامق' : 'Dark') : (ar ? 'فاتح' : 'Light')}</span>
              <ChevronRight className={chevron + (ar ? ' rotate-180' : '')} />
            </button>
            <button onClick={() => (onOpenLanguage ? onOpenLanguage() : setLang(ar ? 'en' : 'ar'))} className={rowBase + rowHover + ' ' + sep}>
              <Languages className={icon} />
              <span className="flex-1 text-start">{ar ? 'لغة التطبيق' : 'App language'}</span>
              <span className={value}>{ar ? 'العربية' : 'English'}</span>
              <ChevronRight className={chevron + (ar ? ' rotate-180' : '')} />
            </button>
            {onModelPreference && (
              <button
                onClick={() => {
                  const order = ['groq', 'gemini', 'agent'] as const;
                  const at = order.indexOf((modelPreference || 'groq') as 'groq' | 'gemini' | 'agent');
                  onModelPreference(order[(at + 1) % order.length]);
                }}
                className={rowBase + rowHover + ' ' + sep}
              >
                <Sparkles className={icon} />
                <span className="flex-1 text-start">{ar ? 'الوضع الافتراضي' : 'Default mode'}</span>
                <span className={value}>{modelLabel(modelPreference || 'groq')}</span>
                <ChevronRight className={chevron + (ar ? ' rotate-180' : '')} />
              </button>
            )}
            {onWebSearch && (
              <button onClick={() => onWebSearch(!webSearch)} className={rowBase + rowHover}>
                <Globe className={icon} />
                <span className="flex-1 text-start">{ar ? 'البحث في الويب' : 'Web search'}</span>
                <span className={value}>{webSearch ? (ar ? 'مفتوح' : 'On') : (ar ? 'مقفول' : 'Off')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Data and info */}
        <div>
          <p className={header}>{ar ? 'البيانات والمعلومات' : 'Data and info'}</p>
          <div className={card}>
            <button onClick={clearLocal} className={rowBase + rowHover + ' ' + sep}>
              <Trash2 className={icon} />
              <span className="flex-1 text-start">{ar ? 'امسح البيانات المحلية' : 'Clear local data'}</span>
              {note && <span className={value}>{note}</span>}
              <ChevronRight className={chevron + (ar ? ' rotate-180' : '')} />
            </button>
            <button onClick={() => setLicences(!licences)} className={rowBase + rowHover + ' ' + sep}>
              <MessageSquare className={icon} />
              <span className="flex-1 text-start">{ar ? 'تراخيص مفتوحة المصدر' : 'Open-source licences'}</span>
              <ChevronRight className={chevron + (ar ? ' rotate-180' : '')} />
            </button>
            <button
              onClick={() => {
                if (!apk?.versionCode) { setUpdateNote(ar ? 'مش قادر أتأكد دلوقتي' : 'Could not check right now'); return; }
                setUpdateNote(
                  apk.versionCode > RELEASE.versionCode
                    ? (ar ? 'نسخة ' : 'Version ') + apk.version + (ar ? ' متاحة' : ' is available')
                    : (ar ? 'انت على أحدث نسخة' : 'You are on the newest build')
                );
              }}
              className={rowBase + rowHover + ' ' + sep}
            >
              <RefreshCw className={icon} />
              <span className="flex-1 text-start">{ar ? 'اتأكد من التحديثات' : 'Check for updates'}</span>
              {updateNote && <span className={value}>{updateNote}</span>}
              <ChevronRight className={chevron + (ar ? ' rotate-180' : '')} />
            </button>
            <a href="/download/sora.apk" download className={rowBase + rowHover}>
              <Smartphone className={icon} />
              <span className="flex-1 text-start">{ar ? 'نزّل آخر إصدار' : 'Download the latest build'}</span>
              <span className={value}>
                {apk?.version ? (ar ? 'الإصدار ' : 'v') + apk.version : ''}
                {apkSize ? ' · ' + apkSize : ''}
              </span>
              <Download className={chevron} />
            </a>
          </div>
          {licences && (
            <p className={'text-[11px] leading-relaxed px-4 pt-2 ' + muted}>
              {ar
                ? 'Sora مبني على React و Tailwind و lucide، وAndroidX Core و AppCompat و RecyclerView و DrawerLayout، وخدمات Google Play Auth، ومكتبة Kotlin القياسية. كلها مستخدمة تحت رخصة Apache 2.0.'
                : 'Sora is built with React, Tailwind and lucide, AndroidX Core, AppCompat, RecyclerView and DrawerLayout, Google Play services Auth, and the Kotlin standard library. All are used under the Apache License 2.0.'}
            </p>
          )}
        </div>

        {/* Report */}
        {onOpenFeedback && (
          <div className={card}>
            <button onClick={onOpenFeedback} className={rowBase + rowHover}>
              <MessageSquare className={icon} />
              <span className="flex-1 text-start">{ar ? 'الإبلاغ عن مشكلة' : 'Report a problem'}</span>
              <ChevronRight className={chevron + (ar ? ' rotate-180' : '')} />
            </button>
          </div>
        )}

        {/* Sign out is the only destructive row on this screen, so it sits in its own block at the
            bottom, under its own heading and in red, apart from the settings that change nothing. */}
        {onSignOut && (
          <div>
            <p className={header}>{ar ? 'الحساب' : 'Account'}</p>
            <div className={card + ' ring-1 ' + (isDark ? 'ring-red-500/25' : 'ring-red-200')}>
              <button
                onClick={onSignOut}
                className={rowBase + (isDark ? ' hover:bg-red-500/10' : ' hover:bg-red-50')}
                style={{ color: '#ef4444' }}
              >
                <LogOut className="w-[19px] h-[19px] shrink-0" style={{ color: '#ef4444' }} />
                <span className="flex-1 text-start">{ar ? 'تسجيل الخروج' : 'Sign out'}</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-col items-center gap-1.5 pt-2 pb-2">
          <span className={'text-[11px] ' + muted}>{ar ? 'الإصدار' : 'Version'} {version || apk?.version || ''}</span>
        </div>
      </div>
    </div>
  );
}
