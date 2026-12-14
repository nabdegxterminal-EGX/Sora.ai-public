// Password reset: /forgot asks for the email, /reset takes the code Firebase mailed and sets a
// new password. Both are server-rendered, so they work with JavaScript off and never show a
// blank screen: every state is a rendered panel (form, loading, sent, error).

import { FB, langOf, type Lang } from './auth.ts';
import { bumpSessionEpochByEmail, type D1Db } from './db.ts';

const STR = {
  en: {
    forgotTitle: 'Reset your password',
    forgotSub: 'Enter the email on your Sora account and we will send you a link to set a new password.',
    resetTitle: 'Set a new password',
    resetSub: 'Choose a new password for your account.',
    email: 'Email',
    newPassword: 'New password',
    send: 'Send the link',
    save: 'Save the new password',
    sending: 'Sending the link...',
    saving: 'Saving the password...',
    sentTitle: 'Check your email',
    sentBody: 'If that address has a Sora account, a reset link is on its way. It expires in one hour.',
    sentHint: 'Nothing arrived? Check the spam folder, then try again.',
    doneTitle: 'Password changed',
    doneBody: 'You can sign in with your new password now.',
    toSignin: 'Go to sign in',
    again: 'Send another link',
    badCodeTitle: 'This link is not usable',
    badCodeBody: 'The link is incomplete or has already been used.',
    badCodeNext: 'Request a new link and open the newest email.',
    expiredTitle: 'This link has expired',
    expiredBody: 'Reset links are valid for one hour.',
    weakTitle: 'That password is too weak',
    weakBody: 'Use at least 8 characters, with letters and numbers.',
    tooManyTitle: 'Too many attempts',
    tooManyBody: 'Wait a few minutes before trying again.',
    offlineTitle: 'Could not reach the server',
    offlineBody: 'Check your connection and try again.',
    missingEmail: 'Enter your email address.',
    missingPw: 'Enter a new password.',
    notConfigured: 'Password reset is not configured on this deployment.',
    requestNew: 'Request a new link',
  },
  ar: {
    forgotTitle: 'استعادة كلمة السر',
    forgotSub: 'اكتب الإيميل اللي على حسابك في سورا وهنبعتلك لينك تعمل بيه كلمة سر جديدة.',
    resetTitle: 'كلمة سر جديدة',
    resetSub: 'اختار كلمة سر جديدة لحسابك.',
    email: 'الإيميل',
    newPassword: 'كلمة السر الجديدة',
    send: 'ابعت اللينك',
    save: 'احفظ كلمة السر',
    sending: 'بيبعت اللينك...',
    saving: 'بيحفظ كلمة السر...',
    sentTitle: 'شوف إيميلك',
    sentBody: 'لو الإيميل ده عليه حساب في سورا، لينك الاستعادة في السكة. صلاحيته ساعة واحدة.',
    sentHint: 'مجاش حاجة؟ بص على مجلد السبام وجرب تاني.',
    doneTitle: 'كلمة السر اتغيرت',
    doneBody: 'تقدر تدخل بكلمة السر الجديدة دلوقتي.',
    toSignin: 'روح لتسجيل الدخول',
    again: 'ابعت لينك تاني',
    badCodeTitle: 'اللينك ده مش صالح',
    badCodeBody: 'اللينك ناقص أو اتستخدم قبل كده.',
    badCodeNext: 'اطلب لينك جديد وافتح أحدث إيميل.',
    expiredTitle: 'اللينك انتهت صلاحيته',
    expiredBody: 'لينك الاستعادة صلاحيته ساعة واحدة.',
    weakTitle: 'كلمة السر ضعيفة',
    weakBody: 'استخدم 8 حروف على الأقل، فيهم حروف وأرقام.',
    tooManyTitle: 'محاولات كتير',
    tooManyBody: 'استنى شوية وجرب تاني.',
    offlineTitle: 'مش قادر أوصل للسيرفر',
    offlineBody: 'اتأكد من النت وجرب تاني.',
    missingEmail: 'اكتب إيميلك.',
    missingPw: 'اكتب كلمة السر الجديدة.',
    notConfigured: 'استعادة كلمة السر مش متظبطة على النسخة دي.',
    requestNew: 'اطلب لينك جديد',
  },
};

