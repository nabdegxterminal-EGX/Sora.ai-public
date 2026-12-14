import { pwaRoute } from '../worker/pwa';

const out: any[] = [];
const check = (name: string, ok: boolean, detail: unknown = '') => out.push({ name, ok, detail });

// The assets binding, as the worker sees it: it hands back the built index page.
const assetsFor = (html: string) => ({ fetch: async () => new Response(html) });

(async () => {
  // 1. the worker's cache name follows the bundle the page actually loads
  let res = await pwaRoute('/sw.js', assetsFor('<html><script type="module" src="/assets/index-B6cRu-17.js"></script></html>'));
  let text = res ? await res.text() : '';
  check('cache name follows the build', /const SW_BUILD = 'assets-index-B6cRu-17-js';/.test(text), text.slice(0, 200));

  // 2. a different build produces different bytes, which is what makes the browser install it
  const res2 = await pwaRoute('/sw.js', assetsFor('<script src="/assets/index-ZZ99aa.js"></script>'));
  const text2 = res2 ? await res2.text() : '';
  check('a new build changes the worker', text !== text2 && /ZZ99aa/.test(text2), text2.slice(0, 120));

  // 3. an unreadable page falls back instead of breaking the worker
  const broken = await pwaRoute('/sw.js', { fetch: async () => new Response('nope', { status: 500 }) });
  const brokenText = broken ? await broken.text() : '';
  check('falls back when the page cannot be read', /const SW_BUILD = 'v2-9-13';/.test(brokenText), brokenText.slice(0, 120));

  // 4. the rest of the PWA routes are untouched
  check('manifest still served', !!(await pwaRoute('/manifest.webmanifest')));
  check('unknown path is not ours', (await pwaRoute('/nope')) === null);

  for (const r of out) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  ' + JSON.stringify(r.detail)));
  const failed = out.filter((r) => !r.ok).length;
  console.log(failed === 0 ? 'all ' + out.length + ' checks pass' : failed + ' of ' + out.length + ' failed');
  if (failed) process.exit(1);
})();
