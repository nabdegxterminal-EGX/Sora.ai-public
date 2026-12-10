import React, { useState } from 'react';
import { FileWarning, Loader2, ShieldQuestion, Upload } from 'lucide-react';
import { entropyOf, formatBytes, hashFile, labPost, scanStrings, sniffFile } from '../../lib/labs';
import { PanelTitle, T, btn, card, CopyInline, ErrorLine, hint, label, NoteLine } from './ui';

interface VtResult {
  configured?: boolean;
  found?: boolean;
  hash?: string;
  name?: string;
  type?: string;
  malicious?: number;
  suspicious?: number;
  harmless?: number;
  undetected?: number;
  engines?: number;
  firstSeen?: string;
  tags?: string[];
  url?: string;
  error?: string;
}

interface Triage {
  name: string;
  size: number;
  sha256: string;
  sha1: string;
  kind: string;
  entropy: number;
  hits: string[];
  printable: number;
}

// File triage: hash it, look at what it really is, and see if the engines know it.
export const FilePanel: React.FC = () => {
  const [triage, setTriage] = useState<Triage | null>(null);
  const [vt, setVt] = useState<VtResult | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const inspect = async (file: File) => {
    setError('');
    setNote('');
    setVt(null);
    setTriage(null);
    if (file.size > 25 * 1024 * 1024) {
      setError(T('Keep it under 25 MB. This runs in your browser.', 'خليه أقل من 25 ميجا. الفحص بيحصل في متصفحك.'));
      return;
    }
    setBusy(T('Hashing', 'بيحسب الهاش'));
    try {
      const { sha256, sha1 } = await hashFile(file);
      const buffer = new Uint8Array(await file.arrayBuffer());
      const head = buffer.slice(0, 4096);
      const sniffed = sniffFile(head);
      const sample = buffer.slice(0, 300_000);
      let printable = 0;
      for (let i = 0; i < sample.length; i++) {
        const byte = sample[i];
        if ((byte >= 32 && byte < 127) || byte === 9 || byte === 10 || byte === 13) printable++;
      }
      let text = '';
      try {
        text = new TextDecoder('utf-8', { fatal: false }).decode(sample);
      } catch {
        text = '';
      }
      const hits = scanStrings(text);
      setTriage({
        name: file.name,
        size: file.size,
        sha256,
        sha1,
        kind: sniffed ? sniffed.name : T('Unknown or plain text', 'غير معروف أو نص عادي'),
        entropy: entropyOf(buffer.slice(0, Math.min(buffer.length, 262_144))),
        hits,
        printable: sample.length ? printable / sample.length : 0,
      });
      setBusy(T('Checking VirusTotal', 'بيفحص على VirusTotal'));
      try {
        const result = await labPost<VtResult>('/api/labs/vt', { hash: sha256 });
        setVt(result);
        if (result.configured === false) {
          setNote(
            T(
              'No VirusTotal key is set on the server yet, so you get the hash and the local analysis. Open the hash in VirusTotal to check it there.',
              'مفيش مفتاح VirusTotal متسجل على السيرفر، فهتاخد الهاش والتحليل المحلي. افتح الهاش على VirusTotal عشان تفحصه هناك.',
            ),
          );
        }
      } catch (err) {
        setNote(err instanceof Error ? err.message : 'VirusTotal lookup failed.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that file.');
    } finally {
      setBusy('');
    }
  };

  const verdict = vt && vt.found ? (vt.malicious && vt.malicious > 0 ? 'bad' : vt.suspicious && vt.suspicious > 0 ? 'warn' : 'clean') : '';

  return (
    <div className="space-y-3">
      <div className={card}>
        <PanelTitle
          title={T('File triage', 'فحص ملف')}
          subtitle={T(
            'Drop a file you do not trust. You get its hash, what it really is, and a VirusTotal verdict when a key is set.',
            'ارمي ملف مش واثق فيه. هتاخد الهاش، نوعه الحقيقي، ونتيجة VirusTotal لو فيه مفتاح.',
          )}
        />

        <label className={btn + ' inline-flex items-center gap-1.5'}>
          <Upload className="w-3.5 h-3.5" />
          {T('Choose a file', 'اختار ملف')}
          <input
            type="file"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files && e.target.files[0];
              if (file) inspect(file);
              e.target.value = '';
            }}
          />
        </label>

        {busy ? (
          <div className="mt-3 flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-neutral-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> {busy}
          </div>
        ) : null}

        <ErrorLine text={error} />
        <NoteLine text={note} />
      </div>

      {triage ? (
        <div className={card}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-neutral-100 break-all">{triage.name}</div>
              <div className={label + ' mt-1'}>
                {formatBytes(triage.size)} · {triage.kind} · {T('entropy', 'إنتروبي')} {triage.entropy.toFixed(2)}/8
              </div>
            </div>
            <FileWarning className="w-4 h-4 text-amber-500 shrink-0" />
          </div>

          <div className="mt-3 space-y-2">
            <div>
              <div className={label}>SHA-256</div>
              <div className="flex items-center gap-2">
                <code className="text-[11px] font-mono break-all text-slate-800 dark:text-neutral-200">{triage.sha256}</code>
                <CopyInline text={triage.sha256} />
              </div>
            </div>
            <div>
              <div className={label}>SHA-1</div>
              <div className="flex items-center gap-2">
                <code className="text-[11px] font-mono break-all text-slate-600 dark:text-neutral-400">{triage.sha1}</code>
                <CopyInline text={triage.sha1} />
              </div>
            </div>
          </div>

          {triage.entropy > 7.2 ? (
            <NoteLine text={T('Very high entropy: the file is compressed, packed or encrypted.', 'إنتروبي عالي جدًا: الملف مضغوط أو معمول له pack أو مشفر.')} />
          ) : null}

          {triage.hits.length ? (
            <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3">
              <div className={label}>{T('Suspicious content', 'محتوى مشبوه')}</div>
              <ul className="mt-1 space-y-1">
                {triage.hits.map((hit, i) => (
                  <li key={i} className="text-[11px] leading-relaxed text-red-600 dark:text-red-400">• {hit}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className={hint + ' mt-3'}>{T('No known malicious patterns in the readable part.', 'مفيش أنماط خبيثة معروفة في الجزء المقروء.')}</p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <a className={btn} href={'https://www.virustotal.com/gui/file/' + triage.sha256} target="_blank" rel="noreferrer">
              {T('Open on VirusTotal', 'افتحه على VirusTotal')}
            </a>
            <a className={btn} href={'https://www.google.com/search?q=' + triage.sha256} target="_blank" rel="noreferrer">
              {T('Search the hash', 'ابحث عن الهاش')}
            </a>
          </div>
        </div>
      ) : null}

      {vt && vt.configured && vt.found ? (
        <div
          className={
            'rounded-2xl border p-4 ' +
            (verdict === 'bad'
              ? 'border-red-500/40 bg-red-500/10'
              : verdict === 'warn'
                ? 'border-amber-500/40 bg-amber-500/10'
                : 'border-emerald-500/40 bg-emerald-500/10')
          }
        >
          <div className="flex items-center gap-2">
            <ShieldQuestion className="w-4 h-4" />
            <span className="text-xs font-semibold text-slate-900 dark:text-neutral-100">
              VirusTotal: {vt.malicious} / {vt.engines} {T('engines flag it', 'محرك بيحذّر منه')}
            </span>
          </div>
          <p className={hint + ' mt-1'}>
            {T('Suspicious', 'مشبوه')}: {vt.suspicious} · {T('Clean', 'نضيف')}: {vt.harmless} · {T('Undetected', 'غير مفحوص')}: {vt.undetected}
            {vt.type ? ' · ' + vt.type : ''}
            {vt.firstSeen ? ' · ' + T('first seen', 'أول ظهور') + ' ' + vt.firstSeen : ''}
          </p>
          {vt.tags && vt.tags.length ? <p className={hint}>{vt.tags.join(', ')}</p> : null}
          {vt.url ? (
            <a className={btn + ' mt-2 inline-flex'} href={vt.url} target="_blank" rel="noreferrer">
              {T('Full report', 'التقرير الكامل')}
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
