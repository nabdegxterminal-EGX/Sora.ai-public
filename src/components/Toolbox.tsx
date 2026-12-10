import React, { useEffect, useMemo, useState } from 'react';
import { Wrench, KeyRound, ShieldCheck, Binary, Fingerprint, Copy, Check } from 'lucide-react';
import { langIsAr } from '../lib/appI18n';

// Browser-only security tools. Nothing typed here is sent to a server, except the
// optional breach check, which sends only the first 5 characters of a SHA-1 hash.

const AR = langIsAr();
const T = (en: string, ar: string) => (AR ? ar : en);

type ToolId = 'jwt' | 'password' | 'encode' | 'hash';

const card = 'rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 p-4 sm:p-5';
const field =
  'w-full rounded-xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-black/40 px-3 py-2 text-xs font-mono text-slate-900 dark:text-neutral-100 outline-none focus:border-slate-500 dark:focus:border-neutral-400 select-text';
const btn =
  'px-3 py-1.5 rounded-lg border border-slate-300 dark:border-neutral-700 bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-xs font-mono text-slate-800 dark:text-neutral-200 transition-colors cursor-pointer';
const label = 'text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-neutral-400';

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={btn + ' inline-flex items-center gap-1'}
      disabled={!text}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {done ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
      <span>{done ? T('Copied', 'تم النسخ') : T('Copy', 'نسخ')}</span>
    </button>
  );
}

// ---------- helpers ----------
function b64urlToBytes(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const b64 = (s + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}
function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/0x/gi, '').replace(/[\s:,-]/g, '');
  if (clean.length % 2 !== 0 || /[^0-9a-fA-F]/.test(clean)) throw new Error('bad hex');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

async function digestHex(algo: string, text: string): Promise<string> {
  const buf = await crypto.subtle.digest(algo, enc.encode(text));
  return bytesToHex(new Uint8Array(buf));
}

