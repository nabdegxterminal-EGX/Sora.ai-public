const $ = (s) => document.querySelector(s);

function ago(ts) {
  if (!ts) return 'لسه';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'دلوقتي';
  if (s < 3600) return Math.round(s / 60) + ' دقيقة';
  if (s < 86400) return Math.round(s / 3600) + ' ساعة';
  return Math.round(s / 86400) + ' يوم';
}

async function refresh() {
  const s = await chrome.storage.local.get(['apiBase', 'token', 'label', 'status', 'lastResult']);
  $('#extId').textContent = chrome.runtime.id;
  if (s.token) {
    $('#setup').style.display = 'none';
    $('#paired').style.display = 'block';
    $('#state').textContent = 'متوصل';
    $('#state').className = 'pill on';
    const st = s.status || {};
    const lines = ['الجهاز: ' + (s.label || 'browser'), 'العنوان: ' + (s.apiBase || '')];
    if (st.at) lines.push('آخر نشاط: ' + ago(st.at) + (st.step ? ' (' + st.step + ')' : ''));
    if (st.error) lines.push('آخر خطأ: ' + st.error);
    if (s.lastResult) lines.push('آخر مهمة: ' + (s.lastResult.status === 'done' ? 'خلصت' : 'وقفت') + ' — ' + String(s.lastResult.result || '').slice(0, 120));
    $('#status').textContent = lines.join('\n');
    $('#status').style.whiteSpace = 'pre-wrap';
  } else {
    $('#setup').style.display = 'block';
    $('#paired').style.display = 'none';
    $('#state').textContent = 'مش متوصل';
    $('#state').className = 'pill';
    if (s.apiBase) $('#apiBase').value = s.apiBase;
  }
}

$('#connect').onclick = async () => {
  const apiBase = ($('#apiBase').value || '').trim().replace(/\/+$/, '');
  const code = ($('#code').value || '').trim().toUpperCase();
  if (!/^https?:\/\//.test(apiBase)) {
    alert('اكتب عنوان Sora كامل، زي https://sora.sora-ai.workers.dev');
    return;
  }
  if (code.length < 4) {
    alert('اكتب كود الربط');
    return;
  }
  $('#connect').disabled = true;
  try {
    const res = await fetch(apiBase + '/api/agent/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, label: navigator.platform || 'browser' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
    await chrome.storage.local.set({ apiBase, token: data.token, label: navigator.platform || 'browser', status: {} });
    await refresh();
    chrome.runtime.sendMessage({ type: 'sora-agent-kick' }).catch(() => null);
  } catch (err) {
    alert('مش عارف أربط: ' + ((err && err.message) || err));
  } finally {
    $('#connect').disabled = false;
  }
};

$('#disconnect').onclick = async () => {
  await chrome.storage.local.remove(['token', 'status', 'lastResult']);
  await refresh();
};

$('#open').onclick = async () => {
  const s = await chrome.storage.local.get(['apiBase']);
  if (s.apiBase) chrome.tabs.create({ url: s.apiBase.replace(/\/+$/, '') + '/agent' });
};

refresh();
setInterval(refresh, 2000);
