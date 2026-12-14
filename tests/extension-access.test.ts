// The extension must ship with no site access and ask for one site at a time.
import './chrome-stub';
import { state } from './chrome-stub';
import { originPattern, siteLabel, hasAccess, requireAccess, clearPending } from '../extension/access.js';
import '../extension/background.js';
import { readFileSync } from 'node:fs';

const results: string[] = [];
function check(name: string, ok: boolean) {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) process.exitCode = 1;
}

(async () => {
  // URL to permission pattern.
  check('https URL maps to a site pattern', originPattern('https://mail.google.com/mail/u/0') === 'https://mail.google.com/*');
  check('http URL maps to a site pattern', originPattern('http://example.com/a') === 'http://example.com/*');
  check('port is kept', originPattern('http://localhost:3000/x') === 'http://localhost:3000/*');
  check('about:blank has no site', originPattern('about:blank') === '');
  check('chrome:// has no site', originPattern('chrome://settings') === '');
  check('garbage has no site', originPattern('not a url') === '');
  check('site label is the host', siteLabel('https://example.com/x') === 'example.com');

  // Nothing is granted to begin with.
  state.origins.clear();
  check('no access before a grant', (await hasAccess('https://example.com/')) === false);

  // A task on an ungranted site stops and asks.
  const denied = await requireAccess('https://example.com/page');
  check('ungranted site is refused', denied.ok === false);
  check('refusal names the site', String(denied.error).includes('example.com'));
  check('refusal records the pending site', state.storage.get('pendingSite')?.pattern === 'https://example.com/*');
  check('refusal raises the badge', state.badge === '!');
  check('refusal sets a title naming the site', state.title.includes('example.com'));

  // The person grants that one site from the popup.
  state.origins.add('https://example.com/*');
  const allowed = await requireAccess('https://example.com/other');
  check('granted site is allowed', allowed.ok === true);
  check('pending site is cleared after the grant', !state.storage.get('pendingSite'));
  check('badge is cleared after the grant', state.badge === '');

  // A different site is still refused: grants do not spread.
  const other = await requireAccess('https://bank.example/');
  check('another site still needs its own grant', other.ok === false);
  check('grant list holds only the granted site', [...state.origins].length === 1);
  await clearPending();

  // Revoking takes access away again.
  await (globalThis as any).chrome.permissions.remove({ origins: ['https://example.com/*'] });
  check('revoked site is refused again', (await hasAccess('https://example.com/')) === false);

  // Manifest: no blanket host access, optional per-site access, activeTab kept.
  const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
  check('manifest grants no host permissions at install', manifest.host_permissions === undefined);
  check('manifest offers optional site access', Array.isArray(manifest.optional_host_permissions) && manifest.optional_host_permissions.includes('https://*/*') && manifest.optional_host_permissions.includes('http://*/*'));
  check('manifest keeps activeTab', (manifest.permissions || []).includes('activeTab'));
  check('manifest keeps scripting and tabs', ['scripting', 'tabs', 'storage', 'alarms'].every((p) => manifest.permissions.includes(p)));
  check('manifest keeps the pinned extension key', typeof manifest.key === 'string' && manifest.key.length > 100);
  check('manifest keeps the Sora page wake-up origin', manifest.externally_connectable?.matches?.includes('https://sora.sora-ai.workers.dev/*'));

  // The zip served at /agent/extension.zip must carry the same manifest, not the old blanket one.
  const bundle = readFileSync('worker/agent/extBundle.ts', 'utf8');
  const b64 = (bundle.match(/'([A-Za-z0-9+/=]+)'/g) || []).map((q) => q.slice(1, -1)).join('');
  const zipped = Buffer.from(b64, 'base64');
  const { execFileSync } = await import('node:child_process');
  const { writeFileSync, mkdtempSync } = await import('node:fs');
  const dir = mkdtempSync('/tmp/extzip-');
  writeFileSync(dir + '/e.zip', zipped);
  const list = execFileSync('unzip', ['-Z1', dir + '/e.zip']).toString().trim().split('\n');
  check('served zip carries access.js', list.includes('extension/access.js'));
  execFileSync('unzip', ['-oq', dir + '/e.zip', '-d', dir]);
  const servedManifest = JSON.parse(readFileSync(dir + '/extension/manifest.json', 'utf8'));
  check('served zip manifest has no blanket host access', servedManifest.host_permissions === undefined);
  check('served zip manifest asks for optional site access', (servedManifest.optional_host_permissions || []).length === 2);

  // background.js loads with the permission module and gates every page touch.
  const bg = readFileSync('extension/background.js', 'utf8');
  check('background imports the access gate', bg.includes("from './access.js'"));
  check('navigate and search are gated', (bg.match(/requireAccess\(/g) || []).length >= 3);

  console.log(results.join('\n'));
  console.log(`\n${results.filter((r) => r.startsWith('PASS')).length}/${results.length} checks passed`);
})();
