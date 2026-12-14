import React, { useState } from 'react';
import { Loader2, Terminal } from 'lucide-react';

// Coder: the strongest coding model we have, answering in code with no padding. The order of models
// lives on the server; this screen only shows which one answered.

interface Props {
  isDark: boolean;
  ar: boolean;
  cyber?: boolean;
}

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  model?: string;
}

const CoderPanel: React.FC<Props> = ({ isDark, ar, cyber = false }) => {
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const card = isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const field =
    'w-full rounded-2xl border px-4 py-3 text-[14px] outline-none ' +
    (isDark ? 'bg-neutral-950 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900');

  const send = async () => {
    const q = input.trim();
    if (!q || busy) return;
    setBusy(true);
    setError('');
    setInput('');
    const history = turns.map((t) => ({ role: t.role, content: t.content }));
    setTurns((prev) => [...prev, { role: 'user', content: q }]);
    try {
      const res = await fetch(cyber ? '/api/cyber/ask' : '/api/coder/ask', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: q, history }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || (ar ? 'مفيش رد.' : 'Nothing came back.'));
      setTurns((prev) => [...prev, { role: 'assistant', content: String(data.reply || ''), model: String(data.model || '') }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto w-full space-y-4">
      <div className={'rounded-2xl border p-4 ' + card}>
        <div className="flex items-center gap-2 mb-3">
          <Terminal className={'w-4 h-4 ' + muted} />
          <h2 className="text-[15px] font-semibold">
            {cyber ? (ar ? 'سايبر' : 'Cyber') : ar ? 'كودر' : 'Coder'}
          </h2>
          <span className={'text-[12px] ' + muted}>
            {cyber
              ? ar ? 'أمن سيبراني — للـowner بس' : 'Cybersecurity, owner only'
              : ar ? 'أقوى موديل كودينج' : 'Strongest coding model'}
          </span>
        </div>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={3}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send();
          }}
          placeholder={
            cyber
              ? ar ? 'اسأل عن ثغرة، أداة، تحليل، أو دفاع' : 'Ask about a vulnerability, a tool, analysis or defence'
              : ar ? 'اكتب السؤال أو الصق الكود' : 'Ask for code, or paste the code'
          }
          className={field}
        />
        <button
          onClick={send}
          disabled={busy || !input.trim()}
          className="mt-3 inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-[14px] font-medium text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Terminal className="w-4 h-4" />}
          {busy ? (ar ? 'بيشتغل...' : 'Working...') : ar ? 'ابعت' : 'Send'}
        </button>
        {error ? <p className="mt-3 text-[13px] text-red-500">{error}</p> : null}
      </div>

      {turns.map((t, i) =>
        t.role === 'user' ? (
          <div key={i} className={'rounded-2xl border p-3 text-[14px] ' + card}>
            <span className={'text-[11px] uppercase tracking-wide ' + muted}>{ar ? 'انت' : 'You'}</span>
            <p className="mt-1 whitespace-pre-wrap">{t.content}</p>
          </div>
        ) : (
          <div key={i} className={'rounded-2xl border overflow-hidden ' + card}>
            <div className={'px-3 py-2 border-b flex items-center justify-between ' + (isDark ? 'border-neutral-800' : 'border-neutral-200')}>
              <span className={'text-[11px] ' + muted}>{t.model || (cyber ? 'Cyber' : 'Coder')}</span>
              <button
                onClick={() => navigator.clipboard?.writeText(t.content)}
                className={'text-[11px] ' + muted}
              >
                {ar ? 'انسخ' : 'Copy'}
              </button>
            </div>
            <pre className="p-3 text-[12.5px] leading-relaxed whitespace-pre-wrap overflow-x-auto font-mono">{t.content}</pre>
          </div>
        ),
      )}
    </div>
  );
};

export default CoderPanel;
