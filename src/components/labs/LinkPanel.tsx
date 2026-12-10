import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Link2, ShieldAlert } from 'lucide-react';
import { inspectLink, labPost, type LinkSignal } from '../../lib/labs';
import { PanelTitle, T, btnPrimary, card, ErrorLine, field, hint } from './ui';

const ICON = {
  danger: ShieldAlert,
  warn: AlertTriangle,
  ok: CheckCircle2,
  info: Info,
};

const TONE = {
  danger: 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400',
  warn: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  ok: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  info: 'border-slate-300/60 bg-slate-100/60 text-slate-600 dark:border-neutral-700 dark:bg-black/30 dark:text-neutral-300',
};

interface ServerCheck {
  ok?: boolean;
  chain?: Array<{ url: string; status: number }>;
  final?: string;
  status?: number;
  title?: string;
  server?: string;
  contentType?: string;
  error?: string;
  note?: string;
}

function Signal({ signal }: { signal: LinkSignal }) {
  const Icon = ICON[signal.level];
  return (
    <div className={'flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] ' + TONE[signal.level]}>
      <Icon className="w-3.5 h-3.5 mt-0.5 shrink-0" />
      <span className="leading-relaxed">{signal.text}</span>
    </div>
  );
}

// Link and domain check: local phishing heuristics, plus a real redirect trace from the Worker.
export const LinkPanel: React.FC = () => {
  const [value, setValue] = useState('');
  const [server, setServer] = useState<ServerCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const local = useMemo(() => inspectLink(value), [value]);
  const danger = local.signals.filter((s) => s.level === 'danger').length;
  const warn = local.signals.filter((s) => s.level === 'warn').length;
  const verdict = danger > 0 ? 'danger' : warn > 1 ? 'warn' : local.signals.length ? 'ok' : 'info';

  const trace = async () => {
    if (!local.url || busy) return;
    setBusy(true);
    setError('');
    setServer(null);
    try {
      const data = await labPost<ServerCheck>('/api/labs/link-check', { url: local.url.toString() });
      setServer(data);
      if (data.error) setError(data.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The check failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={card}>
      <PanelTitle
        title={T('Link and domain check', 'فحص رابط أو دومين')}
        subtitle={T(
          'Paste a link from a message. It flags the usual phishing tricks and shows where the link really goes.',
          'الصق لينك جالك في رسالة. هيقولك علامات الفيشينج وهو رايح فين بالظبط.',
        )}
      />

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          dir="ltr"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') trace();
          }}
          placeholder={T('https://example.com/login', 'https://example.com/login')}
          className={field}
          spellCheck={false}
        />
        <button type="button" className={btnPrimary + ' shrink-0'} disabled={!local.url || busy} onClick={trace}>
          <Link2 className="w-3.5 h-3.5 inline me-1" />
          {busy ? T('Tracing…', 'بيفحص…') : T('Trace the link', 'افحص الرابط')}
        </button>
      </div>

      {local.url ? (
        <div className={'mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] ' + TONE[verdict]}>
          {verdict === 'danger'
            ? T('Danger signs found. Do not sign in there or enter any data.', 'فيه علامات خطر. متسجلش دخول ولا تدخل بيانات.')
            : verdict === 'warn'
              ? T('Some warning signs. Treat it carefully.', 'فيه علامات تحذير. خد بالك.')
              : verdict === 'ok'
                ? T('No classic phishing tells. Still not a guarantee.', 'مفيش علامات فيشينج معروفة. مش ضمانة برضه.')
                : T('Paste a link to check it.', 'الصق لينك عشان نفحصه.')}
        </div>
      ) : null}

      <div className="mt-3 space-y-2">
        {local.signals.map((signal, i) => (
          <Signal key={i} signal={signal} />
        ))}
      </div>

      <ErrorLine text={error} />

      {server ? (
        <div className="mt-4 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-black/30 p-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-neutral-400">
            {T('Where it really goes', 'الرابط بيروح فين')}
          </div>
          <ol className="mt-2 space-y-1">
            {(server.chain || []).map((hop, i) => (
              <li key={i} className="text-[11px] font-mono break-all text-slate-700 dark:text-neutral-300">
                <span className="text-slate-400 dark:text-neutral-500">{hop.status}</span> {hop.url}
              </li>
            ))}
          </ol>
          {server.title ? <p className={hint + ' mt-2'}>{T('Page title', 'عنوان الصفحة')}: {server.title}</p> : null}
          {server.server ? <p className={hint}>{T('Server', 'السيرفر')}: {server.server}</p> : null}
          {server.note ? <p className={hint}>{server.note}</p> : null}
        </div>
      ) : null}
    </div>
  );
};