function fmtTime(sec: number): string {
  try {
    return new Date(sec * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC');
  } catch {
    return String(sec);
  }
}

// ---------- JWT ----------
function JwtTool() {
  const [token, setToken] = useState('');
  const parsed = useMemo(() => {
    const t = token.trim().replace(/^Bearer\s+/i, '');
    if (!t) return null;
    const parts = t.split('.');
    if (parts.length < 2 || parts.length > 3) return { error: T('A JWT has 3 parts separated by dots.', 'الـ JWT مكوّن من 3 أجزاء بينهم نقط.') };
    try {
      const header = JSON.parse(dec.decode(b64urlToBytes(parts[0])));
      const payload = JSON.parse(dec.decode(b64urlToBytes(parts[1])));
      const notes: string[] = [];
      const now = Math.floor(Date.now() / 1000);
      const alg = String(header.alg || '');
      if (!alg) notes.push(T('No "alg" in the header.', 'مفيش "alg" في الهيدر.'));
      if (alg.toLowerCase() === 'none') notes.push(T('alg is "none": the token is unsigned. Servers must reject it.', 'الـ alg هو "none": التوكن من غير توقيع. السيرفر لازم يرفضه.'));
      if (parts.length === 2 || !parts[2]) notes.push(T('No signature part.', 'مفيش جزء توقيع.'));
      if (typeof payload.exp === 'number') {
        notes.push(payload.exp < now ? T('Expired at ', 'انتهى في ') + fmtTime(payload.exp) : T('Expires at ', 'ينتهي في ') + fmtTime(payload.exp));
      } else {
        notes.push(T('No "exp": this token never expires.', 'مفيش "exp": التوكن ده مابينتهيش.'));
      }
      if (typeof payload.nbf === 'number') notes.push(T('Not valid before ', 'مش صالح قبل ') + fmtTime(payload.nbf) + (payload.nbf > now ? T(' (not yet valid)', ' (لسه مابدأش)') : ''));
      if (typeof payload.iat === 'number') notes.push(T('Issued at ', 'اتصدر في ') + fmtTime(payload.iat));
      if (/^HS/i.test(alg)) notes.push(T('HMAC algorithm: a weak shared secret can be brute forced offline.', 'خوارزمية HMAC: لو السر ضعيف ممكن يتكسر أوفلاين.'));
      return { header, payload, notes, signature: parts[2] || '' };
    } catch {
      return { error: T('Could not decode. Check that this is a valid JWT.', 'مقدرتش أفك التشفير. اتأكد إن ده JWT صحيح.') };
    }
  }, [token]);

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className={label}>{T('Paste a JWT', 'الصق JWT')}</div>
        <textarea
          rows={4}
          dir="ltr"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="eyJhbGciOi..."
          className={field}
          spellCheck={false}
        />
      </div>
      {parsed && 'error' in parsed && parsed.error && <div className="text-xs text-slate-600 dark:text-neutral-300">{parsed.error}</div>}
      {parsed && 'header' in parsed && parsed.notes && (
        <div className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between"><span className={label}>Header</span><CopyButton text={JSON.stringify(parsed.header, null, 2)} /></div>
              <pre dir="ltr" className={field + ' whitespace-pre-wrap break-all'}>{JSON.stringify(parsed.header, null, 2)}</pre>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between"><span className={label}>Payload</span><CopyButton text={JSON.stringify(parsed.payload, null, 2)} /></div>
              <pre dir="ltr" className={field + ' whitespace-pre-wrap break-all'}>{JSON.stringify(parsed.payload, null, 2)}</pre>
            </div>
          </div>
          <ul className="text-xs space-y-1 text-slate-700 dark:text-neutral-300 list-disc ps-5">
            {parsed.notes.map((n, i) => <li key={i}>{n}</li>)}
          </ul>
          <div className="text-[11px] text-slate-500 dark:text-neutral-400">
            {T('The signature is not verified here. Decoding is local, nothing is uploaded.', 'التوقيع مش بيتأكد منه هنا. الفك بيحصل عندك والتوكن مابيترفعش.')}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- password strength ----------
const COMMON = ['password', '123456', '12345678', 'qwerty', 'abc123', 'letmein', 'admin', 'welcome', 'iloveyou', 'monkey', 'dragon', 'football', 'login', 'passw0rd', '111111', '123123', 'sora'];

function analysePassword(pw: string) {
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) pool += 33;
  let bits = pw.length && pool ? pw.length * Math.log2(pool) : 0;
  const issues: string[] = [];
  const lower = pw.toLowerCase();
  if (pw.length > 0 && pw.length < 12) issues.push(T('Shorter than 12 characters.', 'أقصر من 12 حرف.'));
  if (COMMON.some((c) => lower.includes(c))) { issues.push(T('Contains a very common password or word.', 'فيها كلمة باسورد شائعة جداً.')); bits = Math.min(bits, 28); }
  if (/(.)\1{2,}/.test(pw)) { issues.push(T('Repeats the same character 3+ times.', 'بتكرر نفس الحرف 3 مرات أو أكتر.')); bits *= 0.8; }
  if (/(012|123|234|345|456|567|678|789|abc|bcd|cde|def|qwe|wer|ert|asd|sdf|zxc)/i.test(pw)) { issues.push(T('Has an easy keyboard or number sequence.', 'فيها تسلسل سهل من الكيبورد أو الأرقام.')); bits *= 0.8; }
  if (/^[a-zA-Z]+$/.test(pw) && pw.length) issues.push(T('Letters only. Add digits and symbols, or make it longer.', 'حروف بس. زوّد أرقام ورموز أو خليها أطول.'));
  if (/(19|20)\d{2}/.test(pw)) { issues.push(T('Contains a year, which is easy to guess.', 'فيها سنة، وده سهل يتخمن.')); bits *= 0.7; }
  if (/^[A-Za-z]{3,12}\d{1,4}[^A-Za-z0-9]{0,2}$/.test(pw)) { issues.push(T('Looks like a word plus numbers, a pattern attackers try first.', 'شكلها كلمة وبعدها أرقام، وده أول نمط المخترقين بيجربوه.')); bits *= 0.7; }
  const perSec = 1e10; // offline attack on a fast hash
  const seconds = bits > 0 ? Math.pow(2, bits) / 2 / perSec : 0;
  return { bits: Math.round(bits), issues, seconds };
}
function fmtDuration(s: number): string {
  if (s < 1) return T('instantly', 'فوراً');
  const units: Array<[number, string, string]> = [
    [60, 'seconds', 'ثانية'], [3600, 'minutes', 'دقيقة'], [86400, 'hours', 'ساعة'], [31536000, 'days', 'يوم'], [31536000 * 100, 'years', 'سنة'],
  ];
  if (s < 60) return Math.round(s) + ' ' + T('seconds', 'ثانية');
  if (s < 3600) return Math.round(s / 60) + ' ' + T('minutes', 'دقيقة');
  if (s < 86400) return Math.round(s / 3600) + ' ' + T('hours', 'ساعة');
  if (s < 31536000) return Math.round(s / 86400) + ' ' + T('days', 'يوم');
  if (s < 31536000 * 1e6) return Math.round(s / 31536000).toLocaleString() + ' ' + T('years', 'سنة');
  void units;
  return T('millions of years or more', 'ملايين السنين أو أكتر');
}

function PasswordTool() {
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [breach, setBreach] = useState<string>('');
  const a = useMemo(() => analysePassword(pw), [pw]);
  useEffect(() => setBreach(''), [pw]);
  const level = !pw ? 0 : a.bits < 36 ? 1 : a.bits < 60 ? 2 : a.bits < 80 ? 3 : 4;
  const names = [T('Empty', 'فاضي'), T('Weak', 'ضعيف'), T('Fair', 'مقبول'), T('Good', 'كويس'), T('Strong', 'قوي')];

  const checkBreach = async () => {
    setBreach(T('Checking...', 'بيتفحص...'));
    try {
      const sha1 = (await digestHex('SHA-1', pw)).toUpperCase();
      const res = await fetch('https://api.pwnedpasswords.com/range/' + sha1.slice(0, 5), { headers: { 'Add-Padding': 'true' } });
      if (!res.ok) throw new Error('http ' + res.status);
      const text = await res.text();
      const line = text.split('\n').find((l) => l.startsWith(sha1.slice(5)));
      const count = line ? parseInt(line.split(':')[1], 10) : 0;
      setBreach(count > 0
        ? T('Found in ' + count.toLocaleString() + ' known breaches. Do not use it.', 'لقيناه في ' + count.toLocaleString() + ' تسريب معروف. ماتستخدموش.')
        : T('Not found in known breaches.', 'مش موجود في التسريبات المعروفة.'));
    } catch {
      setBreach(T('Breach check failed (offline or blocked).', 'فشل فحص التسريبات (مفيش نت أو محجوب).'));
    }
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className={label}>{T('Password to test', 'الباسورد المراد فحصه')}</div>
        <div className="flex gap-2">
          <input dir="ltr" type={show ? 'text' : 'password'} value={pw} onChange={(e) => setPw(e.target.value)} className={field} autoComplete="off" spellCheck={false} />
          <button type="button" className={btn} onClick={() => setShow(!show)}>{show ? T('Hide', 'إخفاء') : T('Show', 'إظهار')}</button>
        </div>
      </div>
      <div className="space-y-1">
        <div className="flex gap-1">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className={'h-2 flex-1 rounded-full ' + (i <= level ? 'bg-slate-900 dark:bg-white' : 'bg-slate-200 dark:bg-neutral-800')} />
          ))}
        </div>
        <div className="flex items-center justify-between text-xs font-mono text-slate-700 dark:text-neutral-300">
          <span>{names[level]}</span>
          <span>{a.bits} {T('bits of entropy (estimate)', 'بت إنتروبي (تقدير)')}</span>
        </div>
      </div>
      {pw && (
        <div className="text-xs text-slate-700 dark:text-neutral-300">
          {T('Time to crack offline at 10 billion guesses/second: ', 'وقت الكسر أوفلاين بمعدل 10 مليار تخمين في الثانية: ')}
          <span className="font-mono font-semibold">{fmtDuration(a.seconds)}</span>
        </div>
      )}
      {pw && a.issues.length > 0 && (
        <ul className="text-xs space-y-1 text-slate-700 dark:text-neutral-300 list-disc ps-5">
          {a.issues.map((n, i) => <li key={i}>{n}</li>)}
        </ul>
      )}
      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" className={btn} disabled={!pw} onClick={checkBreach}>{T('Check known breaches', 'افحص التسريبات المعروفة')}</button>
        {breach && <span className="text-xs text-slate-700 dark:text-neutral-300">{breach}</span>}
      </div>
      <div className="text-[11px] text-slate-500 dark:text-neutral-400">
        {T('Scoring runs in your browser. The breach check sends only the first 5 characters of the SHA-1 hash, never the password.', 'التقييم بيحصل في متصفحك. فحص التسريبات بيبعت أول 5 حروف من هاش SHA-1 بس، مش الباسورد.')}
      </div>
    </div>
  );
}

