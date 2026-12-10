import React, { useEffect, useState } from 'react';
import { Bell, BellRing, Download, Smartphone } from 'lucide-react';
import { PanelTitle, T, btn, btnPrimary, card, hint, label, NoteLine } from './ui';

const REMINDER_KEY = 'sora_ctf_reminder';

interface Reminder {
  enabled: boolean;
  hour: number;
  lastFired: string;
}

function loadReminder(): Reminder {
  try {
    const raw = localStorage.getItem(REMINDER_KEY);
    if (!raw) return { enabled: false, hour: 20, lastFired: '' };
    const parsed = JSON.parse(raw) as Reminder;
    return { enabled: !!parsed.enabled, hour: Number(parsed.hour) || 20, lastFired: parsed.lastFired || '' };
  } catch {
    return { enabled: false, hour: 20, lastFired: '' };
  }
}

function todayKey(): string {
  const now = new Date();
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
}

// PWA controls: install to the home screen and get a daily reminder for the CTF.
export const NotifyPanel: React.FC = () => {
  const [permission, setPermission] = useState<string>(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  const [reminder, setReminder] = useState<Reminder>(() => loadReminder());
  const [note, setNote] = useState('');
  const [installEvent, setInstallEvent] = useState<any>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event);
    };
    window.addEventListener('beforeinstallprompt', handler as EventListener);
    return () => window.removeEventListener('beforeinstallprompt', handler as EventListener);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(REMINDER_KEY, JSON.stringify(reminder));
    } catch {
      /* storage blocked */
    }
  }, [reminder]);

  // While the app is open, fire the reminder once a day at the chosen hour.
  useEffect(() => {
    if (!reminder.enabled || permission !== 'granted') return;
    const timer = window.setInterval(() => {
      const now = new Date();
      const key = todayKey();
      if (now.getHours() === reminder.hour && reminder.lastFired !== key) {
        show('Sora daily challenge', 'A new CTF puzzle is waiting in Labs.');
        setReminder((prev) => ({ ...prev, lastFired: key }));
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [reminder.enabled, reminder.hour, reminder.lastFired, permission]);

  const show = async (title: string, body: string) => {
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      if (registration) {
        await registration.showNotification(title, {
          body,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          tag: 'sora-daily',
        } as NotificationOptions);
        return;
      }
      new Notification(title, { body, icon: '/icon-192.png' });
    } catch {
      setNote(T('The browser refused to show the notification.', 'المتصفح رفض يعرض الإشعار.'));
    }
  };

  const askPermission = async () => {
    if (typeof Notification === 'undefined') {
      setNote(T('This browser has no notification support.', 'المتصفح ده مش بيدعم الإشعارات.'));
      return;
    }
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === 'granted') {
      await show('Sora notifications are on', 'This is a test. Your daily reminder will look like this.');
      setNote('');
    } else {
      setNote(T('Permission was not granted. You can allow it from the site settings in your browser.', 'الإذن مرفوض. تقدر تسمحه من إعدادات الموقع في المتصفح.'));
    }
  };

  const install = async () => {
    if (!installEvent) {
      setNote(
        T(
          'Use your browser menu: "Add to Home screen" (Chrome on Android) or the install icon in the address bar on desktop.',
          'استخدم قائمة المتصفح: "إضافة إلى الشاشة الرئيسية" على أندرويد، أو أيقونة التثبيت في شريط العنوان على الكمبيوتر.',
        ),
      );
      return;
    }
    installEvent.prompt();
    setInstallEvent(null);
  };

  return (
    <div className="space-y-3">
      <div className={card}>
        <PanelTitle
          title={T('Install and notifications', 'التثبيت والإشعارات')}
          subtitle={T(
            'Sora is already a PWA. Install it so it opens full screen, and turn on a daily nudge for the challenge.',
            'سورا أصلًا PWA. ثبّتها تفتح ملء الشاشة، وفعّل تنبيه يومي للتحدي.',
          )}
        />

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btn} onClick={install}>
            <Download className="w-3 h-3 inline me-1" /> {T('Install Sora', 'ثبّت سورا')}
          </button>
          <button type="button" className={btnPrimary} onClick={askPermission} disabled={permission === 'granted'}>
            <BellRing className="w-3 h-3 inline me-1" />
            {permission === 'granted' ? T('Notifications on', 'الإشعارات مفعلة') : T('Turn on notifications', 'فعّل الإشعارات')}
          </button>
          <span className={label + ' inline-flex items-center gap-1'}>
            <Smartphone className="w-3 h-3" /> {permission}
          </span>
        </div>

        <NoteLine text={note} />

        <div className="mt-4 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-black/30 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-neutral-100 inline-flex items-center gap-1">
              <Bell className="w-3.5 h-3.5" /> {T('Daily challenge reminder', 'تنبيه التحدي اليومي')}
            </span>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={reminder.enabled}
                onChange={(e) => setReminder((prev) => ({ ...prev, enabled: e.target.checked }))}
              />
              <span className={label}>{reminder.enabled ? T('on', 'مفعل') : T('off', 'مقفول')}</span>
            </label>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className={label}>{T('At', 'الساعة')}</span>
            <select
              value={reminder.hour}
              onChange={(e) => setReminder((prev) => ({ ...prev, hour: Number(e.target.value) }))}
              className="rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-black/40 px-2 py-1 text-xs font-mono text-slate-900 dark:text-neutral-100"
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00
                </option>
              ))}
            </select>
            <button
              type="button"
              className={btn}
              onClick={() => show('Test notification', 'Sora can reach you here.')}
            >
              {T('Send a test', 'ابعت تجربة')}
            </button>
          </div>
          <p className={hint + ' mt-2'}>
            {T(
              'The reminder fires while Sora is open. A reminder that arrives with the app fully closed needs background push, which is the next step.',
              'التنبيه بيوصل وسورا مفتوح. الإشعار وسورا مقفول تمامًا محتاج push في الخلفية، ودي الخطوة الجاية.',
            )}
          </p>
        </div>
      </div>
    </div>
  );
};
