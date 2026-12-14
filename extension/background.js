// Sora agent - browser side executor.
//
// It polls the Sora Worker for one action at a time, carries it out in a tab it owns, and reports
// what it saw. It never reads cookies, storage, or password fields, and it never sends the page's
// HTML - only the visible text and the links, which is what the agent needs to decide the next step.

import { requireAccess } from './access.js';

const TICK_ALARM = 'sora-agent-tick';
const POLL_MS = 4000;
const MAX_ACTIONS_PER_RUN = 40;

let running = false;

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(TICK_ALARM, { periodInMinutes: 0.5 });
});
chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(TICK_ALARM, { periodInMinutes: 0.5 });
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === TICK_ALARM) kick();
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'sora-agent-kick') kick();
});

// The Sora agent page asks us to look for work right now instead of waiting for the alarm.
chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'sora-agent-ping') return;
  const ok = typeof sender.origin === 'string' && sender.origin.endsWith('.workers.dev');
  if (!ok) return;
  kick();
  sendResponse({ ok: true, paired: !!tokenCache });
});

async function config() {
  const s = await chrome.storage.local.get(['apiBase', 'token', 'label']);
  return {
    apiBase: String(s.apiBase || '').replace(/\/+$/, ''),
    token: String(s.token || ''),
    label: String(s.label || 'browser'),
  };
}

let tokenCache = '';

async function api(path, body) {
  const cfg = await config();
  if (!cfg.apiBase || !cfg.token) throw new Error('not paired');
  const res = await fetch(cfg.apiBase + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.token },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
  return data;
}

function kick() {
  run().catch(() => null);
}

async function run() {
  if (running) return;
  const cfg = await config();
  tokenCache = cfg.token;
  if (!cfg.apiBase || !cfg.token) return;
  running = true;
  const started = Date.now();
  try {
    let payload = await api('/api/agent/poll', {});
    let count = 0;
    while (payload && payload.action && count < MAX_ACTIONS_PER_RUN && Date.now() - started < 240000) {
      count++;
      const { task, action, actionId } = payload;
      let observation;
      try {
        observation = await execute(task, action);
      } catch (err) {
        observation = { ok: false, error: String((err && err.message) || err) };
      }
      await setStatus({ at: Date.now(), task: task.id, step: action.type, ok: observation.ok !== false });
      payload = await api('/api/agent/observe', { taskId: task.id, actionId, observation });
      if (payload && payload.task && (payload.task.status === 'done' || payload.task.status === 'failed')) {
        await chrome.storage.local.set({
          lastResult: { at: Date.now(), task: payload.task.id, status: payload.task.status, result: payload.task.result || payload.task.error || '' },
        });
      }
    }
    if (!count) {
      // Nothing queued: come back quickly while a task is likely active.
      setTimeout(kick, POLL_MS);
    }
  } catch (err) {
    await setStatus({ at: Date.now(), error: String((err && err.message) || err) });
  } finally {
    running = false;
  }
}

async function setStatus(patch) {
  const s = await chrome.storage.local.get(['status']);
  await chrome.storage.local.set({ status: Object.assign({}, s.status || {}, patch) });
}

// ---------- tab handling ----------

async function taskTab(taskId) {
  const key = 'tab:' + taskId;
  const s = await chrome.storage.session.get([key]);
  const id = s[key];
  if (id) {
    try {
      const tab = await chrome.tabs.get(id);
      if (tab) return tab;
    } catch (e) {
      /* gone */
    }
  }
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
  await chrome.storage.session.set({ [key]: tab.id });
  return tab;
}

async function waitForLoad(tabId, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab && tab.status === 'complete') return true;
    await sleep(400);
  }
  return false;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function inject(tabId, action) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    args: [action],
    func: pageAct,
  });
  return res && res.result ? res.result : { ok: false, error: 'no result from page' };
}

// ---------- executor ----------