const CSS = `
:root{color-scheme:dark}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:clamp(14px,3.4vw,34px);background:#000;color:#ededed;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}
.card{position:relative;width:100%;max-width:440px;border:1px solid rgba(195,195,195,.22);border-radius:22px;background:linear-gradient(180deg,#141414,#080808);padding:clamp(22px,4vw,34px);box-shadow:0 44px 110px -46px rgba(0,0,0,.95)}
h1{margin:0 0 6px;font-size:22px;line-height:1.25;letter-spacing:-.01em}
.sub{margin:0 0 20px;font-size:13.5px;line-height:1.6;color:#9e9e9e}
label{display:block;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#757575;margin:0 0 6px}
input{width:100%;padding:13px 14px;border-radius:12px;border:1px solid rgba(161,161,161,.22);background:#0b0b0b;color:#ededed;font-size:15px;outline:none}
input:focus{border-color:#8f8f8f;box-shadow:0 0 0 3px rgba(160,160,160,.12)}
.field{margin-bottom:14px}
button{width:100%;margin-top:4px;padding:13px 16px;border-radius:12px;border:0;background:#fff;color:#000;font-size:14px;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px}
button:hover{opacity:.92}
button[disabled]{opacity:.6;cursor:progress}
.spin{width:14px;height:14px;border-radius:50%;border:2px solid rgba(0,0,0,.25);border-top-color:#000;animation:sp .7s linear infinite}
@keyframes sp{to{transform:rotate(360deg)}}
.panel{margin:0 0 16px;padding:13px 14px;border-radius:12px;font-size:13px;line-height:1.6;border:1px solid rgba(161,161,161,.22);background:rgba(255,255,255,.03)}
.panel.error{border-color:rgba(239,68,68,.4);background:rgba(239,68,68,.1);color:#fca5a5}
.panel.ok{border-color:rgba(255,255,255,.28);background:rgba(255,255,255,.06);color:#ededed}
.panel b{display:block;margin-bottom:4px;font-size:13.5px}
.panel .next{display:block;margin-top:6px;color:#bdbdbd;font-size:12.5px}
a{color:#fff}
.links{margin-top:16px;font-size:12.5px;color:#9e9e9e;text-align:center}
.links a{text-decoration:none;border-bottom:1px solid rgba(255,255,255,.25)}
.brand{display:flex;align-items:center;gap:8px;margin-bottom:18px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#757575}
`;

