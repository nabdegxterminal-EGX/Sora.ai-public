import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Search, ShieldCheck } from 'lucide-react';
import { langIsAr } from '../lib/appI18n';
import ExternalModelView from './ExternalModelView';

interface Props { isDark: boolean }
type Conn = { provider: string; account: string; status: string; lastOkAt?: number | null; lastError?: string | null };

const PROVIDERS = [
  { id: 'github', name: 'GitHub', hint: 'ghp_ / github_pat_', what: 'Repos, files, commits' },
  { id: 'vercel', name: 'Vercel', hint: 'Vercel token', what: 'Projects, deployments' },
  { id: 'figma', name: 'Figma', hint: 'figd_ token', what: 'Files, nodes (read-only)' },
];

const TOOLS = [
  { id: 'reputation', path: '/api/security/reputation', q: 'domain', what: 'Domain or link reputation' },
  { id: 'whois', path: '/api/security/whois', q: 'domain', what: 'WHOIS by RDAP' },
  { id: 'cve', path: '/api/security/cve', q: 'CVE id or word', what: 'CVE lookup (NVD)' },
  { id: 'advisories', path: '/api/security/advisories', q: '', what: 'CISA known exploited' },
  { id: 'geo', path: '/api/security/geo', q: 'IP address', what: 'IP geolocation' },
  { id: 'urlscan', path: '/api/security/urlscan', q: 'domain', what: 'urlscan.io (needs key)' },
];

