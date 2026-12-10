import React, { useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { langIsAr } from '../lib/appI18n';

interface Preset { id: string; name: string; baseUrl: string; modelId: string; keyUrl: string; kind?: string; keyOptional?: boolean }
interface Provider { provider: string; name: string; modelId: string; keyOptional: boolean; status: string; cooling: boolean; lastOkAt?: number | null; lastError?: string | null }
interface Props { isDark: boolean; onBack: () => void }

type Mode = 'fast' | 'expert' | 'auto';

/**
 * One model surface. Three choices, no provider names on the surface: the saved
 * providers sit behind the advanced disclosure, and routing and failover happen
 * on the server. The key is never shown again once saved.
 */
export default function ExternalModelView({ isDark, onBack }: Props) {
  const ar = langIsAr();
  const t = (en: string, arText: string) => (ar ? arText : en);
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const card = 'rounded-2xl border ' + (isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200');
  const field = 'w-full rounded-xl border px-3 py-2.5 text-sm outline-none ' + (isDark ? 'bg-neutral-950 border-neutral-800 text-neutral-100 placeholder:text-neutral-600' : 'bg-white border-neutral-300 text-neutral-900 placeholder:text-neutral-400');
  const primary = 'rounded-xl px-4 py-2.5 text-sm font-medium ' + (isDark ? 'bg-white text-neutral-900' : 'bg-neutral-900 text-white');

  const [mode, setMode] = useState<Mode>('auto');
  const [providers, setProviders] = useState<Provider[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [note, setNote] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [pick, setPick] = useState<Preset | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [modelId, setModelId] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    const res = await fetch('/api/external-model');
    const d = await res.json();
    setMode((d.mode as Mode) || 'auto');
    setProviders(Array.isArray(d.providers) ? d.providers : []);
    setPresets(Array.isArray(d.presets) ? d.presets : []);
    setNote(String(d.note || ''));
  };

  useEffect(() => {
    load().catch(() => setNote(t('Could not read the model state.', 'مقدرتش أقرأ حالة الموديل.')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = async (m: Mode) => {
    setMode(m);
    await fetch('/api/external-model/mode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: m }) }).catch(() => null);
    await load();
  };

  const save = async () => {
    if (!pick) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch('/api/external-model/providers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: pick.id, baseUrl, modelId, key }),
      });
      const d = await res.json();
      if (d.ok) {
        setKey('');
        setPick(null);
        await load();
        setResult({ ok: true, text: t('Saved. Press test to send one small request.', 'اتحفظ. دوس اختبر عشان يتبعت طلب صغير.') });
      } else {
        setResult({ ok: false, text: String(d.error || 'Save failed.') });
      }
    } catch (err) {
      setResult({ ok: false, text: String(err instanceof Error ? err.message : err) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    await fetch('/api/external-model/providers/' + id, { method: 'DELETE' }).catch(() => null);
    await load();
    setBusy(false);
  };

  const test = async () => {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch('/api/external-model/test', { method: 'POST' });
      const d = await res.json();
      if (d.ok) {
        const first = (d.results || []).find((r: any) => r.ok);
        setResult({ ok: true, text: t('Answered', 'رد') + (first ? ' · ' + first.ms + ' ms' : '') });
      } else {
        const failed = (d.results || []).filter((r: any) => !r.ok).map((r: any) => r.name + ': ' + r.detail).join('\n');
        setResult({ ok: false, text: failed || String(d.error || 'Test failed.') });
      }
      await load();
    } catch (err) {
      setResult({ ok: false, text: String(err instanceof Error ? err.message : err) });
    } finally {
      setBusy(false);
    }
  };

  const MODES: Array<{ id: Mode; label: string; hint: string }> = [
    { id: 'fast', label: t('Fast', 'سريع'), hint: t('Shortest wait', 'أسرع رد') },
    { id: 'expert', label: t('Expert', 'خبير'), hint: t('Strongest model', 'أقوى موديل') },
    { id: 'auto', label: t('Auto', 'أوتو'), hint: t('Picks per request', 'يختار لوحده') },
  ];

  return (
    <div className="max-w-2xl mx-auto px-4 py-4">
      <div className="flex items-center gap-2 mb-4">
        <button onClick={onBack} className={'p-2 rounded-full ' + (isDark ? 'hover:bg-neutral-800' : 'hover:bg-neutral-100')} aria-label={t('Back', 'رجوع')}>
          <ArrowRight className={'w-5 h-5 ' + (ar ? '' : 'rotate-180')} />
        </button>
        <h2 className="text-lg font-semibold">{t('Model', 'الموديل')}</h2>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-3">
        {MODES.map((m) => {
          const on = mode === m.id;
          return (
            <button
              key={m.id}
              onClick={() => choose(m.id)}
              className={'rounded-2xl border px-2 py-3 text-center transition ' + (on ? (isDark ? 'bg-white text-neutral-900 border-white' : 'bg-neutral-900 text-white border-neutral-900') : isDark ? 'border-neutral-800 text-neutral-300' : 'border-neutral-200 text-neutral-700')}
            >
              <div className="text-sm font-semibold">{m.label}</div>
              <div className={'text-[10px] mt-0.5 ' + (on ? 'opacity-70' : muted)}>{m.hint}</div>
            </button>
          );
        })}
      </div>

      <div className={'rounded-xl border px-4 py-3 text-sm mb-4 ' + (providers.length ? (isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200') : isDark ? 'bg-amber-950/40 border-amber-900/60 text-amber-200' : 'bg-amber-50 border-amber-200 text-amber-800')}>
        {providers.length
          ? t(providers.length + ' provider' + (providers.length > 1 ? 's' : '') + ' ready. Requests go to whichever answers first.', providers.length + ' مزود جاهز. الطلب بيروح لأول واحد يرد.')
          : t('No external model is connected. Sora answers with its own model.', 'مفيش موديل خارجي متوصل. سورا بيرد بموديله.')}
      </div>

      {providers.length ? (
        <button className={primary + ' mb-4'} disabled={busy} onClick={test}>{t('Test', 'اختبر')}</button>
      ) : null}

      {result ? (
        <div className={'mb-4 rounded-xl border px-4 py-3 text-sm whitespace-pre-wrap break-words ' + (result.ok ? (isDark ? 'bg-emerald-950/40 border-emerald-900/60 text-emerald-200' : 'bg-emerald-50 border-emerald-200 text-emerald-800') : isDark ? 'bg-rose-950/40 border-rose-900/60 text-rose-200' : 'bg-rose-50 border-rose-200 text-rose-800')} dir="auto">
          {result.text}
        </div>
      ) : null}

      <button className={'w-full flex items-center justify-between px-1 py-2 text-xs ' + muted} onClick={() => setAdvanced(!advanced)}>
        <span>{t('Advanced', 'متقدم')}</span>
        {advanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>

      {advanced ? (
        <div className={'mt-2 rounded-2xl border p-4 space-y-3 ' + (isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200')}>
          {providers.length ? (
            <div className="space-y-2">
              {providers.map((p) => (
                <div key={p.provider} className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm">{p.name}</div>
                    <div className={'text-[11px] truncate ' + muted} dir="ltr">
                      {p.modelId} · {p.cooling ? t('cooling down', 'في انتظار') : p.status === 'error' ? t('last call failed', 'آخر نداء فشل') : t('ready', 'جاهز')}
                    </div>
                  </div>
                  <button className={'text-xs px-2 py-1 rounded-lg ' + (isDark ? 'text-rose-400' : 'text-rose-600')} disabled={busy} onClick={() => remove(p.provider)}>{t('Remove', 'إزالة')}</button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2 pt-1">
            {presets.map((p) => (
              <button
                key={p.id}
                onClick={() => { setPick(p); setBaseUrl(p.baseUrl); setModelId(p.modelId); setKey(''); setResult(null); }}
                className={'rounded-full px-3 py-1.5 text-xs border ' + (pick?.id === p.id ? (isDark ? 'bg-white text-neutral-900 border-white' : 'bg-neutral-900 text-white border-neutral-900') : isDark ? 'border-neutral-800 text-neutral-300' : 'border-neutral-300 text-neutral-700')}
              >
                {p.name}
                {p.kind === 'reseller' ? <span className="opacity-70"> · {t('reseller', 'موزع')}</span> : null}
                {p.kind === 'paid-limited-free' ? <span className="opacity-70"> · {t('paid', 'مدفوع')}</span> : null}
                {p.keyOptional ? <span className="opacity-70"> · {t('no key', 'بدون مفتاح')}</span> : null}
              </button>
            ))}
          </div>

          {pick ? (
            <div className="space-y-2">
              <input className={field} dir="ltr" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.groq.com/openai/v1" />
              <input className={field} dir="ltr" value={modelId} onChange={(e) => setModelId(e.target.value)} placeholder="model id" />
              <input className={field} dir="ltr" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={pick.keyOptional ? t('No key needed for this one', 'ده مش محتاج مفتاح') : 'sk-...'} />
              <div className="flex items-center gap-2">
                <button className={primary} disabled={busy} onClick={save}>{t('Save', 'حفظ')}</button>
                <button className={'rounded-xl px-3 py-2 text-sm ' + muted} onClick={() => setPick(null)}>{t('Cancel', 'إلغاء')}</button>
              </div>
            </div>
          ) : null}

          <p className={'text-[11px] leading-relaxed ' + muted}>
            {t('Keys are encrypted on the server and never shown again. Only your own keys are used, and the order follows the mode you pick.', 'المفاتيح بتتشفر على السيرفر ومش بتظهر تاني. مفاتيحك بس هي المستخدمة، والترتيب بيمشي حسب الوضع اللي تختاره.')}
          </p>
        </div>
      ) : null}
    </div>
  );
}
