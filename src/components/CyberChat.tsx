import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Copy, Loader2, ShieldCheck } from 'lucide-react';

// Cyber: the owner's security thread. It is shaped like the normal chat on purpose — the same bubbles,
// the same composer at the bottom, the same scrolling — but it is its own thread and it runs on the
// strongest models instead of the normal chain. The server refuses anyone who is not the owner.


/**
 * The same reading rules the normal chat uses, small enough to keep here: fenced code becomes a bordered
 * block, **bold** and `code` are marked up, and a line starting with # is a heading. Nothing is
 * injected as HTML: the model's text is only ever split into spans.
 */
function renderInline(text: string, keyBase: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  // Arabic runs into Latin words: an identifier, a tool name, a header. Left to the bidi algorithm the
  // Latin tail jumps to the end of the line and the sentence reads broken, so every Latin run is marked
  // as its own left-to-right island inside the Arabic paragraph.
  const plain = (chunk: string) => {
    // A stray backtick left over from an unpaired one is dropped rather than printed: inside a fence
    // the text is untouched, so a real shell backtick never passes through here.
    const bits = chunk.replace(/`/g, '').split(/([A-Za-z][A-Za-z0-9_.\/:+#-]*)/g);
    return bits.map((bit, bi) =>
      /^[A-Za-z]/.test(bit) ? (
        <bdi key={`${keyBase}-d${i}-${bi}`} dir="ltr">{bit}</bdi>
      ) : (
        bit
      ),
    );
  };
  while ((m = pattern.exec(text))) {
    if (m.index > last) nodes.push(...plain(text.slice(last, m.index)));
    const token = m[0];
    if (token.startsWith('**')) {
      nodes.push(<strong key={`${keyBase}-b${i++}`} className="font-semibold">{plain(token.slice(2, -2))}</strong>);
    } else {
      nodes.push(
        <code key={`${keyBase}-c${i++}`} className="rounded bg-black/10 dark:bg-white/10 px-1 py-0.5 text-[13px]" dir="ltr">
          {token.slice(1, -1)}
        </code>,
      );
    }
    last = m.index + token.length;
  }
  if (last < text.length) nodes.push(...plain(text.slice(last)));
  return nodes;
}

function renderAnswer(text: string, isDark: boolean, id: string): React.ReactNode[] {
  let source = String(text || '');
  // A reply can stop inside a code block: close it so the rest is code instead of a printed fence.
  if ((source.match(/```/g) || []).length % 2 === 1) source += '\n```';
  const parts = source.split(/(```[\s\S]*?```)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('```') && part.endsWith('```')) {
      const body = part.replace(/^```[a-zA-Z0-9+#-]*\n?/, '').replace(/```$/, '');
      return (
        <div key={`${id}-${idx}`} className={'my-3 rounded-2xl border overflow-x-auto ' + (isDark ? 'border-neutral-800 bg-[#0d0d0d]' : 'border-neutral-200 bg-white')}>
          <pre className="p-3 font-mono text-[12px] leading-relaxed text-left" dir="ltr">
            <code>{body.replace(/\n$/, '')}</code>
          </pre>
        </div>
      );
    }
    return (
      <div key={`${id}-${idx}`} dir="auto" className="whitespace-pre-wrap leading-relaxed">
        {part.split('\n').map((line, li) => {
          const heading = /^#{1,6}\s+(.*)$/.exec(line);
          if (heading) {
            return (
              <div key={`${id}-${idx}-h${li}`} className="mt-3 mb-1 text-[15px] font-semibold">
                {renderInline(heading[1], `${id}-${idx}-h${li}`)}
              </div>
            );
          }
          return (
            <div key={`${id}-${idx}-l${li}`} className={line.trim() ? '' : 'h-2'}>
              {renderInline(line, `${id}-${idx}-l${li}`)}
            </div>
          );
        })}
      </div>
    );
  });
}

interface Msg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
}

interface Props {
  isDark: boolean;
  ar: boolean;
}

