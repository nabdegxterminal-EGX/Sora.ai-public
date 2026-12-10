import React, { useEffect, useRef, useState } from 'react';
import { Copy, MessageSquare, Send, Users } from 'lucide-react';
import { labGet, labPost } from '../../lib/labs';
import { PanelTitle, T, btn, btnPrimary, card, ErrorLine, field, hint, label } from './ui';

interface Msg {
  id: string;
  user_id: string;
  name: string;
  body: string;
  created_at: number;
}

// A chat two people can share: one opens a room, sends the code, both talk in it.
export const CollabPanel: React.FC = () => {
  const [code, setCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [title, setTitle] = useState('');
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const lastSeen = useRef(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  const create = async () => {
    setError('');
    try {
      const data = await labPost<{ code: string; title: string }>('/api/labs/collab', { title: title || 'Shared chat' });
      setCode(data.code);
      setMessages([]);
      lastSeen.current = 0;
      setStatus(T('Room open. Send the code to whoever you want in.', 'الغرفة مفتوحة. ابعت الكود للي عايزه معاك.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open a room.');
    }
  };

  const join = async (value: string) => {
    const clean = value.trim().toUpperCase();
    if (clean.length < 4) return;
    setError('');
    try {
      const data = await labGet<{ code: string; title: string; messages: Msg[] }>('/api/labs/collab/' + clean);
      setCode(data.code);
      setMessages(data.messages || []);
      lastSeen.current = (data.messages || []).reduce((max, m) => Math.max(max, m.created_at), 0);
      setStatus(T('Joined.', 'دخلت.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No room with that code.');
    }
  };

  useEffect(() => {
    if (!code) return;
    let alive = true;
    const tick = async () => {
      try {
        const data = await labGet<{ messages: Msg[] }>('/api/labs/collab/' + code + '?since=' + lastSeen.current);
        if (!alive || !data.messages || data.messages.length === 0) return;
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const fresh = (data.messages || []).filter((m) => !seen.has(m.id));
          return fresh.length ? [...prev, ...fresh] : prev;
        });
        lastSeen.current = data.messages.reduce((max, m) => Math.max(max, m.created_at), lastSeen.current);
      } catch {
        /* keep polling quietly */
      }
    };
    tick();
    const timer = window.setInterval(tick, 2500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [code]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length]);

  const send = async () => {
    if (!code || !text.trim()) return;
    const body = text.trim();
    setText('');
    try {
      await labPost('/api/labs/collab/' + code, { text: body });
      const data = await labGet<{ messages: Msg[] }>('/api/labs/collab/' + code + '?since=' + lastSeen.current);
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...(data.messages || []).filter((m) => !seen.has(m.id))];
      });
      lastSeen.current = (data.messages || []).reduce((max, m) => Math.max(max, m.created_at), lastSeen.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Message did not send.');
      setText(body);
    }
  };

  return (
    <div className="space-y-3">
      <div className={card}>
        <PanelTitle
          title={T('Shared chat', 'شات مشترك')}
          subtitle={T(
            'Open a room and send the code, or join one someone sent you. Messages refresh every couple of seconds.',
            'افتح غرفة وابعت الكود، أو ادخل غرفة حد بعتلك كودها. الرسائل بتتحدث كل ثانيتين تقريبًا.',
          )}
        />

        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={T('Room name (optional)', 'اسم الغرفة (اختياري)')} className={field} dir="auto" />
            <button type="button" className={btnPrimary} onClick={create}>
              <Users className="w-3.5 h-3.5 inline me-1" />
              {T('Open a room', 'افتح غرفة')}
            </button>
          </div>
          <div className="flex flex-col gap-2">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder={T('Room code', 'كود الغرفة')}
              className={field}
              dir="ltr"
            />
            <button type="button" className={btn} onClick={() => join(joinCode)}>
              {T('Join', 'دخول')}
            </button>
          </div>
        </div>

        <ErrorLine text={error} />
        {status ? <p className={hint + ' mt-2'}>{status}</p> : null}

        {code ? (
          <div className="mt-3 flex items-center gap-2">
            <span className={label}>{T('Code', 'الكود')}</span>
            <span className="px-2 py-1 rounded-md bg-slate-100 dark:bg-black/50 font-mono text-sm tracking-widest text-slate-900 dark:text-neutral-100">{code}</span>
            <button
              type="button"
              className={btn}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(code);
                  setStatus(T('Code copied.', 'الكود اتنسخ.'));
                } catch {
                  setStatus(T('Copy failed.', 'النسخ فشل.'));
                }
              }}
            >
              <Copy className="w-3 h-3 inline me-1" /> {T('Copy', 'نسخ')}
            </button>
          </div>
        ) : null}
      </div>

      {code ? (
        <div className={card}>
          <div ref={listRef} className="max-h-[45vh] overflow-y-auto space-y-2 pe-1">
            {messages.length === 0 ? <p className={hint}>{T('No messages yet.', 'لسه مفيش رسائل.')}</p> : null}
            {messages.map((m) => (
              <div key={m.id} className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-black/30 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-neutral-400">{m.name}</span>
                  <span className="text-[10px] font-mono text-slate-400 dark:text-neutral-600">
                    {new Date(m.created_at * 1000).toLocaleTimeString()}
                  </span>
                </div>
                <p className="mt-1 text-[12px] leading-relaxed whitespace-pre-wrap text-slate-800 dark:text-neutral-200 select-text" dir="auto">
                  {m.body}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-3 flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') send();
              }}
              placeholder={T('Message', 'رسالة')}
              className={field}
              dir="auto"
            />
            <button type="button" className={btnPrimary + ' shrink-0'} onClick={send} disabled={!text.trim()}>
              <Send className="w-3.5 h-3.5 inline" />
            </button>
          </div>
          <p className={hint + ' mt-2 inline-flex items-center gap-1'}>
            <MessageSquare className="w-3 h-3" /> {T('Anyone with the code can read and post here.', 'أي حد معاه الكود يقدر يقرأ ويكتب هنا.')}
          </p>
        </div>
      ) : null}
    </div>
  );
};
