// Sora agent runner: the server-side executor.
//
// Runs inside a free GitHub Actions job. It claims one queued action from the Worker, carries it
// out in headless Chromium, reports what it saw, and repeats until the task ends or it runs out of
// time. The reasoning lives in the Worker; this file only acts and observes.

import { chromium } from 'playwright';

const BASE = String(process.env.SORA_WORKER_URL || '').replace(/\/+$/, '');
const SECRET = String(process.env.AGENT_RUNNER_SECRET || '').trim();
const BUDGET_MS = 12 * 60 * 1000;
const MAX_ACTIONS = 40;

if (!BASE || !SECRET) {
  console.log('Sora runner is not configured (SORA_WORKER_URL / AGENT_RUNNER_SECRET missing). Nothing to do.');
  process.exit(0);
}

async function call(path, body) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-agent-runner-secret': SECRET },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || 'HTTP ' + res.status);
  return data;
}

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
      } catch (e) {}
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
    for (const a of Array.from(document.querySelectorAll('a[href]')).filter(visible)) {
      const href = a.href;
      if (!/^https?:/i.test(href) || seen.has(href)) continue;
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
    const type = ((el.getAttribute && el.getAttribute('type')) || '').toLowerCase();
    if (type === 'password') return { ok: false, error: 'refused: password fields are off limits' };
    if (tag !== 'input' && tag !== 'textarea' && !el.isContentEditable) return { ok: false, error: 'not a text field: ' + tag };
    el.focus();
    if (el.isContentEditable) {
      el.textContent = action.text;
    } else {
      const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, action.text);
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

  return { ok: false, error: 'unsupported action: ' + action.type };
}

async function main() {
  const first = await call('/api/agent/runner/claim', {});
  if (first.idle) {
    console.log('No queued task for the server runner. Exiting.');
    return;
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(25000);

  let payload = first;
  let count = 0;
  const started = Date.now();

  try {
    while (payload && payload.action && count < MAX_ACTIONS && Date.now() - started < BUDGET_MS) {
      count++;
      const { task, action, actionId } = payload;
      console.log(`[${task.id}] step ${count}: ${JSON.stringify(action).slice(0, 200)}`);
      let observation;
      try {
        observation = await execute(page, task, action);
      } catch (err) {
        observation = { ok: false, error: String((err && err.message) || err).slice(0, 400) };
      }
      payload = await call('/api/agent/runner/observe', { taskId: task.id, actionId, observation });
      if (payload.task && (payload.task.status === 'done' || payload.task.status === 'failed')) {
        console.log('task ended:', payload.task.status, String(payload.task.result || payload.task.error || '').slice(0, 300));
      }
    }
  } finally {
    await browser.close().catch(() => null);
  }
  console.log('runner finished after', count, 'actions');
}

async function execute(page, task, action) {
  if (!action || !action.type) return { ok: false, error: 'empty action' };

  if (action.type === 'wait') {
    await page.waitForTimeout(Math.min(15000, Math.max(200, Number(action.ms) || 1500)));
    return { ok: true, note: 'waited' };
  }

  if (action.type === 'navigate' || action.type === 'search') {
    const url =
      action.type === 'navigate'
        ? action.url
        : 'https://duckduckgo.com/html/?q=' + encodeURIComponent(action.query || '');
    if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'only http(s) URLs are allowed' };
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } catch (err) {
      return { ok: false, error: 'navigation failed: ' + String((err && err.message) || err).slice(0, 200), url };
    }
    await page.waitForTimeout(900);
    return page.evaluate(pageAct, { type: 'read' });
  }

  if (action.type === 'open') {
    const links = await page.evaluate(pageAct, { type: 'links' });
    const hit = (links.links || []).find((l) => Number(l.index) === Number(action.index));
    if (!hit) return { ok: false, error: 'no link number ' + action.index + ' on this page' };
    try {
      await page.goto(hit.href, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } catch (err) {
      return { ok: false, error: 'navigation failed: ' + String((err && err.message) || err).slice(0, 200), url: hit.href };
    }
    await page.waitForTimeout(900);
    return page.evaluate(pageAct, { type: 'read' });
  }

  const result = await page.evaluate(pageAct, action);
  if (action.type === 'click' || action.type === 'type' || action.type === 'press') {
    await page.waitForTimeout(1200);
    const after = await page.evaluate(pageAct, { type: 'read' });
    if (result && result.note) after.note = result.note;
    if (result && result.ok === false) return result;
    return after;
  }
  return result;
}

main().catch((err) => {
  console.error('runner failed:', (err && err.stack) || err);
  process.exit(1);
});
