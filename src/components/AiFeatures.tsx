import React, { useState, useMemo } from 'react';
import { X, ShieldCheck, BookMarked, Search, Upload } from 'lucide-react';
import { PROMPT_LIBRARY } from '../data/promptLibrary';
import { langIsAr } from '../lib/appI18n';

const LANGS = ['Auto-detect', 'Python', 'JavaScript', 'TypeScript', 'PHP', 'Java', 'C / C++', 'Go', 'SQL', 'Bash'];

interface ModalShellProps {
  title: string;
  icon: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}

const ModalShell: React.FC<ModalShellProps> = ({ title, icon, onClose, children }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center p-3" role="dialog" aria-modal="true">
    <div className="fixed inset-0 bg-black/70" onClick={onClose} />
    <div className="relative z-10 w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d0d0d] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 text-sm font-semibold">
          {icon}
          <span>{title}</span>
        </div>
        <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer" aria-label="Close">
          <X className="w-4 h-4" />
        </button>
      </div>
      {children}
    </div>
  </div>
);

// Paste a script, get the vulnerabilities and a fixed version back in the chat.
export const CodeReviewModal: React.FC<{
  onClose: () => void;
  onSubmit: (prompt: string) => void;
}> = ({ onClose, onSubmit }) => {
  const [code, setCode] = useState('');
  const [lang, setLang] = useState(LANGS[0]);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const ar = langIsAr();
  const tooLong = code.length > 20000;

  const submit = () => {
    const body = code.trim().slice(0, 20000);
    if (!body) return;
    const tag = lang === 'Auto-detect' ? '' : lang.split(' ')[0].toLowerCase();
    const intro = ar ? 'راجع الكود ده أمنياً، اطلع الثغرات وصلّحها:' : 'Review this code for security vulnerabilities and fix them:';
    onSubmit(`${intro}\n\n\`\`\`${tag}\n${body}\n\`\`\``);
  };

  return (
    <ModalShell title={ar ? 'تحليل الكود' : 'Code security review'} icon={<ShieldCheck className="w-4 h-4" />} onClose={onClose}>
      <div className="p-4 space-y-3 overflow-y-auto">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {ar ? 'الزق السكريبت. هتلاقي الثغرات (مع الخطورة والـ CWE) والكود بعد التصليح.' : 'Paste a script. You get the vulnerabilities (with severity and CWE) and the fixed code.'}
        </p>
        <div className="flex items-center gap-2">
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            className="text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5"
            aria-label="Language"
          >
            {LANGS.map((l) => (
              <option key={l} value={l} className="text-black">{l}</option>
            ))}
          </select>
          <input
            ref={fileRef}
            type="file"
            accept=".py,.js,.jsx,.ts,.tsx,.php,.java,.c,.h,.cpp,.go,.sql,.sh,.rb,.rs,.txt"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.currentTarget.value = '';
              if (f) setCode((await f.text()).slice(0, 40000));
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{ar ? 'ارفع ملف' : 'Upload file'}</span>
          </button>
        </div>
        <textarea
          value={code}
          onChange={(e) => setCode(e.target.value)}
          spellCheck={false}
          placeholder={ar ? 'الزق الكود هنا...' : 'Paste your code here...'}
          className="w-full h-64 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-black/40 p-3 font-mono text-xs outline-none resize-y"
          dir="ltr"
        />
        {tooLong && (
          <p className="text-[11px] text-amber-500">
            {ar ? 'الكود طويل، هيتم تحليل أول 20000 حرف بس.' : 'Long code: only the first 20,000 characters are reviewed.'}
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={submit}
            disabled={!code.trim()}
            className="px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 text-on-accent text-xs font-semibold cursor-pointer"
          >
            {ar ? 'حلّل وصلّح' : 'Analyze and fix'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

// Ready-made security prompts: pick one, fill the [bracket] part (paste logs, code, a challenge), send.
const PLACEHOLDER_RE = /\[(?:paste|name)[^\]\n]*\]/i;

export const PromptLibraryModal: React.FC<{
  onClose: () => void;
  onSend: (prompt: string) => void;
}> = ({ onClose, onSend }) => {
  const ar = langIsAr();
  const [cat, setCat] = useState<string>(PROMPT_LIBRARY[0].id);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<{ title: string; text: string } | null>(null);

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (needle) {
      return PROMPT_LIBRARY.flatMap((c) => c.items).filter(
        (i) => i.title.toLowerCase().includes(needle) || i.titleAr.includes(needle) || i.prompt.toLowerCase().includes(needle)
      );
    }
    return PROMPT_LIBRARY.find((c) => c.id === cat)?.items || [];
  }, [cat, q]);

  if (picked) {
    const unfilled = PLACEHOLDER_RE.test(picked.text);
    return (
      <ModalShell title={picked.title} icon={<BookMarked className="w-4 h-4" />} onClose={onClose}>
        <div className="p-4 space-y-3 overflow-y-auto">
          <textarea
            value={picked.text}
            onChange={(e) => setPicked({ ...picked, text: e.target.value })}
            spellCheck={false}
            className="w-full h-64 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-black/40 p-3 text-xs outline-none resize-y"
            dir="auto"
            aria-label="Prompt"
          />
          {unfilled && (
            <p className="text-[11px] text-amber-500">
              {ar ? 'بدّل الجزء اللي بين [ ] بالنص بتاعك قبل الإرسال.' : 'Replace the [bracket] part with your own text before sending.'}
            </p>
          )}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setPicked(null)}
              className="text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {ar ? 'رجوع' : 'Back'}
            </button>
            <button
              type="button"
              onClick={() => onSend(picked.text.trim())}
              disabled={!picked.text.trim() || unfilled}
              className="px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 text-on-accent text-xs font-semibold cursor-pointer"
            >
              {ar ? 'ابعت' : 'Send'}
            </button>
          </div>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell title={ar ? 'مكتبة البرومبتات' : 'Security prompt library'} icon={<BookMarked className="w-4 h-4" />} onClose={onClose}>
      <div className="p-4 space-y-3 overflow-y-auto">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute top-1/2 -translate-y-1/2 start-2.5 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={ar ? 'ابحث في البرومبتات...' : 'Search prompts...'}
            className="w-full text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent ps-8 pe-3 py-2 outline-none"
          />
        </div>
        {!q && (
          <div className="flex flex-wrap gap-1.5">
            {PROMPT_LIBRARY.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCat(c.id)}
                className={`text-xs px-3 py-1.5 rounded-full border cursor-pointer ${
                  cat === c.id
                    ? 'bg-accent text-on-accent border-transparent'
                    : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {ar ? c.labelAr : c.label}
              </button>
            ))}
          </div>
        )}
        <div className="space-y-2">
          {items.length === 0 && <p className="text-xs text-slate-500">{ar ? 'مفيش نتائج.' : 'No prompts match.'}</p>}
          {items.map((i) => (
            <button
              key={i.id}
              type="button"
              onClick={() => setPicked({ title: ar ? i.titleAr : i.title, text: i.prompt })}
              className="w-full text-start rounded-lg border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-500 p-3 cursor-pointer"
            >
              <div className="text-xs font-semibold">{ar ? i.titleAr : i.title}</div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2" dir="ltr">{i.prompt}</div>
            </button>
          ))}
        </div>
      </div>
    </ModalShell>
  );
};