const CyberChat: React.FC<Props> = ({ isDark, ar }) => {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, busy]);

  const send = async () => {
    const q = input.trim();
    if (!q || busy) return;
    setBusy(true);
    setError('');
    setInput('');
    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', content: q }]);
    try {
      const res = await fetch('/api/cyber/ask', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: q, history }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || (ar ? 'مفيش رد.' : 'Nothing came back.'));
      setMessages((prev) => [...prev, { id: `a-${Date.now()}`, role: 'assistant', content: String(data.reply || ''), model: String(data.model || '') }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-[70vh]">
      <div className={'flex items-center gap-2 pb-3 ' + (isDark ? 'text-neutral-300' : 'text-neutral-600')}>
        <ShieldCheck className="w-4 h-4" />
        <span className="text-[13px] font-medium">{ar ? 'سايبر' : 'Cyber'}</span>
        <span className="text-[11px] opacity-70">{ar ? 'أمن سيبراني — ليك انت بس' : 'Cybersecurity, owner only'}</span>
      </div>

      {/* The thread: same bubbles as the normal chat, its own history. */}
      <div className="flex-1 overflow-y-auto space-y-4 pb-4">
        {messages.length === 0 ? (
          <p className={'text-[14px] ' + (isDark ? 'text-neutral-400' : 'text-neutral-500')}>
            {ar ? 'اسأل عن ثغرة، أداة، تحليل، أو دفاع.' : 'Ask about a vulnerability, a tool, analysis or defence.'}
          </p>
        ) : null}
        {messages.map((m) => (
          <div key={m.id} className={'flex msg-in ' + (m.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div className={'flex-1 min-w-0 ' + (m.role === 'user' ? 'max-w-[80%] flex flex-col items-end' : 'max-w-[90%]')}>
              {m.role === 'assistant' && m.model ? (
                <div className={'mb-1 flex items-center gap-2 text-[10.5px] ' + (isDark ? 'text-neutral-500' : 'text-neutral-400')}>
                  <span>{m.model}</span>
                  <button onClick={() => navigator.clipboard?.writeText(m.content)} className="inline-flex items-center gap-1">
                    <Copy className="w-3 h-3" />
                    {ar ? 'انسخ' : 'Copy'}
                  </button>
                </div>
              ) : null}
              <div
                className={
                  'text-[15px] leading-[1.65] select-text break-words [overflow-wrap:anywhere] ' +
                  (m.role === 'user'
                    ? `rounded-[18px] px-4 py-3 ${isDark ? 'bg-[#1f1f1f] text-slate-100' : 'bg-[#ececec] text-slate-900'}`
                    : isDark ? 'text-slate-200' : 'text-slate-800')
                }
              >
                {m.role === 'assistant' ? renderAnswer(m.content, isDark, m.id) : m.content}
              </div>
            </div>
          </div>
        ))}
        {busy ? (
          <div className="flex justify-start">
            <div className={'inline-flex items-center gap-2 text-[13px] ' + (isDark ? 'text-neutral-400' : 'text-neutral-500')}>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {ar ? 'بيفكر...' : 'Thinking...'}
            </div>
          </div>
        ) : null}
        {error ? <p className="text-[13px] text-red-500">{error}</p> : null}
        <div ref={endRef} />
      </div>

      {/* The composer, at the bottom like the normal chat. */}
      <div className={'sticky bottom-0 pt-2 ' + (isDark ? 'bg-[#0d0d0d]' : 'bg-white')}>
        <div className={'flex items-end gap-2 rounded-[22px] border px-3 py-2 ' + (isDark ? 'border-neutral-800 bg-neutral-900' : 'border-neutral-200 bg-neutral-50')}>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            rows={1}
            placeholder={ar ? 'اكتب سؤالك...' : 'Ask anything...'}
            className={'flex-1 resize-none bg-transparent text-[15px] outline-none ' + (isDark ? 'text-neutral-100 placeholder-neutral-500' : 'text-neutral-900 placeholder-neutral-400')}
          />
          <button
            onClick={send}
            disabled={busy || !input.trim()}
            aria-label={ar ? 'ابعت' : 'Send'}
            className={'grid place-items-center w-9 h-9 rounded-full disabled:opacity-40 ' + (isDark ? 'bg-white text-black' : 'bg-neutral-900 text-white')}
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUp className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CyberChat;
