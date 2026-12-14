import { registrable, editDistance, lookalike, asksForSecrets, pageTitle, checkLink } from '../worker/linkcheck';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

(async () => {
  // 1. the domain a person would call "the site"
  check('plain domain', registrable('www.google.com') === 'google.com', registrable('www.google.com'));
  check('two-part suffix', registrable('login.nbe.com.eg') === 'nbe.com.eg', registrable('login.nbe.com.eg'));
  check('ip stays whole', registrable('10.0.0.1') === '10.0.0.1', registrable('10.0.0.1'));

  // 2. spelling distance, the basis of the lookalike check
  check('distance one', editDistance('gooogle', 'google') === 1, editDistance('gooogle', 'google'));
  check('distance far apart', editDistance('example', 'google') > 2, editDistance('example', 'google'));

  // 3. lookalikes are named, and the brand's own domain is not flagged
  check('the real domain is not a lookalike', lookalike('www.google.com') === null, lookalike('www.google.com'));
  // paypa1 contains paypal once the digits are folded back: it is the "contains the brand" shape.
  const typo = lookalike('paypa1.com');
  check('paypa1 is the contains-the-brand shape', !!typo && typo.code === 'lookalike', typo);
  const misspelled = lookalike('gooogle.com');
  check('a genuine misspelling is the near-miss shape', !!misspelled && misspelled.code === 'lookalike-near', misspelled);
  check('no reason compares the brand to itself', !!typo && !/"paypal" is one or two characters from "paypal"/.test(typo.detail), typo?.detail);
  const embedded = lookalike('google-security-check.com');
  check('a brand inside a longer domain is caught', !!embedded && embedded.code === 'lookalike', embedded);
  const paypalInName = lookalike('paypal-secure-login.com');
  check('brand inside a hyphenated domain', !!paypalInName && paypalInName.code === 'lookalike', paypalInName);
  const leet = lookalike('g00gle.com');
  check('digits folded back catch g00gle', !!leet && leet.code === 'lookalike', leet);
  const longMiss = lookalike('microsoft-login-secure.com');
  check('microsoft inside a longer name', !!longMiss && longMiss.code === 'lookalike', longMiss);
  check('the real brand is still not flagged', lookalike('paypal.com') === null && lookalike('www.microsoft.com') === null);

  // 3b. the sentences come back in the language of the request
  const arTypo = lookalike('paypa1.com', 'ar');
  check('arabic reason has arabic words', !!arTypo && /[\u0600-\u06FF]/.test(arTypo.label) && /[\u0600-\u06FF]/.test(arTypo.detail), arTypo);
  check('arabic reason keeps no english sentence', !!arTypo && !/one or two letters away/.test(arTypo.detail), arTypo?.detail);
  const arSecrets = asksForSecrets('<input type="password">', 'secure-login.example', 'ar');
  check('arabic password reason', !!arSecrets && /[\u0600-\u06FF]/.test(arSecrets.detail), arSecrets?.detail);

  // 4. a password form somewhere that cannot be vouched for
  const html = '<html><title> Sign in </title><form><input type="password" name="pw"></form></html>';
  const secrets = asksForSecrets(html, 'secure-login.example');
  check('password form on an unknown site', !!secrets && secrets.code === 'asks-for-secrets', secrets);
  check('no form, no reason', asksForSecrets('<html><body>hi</body></html>', 'example.com') === null);
  check('title is read and tidied', pageTitle(html) === 'Sign in', pageTitle(html));

  // 5. a private address is refused before anything is fetched
  const priv = await checkLink('http://127.0.0.1/admin');
  check('loopback refused', !priv.loaded && priv.reasons.some((r) => r.code === 'private-address'), priv.reasons);
  const meta = await checkLink('http://169.254.169.254/latest/meta-data/');
  check('metadata endpoint refused', meta.reasons.some((r) => r.code === 'private-address'), meta.reasons);
  const local = await checkLink('http://router.local/');
  check('.local refused', local.reasons.some((r) => r.code === 'private-address'), local.reasons);

  // 6. credentials inside the address are called out
  const creds = await checkLink('https://google.com@evil.example/');
  check('credentials in the address flagged', creds.reasons.some((r) => r.code === 'credentials-in-url'), creds.reasons);

  // 7. it never claims a link is safe, and always says what it cannot know
  const limits = priv.limits.length;
  check('limits are always stated', limits >= 3, limits);
  const arLimits = (await checkLink('http://127.0.0.1/', 'ar')).limits;
  check('limits are in the reader\'s language', arLimits.every((line) => /[\u0600-\u06FF]/.test(line)), arLimits[0]);

  for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.detail)));
  const failed = out.filter((r) => !r.ok).length;
  console.log(failed === 0 ? 'all ' + out.length + ' checks pass' : failed + ' of ' + out.length + ' failed');
  if (failed) process.exit(1);
})();
