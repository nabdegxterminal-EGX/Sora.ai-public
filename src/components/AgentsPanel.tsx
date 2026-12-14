import React, { useState } from 'react';
import { Check, Copy, Loader2, Users } from 'lucide-react';

// Multi-Agent. Three roles work the same task in order and he sees each part: the plan, the work,
// the review. The final answer is the review's corrected version.

interface Step {
  role: string;
  title: string;
  text: string;
}

interface Result {
  steps?: Step[];
  final?: string;
  note?: string;
}

interface Props {
  isDark: boolean;
  ar: boolean;
}

export const AgentsPanel: React.FC<Props> = ({ isDark, ar }) => {
  const [task, setTask] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [open, setOpen] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const card = isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const field =
    'w-full rounded-2xl border px-4 py-3 text-[14px] outline-none ' +
    (isDark ? 'bg-neutral-950 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900');

  const run = async () => {
    const q = task.trim();
    if (q.length < 6 || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/agents/run', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: q, language: ar ? 'Arabic' : 'English' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || (ar ? 'مفيش رد.' : 'Nothing came back.'));
      setResult(data as Result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError(ar ? 'مش قادر أنسخ.' : 'Could not copy.');
    }
  };

  const steps = result?.steps || [];

  return (
    <div className="space-y-3">
      <div className={'rounded-3xl border p-4 ' + card}>
        <div className="flex items-start gap-3">
          <Users className={'w-5 h-5 mt-0.5 ' + muted} />
          <div className="flex-1">
            <p className="text-[14px] font-medium">{ar ? 'أكتر من وكيل' : 'Multi-Agent'}</p>
            <p className={'mt-1 text-[12.5px] leading-relaxed ' + muted}>
              {ar
                ? 'تلاتة بيشتغلوا على نفس المهمة بالترتيب: واحد بيخطّط، واحد بينفّذ، وواحد بيراجع ويصلّح. بتشوف كل خطوة.'
                : 'Three roles work the same task in order: one plans, one does the work, one reviews and fixes it. You see every step.'}
            </p>
          </div>
        </div>
        <textarea
          value={task}
          onChange={(e) => setTask(e.target.value)}
          rows={3}
          placeholder={ar ? 'المهمة اللي عايزها؟' : 'What is the task?'}
          className={'mt-3 resize-none ' + field}
        />
        <button
          onClick={() => void run()}
          disabled={busy || task.trim().length < 6}
          className={
            'mt-2 inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] ' +
            (isDark ? 'bg-neutral-100 text-neutral-900' : 'bg-neutral-900 text-white') +
            (busy || task.trim().length < 6 ? ' opacity-60' : '')
          }
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
          {ar ? 'شغّلها' : 'Run it'}
        </button>
        {busy && <p className={'mt-2 text-[12px] ' + muted}>{ar ? 'التلاتة بيشتغلوا...' : 'The three are working...'}</p>}
      </div>

      {steps.length > 0 && (
        <div className={'rounded-3xl border p-4 ' + card}>
          <div className="space-y-1.5">
            {steps.map((s) => (
              <div key={s.role}>
                <button
                  onClick={() => setOpen(open === s.role ? '' : s.role)}
                  className="flex w-full items-center justify-between text-[13px]"
                >
                  <span>{s.title}</span>
                  <span className={muted}>{open === s.role ? '−' : '+'}</span>
                </button>
                {open === s.role && (
                  <p className="mt-1 text-[12.5px] leading-relaxed whitespace-pre-wrap">{s.text}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {result?.final && (
        <div className={'rounded-3xl border p-4 ' + card}>
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium">{ar ? 'النتيجة النهائية' : 'The final result'}</p>
            <button onClick={() => void copy(result.final || '')} className={'inline-flex items-center gap-1 text-[12px] ' + muted}>
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? (ar ? 'اتنسخ' : 'Copied') : ar ? 'انسخ' : 'Copy'}
            </button>
          </div>
          <p className="mt-1 text-[13.5px] leading-relaxed whitespace-pre-wrap">{result.final}</p>
        </div>
      )}

      {result?.note && <p className={'text-[12.5px] leading-relaxed ' + muted}>{result.note}</p>}
      {error && <p className="text-[12.5px] text-red-500 leading-relaxed">{error}</p>}
    </div>
  );
};

export default AgentsPanel;
