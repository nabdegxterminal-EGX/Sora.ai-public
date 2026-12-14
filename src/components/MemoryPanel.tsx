import React, { useEffect, useState } from 'react';
import { Brain, Loader2, Plus, Trash2 } from 'lucide-react';

// Memory 2.0. The few things he asked Sora to remember, shown in his own words, added and deleted
// by hand. Nothing is inferred from ordinary messages: it is saved when he says "افتكر" or adds it
// here, and it is only put in front of the model when it is relevant to what he asked.

interface MemoryRow {
  id: string;
  fact: string;
  pinned: number;
  created_at: number;
}

interface Props {
  isDark: boolean;
  ar: boolean;
}

export const MemoryPanel: React.FC<Props> = ({ isDark, ar }) => {
  const [items, setItems] = useState<MemoryRow[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const card = isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const field =
    'w-full rounded-2xl border px-4 py-3 text-[14px] outline-none ' +
    (isDark ? 'bg-neutral-950 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900');

  const load = async () => {
    try {
      const res = await fetch('/api/memory', { credentials: 'include' });
      const data = await res.json();
      setItems(Array.isArray(data?.memories) ? data.memories : []);
    } catch {
      setError(ar ? 'مش قادر أجيب الذاكرة.' : 'Could not load the memory.');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const add = async () => {
    const fact = draft.trim();
    if (fact.length < 3) return;
    setBusy('add');
    setError('');
    try {
      const res = await fetch('/api/memory', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fact }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || (ar ? 'مقدرتش أحفظ.' : 'Could not save that.'));
      setDraft('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  };

  const remove = async (id: string) => {
    setBusy(id);
    setError('');
    try {
      const res = await fetch('/api/memory/delete', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || (ar ? 'مقدرتش أمسح.' : 'Could not delete that.'));
      }
      setItems((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-3">
      <div className={'rounded-3xl border p-4 ' + card}>
        <div className="flex items-start gap-3">
          <Brain className={'w-5 h-5 mt-0.5 ' + muted} />
          <div className="flex-1">
            <p className="text-[14px] font-medium">{ar ? 'الذاكرة' : 'Memory'}</p>
            <p className={'mt-1 text-[12.5px] leading-relaxed ' + muted}>
              {ar
                ? 'الحاجات اللي قلتلي افتكرها. بتتحفظ لما تقول "افتكر إن" أو لما تضيفها هنا، ومش بتتخمّن من الكلام العادي. وبتظهر للسورا بس لما تكون ليها علاقة بسؤالك.'
                : 'The things you asked me to remember. They are saved when you say "remember that" or add one here, never guessed from ordinary messages, and only put in front of the model when they matter to your question.'}
            </p>
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void add();
            }}
            placeholder={ar ? 'حاجة تحب أفتكرها...' : 'Something to remember...'}
            className={field}
          />
          <button
            onClick={() => void add()}
            disabled={busy === 'add' || draft.trim().length < 3}
            className={
              'rounded-2xl px-4 ' +
              (isDark ? 'bg-neutral-100 text-neutral-900' : 'bg-neutral-900 text-white') +
              (busy === 'add' || draft.trim().length < 3 ? ' opacity-60' : '')
            }
            aria-label={ar ? 'ضيف' : 'Add'}
          >
            {busy === 'add' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className={'rounded-3xl border p-4 ' + card}>
        {items.length === 0 ? (
          <p className={'text-[12.5px] ' + muted}>
            {ar ? 'مفيش حاجة محفوظة لسه.' : 'Nothing saved yet.'}
          </p>
        ) : (
          <div className="space-y-1.5">
            {items.map((m) => (
              <div key={m.id} className="flex items-start gap-2 rounded-2xl px-3 py-2">
                <p className="flex-1 text-[13px] leading-relaxed">{m.fact}</p>
                <button onClick={() => void remove(m.id)} className={muted} aria-label={ar ? 'امسح' : 'Delete'}>
                  {busy === m.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {error && <p className="text-[12.5px] text-red-500 leading-relaxed">{error}</p>}
    </div>
  );
};

export default MemoryPanel;
