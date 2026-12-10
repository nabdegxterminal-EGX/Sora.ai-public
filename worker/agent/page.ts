// The /agent console: pair a browser, type a task, watch it run.
// Served by the Worker as one self-contained page (no build step, no extra assets).

export function agentPage(): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Sora agent</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin:0; background:#0a0a0a; color:#f4f4f4; font-family: ui-sans-serif, system-ui, "Segoe UI", Tahoma, Arial, sans-serif; }
  a { color:#fff; }
  .wrap { max-width: 860px; margin: 0 auto; padding: 24px 16px 64px; }
  header { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:22px; }
  h1 { font-size: 22px; margin:0; letter-spacing:.5px; }
  h2 { font-size: 15px; margin:0 0 12px; color:#c9c9c9; font-weight:600; }
  .card { border:1px solid #2a2a2a; border-radius:14px; padding:16px; margin-bottom:16px; background:#111; }
  .row { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .pill { font-size:12px; padding:4px 10px; border-radius:999px; border:1px solid #333; color:#bbb; }
  .pill.on { border-color:#fff; color:#fff; }
  .pill.off { border-color:#444; color:#888; }
  textarea, input[type=text] { width:100%; background:#0a0a0a; color:#f4f4f4; border:1px solid #2f2f2f; border-radius:10px; padding:12px; font: inherit; }
  textarea { min-height: 96px; resize: vertical; }
  button { background:#f4f4f4; color:#0a0a0a; border:0; border-radius:10px; padding:11px 18px; font: inherit; font-weight:600; cursor:pointer; }
  button.ghost { background:transparent; color:#f4f4f4; border:1px solid #3a3a3a; font-weight:500; }
  button:disabled { opacity:.45; cursor:default; }
  .muted { color:#8a8a8a; font-size:13px; line-height:1.7; }
  code { background:#1b1b1b; border:1px solid #2c2c2c; border-radius:6px; padding:1px 6px; font-size:12px; }
  .steps { display:flex; flex-direction:column; gap:8px; margin-top:12px; }
  .step { border:1px solid #242424; border-radius:10px; padding:10px 12px; font-size:13px; background:#0d0d0d; }
  .step .a { color:#fff; }
  .step .o { color:#9a9a9a; margin-top:4px; word-break:break-word; }
  .step.err { border-color:#5a2a2a; }
  .result { white-space:pre-wrap; line-height:1.8; font-size:14px; }
  .spinner { width:14px; height:14px; border:2px solid #444; border-top-color:#fff; border-radius:50%; display:inline-block; animation:spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .grid { display:grid; grid-template-columns: 1fr 1fr; gap:10px; }
  @media (max-width:640px){ .grid { grid-template-columns: 1fr; } }
  .err-text { color:#ff9d9d; font-size:13px; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>Sora agent</h1>
    <a href="/" class="muted">رجوع للشات</a>
  </header>

  <div class="card">
    <h2>١. اربط متصفحك</h2>
    <div class="row" style="margin-bottom:10px">
      <span id="conn" class="pill off">مش متوصل</span>
      <button id="pairBtn" class="ghost">اربط متصفح جديد</button>
      <a id="extLink" href="/agent/extension.zip" class="muted">تنزيل الإضافة</a>
    </div>
    <div id="pairBox" style="display:none">
      <p class="muted" style="margin:6px 0">الكود ده صالح ١٥ دقيقة. حطه في الإضافة.</p>
      <div class="row"><code id="pairCode" style="font-size:22px; padding:8px 14px; letter-spacing:4px">------</code></div>
      <ol class="muted" style="margin:10px 0 0; padding-inline-start:18px">
        <li>نزّل الإضافة من اللينك فوق وفك الضغط.</li>
        <li>افتح <code>chrome://extensions</code> وشغّل <b>Developer mode</b>.</li>
        <li>اضغط <b>Load unpacked</b> واختار فولدر <code>extension</code>.</li>
        <li>افتح الإضافة، وحط الكود ده و<code id="pairHost"></code>.</li>
      </ol>
    </div>
    <p class="muted" id="devicesLine" style="margin:10px 0 0">بتأكد من الأجهزة…</p>
  </div>

  <div class="card">
    <h2>٢. عايز Sora تعمل ايه؟</h2>
    <textarea id="goal" placeholder="مثال: دور على أرخص لابتوب ١٦ جيجا رام في مصر وقولي السعر واللينك"></textarea>
    <div class="row" style="margin-top:10px; justify-content:space-between">
      <div class="row">
        <label class="muted"><input type="radio" name="backend" value="extension" checked /> متصفحي</label>
        <label class="muted"><input type="radio" name="backend" value="runner" /> سيرفر GitHub</label>
      </div>
      <button id="runBtn">ابدأ</button>
    </div>
    <p class="muted" style="margin:8px 0 0">متصفحك أسرع وبيفتح المواقع اللي انت مسجل فيها. سيرفر GitHub بيشتغل لوحده بس بياخد وقته.</p>
  </div>

  <div class="card" id="taskCard" style="display:none">
    <h2>٣. الخطوات</h2>
    <div class="row" style="margin-bottom:6px">
      <span id="taskState" class="pill">…</span>
      <button id="cancelBtn" class="ghost" style="padding:6px 12px; font-size:12px">وقف</button>
    </div>
    <div class="steps" id="steps"></div>
    <div id="resultBox" style="display:none; margin-top:14px">
      <h2 style="margin-bottom:6px">النتيجة</h2>
      <div class="result" id="result"></div>
      <div id="artifactBox" style="margin-top:10px; display:none">
        <a id="artifactLink" href="#" class="muted">تنزيل الملف</a>
      </div>
    </div>
    <div id="errorBox" class="err-text" style="margin-top:10px; display:none"></div>
  </div>
</div>
<script>
(function () {
  var taskId = null, timer = null;
  var $ = function (s) { return document.querySelector(s); };

  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    opts.credentials = 'same-origin';
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (body) {
        if (!r.ok) throw new Error(body.message || body.error || ('HTTP ' + r.status));
        return body;
      });
    });
  }

  function ago(ts) {
    if (!ts) return 'أبداً';
    var s = Math.round((Date.now() - ts) / 1000);
    if (s < 60) return 'دلوقتي';
    if (s < 3600) return Math.round(s / 60) + ' دقيقة';
    if (s < 86400) return Math.round(s / 3600) + ' ساعة';
    return Math.round(s / 86400) + ' يوم';
  }

  function loadDevices() {
    api('/api/agent/devices').then(function (data) {
      var list = data.devices || [];
      var online = list.filter(function (d) { return d.online; });
      var pill = $('#conn');
      if (online.length) { pill.textContent = 'متوصل: ' + (online[0].label || 'متصفح'); pill.className = 'pill on'; }
      else if (list.length) { pill.textContent = 'مقفول (آخر ظهور ' + ago(list[0].last_seen) + ')'; pill.className = 'pill off'; }
      else { pill.textContent = 'مفيش متصفح متوصل'; pill.className = 'pill off'; }
      $('#devicesLine').textContent = list.length
        ? 'الأجهزة: ' + list.map(function (d) { return (d.label || 'browser') + ' — آخر ظهور ' + ago(d.last_seen); }).join(' · ')
        : 'لسه مفيش جهاز. اضغط "اربط متصفح جديد".';
    }).catch(function () {});
  }

  $('#pairHost').textContent = location.host;
  $('#pairBtn').onclick = function () {
    api('/api/agent/devices', { method: 'POST' }).then(function (data) {
      $('#pairBox').style.display = 'block';
      $('#pairCode').textContent = data.code;
    }).catch(function (e) { alert(e.message); });
  };

  function render(task) {
    $('#taskCard').style.display = 'block';
    var state = $('#taskState');
    var label = { planning: 'بيفكر', running: 'بيشتغل', done: 'خلص', failed: 'وقف', cancelled: 'اتلغى' }[task.status] || task.status;
    state.textContent = label + ' · خطوة ' + task.step + '/' + task.max_steps;
    state.className = 'pill ' + (task.status === 'done' ? 'on' : task.status === 'failed' ? 'off' : 'on');
    var steps = $('#steps');
    steps.innerHTML = '';
    (task.steps || []).forEach(function (s) {
      var d = document.createElement('div');
      d.className = 'step' + (s.ok === false ? ' err' : '');
      var a = document.createElement('div');
      a.className = 'a';
      a.textContent = describe(s.action);
      d.appendChild(a);
      var o = document.createElement('div');
      o.className = 'o';
      o.textContent = s.ok === null ? '…' : (s.ok ? (s.note || s.url || 'تم') : ('فشل: ' + (s.error || '')));
      d.appendChild(o);
      steps.appendChild(d);
    });
    if (task.status === 'done') {
      $('#resultBox').style.display = 'block';
      $('#result').textContent = task.result || '';
      if (task.artifact) {
        $('#artifactBox').style.display = 'block';
        $('#artifactLink').href = '/api/agent/tasks/' + task.id + '/artifact';
        $('#artifactLink').textContent = 'تنزيل ' + task.artifact.filename + ' (' + task.artifact.bytes + ' حرف)';
      }
    }
    if (task.status === 'failed' || task.status === 'cancelled') {
      $('#errorBox').style.display = 'block';
      $('#errorBox').textContent = task.error || '';
    }
  }

  function describe(a) {
    if (!a) return '';
    switch (a.type) {
      case 'navigate': return 'فتح ' + a.url;
      case 'search': return 'بحث: ' + a.query;
      case 'open': return 'فتح لينك رقم ' + a.index;
      case 'click': return 'ضغط على ' + (a.target || a.selector);
      case 'type': return 'كتب في ' + (a.target || a.selector || 'الحقل') + ': ' + a.text;
      case 'press': return 'ضغط زرار ' + a.key;
      case 'scroll': return 'عمل سكرول ' + a.direction;
      case 'read': return 'قرأ الصفحة';
      case 'wait': return 'استنى ' + a.ms + ' مللي';
      case 'write': return 'كتب ملف ' + a.filename;
      case 'answer': return 'خلص';
      case 'fail': return 'وقف: ' + a.reason;
      default: return a.type || '';
    }
  }

  var EXT_ID = 'boibaajkdbcldlehbnjfmenljcfdfnjn';
  function wakeExtension() {
    try {
      if (window.chrome && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage(EXT_ID, { type: 'sora-agent-ping' }, function () { void chrome.runtime.lastError; });
      }
    } catch (e) {}
  }

  function watch(id) {
    taskId = id;
    if (timer) clearInterval(timer);
    var tick = function () {
      api('/api/agent/tasks/' + id).then(function (data) {
        var task = data.task;
        if (!task) return;
        render(task);
        if (task.status !== 'running' && task.status !== 'planning' && timer) { clearInterval(timer); timer = null; }
      }).catch(function () {});
    };
    tick();
    timer = setInterval(tick, 2000);
  }

  $('#runBtn').onclick = function () {
    var goal = $('#goal').value.trim();
    if (goal.length < 3) { alert('اكتب المهمة الأول.'); return; }
    var backend = document.querySelector('input[name=backend]:checked').value;
    var btn = $('#runBtn');
    btn.disabled = true;
    $('#resultBox').style.display = 'none';
    $('#errorBox').style.display = 'none';
    api('/api/agent/tasks', { method: 'POST', body: JSON.stringify({ goal: goal, backend: backend }) })
      .then(function (data) { render(data.task); watch(data.task.id); wakeExtension(); })
      .catch(function (e) { $('#taskCard').style.display = 'block'; $('#errorBox').style.display = 'block'; $('#errorBox').textContent = e.message; })
      .then(function () { btn.disabled = false; });
  };

  $('#cancelBtn').onclick = function () {
    if (!taskId) return;
    api('/api/agent/tasks/' + taskId + '/cancel', { method: 'POST' }).then(function (data) { render(data.task); });
  };

  loadDevices();
  setInterval(loadDevices, 5000);
})();
</script>
</body>
</html>`;
}