/** Connections: only the providers that really work, plus the security tools that run without an account. */
export default function ConnectionsView({ isDark }: Props) {
  const ar = langIsAr();
  const t = (en: string, arText: string) => (ar ? arText : en);
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const card = 'rounded-2xl border overflow-hidden ' + (isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200');
  const sep = isDark ? 'border-neutral-800' : 'border-neutral-200';
  const field = 'w-full rounded-xl border px-3 py-2.5 text-sm outline-none ' + (isDark ? 'bg-neutral-950 border-neutral-800 text-neutral-100 placeholder:text-neutral-600' : 'bg-white border-neutral-300 text-neutral-900 placeholder:text-neutral-400');

  const [conns, setConns] = useState<Conn[]>([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [toolOpen, setToolOpen] = useState<string | null>(null);
  const [toolQ, setToolQ] = useState('');
  const [toolOut, setToolOut] = useState<{ ok: boolean; text: string } | null>(null);
  const [showExternal, setShowExternal] = useState(false);

  const load = async () => {
    const res = await fetch('/api/connections');
    const d = await res.json();
    setConns(Array.isArray(d.connections) ? d.connections : []);
  };

  useEffect(() => {
    load().catch(() => setConns([]));
  }, []);

  const byProvider = (id: string) => conns.find((c) => c.provider === id);

  const connect = async (provider: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/connections/' + provider + '/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const d = await res.json();
      if (d.ok) {
        setToken('');
        setOpen(null);
        await load();
        setMsg({ ok: true, text: t('Connected as ', 'اتوصل باسم ') + (d.account || '') });
      } else {
        setMsg({ ok: false, text: String(d.error || 'Connect failed.') });
      }
    } catch (err) {
      setMsg({ ok: false, text: String(err instanceof Error ? err.message : err) });
    } finally {
      setBusy(false);
    }
  };

  const testConn = async (provider: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/connections/' + provider + '/test', { method: 'POST' });
      const d = await res.json();
      setMsg(d.ok ? { ok: true, text: t('Live call passed as ', 'النداء الحقيقي نجح باسم ') + (d.account || '') } : { ok: false, text: String(d.error || 'Test failed.') });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: String(err instanceof Error ? err.message : err) });
    } finally {
      setBusy(false);
    }
  };

  const drop = async (provider: string) => {
    setBusy(true);
    await fetch('/api/connections/' + provider, { method: 'DELETE' }).catch(() => null);
    await load();
    setBusy(false);
  };

  const runTool = async (tool: typeof TOOLS[number]) => {
    setBusy(true);
    setToolOut(null);
    try {
      const url = tool.q ? tool.path + '?q=' + encodeURIComponent(toolQ) : tool.path;
      const res = await fetch(url);
      const d = await res.json();
      const text = d.error ? String(d.error) : summarize(tool.id, d, t);
      setToolOut({ ok: !d.error && !(d.configured === false), text });
    } catch (err) {
      setToolOut({ ok: false, text: String(err instanceof Error ? err.message : err) });
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    const providers = PROVIDERS.filter((p) => !s || p.name.toLowerCase().includes(s) || p.what.toLowerCase().includes(s));
    const tools = TOOLS.filter((x) => !s || x.what.toLowerCase().includes(s));
    return { providers, tools };
  }, [q]);

  if (showExternal) return <ExternalModelView isDark={isDark} onBack={() => setShowExternal(false)} />;

  return (
    <div className="max-w-2xl mx-auto px-4 py-4">
      <h2 className="text-lg font-semibold mb-1">{t('Connections', 'الموصلات')}</h2>
      <p className={'text-xs mb-3 ' + muted}>
        {t('Only what really works is listed here. Nothing shows as connected until a live call to the provider succeeds.', 'اللي شغال فعلاً بس هو اللي موجود. مفيش حاجة بتظهر متوصلة غير لما نداء حقيقي للمزود ينجح.')}
      </p>

      <div className={'flex items-center gap-2 rounded-full px-4 py-2.5 mb-4 border ' + (isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200')}>
        <Search className={'w-4 h-4 ' + muted} />
        <input className="bg-transparent outline-none text-sm w-full" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search connections and tools', 'ابحث في الموصلات والأدوات')} />
      </div>

      {msg ? (
        <div className={'mb-4 rounded-xl border px-4 py-2.5 text-sm ' + (msg.ok ? (isDark ? 'bg-emerald-950/40 border-emerald-900/60 text-emerald-200' : 'bg-emerald-50 border-emerald-200 text-emerald-800') : isDark ? 'bg-rose-950/40 border-rose-900/60 text-rose-200' : 'bg-rose-50 border-rose-200 text-rose-800')} dir="auto">
          {msg.text}
        </div>
      ) : null}

      {filtered.providers.length ? (
        <>
          <p className={'text-xs font-medium mb-2 ' + muted}>{t('Connectors', 'الموصلات')}</p>
          <div className={card + ' mb-5'}>
            {filtered.providers.map((p, i) => {
              const c = byProvider(p.id);
              return (
                <div key={p.id} className={(i ? 'border-t ' + sep : '')}>
                  <div className="flex items-center gap-3 px-4 py-3">
                    <div className={'w-9 h-9 rounded-xl flex items-center justify-center text-sm font-semibold ' + (isDark ? 'bg-neutral-800 text-neutral-200' : 'bg-neutral-100 text-neutral-700')}>
                      {p.name.slice(0, 1)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium">{p.name}</div>
                      <div className={'text-[11px] truncate ' + muted}>{c ? (c.account || t('connected', 'متوصل')) + (c.status === 'error' ? ' · ' + t('last call failed', 'آخر نداء فشل') : '') : p.what}</div>
                    </div>
                    {c ? (
                      <div className="flex items-center gap-2">
                        <button className={'text-xs px-2 py-1 rounded-lg ' + (isDark ? 'text-neutral-300 hover:bg-neutral-800' : 'text-neutral-700 hover:bg-neutral-100')} disabled={busy} onClick={() => testConn(p.id)}>
                          {t('Test', 'تجربة')}
                        </button>
                        <button className={'text-xs px-2 py-1 rounded-lg ' + (isDark ? 'text-rose-400 hover:bg-neutral-800' : 'text-rose-600 hover:bg-neutral-100')} disabled={busy} onClick={() => drop(p.id)}>
                          {t('Remove', 'إزالة')}
                        </button>
                      </div>
                    ) : (
                      <button className={'text-sm font-medium ' + (isDark ? 'text-neutral-100' : 'text-neutral-900')} onClick={() => { setOpen(open === p.id ? null : p.id); setToken(''); setMsg(null); }}>
                        {t('Connect', 'اتصل')}
                      </button>
                    )}
                  </div>
                  {open === p.id && !c ? (
                    <div className={'px-4 pb-3 space-y-2 border-t ' + sep + ' pt-3'}>
                      <input className={field} dir="ltr" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={p.hint} />
                      <div className="flex items-center gap-2">
                        <button className={'rounded-xl px-4 py-2 text-sm font-medium ' + (isDark ? 'bg-white text-neutral-900' : 'bg-neutral-900 text-white')} disabled={busy || !token} onClick={() => connect(p.id)}>
                          {t('Save and verify', 'حفظ وتأكيد')}
                        </button>
                        <button className={'rounded-xl px-3 py-2 text-sm ' + muted} onClick={() => setOpen(null)}>{t('Cancel', 'إلغاء')}</button>
                      </div>
                      <p className={'text-[11px] ' + muted}>{t('The token is checked against the provider before it is stored, encrypted, and it is never shown again.', 'التوكن بيتأكد عند المزود قبل ما يتخزن مشفر، ومش بيظهر تاني.')}</p>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      ) : null}

      {filtered.tools.length ? (
        <>
          <p className={'text-xs font-medium mb-2 flex items-center gap-1.5 ' + muted}>
            <ShieldCheck className="w-3.5 h-3.5" /> {t('Security tools', 'أدوات أمنية')}
          </p>
          <div className={card + ' mb-5'}>
            {filtered.tools.map((x, i) => (
              <div key={x.id} className={(i ? 'border-t ' + sep : '')}>
                <div className="flex items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm">{x.what}</div>
                    <div className={'text-[11px] ' + muted}>
                      {x.id === 'urlscan' ? t('Waiting on a free key', 'مستنية مفتاح مجاني') : t('Live, no key needed', 'شغالة، مش محتاجة مفتاح')}
                    </div>
                  </div>
                  <button className={'text-sm ' + (isDark ? 'text-neutral-100' : 'text-neutral-900')} onClick={() => { setToolOpen(toolOpen === x.id ? null : x.id); setToolQ(''); setToolOut(null); }}>
                    {t('Open', 'افتح')}
                  </button>
                </div>
                {toolOpen === x.id ? (
                  <div className={'px-4 pb-3 pt-3 border-t ' + sep + ' space-y-2'}>
                    {x.q ? <input className={field} dir="ltr" value={toolQ} onChange={(e) => setToolQ(e.target.value)} placeholder={x.q} /> : null}
                    <button className={'rounded-xl px-4 py-2 text-sm font-medium ' + (isDark ? 'bg-white text-neutral-900' : 'bg-neutral-900 text-white')} disabled={busy || (!!x.q && !toolQ)} onClick={() => runTool(x)}>
                      {t('Run', 'شغّل')}
                    </button>
                    {toolOut ? <pre className={'whitespace-pre-wrap break-words text-[12px] rounded-xl border p-3 ' + (toolOut.ok ? sep : 'border-rose-800/60')} dir="auto">{toolOut.text}</pre> : null}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </>
      ) : null}

      <p className={'text-xs font-medium mb-2 ' + muted}>{t('Model', 'الموديل')}</p>
      <div className={card}>
        <button className="w-full flex items-center gap-3 px-4 py-3 text-start" onClick={() => setShowExternal(true)}>
          <div className="flex-1">
            <div className="text-sm">{t('External model', 'موديل خارجي')}</div>
            <div className={'text-[11px] ' + muted}>{t('Any OpenAI-compatible provider', 'أي مزود متوافق مع OpenAI')}</div>
          </div>
          <ArrowRight className={'w-4 h-4 ' + muted + (ar ? '' : ' rotate-180')} />
        </button>
      </div>
    </div>
  );
}

function summarize(id: string, d: any, t: (en: string, ar: string) => string): string {
  try {
    if (id === 'reputation') return [d.target, d.verdict, d.blockedBy || '', (d.addresses || []).join(', ')].filter(Boolean).join('  ·  ');
    if (id === 'whois') return [d.target, d.registrar, 'created ' + (d.created || '?'), 'expires ' + (d.expires || '?'), (d.nameservers || []).join(', ')].filter(Boolean).join('  ·  ');
    if (id === 'cve') return (d.items || []).map((x: any) => x.id + '  ' + (x.score ?? '') + '  ' + (x.severity || '') + '\n' + (x.summary || '')).join('\n\n');
    if (id === 'advisories') return t('Catalogue ', 'الكتالوج ') + (d.version || '') + ' · ' + (d.total || 0) + '\n' + (d.items || []).slice(0, 8).map((x: any) => x.cve + '  ' + x.vendor + ' ' + x.product).join('\n');
    if (id === 'geo') return [d.ip, d.country, d.region, d.city, d.latitude + ',' + d.longitude, d.connection?.isp].filter(Boolean).join('  ·  ');
    if (id === 'urlscan') return d.note || d.error || (d.items || []).length + ' results';
  } catch {
    /* fall through */
  }
  return JSON.stringify(d).slice(0, 1200);
}