// ---------- encode / decode ----------
type Fmt = 'text' | 'base64' | 'base64url' | 'hex' | 'url';
const FMTS: Fmt[] = ['text', 'base64', 'base64url', 'hex', 'url'];

function toBytes(input: string, fmt: Fmt): Uint8Array {
  switch (fmt) {
    case 'text': return enc.encode(input);
    case 'base64': return Uint8Array.from(atob(input.replace(/\s/g, '')), (c) => c.charCodeAt(0));
    case 'base64url': return b64urlToBytes(input.replace(/\s/g, ''));
    case 'hex': return hexToBytes(input);
    case 'url': return enc.encode(decodeURIComponent(input));
  }
}
function fromBytes(bytes: Uint8Array, fmt: Fmt): string {
  switch (fmt) {
    case 'text': return dec.decode(bytes);
    case 'base64': return bytesToB64(bytes);
    case 'base64url': return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    case 'hex': return bytesToHex(bytes);
    case 'url': return encodeURIComponent(dec.decode(bytes));
  }
}

function EncodeTool() {
  const [input, setInput] = useState('');
  const [from, setFrom] = useState<Fmt>('text');
  const [to, setTo] = useState<Fmt>('base64');
  const result = useMemo(() => {
    if (!input) return { out: '', err: '' };
    try { return { out: fromBytes(toBytes(input, from), to), err: '' }; } catch { return { out: '', err: T('Input is not valid ' + from + '.', 'المدخل مش ' + from + ' صحيح.') }; }
  }, [input, from, to]);
  const sel = field + ' !w-auto';
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-700 dark:text-neutral-300">
        <span>{T('From', 'من')}</span>
        <select value={from} onChange={(e) => setFrom(e.target.value as Fmt)} className={sel}>{FMTS.map((f) => <option key={f} value={f}>{f}</option>)}</select>
        <span>{T('to', 'إلى')}</span>
        <select value={to} onChange={(e) => setTo(e.target.value as Fmt)} className={sel}>{FMTS.map((f) => <option key={f} value={f}>{f}</option>)}</select>
        <button type="button" className={btn} onClick={() => { setFrom(to); setTo(from); setInput(result.out); }}>{T('Swap', 'اعكس')}</button>
      </div>
      <textarea rows={4} dir="ltr" value={input} onChange={(e) => setInput(e.target.value)} placeholder={T('Input', 'المدخل')} className={field} spellCheck={false} />
      <div className="space-y-1">
        <div className="flex items-center justify-between"><span className={label}>{T('Result', 'النتيجة')}</span><CopyButton text={result.out} /></div>
        <pre dir="ltr" className={field + ' whitespace-pre-wrap break-all min-h-[3rem]'}>{result.err || result.out}</pre>
      </div>
    </div>
  );
}

