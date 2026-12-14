// Site access for the Sora agent extension.
//
// The extension asks for no site access when it is installed. Each site is granted one at a time by
// the person using the browser, from the popup, and can be taken back the same way. Chrome only
// allows that request from a click, so a task that needs a new site stops and waits for the popup.

export function originPattern(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return `${u.protocol}//${u.host}/*`;
  } catch {
    return '';
  }
}

export function siteLabel(url) {
  try {
    return new URL(String(url || '')).host;
  } catch {
    return '';
  }
}

export async function hasAccess(url) {
  const pattern = originPattern(url);
  if (!pattern) return false;
  try {
    return await chrome.permissions.contains({ origins: [pattern] });
  } catch {
    return false;
  }
}

/** Remembers the site a task is waiting for, so the popup can ask for it on a click. */
export async function notePending(url) {
  const pattern = originPattern(url);
  if (!pattern) return;
  await chrome.storage.local.set({ pendingSite: { pattern, host: siteLabel(url), at: Date.now() } });
  try {
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setBadgeBackgroundColor({ color: '#ffffff' });
    await chrome.action.setTitle({ title: `Sora needs access to ${siteLabel(url)}` });
  } catch {
    /* badge is decoration */
  }
}

export async function clearPending() {
  await chrome.storage.local.remove(['pendingSite']);
  try {
    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setTitle({ title: 'Sora agent' });
  } catch {
    /* badge is decoration */
  }
}

/**
 * Gate before touching a page. Returns { ok: true } when the site is granted, otherwise
 * { ok: false, error, host } with a message the agent can show the person.
 */
export async function requireAccess(url) {
  const pattern = originPattern(url);
  const host = siteLabel(url);
  if (!pattern) return { ok: false, error: 'this page has no http(s) address to work on', host: '' };
  if (await hasAccess(url)) {
    const s = await chrome.storage.local.get(['pendingSite']);
    if (s.pendingSite && s.pendingSite.pattern === pattern) await clearPending();
    return { ok: true, host };
  }
  await notePending(url);
  return { ok: false, error: `Sora needs your permission for ${host}. Open the extension icon and press allow.`, host };
}
