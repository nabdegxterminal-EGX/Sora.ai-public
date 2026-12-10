import React, { useEffect, useMemo, useState } from 'react';
import { Award, Flame, Lightbulb, Target } from 'lucide-react';
import { CHALLENGES, challengeOfDay, dayKey, normalizeAnswer } from './ctfChallenges';
import { PanelTitle, T, btn, btnPrimary, card, field, hint, label } from './ui';

interface CtfState {
  points: number;
  solved: Record<string, string>; // dayKey -> challenge id
}

const STORAGE_KEY = 'sora_ctf_state';

function loadState(): CtfState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { points: 0, solved: {} };
    const parsed = JSON.parse(raw) as CtfState;
    return { points: Number(parsed.points) || 0, solved: parsed.solved || {} };
  } catch {
    return { points: 0, solved: {} };
  }
}

function streakOf(solved: Record<string, string>): number {
  let streak = 0;
  const cursor = new Date();
  for (let i = 0; i < 400; i++) {
    if (solved[dayKey(cursor)]) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

// One challenge per day, points and a streak kept on this device.
export const CtfPanel: React.FC = () => {
  const [state, setState] = useState<CtfState>(() => loadState());
  const [guess, setGuess] = useState('');
  const [feedback, setFeedback] = useState<'ok' | 'no' | ''>('');
  const [showHint, setShowHint] = useState(false);
  const [showSolution, setShowSolution] = useState(false);

  const today = dayKey();
  const challenge = useMemo(() => challengeOfDay(), []);
  const solvedToday = state.solved[today] === challenge.id;
  const streak = streakOf(state.solved);
  const totalSolved = Object.keys(state.solved).length;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage full or blocked */
    }
  }, [state]);

  const submit = () => {
    if (!guess.trim() || solvedToday) return;
    const normalized = normalizeAnswer(guess);
    const correct = challenge.answer.some((a) => normalizeAnswer(a) === normalized);
    if (correct) {
      setFeedback('ok');
      setShowSolution(true);
      setState((prev) => ({
        points: prev.points + challenge.points,
        solved: { ...prev.solved, [today]: challenge.id },
      }));
    } else {
      setFeedback('no');
    }
  };

  return (
    <div className="space-y-3">
      <div className={card}>
        <PanelTitle
          title={T('Daily CTF challenge', 'تحدي CTF اليومي')}
          subtitle={T(
            'One puzzle a day, solvable by hand. Points and your streak stay on this device.',
            'لغز كل يوم يتحل بالإيد. النقاط والستريك محفوظين على جهازك.',
          )}
        />

        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className={label + ' inline-flex items-center gap-1'}>
            <Award className="w-3.5 h-3.5 text-amber-500" /> {state.points} {T('points', 'نقطة')}
          </span>
          <span className={label + ' inline-flex items-center gap-1'}>
            <Flame className="w-3.5 h-3.5 text-red-500" /> {streak} {T('day streak', 'يوم متواصل')}
          </span>
          <span className={label + ' inline-flex items-center gap-1'}>
            <Target className="w-3.5 h-3.5 text-emerald-500" /> {totalSolved}/{CHALLENGES.length} {T('solved', 'محلول')}
          </span>
          <span className={label}>{challenge.topic}</span>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-black/30 p-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-neutral-100">{challenge.title}</h4>
            <span className={label}>{challenge.points} {T('pts', 'نقطة')}</span>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-slate-700 dark:text-neutral-300 select-text break-words" dir="auto">
            {challenge.prompt}
          </p>
        </div>

        {solvedToday ? (
          <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-400">
            {T('Solved today. Come back tomorrow for the next one.', 'حلتها النهاردة. ارجع بكرة للتحدي اللي بعده.')}
          </div>
        ) : (
          <div className="mt-3 flex flex-col sm:flex-row gap-2">
            <input
              value={guess}
              onChange={(e) => {
                setGuess(e.target.value);
                setFeedback('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
              }}
              placeholder={T('Your answer, e.g. sora{...}', 'إجابتك، مثال sora{...}')}
              className={field}
              dir="ltr"
              spellCheck={false}
            />
            <button type="button" className={btnPrimary + ' shrink-0'} onClick={submit} disabled={!guess.trim()}>
              {T('Check', 'تحقق')}
            </button>
          </div>
        )}

        {feedback === 'ok' ? (
          <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-400">
            {T('Correct. +', 'صح. +')}{challenge.points} {T('points', 'نقطة')}
          </div>
        ) : null}
        {feedback === 'no' ? (
          <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-600 dark:text-red-400">
            {T('Not it. Try the hint.', 'مش دي. جرب التلميح.')}
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => setShowHint((v) => !v)}>
            <Lightbulb className="w-3 h-3 inline me-1" />
            {showHint ? T('Hide hint', 'اخفي التلميح') : T('Hint', 'تلميح')}
          </button>
          <button type="button" className={btn} onClick={() => setShowSolution((v) => !v)}>
            {showSolution ? T('Hide solution', 'اخفي الحل') : T('Show solution', 'وريني الحل')}
          </button>
        </div>

        {showHint ? <p className={hint + ' mt-2'}>{challenge.hint}</p> : null}
        {showSolution ? (
          <div className="mt-2 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-black/30 p-3">
            <p className="text-[11px] font-mono text-slate-800 dark:text-neutral-200 break-all">{challenge.answer[0]}</p>
            <p className={hint + ' mt-1'}>{challenge.explain}</p>
          </div>
        ) : null}
      </div>

      <div className={card}>
        <div className={label}>{T('Past days', 'أيام سابقة')}</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {Object.keys(state.solved)
            .sort()
            .reverse()
            .slice(0, 30)
            .map((day) => (
              <span
                key={day}
                className="px-2 py-1 rounded-md text-[10px] font-mono border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              >
                {day}
              </span>
            ))}
          {Object.keys(state.solved).length === 0 ? (
            <span className={hint}>{T('Nothing solved yet. Today is a good start.', 'لسه مفيش حاجة محلولة. النهاردة بداية كويسة.')}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
};