function esc(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

type Panel = { kind: 'error' | 'ok'; title: string; body: string; next?: string } | null;

function render(opts: {
  lang: Lang;
  title: string;
  sub: string;
  form?: { action: string; fields: string; submit: string; busy: string; hidden?: string };
  panel?: Panel;
  links?: string;
  status?: number;
}): Response {
  const { lang } = opts;
  const panel = opts.panel
    ? `<div class="panel ${opts.panel.kind}" role="${opts.panel.kind === 'error' ? 'alert' : 'status'}"><b>${esc(opts.panel.title)}</b>${esc(opts.panel.body)}${opts.panel.next ? `<span class="next">${esc(opts.panel.next)}</span>` : ''}</div>`
    : '';
  const form = opts.form
    ? `<form method="POST" action="${esc(opts.form.action)}" id="f">${opts.form.hidden || ''}${opts.form.fields}<button type="submit" id="go"><span class="spin" id="sp" hidden></span><span id="lb">${esc(opts.form.submit)}</span></button></form>`
    : '';
  const html = `<!doctype html>
<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
<meta name="robots" content="noindex,nofollow"/><meta name="theme-color" content="#000000"/><meta name="color-scheme" content="dark"/>
<title>${esc(opts.title)} - Sora</title>
<link rel="icon" type="image/png" sizes="64x64" href="/favicon.png?v=2"/>
<link rel="preconnect" href="https://fonts.googleapis.com"/><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet"/>
<style>${CSS}</style></head>
<body><main class="card">
<div class="brand">SORA</div>
<h1>${esc(opts.title)}</h1>
<p class="sub">${esc(opts.sub)}</p>
${panel}
${form}
${opts.links ? `<div class="links">${opts.links}</div>` : ''}
</main>
<script>
(function(){
  var f=document.getElementById('f');if(!f)return;
  var sp=document.getElementById('sp'),lb=document.getElementById('lb'),go=document.getElementById('go');
  var busy=${JSON.stringify(opts.form ? opts.form.busy : '')};
  f.addEventListener('submit',function(){
    if(!f.checkValidity())return;
    go.disabled=true;sp.hidden=false;lb.textContent=busy;
  });
})();
</script></body></html>`;
  return new Response(html, {
    status: opts.status || 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function firebase(endpoint: string, body: Record<string, unknown>): Promise<{ ok: boolean; code: string; email?: string }> {
  if (!FB.apiKey) return { ok: false, code: 'NOT_CONFIGURED' };
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${endpoint}?key=${encodeURIComponent(FB.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      // The reset response carries the account email, which is how the session epoch finds the row.
      const data = (await res.json().catch(() => ({}))) as { email?: string };
      return { ok: true, code: '', email: typeof data?.email === 'string' ? data.email : '' };
    }
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    const msg = String(data?.error?.message || 'UNKNOWN');
    return { ok: false, code: msg.split(' ')[0] || 'UNKNOWN' };
  } catch {
    return { ok: false, code: 'NETWORK' };
  }
}

/**
 * Asks Firebase which account a reset code belongs to. This is the fallback for revoking sessions
 * when the reset response does not carry the email: the same endpoint with only the code returns
 * the account and changes nothing. Failures are ignored; the reset itself reports the real error.
 */
async function verifyCodeEmail(code: string): Promise<string> {
  if (!FB.apiKey) return '';
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=${encodeURIComponent(FB.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oobCode: code }),
    });
    if (!res.ok) return '';
    const data = (await res.json().catch(() => ({}))) as { email?: string };
    return typeof data?.email === 'string' ? data.email : '';
  } catch {
    return '';
  }
}

function emailField(lang: Lang, value = ''): string {
  const s = STR[lang];
  return `<div class="field"><label for="email">${esc(s.email)}</label><input id="email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(value)}" required/></div>`;
}

function passwordField(lang: Lang): string {
  const s = STR[lang];
  return `<div class="field"><label for="pw">${esc(s.newPassword)}</label><input id="pw" name="password" type="password" autocomplete="new-password" minlength="8" required/></div>`;
}

export async function handleReset(req: Request, env?: { DB?: D1Db }): Promise<Response> {
  const lang = langOf(req);
  const s = STR[lang];
  const url = new URL(req.url);
  const path = url.pathname;
  const signinLink = `<a href="/login">${esc(s.toSignin)}</a>`;

  if (path === '/forgot') {
    if (req.method === 'GET') {
      return render({
        lang,
        title: s.forgotTitle,
        sub: s.forgotSub,
        form: { action: '/forgot', fields: emailField(lang), submit: s.send, busy: s.sending },
        links: signinLink,
      });
    }
    const form = await req.formData().catch(() => null);
    const email = String(form?.get('email') || '').trim();
    if (!email) {
      return render({ lang, title: s.forgotTitle, sub: s.forgotSub, panel: { kind: 'error', title: s.missingEmail, body: '' }, form: { action: '/forgot', fields: emailField(lang, email), submit: s.send, busy: s.sending }, links: signinLink, status: 400 });
    }
    const out = await firebase('sendOobCode', { requestType: 'PASSWORD_RESET', email });
    // EMAIL_NOT_FOUND is reported as success on purpose: it keeps the page from telling a
    // stranger whether an address has an account.
    if (out.ok || out.code === 'EMAIL_NOT_FOUND') {
      return render({ lang, title: s.sentTitle, sub: s.sentBody, panel: { kind: 'ok', title: s.sentTitle, body: s.sentHint }, links: `<a href="/forgot">${esc(s.again)}</a> &middot; ${signinLink}` });
    }
    if (out.code === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
      return render({ lang, title: s.forgotTitle, sub: s.forgotSub, panel: { kind: 'error', title: s.tooManyTitle, body: s.tooManyBody }, form: { action: '/forgot', fields: emailField(lang, email), submit: s.send, busy: s.sending }, links: signinLink, status: 429 });
    }
    if (out.code === 'NOT_CONFIGURED') {
      return render({ lang, title: s.forgotTitle, sub: s.forgotSub, panel: { kind: 'error', title: s.notConfigured, body: '' }, links: signinLink, status: 503 });
    }
    return render({ lang, title: s.forgotTitle, sub: s.forgotSub, panel: { kind: 'error', title: s.offlineTitle, body: s.offlineBody, next: s.sentHint }, form: { action: '/forgot', fields: emailField(lang, email), submit: s.send, busy: s.sending }, links: signinLink, status: 502 });
  }

  // /reset
  if (req.method === 'GET') {
    const code = String(url.searchParams.get('oobCode') || '').trim();
    if (!code) {
      return render({
        lang,
        title: s.badCodeTitle,
        sub: s.badCodeBody,
        panel: { kind: 'error', title: s.badCodeTitle, body: s.badCodeBody, next: s.badCodeNext },
        links: `<a href="/forgot">${esc(s.requestNew)}</a> &middot; ${signinLink}`,
        status: 400,
      });
    }
    return render({
      lang,
      title: s.resetTitle,
      sub: s.resetSub,
      form: {
        action: '/reset',
        hidden: `<input type="hidden" name="oobCode" value="${esc(code)}"/>`,
        fields: passwordField(lang),
        submit: s.save,
        busy: s.saving,
      },
      links: signinLink,
    });
  }

  const form = await req.formData().catch(() => null);
  const code = String(form?.get('oobCode') || '').trim();
  const password = String(form?.get('password') || '');
  const keepCode = `<input type="hidden" name="oobCode" value="${esc(code)}"/>`;
  const formAgain = (panel: Panel, status: number) =>
    render({ lang, title: s.resetTitle, sub: s.resetSub, panel, form: { action: '/reset', hidden: keepCode, fields: passwordField(lang), submit: s.save, busy: s.saving }, links: signinLink, status });

  if (!code) {
    return render({ lang, title: s.badCodeTitle, sub: s.badCodeBody, panel: { kind: 'error', title: s.badCodeTitle, body: s.badCodeBody, next: s.badCodeNext }, links: `<a href="/forgot">${esc(s.requestNew)}</a>`, status: 400 });
  }
  if (!password) return formAgain({ kind: 'error', title: s.missingPw, body: '' }, 400);

  // Look the code up first: once it is used it is spent, and this is the fallback identity for the
  // session revocation below when the reset response does not include the email.
  const codeEmail = await verifyCodeEmail(code);
  const out = await firebase('resetPassword', { oobCode: code, newPassword: password });
  if (out.ok) {
    // Changing the password ends every session that was signed in with the old one.
    const account = out.email || codeEmail;
    if (env?.DB && account) {
      try {
        await bumpSessionEpochByEmail(env.DB, account);
      } catch {
        // A failed bump must not hide the success page; the reset itself already happened.
      }
    }
    return render({ lang, title: s.doneTitle, sub: s.doneBody, panel: { kind: 'ok', title: s.doneTitle, body: s.doneBody }, links: `<a href="/login">${esc(s.toSignin)}</a>` });
  }
  if (out.code === 'EXPIRED_OOB_CODE') {
    return render({ lang, title: s.expiredTitle, sub: s.expiredBody, panel: { kind: 'error', title: s.expiredTitle, body: s.expiredBody, next: s.badCodeNext }, links: `<a href="/forgot">${esc(s.requestNew)}</a>`, status: 410 });
  }
  if (out.code === 'INVALID_OOB_CODE') {
    return render({ lang, title: s.badCodeTitle, sub: s.badCodeBody, panel: { kind: 'error', title: s.badCodeTitle, body: s.badCodeBody, next: s.badCodeNext }, links: `<a href="/forgot">${esc(s.requestNew)}</a>`, status: 400 });
  }
  if (out.code === 'WEAK_PASSWORD') return formAgain({ kind: 'error', title: s.weakTitle, body: s.weakBody }, 400);
  if (out.code === 'TOO_MANY_ATTEMPTS_TRY_LATER') return formAgain({ kind: 'error', title: s.tooManyTitle, body: s.tooManyBody }, 429);
  if (out.code === 'NOT_CONFIGURED') return render({ lang, title: s.resetTitle, sub: s.resetSub, panel: { kind: 'error', title: s.notConfigured, body: '' }, status: 503 });
  return formAgain({ kind: 'error', title: s.offlineTitle, body: s.offlineBody }, 502);
}
