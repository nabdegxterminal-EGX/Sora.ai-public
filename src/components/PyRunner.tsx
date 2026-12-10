import React, { useEffect, useRef, useState } from 'react';
import { Play, Square, Trash2, Terminal } from 'lucide-react';
import { langIsAr } from '../lib/appI18n';

// Runs Python in the page with Pyodide (CPython compiled to WebAssembly).
// It runs inside a Web Worker so the page stays responsive and Stop can end a runaway loop.
// Pyodide (about 13 MB) is downloaded from a CDN the first time you press Run.

const AR = langIsAr();
const T = (en: string, ar: string) => (AR ? ar : en);

// The worker downloads Pyodide itself (jsDelivr first, then unpkg), reports progress,
// and gives up with a clear error if a CDN sends no data for 20 s or the whole download passes 3 min.
// After an error the next Run tries again.
const WORKER_SRC = `
const BASES = [
  'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/',
  'https://unpkg.com/pyodide@0.26.4/',
];
const FILES = ['pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide.asm.js', 'pyodide.js', 'pyodide-lock.json'];
const STALL_MS = 20000; // no bytes for this long = this CDN is stuck
const TOTAL_MS = 180000; // hard cap for the whole download
let py = null;

async function grab(url, onBytes, signal, resetStall) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url.split('/').pop());
  const reader = res.body.getReader();
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    resetStall();
    onBytes(r.value.length);
  }
}

async function prefetch(base, post, loadedRef) {
  const ctl = new AbortController();
  let stall = null;
  const resetStall = () => { clearTimeout(stall); stall = setTimeout(() => ctl.abort(), STALL_MS); };
  const total = setTimeout(() => ctl.abort(), TOTAL_MS);
  try {
    resetStall();
    for (const f of FILES) {
      await grab(base + f, (n) => { loadedRef.n += n; post(loadedRef.n); }, ctl.signal, resetStall);
    }
  } finally { clearTimeout(stall); clearTimeout(total); }
}

async function boot() {
  const errs = [];
  for (const base of BASES) {
    const host = base.split('/')[2];
    try {
      const loadedRef = { n: 0 };
      self.postMessage({ type: 'progress', mb: 0, host: host });
      await prefetch(base, (n) => self.postMessage({ type: 'progress', mb: n / 1048576, host: host }), loadedRef);
      importScripts(base + 'pyodide.js');
      return await self.loadPyodide({ indexURL: base });
    } catch (e) {
      errs.push(host + ': ' + (e && e.name === 'AbortError' ? 'no data received (stalled or timed out)' : String(e && e.message ? e.message : e)));
    }
  }
  throw new Error('Could not download Python. ' + errs.join(' | '));
}

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  if (msg.type !== 'run') return;
  try {
    if (!py) {
      self.postMessage({ type: 'status', text: 'loading' });
      py = await boot();
      py.setStdout({ batched: (s) => self.postMessage({ type: 'out', text: s }) });
      py.setStderr({ batched: (s) => self.postMessage({ type: 'err', text: s }) });
    }
    self.postMessage({ type: 'status', text: 'running' });
    await py.loadPackagesFromImports(msg.code);
    const result = await py.runPythonAsync(msg.code);
    if (result !== undefined && result !== null) self.postMessage({ type: 'out', text: String(result) });
    self.postMessage({ type: 'done' });
  } catch (e) {
    self.postMessage({ type: 'err', text: String(e && e.message ? e.message : e) });
    self.postMessage({ type: 'done' });
  }
};
`;

const EXAMPLES: Array<{ name: string; code: string }> = [
  {
    name: 'Hello',
    code: 'name = "Sora"\nprint(f"Hello from {name}, running in your browser")\nprint(sum(range(10)))\n',
  },
  {
    name: 'SHA-256',
    code: 'import hashlib\n\ntext = "admin123"\nprint(hashlib.sha256(text.encode()).hexdigest())\n',
  },
  {
    name: 'Caesar cipher',
    code:
      'def caesar(s, k):\n    out = ""\n    for ch in s:\n        if ch.isalpha():\n            base = ord("A") if ch.isupper() else ord("a")\n            out += chr((ord(ch) - base + k) % 26 + base)\n        else:\n            out += ch\n    return out\n\nmsg = caesar("Attack at dawn", 3)\nprint(msg)\nprint(caesar(msg, -3))\n',
  },
  {
    name: 'Password entropy',
    code:
      'import math, string\n\npw = "Tr0ub4dor&3"\npool = 0\npool += 26 if any(c.islower() for c in pw) else 0\npool += 26 if any(c.isupper() for c in pw) else 0\npool += 10 if any(c.isdigit() for c in pw) else 0\npool += 32 if any(c in string.punctuation for c in pw) else 0\nprint(round(len(pw) * math.log2(pool), 1), "bits")\n',
  },
];

type Line = { kind: 'out' | 'err' | 'sys'; text: string };