async function execute(task, action) {
  if (!action || !action.type) return { ok: false, error: 'empty action' };

  if (action.type === 'wait') {
    await sleep(Math.min(15000, Math.max(200, Number(action.ms) || 1500)));
    return { ok: true, note: 'waited' };
  }

  if (action.type === 'navigate' || action.type === 'search') {
    const url =
      action.type === 'navigate'
        ? action.url
        : 'https://duckduckgo.com/html/?q=' + encodeURIComponent(action.query || '');
    if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'only http(s) URLs are allowed' };
    const gate = await requireAccess(url);
    if (!gate.ok) return { ok: false, error: gate.error, needsPermission: gate.host };
    const tab = await taskTab(task.id);
    await chrome.tabs.update(tab.id, { url });
    await waitForLoad(tab.id);
    await sleep(600);
    return inject(tab.id, { type: 'read' });
  }

  if (action.type === 'open') {
    const tab = await taskTab(task.id);
    const links = await inject(tab.id, { type: 'links' });
    const hit = (links.links || []).find((l) => Number(l.index) === Number(action.index));
    if (!hit) return { ok: false, error: 'no link number ' + action.index + ' on this page' };
    const gate = await requireAccess(hit.href);
    if (!gate.ok) return { ok: false, error: gate.error, needsPermission: gate.host };
    await chrome.tabs.update(tab.id, { url: hit.href });
    await waitForLoad(tab.id);
    await sleep(600);
    return inject(tab.id, { type: 'read' });
  }

  const tab = await taskTab(task.id);
  // Every other action runs inside the page, so the site must be granted before we touch it.
  const gate = await requireAccess(tab.url || '');
  if (!gate.ok) return { ok: false, error: gate.error, needsPermission: gate.host };
  const result = await inject(tab.id, action);
  if (action.type === 'click' || action.type === 'type' || action.type === 'press') {
    await sleep(900);
    const after = await inject(tab.id, { type: 'read' });
    if (result && result.note) after.note = result.note;
    return after;
  }
  return result;
}

// ---------- runs inside the page ----------

function pageAct(action) {
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none' && st.opacity !== '0';
  };
  const labelOf = (el) =>
    norm(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title'));

  function findTarget(target, selector) {
    if (selector) {
      try {
        const el = document.querySelector(selector);
        if (el) return el;
      } catch (e) {
        /* bad selector */
      }
    }
    const t = norm(target).toLowerCase();
    if (!t) return null;
    const sel = 'a,button,input,textarea,select,[role=button],[role=link],[role=tab],summary,label,[contenteditable=true]';
    const all = Array.from(document.querySelectorAll(sel)).filter(visible);
    return (
      all.find((el) => labelOf(el).toLowerCase() === t) ||
      all.find((el) => labelOf(el).toLowerCase().includes(t)) ||
      all.find((el) => norm(el.getAttribute('name')).toLowerCase().includes(t)) ||
      null
    );
  }

  function readPage() {
    const text = norm(document.body ? document.body.innerText : '').slice(0, 6000);
    const seen = new Set();
    const links = [];
    const anchors = Array.from(document.querySelectorAll('a[href]')).filter(visible);
    for (const a of anchors) {
      const href = a.href;
      if (!/^https?:/i.test(href)) continue;
      if (seen.has(href)) continue;
      seen.add(href);
      links.push({ index: links.length + 1, text: norm(a.innerText || a.getAttribute('aria-label')).slice(0, 140), href: href.slice(0, 480) });
      if (links.length >= 40) break;
    }
    return { ok: true, url: location.href, title: document.title, text, links };
  }

  if (action.type === 'read' || action.type === 'links') return readPage();

  if (action.type === 'scroll') {
    const dir = action.direction === 'up' ? -1 : 1;
    const amount = Math.min(20, Math.max(1, Number(action.amount) || 3));
    window.scrollBy({ top: dir * amount * window.innerHeight * 0.9, behavior: 'instant' });
    return readPage();
  }

  if (action.type === 'click') {
    const el = findTarget(action.target, action.selector);
    if (!el) return { ok: false, error: 'element not found: ' + (action.target || action.selector) };
    el.scrollIntoView({ block: 'center' });
    el.click();
    return { ok: true, note: 'clicked ' + labelOf(el).slice(0, 80) };
  }

  if (action.type === 'type') {
    const el = findTarget(action.target, action.selector) || document.activeElement;
    if (!el) return { ok: false, error: 'field not found: ' + (action.target || action.selector || 'focused field') };
    const tag = (el.tagName || '').toLowerCase();
    const type = (el.getAttribute && el.getAttribute('type')) || '';
    if (type.toLowerCase() === 'password') return { ok: false, error: 'refused: password fields are off limits' };
    if (tag !== 'input' && tag !== 'textarea' && !el.isContentEditable) {
      return { ok: false, error: 'not a text field: ' + tag };
    }
    el.focus();
    if (el.isContentEditable) {
      el.textContent = action.text;
    } else {
      const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, action.text);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (action.submit) {
      const form = el.form;
      if (form && form.requestSubmit) form.requestSubmit();
      else el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
    }
    return { ok: true, note: 'typed into ' + labelOf(el).slice(0, 60) };
  }

  if (action.type === 'press') {
    const key = String(action.key || 'Enter');
    const el = document.activeElement || document.body;
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
    return { ok: true, note: 'pressed ' + key };
  }

  return { ok: false, error: 'unsupported action in page: ' + action.type };
}
