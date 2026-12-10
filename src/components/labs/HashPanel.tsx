import React, { useMemo, useState } from 'react';
import { Fingerprint, ShieldAlert, ShieldCheck } from 'lucide-react';
import { identifyHash } from '../../lib/labs';
import { PanelTitle, T, btn, card, CopyInline, ErrorLine, field, hint, label } from './ui';

// Hash identifier: name the type from its shape, then say how that type is attacked.
export const HashPanel: React.FC = () => {
  const [value, setValue] = useState('');
  const result = useMemo(() => identifyHash(value), [value]);
  const busy = value.trim().length > 0;

  return (
    <div className={card}>
      <PanelTitle
        title={T('Hash identifier', 'معرّف الهاش')}
        subtitle={T(
          'Paste a hash. It names the likely type and how that type gets attacked. Runs in your browser.',
          'الصق الهاش. هيقولك نوعه المتوقع وإزاي بيتكسر. كله في متصفحك.',
        )}
      />

      <textarea
        rows={3}
        dir="ltr"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={T('e.g. 5f4dcc3b5aa765d61d8327deb882cf99', 'مثال: 5f4dcc3b5aa765d61d8327deb882cf99')}
        className={field}
        spellCheck={false}
      />

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className={label}>{T('Length', 'الطول')}: {result.cleaned.length}</span>
        <span className={label}>{T('Charset', 'نوع الحروف')}: {/^[a-f0-9]*$/i.test(result.cleaned) ? 'hex' : 'mixed'}</span>
        {busy ? <CopyInline text={result.cleaned} /> : null}
      </div>

      {result.note ? <ErrorLine text={result.note} /> : null}

      <div className="mt-4 space-y-2">
        {result.guesses.map((guess) => (
          <div
            key={guess.name}
            className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-black/30 px-3 py-2"
          >
            <div className="flex items-center gap-2">
              {guess.confidence === 'likely' ? (
                <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              <span className="text-xs font-semibold text-slate-900 dark:text-neutral-100">{guess.name}</span>
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-neutral-500">
                {guess.confidence === 'likely' ? T('likely', 'مرجح') : T('possible', 'محتمل')}
              </span>
            </div>
            <p className={hint + ' mt-1'}>{guess.note}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <a
          className={btn}
          href={result.cleaned ? 'https://www.google.com/search?q=' + encodeURIComponent('"' + result.cleaned + '"') : '#'}
          target="_blank"
          rel="noreferrer"
        >
          {T('Search this hash', 'ابحث عن الهاش')}
        </a>
        <a
          className={btn}
          href={result.cleaned.length >= 32 ? 'https://www.virustotal.com/gui/file/' + result.cleaned : 'https://www.virustotal.com/'}
          target="_blank"
          rel="noreferrer"
        >
          {T('Open in VirusTotal', 'افتحه في VirusTotal')}
        </a>
        <span className={label + ' inline-flex items-center gap-1'}>
          <Fingerprint className="w-3 h-3" /> {T('Nothing leaves your device', 'مفيش حاجة بتتبعت')}
        </span>
      </div>
    </div>
  );
};