export const PyRunner: React.FC = () => {
  const [code, setCode] = useState(EXAMPLES[0].code);
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState<'' | 'loading' | 'running'>('');
  const workerRef = useRef<Worker | null>(null);

  const stop = () => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setBusy('');
  };

  useEffect(() => () => { if (workerRef.current) workerRef.current.terminate(); }, []);

  const getWorker = (): Worker => {
    if (workerRef.current) return workerRef.current;
    const blob = new Blob([WORKER_SRC], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = (ev: MessageEvent) => {
      const m = ev.data || {};
      if (m.type === 'status') {
        setBusy(m.text === 'loading' ? 'loading' : 'running');
        if (m.text === 'loading') setLines((p) => [...p, { kind: 'sys', text: T('Downloading Python (about 13 MB, first run only)...', 'بتحمّل Python (حوالي 13 ميجا، أول مرة بس)...') }]);
      } else if (m.type === 'progress') {
        const mb = Number(m.mb || 0).toFixed(1);
        const msg = T('Downloading Python from ' + m.host + ': ' + mb + ' of about 13 MB', 'بتحمّل Python من ' + m.host + ': ' + mb + ' من حوالي 13 ميجا');
        setLines((p) => (p.length && p[p.length - 1].kind === 'sys' ? [...p.slice(0, -1), { kind: 'sys', text: msg }] : [...p, { kind: 'sys', text: msg }]));
      } else if (m.type === 'out') setLines((p) => [...p, { kind: 'out', text: String(m.text) }]);
      else if (m.type === 'err') setLines((p) => [...p, { kind: 'err', text: String(m.text) }]);
      else if (m.type === 'done') setBusy('');
    };
    w.onerror = (e) => {
      setLines((p) => [...p, { kind: 'err', text: T('Could not start Python: ', 'مقدرتش أشغّل Python: ') + (e.message || 'worker error') }]);
      setBusy('');
      workerRef.current = null;
    };
    workerRef.current = w;
    return w;
  };

  const run = () => {
    if (busy || !code.trim()) return;
    setLines([]);
    setBusy('running');
    try {
      getWorker().postMessage({ type: 'run', code });
    } catch (e: any) {
      setLines([{ kind: 'err', text: String(e && e.message ? e.message : e) }]);
      setBusy('');
    }
  };

  const btn =
    'px-3 py-1.5 rounded-lg border border-slate-300 dark:border-neutral-700 bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-xs font-mono text-slate-800 dark:text-neutral-200 transition-colors cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-40';

  return (
    <div className="space-y-4 pb-24" dir={AR ? 'rtl' : 'ltr'}>
      <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 p-4 sm:p-5">
        <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-widest mb-1 text-slate-500 dark:text-neutral-400">
          <Terminal className="w-4 h-4" /> {T('Python in the browser', 'Python داخل المتصفح')}
        </div>
        <p className="text-sm text-slate-700 dark:text-neutral-300">
          {T(
            'Runs on your device with Pyodide. No server needed, and files vanish when you close the page. Common packages like numpy load on import.',
            'بيشتغل على جهازك بـ Pyodide. من غير سيرفر، والملفات بتتمسح لما تقفل الصفحة. مكتبات زي numpy بتتحمل لما تعمل import.'
          )}
        </p>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-neutral-400">{T('Examples', 'أمثلة')}</span>
        {EXAMPLES.map((ex) => (
          <button key={ex.name} type="button" className={btn} onClick={() => setCode(ex.code)}>{ex.name}</button>
        ))}
      </div>

      <textarea
        dir="ltr"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
          if (e.key === 'Tab') {
            e.preventDefault();
            const t = e.currentTarget;
            const s = t.selectionStart;
            const next = code.slice(0, s) + '    ' + code.slice(t.selectionEnd);
            setCode(next);
            requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 4; });
          }
        }}
        rows={12}
        spellCheck={false}
        className="w-full rounded-2xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-black/50 p-3 text-xs font-mono text-slate-900 dark:text-neutral-100 outline-none focus:border-slate-500 dark:focus:border-neutral-400 select-text"
      />

      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" onClick={run} disabled={!!busy} className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-on-accent text-xs font-mono font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer">
          <Play className="w-3.5 h-3.5" /> {busy === 'loading' ? T('Loading Python...', 'بيحمّل Python...') : busy === 'running' ? T('Running...', 'بيشتغل...') : T('Run (Ctrl+Enter)', 'تشغيل (Ctrl+Enter)')}
        </button>
        <button type="button" onClick={stop} disabled={!busy} className={btn}><Square className="w-3 h-3" /> {T('Stop', 'إيقاف')}</button>
        <button type="button" onClick={() => setLines([])} className={btn}><Trash2 className="w-3 h-3" /> {T('Clear output', 'مسح الناتج')}</button>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-black/50 p-3 min-h-[6rem]">
        <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-neutral-400 mb-1">{T('Output', 'الناتج')}</div>
        <pre dir="ltr" className="text-xs font-mono whitespace-pre-wrap break-words select-text">
          {lines.length === 0 && <span className="text-slate-400 dark:text-neutral-500">{T('Nothing yet. Press Run.', 'لسه مفيش ناتج. دوس تشغيل.')}</span>}
          {lines.map((l, i) => (
            <div key={i} className={l.kind === 'err' ? 'text-slate-500 dark:text-neutral-400 italic' : l.kind === 'sys' ? 'text-slate-400 dark:text-neutral-500' : 'text-slate-900 dark:text-neutral-100'}>
              {l.kind === 'err' ? '! ' : ''}{l.text}
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
};