// ---------- hash compare ----------
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function HashTool() {
  const [text, setText] = useState('');
  const [algo, setAlgo] = useState('SHA-256');
  const [computed, setComputed] = useState('');
  const [expected, setExpected] = useState('');
  useEffect(() => {
    let live = true;
    if (!text) { setComputed(''); return; }
    digestHex(algo, text).then((h) => { if (live) setComputed(h); }).catch(() => { if (live) setComputed(''); });
    return () => { live = false; };
  }, [text, algo]);
  const exp = expected.trim().toLowerCase().replace(/\s/g, '');
  const against = computed || '';
  const state = !exp ? 'idle' : against && safeEqual(against, exp) ? 'match' : 'no';
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-700 dark:text-neutral-300">
        <span>{T('Algorithm', 'الخوارزمية')}</span>
        <select value={algo} onChange={(e) => setAlgo(e.target.value)} className={field + ' !w-auto'}>
          {['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'].map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>
      <textarea rows={3} dir="ltr" value={text} onChange={(e) => setText(e.target.value)} placeholder={T('Text to hash', 'النص المراد عمل هاش له')} className={field} spellCheck={false} />
      <div className="space-y-1">
        <div className="flex items-center justify-between"><span className={label}>{T('Computed hash', 'الهاش المحسوب')}</span><CopyButton text={computed} /></div>
        <pre dir="ltr" className={field + ' whitespace-pre-wrap break-all min-h-[2.5rem]'}>{computed}</pre>
      </div>
      <div className="space-y-1">
        <div className={label}>{T('Expected hash to compare (hex)', 'الهاش المتوقع للمقارنة (hex)')}</div>
        <input dir="ltr" value={expected} onChange={(e) => setExpected(e.target.value)} className={field} spellCheck={false} />
      </div>
      {state !== 'idle' && (
        <div className={'text-xs font-mono font-semibold ' + (state === 'match' ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-neutral-300')}>
          {state === 'match' ? T('MATCH: the hashes are identical.', 'متطابق: الهاشين نفس بعض.') : T('NO MATCH: the hashes differ.', 'مش متطابق: الهاشين مختلفين.')}
        </div>
      )}
      <div className="text-[11px] text-slate-500 dark:text-neutral-400">
        {T('Uses the browser Web Crypto API. MD5 is not offered because it is broken for security use.', 'بيستخدم Web Crypto في المتصفح. MD5 مش موجود لأنه مكسور أمنياً.')}
      </div>
    </div>
  );
}

// ---------- shell ----------
export const Toolbox: React.FC = () => {
  const [tool, setTool] = useState<ToolId>('jwt');
  const tabs: Array<{ id: ToolId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'jwt', label: T('JWT decoder', 'فك JWT'), icon: KeyRound },
    { id: 'password', label: T('Password strength', 'قوة الباسورد'), icon: ShieldCheck },
    { id: 'encode', label: T('Base64 / Hex', 'Base64 / Hex'), icon: Binary },
    { id: 'hash', label: T('Hash compare', 'مقارنة الهاش'), icon: Fingerprint },
  ];
  return (
    <div className="space-y-4 pb-24" dir={AR ? 'rtl' : 'ltr'}>
      <div className={card}>
        <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-widest mb-1 text-slate-500 dark:text-neutral-400">
          <Wrench className="w-4 h-4" /> {T('Browser Security Toolbox', 'أدوات الأمان داخل المتصفح')}
        </div>
        <p className="text-sm text-slate-700 dark:text-neutral-300">
          {T('Small tools that run in your browser. Your input stays on your device.', 'أدوات صغيرة بتشتغل في متصفحك. اللي بتكتبه بيفضل على جهازك.')}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTool(t.id)}
              className={
                'px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors cursor-pointer ' +
                (active
                  ? 'bg-accent text-on-accent border-transparent'
                  : 'border-slate-300 dark:border-neutral-700 text-slate-700 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800')
              }
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>
      <div className={card}>
        {tool === 'jwt' && <JwtTool />}
        {tool === 'password' && <PasswordTool />}
        {tool === 'encode' && <EncodeTool />}
        {tool === 'hash' && <HashTool />}
      </div>
    </div>
  );
};
