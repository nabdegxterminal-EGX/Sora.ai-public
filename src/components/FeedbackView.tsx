import React, { useEffect, useState } from 'react';
import { ArrowRight, Star } from 'lucide-react';
import { langIsAr } from '../lib/appI18n';

interface Props {
  isDark: boolean;
  onClose: () => void;
}

interface Item {
  id: string;
  name?: string | null;
  email?: string | null;
  rating: number;
  opinion: string;
  improve: string;
  platform?: string | null;
  version?: string | null;
  created_at: number;
}

/** Feedback: people say what they think of Sora and what should change; the owner can read every entry. */
export default function FeedbackView({ isDark, onClose }: Props) {
  const ar = langIsAr();
  const [tab, setTab] = useState<'send' | 'read'>('send');
  const [rating, setRating] = useState(0);
  const [opinion, setOpinion] = useState('');
  const [improve, setImprove] = useState('');
  const [name, setName] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState<Item[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/feedback', { credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json().catch(() => null);
        return Array.isArray(data?.items) ? (data.items as Item[]) : null;
      })
      .then((list) => {
        if (alive && list) setItems(list);
      })
      .catch(() => {
        // not the owner, or offline: the send tab still works
      });
    return () => {
      alive = false;
    };
  }, []);

  const send = async () => {
    if (sending) return;
    if (opinion.trim().length < 2 && improve.trim().length < 2) {
      setError(ar ? 'اكتب سطرين الأول.' : 'Write a line or two first.');
      return;
    }
    setSending(true);
    setError('');
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, opinion, improve, name, platform: 'web', version: '2.5.0' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(String(data?.error || (ar ? 'مقدرتش أحفظ رأيك.' : 'Could not save your feedback.')));
      setDone(true);
      setOpinion('');
      setImprove('');
      setRating(0);
      setName('');
      if (items) {
        const res2 = await fetch('/api/feedback', { credentials: 'same-origin' });
        const data2 = await res2.json().catch(() => null);
        if (Array.isArray(data2?.items)) setItems(data2.items as Item[]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : ar ? 'مقدرتش أحفظ رأيك.' : 'Could not save your feedback.');
    } finally {
      setSending(false);
    }
  };

  const card = isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const label = (ar ? 'text-right' : 'text-left') + ' text-[12px] font-medium ' + muted + ' px-1 pb-2';
  const field =
    'w-full rounded-2xl border px-4 py-3 text-[14px] outline-none resize-none ' +
    (isDark ? 'bg-neutral-900 border-neutral-800 text-neutral-100 placeholder-neutral-600' : 'bg-white border-neutral-200 text-neutral-900 placeholder-neutral-400');

  return (
    <div className={'fixed inset-0 z-50 flex flex-col overflow-y-auto ' + (isDark ? 'bg-[#0d0d0d] text-neutral-100' : 'bg-slate-50 text-neutral-900')}>
      <div className="flex items-center gap-3 px-4 pt-4">
        <button onClick={onClose} aria-label={ar ? 'رجوع' : 'Back'} className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10">
          <ArrowRight className={'w-5 h-5 ' + (isDark ? 'text-neutral-200' : 'text-neutral-700')} />
        </button>
        <h1 className="flex-1 text-center text-[17px] font-semibold pe-9">{ar ? 'رأيك في سورا' : 'Feedback'}</h1>
      </div>

      {items && (
        <div className="flex justify-center gap-2 pt-4">
          <button
            onClick={() => setTab('send')}
            className={
              'px-4 py-1.5 rounded-full text-[13px] font-medium ' +
              (tab === 'send' ? (isDark ? 'bg-white text-black' : 'bg-black text-white') : (isDark ? 'bg-neutral-900 text-neutral-300' : 'bg-white text-neutral-600 border border-neutral-200'))
            }
          >
            {ar ? 'اكتب رأيك' : 'Write'}
          </button>
          <button
            onClick={() => setTab('read')}
            className={
              'px-4 py-1.5 rounded-full text-[13px] font-medium ' +
              (tab === 'read' ? (isDark ? 'bg-white text-black' : 'bg-black text-white') : (isDark ? 'bg-neutral-900 text-neutral-300' : 'bg-white text-neutral-600 border border-neutral-200'))
            }
          >
            {ar ? 'الآراء' : 'Opinions'} ({items.length})
          </button>
        </div>
      )}

      <div className="px-4 pt-5 pb-10 space-y-5">
        {tab === 'send' && (
          <>
            <div>
              <p className={label}>{ar ? 'إيه رأيك في سورا لحد دلوقتي؟' : 'How is Sora so far?'}</p>
              <div className="flex gap-2 px-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    onClick={() => setRating(n === rating ? 0 : n)}
                    aria-label={String(n)}
                    className="p-1"
                  >
                    <Star
                      className={'w-7 h-7 ' + (n <= rating ? 'fill-yellow-400 text-yellow-400' : isDark ? 'text-neutral-600' : 'text-neutral-300')}
                    />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className={label}>{ar ? 'رأيك بالكلام' : 'Your view'}</p>
              <textarea
                value={opinion}
                onChange={(e) => setOpinion(e.target.value)}
                rows={4}
                maxLength={2000}
                placeholder={ar ? 'مثال: سريع والصور حلوة، بس الردود العربية محتاجة تظبيط.' : 'For example: fast and the images are good, but the Arabic replies need work.'}
                className={field}
              />
            </div>

            <div>
              <p className={label}>{ar ? 'عايز يتغير إيه؟' : 'What should change?'}</p>
              <textarea
                value={improve}
                onChange={(e) => setImprove(e.target.value)}
                rows={3}
                maxLength={2000}
                placeholder={ar ? 'مثال: عايز أختار موديل أسرع، والوضع الداكن يفضل ثابت.' : 'For example: let me pick a faster model, and keep dark mode sticky.'}
                className={field}
              />
            </div>

            <div>
              <p className={label}>{ar ? 'اسمك (اختياري)' : 'Your name (optional)'}</p>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                className={field.replace('resize-none', '')}
                placeholder={ar ? 'سيبه فاضي لو مش عايز' : 'Leave it empty if you prefer'}
              />
            </div>

            {error && <p className="text-[12px] text-red-500 px-1">{error}</p>}
            {done && !error && (
              <p className="text-[12px] px-1 text-green-500">{ar ? 'وصل رأيك، شكراً.' : 'Sent. Thank you.'}</p>
            )}

            <button
              onClick={send}
              disabled={sending}
              className={
                'w-full rounded-full py-3 text-[14px] font-semibold disabled:opacity-50 ' +
                (isDark ? 'bg-white text-black' : 'bg-black text-white')
              }
            >
              {sending ? (ar ? 'بيبعت...' : 'Sending...') : ar ? 'ابعت' : 'Send'}
            </button>
            <p className={'text-[11px] px-1 ' + muted}>
              {ar ? 'رأيك بيتحفظ في حسابك على سورا، والمطور بيقراه.' : 'Your feedback is saved to your Sora account and read by the developer.'}
            </p>
          </>
        )}

        {tab === 'read' && items && (
          <>
            {items.length === 0 && <p className={'text-[13px] px-1 ' + muted}>{ar ? 'لسه مفيش آراء.' : 'No feedback yet.'}</p>}
            {items.map((it) => (
              <div key={it.id} className={'rounded-2xl border p-4 ' + card}>
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1 text-yellow-400">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className={'w-3.5 h-3.5 ' + (n <= it.rating ? 'fill-yellow-400' : isDark ? 'text-neutral-700' : 'text-neutral-300')} />
                    ))}
                  </span>
                  <span className={'text-[11px] ' + muted}>{new Date(it.created_at * 1000).toISOString().slice(0, 16).replace('T', ' ')}</span>
                </div>
                {(it.name || it.email) && <p className="text-[13px] font-semibold pt-2">{it.name || it.email}</p>}
                {it.opinion && <p className="text-[13px] whitespace-pre-wrap pt-2">{it.opinion}</p>}
                {it.improve && (
                  <p className="text-[13px] whitespace-pre-wrap pt-2">
                    <span className={'text-[11px] uppercase tracking-wide ' + muted}>{ar ? 'المطلوب تغييره: ' : 'To change: '}</span>
                    {it.improve}
                  </p>
                )}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
