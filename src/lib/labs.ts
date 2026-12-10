// Client helpers for the Labs features: API calls, chat export to PDF/image,
// file hashing, and the local heuristics used by the hash and link tools.

export interface ChatLine {
  role: 'user' | 'assistant';
  content: string;
  timestamp?: string;
}

export async function labPost<T = any>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data && (data.error || data.note)) || 'Request failed (' + res.status + ')');
  return data as T;
}

export async function labGet<T = any>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data && data.error) || 'Request failed (' + res.status + ')');
  return data as T;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Plain text for reports: strips fences so a PDF stays readable.
function plainText(markdown: string): string {
  return markdown
    .replace(/```[a-zA-Z0-9+#-]*\n([\s\S]*?)```/g, (_m, code) => '\n' + String(code).trim() + '\n')
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

/** Opens the print dialog with a clean report of the conversation, so it can be saved as PDF. */
export function exportChatAsPdf(messages: ChatLine[], title: string): { ok: boolean; reason?: string } {
  if (typeof window === 'undefined') return { ok: false, reason: 'No window' };
  const rows = messages
    .map((m) => {
      const who = m.role === 'user' ? 'You' : 'Sora';
      const when = m.timestamp ? ` · ${escapeHtml(m.timestamp)}` : '';
      return `<section class="msg ${m.role}">
        <header><span class="who">${who}</span><span class="when">${when}</span></header>
        <pre>${escapeHtml(plainText(m.content))}</pre>
      </section>`;
    })
    .join('\n');

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
  <style>
    @page { margin: 16mm; }
    * { box-sizing: border-box; }
    body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial, sans-serif; color: #111; margin: 0; padding: 24px; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    .meta { font-size: 11px; color: #666; margin-bottom: 18px; }
    .msg { border: 1px solid #ddd; border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; page-break-inside: avoid; }
    .msg.user { background: #f5f5f5; }
    .msg header { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #444; margin-bottom: 6px; }
    .msg.assistant header .who { color: #b91c1c; }
    pre { white-space: pre-wrap; word-wrap: break-word; font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 11px; line-height: 1.5; margin: 0; }
    footer { margin-top: 18px; font-size: 10px; color: #888; border-top: 1px solid #eee; padding-top: 8px; }
  </style></head><body>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">${messages.length} messages · exported ${new Date().toLocaleString()}</div>
  ${rows}
  <footer>Exported from Sora (sora.sora-ai.workers.dev)</footer>
  </body></html>`;

  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) return { ok: false, reason: 'The browser blocked the report window. Allow pop-ups for Sora and try again.' };
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  window.setTimeout(() => {
    try {
      win.print();
    } catch {
      /* the user can print from the opened tab */
    }
  }, 350);
  return { ok: true };
}

/** Draws the conversation on a canvas and returns it as a PNG blob. */
export async function renderChatImage(messages: ChatLine[], title: string): Promise<Blob> {
  const width = 1080;
  const pad = 44;
  const maxTextWidth = width - pad * 2 - 28;
  const bodyFont = '20px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
  const monoFont = '17px ui-monospace, Menlo, Consolas, monospace';

  const measure = document.createElement('canvas').getContext('2d');
  if (!measure) throw new Error('Canvas is not available in this browser.');
  measure.font = bodyFont;

  const wrap = (text: string, font: string): string[] => {
    measure.font = font;
    const lines: string[] = [];
    for (const paragraph of text.split('\n')) {
      if (!paragraph) {
        lines.push('');
        continue;
      }
      let current = '';
      for (const word of paragraph.split(/(\s+)/)) {
        const candidate = current + word;
        if (measure.measureText(candidate).width > maxTextWidth && current.trim()) {
          lines.push(current.trimEnd());
          current = word.trimStart();
        } else {
          current = candidate;
        }
      }
      if (current) lines.push(current.trimEnd());
    }
    return lines;
  };

  const cards = messages.slice(-14).map((m) => {
    const text = plainText(m.content).slice(0, 1400);
    const lines = wrap(text, bodyFont);
    return { role: m.role, lines, height: 46 + lines.length * 28 };
  });

  const headerHeight = 132;
  const totalHeight = Math.min(4000, headerHeight + cards.reduce((sum, c) => sum + c.height + 16, 0) + 48);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');

  ctx.fillStyle = '#0a0a0a';
  ctx.fillRect(0, 0, width, totalHeight);
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, width, headerHeight);
  ctx.fillStyle = '#f87171';
  ctx.font = 'bold 30px ui-sans-serif, system-ui, Arial, sans-serif';
  ctx.fillText('SORA', pad, 62);
  ctx.fillStyle = '#9ca3af';
  ctx.font = '18px ui-sans-serif, system-ui, Arial, sans-serif';
  ctx.fillText(title.slice(0, 70), pad, 94);
  ctx.fillStyle = '#4b5563';
  ctx.font = '14px ui-sans-serif, system-ui, Arial, sans-serif';
  ctx.fillText(new Date().toLocaleString(), pad, 118);

  let y = headerHeight + 28;
  for (const card of cards) {
    if (y + card.height > totalHeight - 40) break;
    ctx.fillStyle = card.role === 'user' ? '#1f2937' : '#141414';
    ctx.strokeStyle = card.role === 'user' ? '#374151' : '#262626';
    const boxX = pad;
    const boxW = width - pad * 2;
    const radius = 18;
    ctx.beginPath();
    ctx.moveTo(boxX + radius, y);
    ctx.lineTo(boxX + boxW - radius, y);
    ctx.quadraticCurveTo(boxX + boxW, y, boxX + boxW, y + radius);
    ctx.lineTo(boxX + boxW, y + card.height - radius);
    ctx.quadraticCurveTo(boxX + boxW, y + card.height, boxX + boxW - radius, y + card.height);
    ctx.lineTo(boxX + radius, y + card.height);
    ctx.quadraticCurveTo(boxX, y + card.height, boxX, y + card.height - radius);
    ctx.lineTo(boxX, y + radius);
    ctx.quadraticCurveTo(boxX, y, boxX + radius, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = card.role === 'user' ? '#93c5fd' : '#f87171';
    ctx.font = 'bold 13px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText(card.role === 'user' ? 'YOU' : 'SORA', boxX + 18, y + 26);

    ctx.fillStyle = '#e5e7eb';
    ctx.font = bodyFont;
    let lineY = y + 52;
    for (const line of card.lines) {
      ctx.fillText(line, boxX + 18, lineY);
      lineY += 28;
    }
    y += card.height + 16;
  }

  ctx.fillStyle = '#4b5563';
  ctx.font = '14px ui-monospace, Menlo, Consolas, monospace';
  ctx.fillText('sora.sora-ai.workers.dev', pad, totalHeight - 22);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not build the image.'))), 'image/png');
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------- hash identifier ----------

export interface HashGuess {
  name: string;
  confidence: 'likely' | 'possible';
  note: string;
}

const HEX_ONLY = /^[a-f0-9]+$/i;

/**
 * Names the hash types a pasted string could be, and how each one is attacked.
 * Length and charset narrow it down; nothing is sent anywhere.
 */
export function identifyHash(raw: string): { guesses: HashGuess[]; cleaned: string; note: string } {
  const cleaned = raw.trim().replace(/^0x/i, '');
  const notes = (len: number): HashGuess[] => {
    const out: HashGuess[] = [];
    if (len === 32) {
      out.push({ name: 'MD5', confidence: 'likely', note: 'Broken. Collisions can be generated in seconds, so a matching MD5 proves nothing. Cracked online in seconds for common passwords.' });
      out.push({ name: 'NTLM (Windows)', confidence: 'possible', note: 'Same 32 hex shape as MD5. Stolen NTLM hashes are reused directly in pass-the-hash attacks, no cracking needed.' });
      out.push({ name: 'MD4 / LM', confidence: 'possible', note: 'Legacy Windows hashes. Both are trivially crackable today.' });
    } else if (len === 40) {
      out.push({ name: 'SHA-1', confidence: 'likely', note: 'Deprecated. Chosen-prefix collisions (SHAttered, 2017) are practical; a match is not proof of integrity.' });
      out.push({ name: 'MySQL 4.1+ (mysql_native_password)', confidence: 'possible', note: 'Cracked offline with wordlists; MySQL 8 defaults to a stronger scheme now.' });
      out.push({ name: 'RIPEMD-160', confidence: 'possible', note: 'Rare outside Bitcoin addresses. Not a password hash.' });
    } else if (len === 56) {
      out.push({ name: 'SHA-224', confidence: 'possible', note: 'Truncated SHA-2. Fine for integrity, still fast for passwords.' });
    } else if (len === 64) {
      out.push({ name: 'SHA-256', confidence: 'likely', note: 'Strong for integrity. As a password hash it is fast, so it falls to GPU cracking; look for bcrypt/argon2 instead.' });
      out.push({ name: 'SHA3-256 / Keccak-256', confidence: 'possible', note: 'Same length as SHA-256. Keccak is what Ethereum uses.' });
      out.push({ name: 'BLAKE2s-256', confidence: 'possible', note: 'Fast modern hash, common in checksums and file dedupe.' });
    } else if (len === 96) {
      out.push({ name: 'SHA-384', confidence: 'likely', note: 'SHA-2 family, no practical breaks. Fast for password storage.' });
    } else if (len === 128) {
      out.push({ name: 'SHA-512', confidence: 'likely', note: 'Strong for integrity, fast for passwords. A salted KDF is still the right answer for credentials.' });
      out.push({ name: 'Whirlpool', confidence: 'possible', note: 'Legacy 512-bit hash, rarely seen outside old PHP systems.' });
    } else if (len === 16) {
      out.push({ name: 'CRC-64 / short digest', confidence: 'possible', note: 'Checksum, not a security hash. Trivially forgeable.' });
    }
    return out;
  };

  if (!cleaned) return { guesses: [], cleaned, note: 'Paste a hash to identify it.' };

  if (!HEX_ONLY.test(cleaned)) {
    const guesses: HashGuess[] = [];
    if (/^\$2[aby]\$\d{2}\$/.test(cleaned)) {
      guesses.push({ name: 'bcrypt', confidence: 'likely', note: 'Salted and deliberately slow. Cost factor is the number after $2a$: 10-12 is normal, 4-6 is weak. Cracked only slowly, with wordlists.' });
    }
    if (/^\$argon2(id|i|d)\$/.test(cleaned)) {
      guesses.push({ name: 'Argon2', confidence: 'likely', note: 'Memory-hard and current best practice. Weak only if memory or iterations were set too low.' });
    }
    if (/^\$pbkdf2/.test(cleaned) || /^\$pbkdf2-sha256\$/.test(cleaned)) {
      guesses.push({ name: 'PBKDF2', confidence: 'likely', note: 'Fine if the iteration count is high (100k+). Low counts crack quickly on GPUs.' });
    }
    if (/^\$6\$/.test(cleaned)) guesses.push({ name: 'SHA-512 crypt (Linux)', confidence: 'likely', note: 'Default /etc/shadow format on many distros. Crackable with wordlists if the password is weak.' });
    if (/^\$5\$/.test(cleaned)) guesses.push({ name: 'SHA-256 crypt (Linux)', confidence: 'likely', note: 'Older /etc/shadow format, same weaknesses as SHA-512 crypt.' });
    if (/^\$1\$/.test(cleaned)) guesses.push({ name: 'MD5 crypt (Linux)', confidence: 'likely', note: 'Obsolete, fast to crack. Should be migrated.' });
    if (/^[A-Za-z0-9+/]{27}=?$/.test(cleaned)) guesses.push({ name: 'Base64 of a 20-byte value (often SHA-1)', confidence: 'possible', note: 'Not a hash format itself. Decode it first, then identify the bytes.' });
    if (/^[A-Za-z0-9_-]{43}$/.test(cleaned)) guesses.push({ name: 'Base64url of 32 bytes (often SHA-256 or an API token)', confidence: 'possible', note: 'Base64url is used in JWTs and tokens. If it came from a token, treat it as a live secret.' });
    if (guesses.length === 0) {
      return { guesses, cleaned, note: 'Not a standard hash format. If it contains a colon or dollar signs, it may be a salted hash from an app-specific scheme.' };
    }
    return { guesses, cleaned, note: '' };
  }

  const guesses = notes(cleaned.length);
  if (guesses.length === 0) {
    return { guesses, cleaned, note: `Hex string of ${cleaned.length} characters: no common hash uses that length. It could be a truncated hash, a key fragment, or part of a longer value.` };
  }
  return { guesses, cleaned, note: '' };
}

// ---------- link heuristics ----------

export interface LinkSignal {
  level: 'danger' | 'warn' | 'ok' | 'info';
  text: string;
}

const SHORTENERS = ['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'cutt.ly', 'rb.gy', 'shorturl.at', 'rebrand.ly', 't.ly', 'lnkd.in'];
const RISKY_TLDS = ['zip', 'mov', 'top', 'xyz', 'click', 'link', 'work', 'gq', 'tk', 'ml', 'cf', 'ga', 'rest', 'country', 'stream', 'download', 'review', 'kim', 'party', 'science', 'loan'];
const BRANDS = ['paypal', 'apple', 'microsoft', 'google', 'facebook', 'instagram', 'whatsapp', 'netflix', 'amazon', 'binance', 'vodafone', 'instapay', 'nbe', 'banquemisr', 'steam', 'discord', 'telegram', 'dhl', 'fedex', 'aramex'];
const PHISH_WORDS = ['login', 'signin', 'verify', 'secure', 'update', 'account', 'wallet', 'unlock', 'confirm', 'billing', 'recovery', 'support', 'auth'];

/** Scores a pasted link for the usual phishing tells. Runs entirely in the browser. */
export function inspectLink(raw: string): { signals: LinkSignal[]; url: URL | null; host: string } {
  const signals: LinkSignal[] = [];
  const trimmed = raw.trim();
  if (!trimmed) return { signals: [], url: null, host: '' };
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
  let url: URL | null = null;
  try {
    url = new URL(withScheme);
  } catch {
    return { signals: [{ level: 'info', text: 'That does not look like a link. Paste something like https://example.com.' }], url: null, host: '' };
  }
  const host = url.hostname.toLowerCase();
  const labels = host.split('.');
  const tld = labels[labels.length - 1] || '';
  const full = url.toString();

  if (url.protocol === 'http:') signals.push({ level: 'warn', text: 'Plain http: the page travels unencrypted and can be changed in transit.' });
  else signals.push({ level: 'ok', text: 'Uses https.' });

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) signals.push({ level: 'danger', text: 'The address is a raw IP instead of a domain name. Real brands almost never send links like this.' });
  if (trimmed.includes('@') && full.includes('@')) signals.push({ level: 'danger', text: 'The link has an "@" before the host, a classic trick to hide the real destination.' });
  if (host.startsWith('xn--') || labels.some((l) => l.startsWith('xn--'))) signals.push({ level: 'danger', text: 'Punycode in the domain: the visible letters may not be the real ones (homoglyph attack).' });
  if (SHORTENERS.includes(host)) signals.push({ level: 'warn', text: 'Shortened link: the real destination is hidden until you open it.' });
  if (RISKY_TLDS.includes(tld)) signals.push({ level: 'warn', text: `The .${tld} extension is heavily used in phishing campaigns.` });
  if (labels.length >= 5) signals.push({ level: 'warn', text: `${labels.length} subdomain levels. Long chains like login.secure.account.example.tld are a common disguise.` });
  if (host.length > 40) signals.push({ level: 'warn', text: 'Very long domain name.' });
  if (/[0-9]{5,}/.test(host)) signals.push({ level: 'warn', text: 'Long number inside the domain, often used to make it look unique per victim.' });

  const brandHit = BRANDS.find((b) => host.includes(b));
  if (brandHit) {
    const registered = labels.slice(-2).join('.');
    const brandOwnsDomain = registered.startsWith(brandHit + '.') || registered === brandHit + '.com' || registered.includes(brandHit);
    if (!brandOwnsDomain) signals.push({ level: 'danger', text: `The name "${brandHit}" appears in the address but the registered domain is ${registered}, which does not belong to that brand.` });
    else signals.push({ level: 'ok', text: `The address is on the brand's own domain (${registered}).` });
  }

  const pathAndQuery = (url.pathname + url.search).toLowerCase();
  const phishWord = PHISH_WORDS.find((w) => pathAndQuery.includes(w));
  if (phishWord) signals.push({ level: 'warn', text: `The path contains "${phishWord}", a word phishing pages use to look official.` });
  if (pathAndQuery.length > 90) signals.push({ level: 'warn', text: 'Unusually long path or query string.' });
  if (/%[0-9a-f]{2}%[0-9a-f]{2}%[0-9a-f]{2}/i.test(full)) signals.push({ level: 'warn', text: 'Heavily percent-encoded path, sometimes used to hide the real target.' });
  if (/\.(exe|scr|apk|msi|bat|cmd|jar|vbs|js)$/i.test(url.pathname)) signals.push({ level: 'danger', text: 'The link points straight at an executable file. Do not run it.' });

  if (signals.every((s) => s.level === 'ok')) signals.push({ level: 'info', text: 'No classic phishing tells found. That is not a guarantee: a clean domain can still host a scam page.' });
  return { signals, url, host };
}

// ---------- file helpers ----------

export async function hashFile(file: File): Promise<{ sha256: string; sha1: string }> {
  const buffer = await file.arrayBuffer();
  const [sha256, sha1] = await Promise.all([
    crypto.subtle.digest('SHA-256', buffer),
    crypto.subtle.digest('SHA-1', buffer),
  ]);
  const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return { sha256: hex(sha256), sha1: hex(sha1) };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

export function entropyOf(bytes: Uint8Array): number {
  const counts = new Array<number>(256).fill(0);
  for (let i = 0; i < bytes.length; i++) counts[bytes[i]]++;
  let entropy = 0;
  for (const count of counts) {
    if (!count) continue;
    const p = count / bytes.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

const MAGIC: Array<{ sig: number[]; name: string; kind: string }> = [
  { sig: [0x4d, 0x5a], name: 'Windows executable (MZ / PE)', kind: 'executable' },
  { sig: [0x7f, 0x45, 0x4c, 0x46], name: 'Linux executable (ELF)', kind: 'executable' },
  { sig: [0x50, 0x4b, 0x03, 0x04], name: 'ZIP archive (also docx/xlsx/apk/jar)', kind: 'archive' },
  { sig: [0x25, 0x50, 0x44, 0x46], name: 'PDF document', kind: 'document' },
  { sig: [0x89, 0x50, 0x4e, 0x47], name: 'PNG image', kind: 'image' },
  { sig: [0xff, 0xd8, 0xff], name: 'JPEG image', kind: 'image' },
  { sig: [0x47, 0x49, 0x46, 0x38], name: 'GIF image', kind: 'image' },
  { sig: [0xd0, 0xcf, 0x11, 0xe0], name: 'Legacy Office document (OLE)', kind: 'document' },
  { sig: [0x52, 0x61, 0x72, 0x21], name: 'RAR archive', kind: 'archive' },
  { sig: [0x37, 0x7a, 0xbc, 0xaf], name: '7-Zip archive', kind: 'archive' },
  { sig: [0x1f, 0x8b], name: 'Gzip archive', kind: 'archive' },
  { sig: [0x23, 0x21], name: 'Script with a shebang line', kind: 'script' },
];

export function sniffFile(head: Uint8Array): { name: string; kind: string } | null {
  for (const entry of MAGIC) {
    if (entry.sig.every((byte, i) => head[i] === byte)) return { name: entry.name, kind: entry.kind };
  }
  return null;
}

const SUSPICIOUS_STRINGS: Array<{ pattern: RegExp; text: string }> = [
  { pattern: /powershell(\.exe)?\s+-(enc|encodedcommand)/i, text: 'PowerShell with a base64 encoded command, a common dropper pattern.' },
  { pattern: /Invoke-Expression|IEX\s*\(/i, text: 'Invoke-Expression (IEX) runs a string as code.' },
  { pattern: /DownloadString|DownloadFile|WebClient/i, text: 'Downloads and runs content from the internet.' },
  { pattern: /cmd\.exe\s*\/c|wscript\.shell|ShellExecute/i, text: 'Shell execution through Windows scripting.' },
  { pattern: /AutoOpen|Document_Open|Workbook_Open/i, text: 'Office macro that runs when the document opens.' },
  { pattern: /CreateObject\("WScript\.Shell"\)/i, text: 'VBScript shell object, typical of macro malware.' },
  { pattern: /\/bin\/sh\s+-c|curl\s+[^|]+\|\s*(ba)?sh/i, text: 'Pipes a download straight into a shell.' },
  { pattern: /eval\s*\(\s*(atob|base64_decode)/i, text: 'Decodes and evaluates base64 at runtime.' },
  { pattern: /chmod\s+\+x|nc\s+-e|ncat\s+-e/i, text: 'Makes a file executable or opens a reverse shell.' },
  { pattern: /Mozilla\/5\.0.*(curl|python-requests|wget)/i, text: 'Pretends to be a browser while using a scripted client.' },
];

export function scanStrings(text: string): string[] {
  const hits: string[] = [];
  for (const entry of SUSPICIOUS_STRINGS) {
    if (entry.pattern.test(text)) hits.push(entry.text);
  }
  return hits;
}
