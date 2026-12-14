import { analyzeUrl, registrableDomain } from '../worker/urlAnalyzer';
import { readFileSync } from 'fs';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });
const ids = (u: string, lang: 'en' | 'ar' = 'en') => analyzeUrl(u, [], lang).flags.map((f) => f.id);

// 1. the registrable domain, not the last two labels
check('a plain domain is itself', registrableDomain('paypal.com') === 'paypal.com', registrableDomain('paypal.com'));
check('a subdomain resolves to the domain', registrableDomain('login.paypal.com') === 'paypal.com', registrableDomain('login.paypal.com'));
check('two-label suffixes are kept whole', registrableDomain('shop.example.co.uk') === 'example.co.uk', registrableDomain('shop.example.co.uk'));
check('an Egyptian domain keeps its suffix', registrableDomain('www.example.com.eg') === 'example.com.eg', registrableDomain('www.example.com.eg'));

// 2. the case his version missed: a brand inside a different domain
check('the brand\'s own domain is clean', analyzeUrl('https://www.paypal.com/signin').verdict === 'clean', analyzeUrl('https://www.paypal.com/signin'));
check('mypaypal.com is caught', ids('https://mypaypal.com/login').includes('brand-paypal'), ids('https://mypaypal.com/login'));
check('paypal.secure-login.co is caught', ids('https://paypal.secure-login.co/login').includes('brand-paypal'), ids('https://paypal.secure-login.co/login'));
check('a brand in the path only is not a host flag', !ids('https://example.com/paypal').includes('brand-paypal'), ids('https://example.com/paypal'));

// 3. the other three fixes
check('plain http is flagged', ids('http://example.com').includes('no-tls'), ids('http://example.com'));
check('the path is read', ids('https://example.com/verify-account').includes('path-words'), ids('https://example.com/verify-account'));
check('IPv6 is handled, not split on the colon', analyzeUrl('https://[2001:db8::1]/login').flags.some((f) => f.id === 'raw-ipv6'), analyzeUrl('https://[2001:db8::1]/login').host);

// 4. the checks his script already had
check('a raw IPv4 host is flagged', ids('http://192.168.1.5/admin').includes('raw-ip'), ids('http://192.168.1.5/admin'));
check('punycode is flagged', ids('https://xn--pypal-4ve.com').includes('punycode'), ids('https://xn--pypal-4ve.com'));
check('non-Latin letters are flagged', ids('https://gооgle.com').includes('idn'), ids('https://gооgle.com'));
check('a userinfo @ is flagged', ids('http://paypal.com@evil.example/').includes('userinfo'), ids('http://paypal.com@evil.example/'));
check('deep subdomains are flagged', ids('https://a.b.c.d.example.com/').includes('depth'), ids('https://a.b.c.d.example.com/'));
check('many hyphens are flagged', ids('https://my-secure-login-page.example.com').includes('hyphens'), ids('https://my-secure-login-page.example.com'));

// 5. the verdict follows the worst finding, and nothing ever says "safe"
check('a high finding is danger', analyzeUrl('http://paypal.com@evil.example/').verdict === 'danger', analyzeUrl('http://paypal.com@evil.example/').verdict);
check('a medium finding is caution', analyzeUrl('http://example.com').verdict === 'caution', analyzeUrl('http://example.com').verdict);
check('a clean result is called clean, not safe', analyzeUrl('https://example.com').verdict === 'clean', analyzeUrl('https://example.com').verdict);
check('an unreadable link is danger', analyzeUrl('not a link at all').verdict === 'danger', analyzeUrl('not a link at all').flags);
check('it never opens or builds a link', !/fetch\(|XMLHttpRequest|window\.open/.test(readFileSync('worker/urlAnalyzer.ts', 'utf8')), 'read only');

// 6. Arabic wording, and the route every account uses
check('Arabic messages are there', /مقلدة|مش لاتينية/.test(analyzeUrl('https://xn--pypal-4ve.com', [], 'ar').flags.map((f) => f.message).join(' ')), 'ar');
const worker = readFileSync('worker/index.ts', 'utf8');
check('the link check runs it for any signed-in account', /const analysis = analyzeUrl\(link, \[\], lang\)/.test(worker), 'wired');
check('its findings come before the page findings', /\.\.\.orderedFlags\.map/.test(worker), 'order');
check('and the worst finding leads', /rank\[a\.level\] \?\? 3\) - \(rank\[b\.level\]/.test(worker), 'worst first');
check('it is not gated to staff', !/isOwnerUid[\s\S]{0,80}analyzeUrl/.test(worker), 'ungated');

const failed = out.filter((r) => !r.ok);
for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' -> ' + JSON.stringify(r.detail)));
console.log('\n' + (out.length - failed.length) + '/' + out.length + ' passed');
if (failed.length) process.exit(1);
