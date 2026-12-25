// The program's own page, opened in the streamer's browser at http://127.0.0.1:<port>/. Streamers see it, so
// it is in Ukrainian, like the extension's config page.
export const PAGE = `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Чи буде ефір? — станція</title>
<style>
  :root { color-scheme: dark; --bg: #121018; --card: #1d1a26; --line: #2f2a3d; --text: #ece9f5; --dim: #a39cb8;
    --accent: #f2c14e; --ok: #6fd08c; --bad: #ff7a7a; font-family: "Segoe UI", system-ui, sans-serif; }
  body { margin: 0; background: var(--bg); color: var(--text); }
  main { max-width: 560px; margin: 32px auto; padding: 0 16px 48px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .lead { color: var(--dim); margin: 0 0 24px; }
  section { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px 18px; margin-bottom: 16px; }
  h2 { font-size: 15px; margin: 0 0 12px; color: var(--accent); }
  label { display: block; margin: 10px 0 4px; color: var(--dim); font-size: 13px; }
  input, select { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line);
    background: #14121b; color: var(--text); font: inherit; }
  button { margin-top: 12px; padding: 8px 14px; border-radius: 8px; border: 0; background: var(--accent); color: #1a1505;
    font: inherit; font-weight: 600; cursor: pointer; }
  button.quiet { background: transparent; color: var(--dim); border: 1px solid var(--line); }
  .big { font-size: 28px; font-weight: 700; }
  .ok { color: var(--ok); } .bad { color: var(--bad); } .dim { color: var(--dim); font-size: 13px; }
  .row { display: flex; gap: 8px; align-items: center; } .row input[type=checkbox] { width: auto; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<main>
  <h1>Чи буде ефір? — станція</h1>
  <p class="lead">Ця програма раз на хвилину читає заряд вашої станції і показує його глядачам у панелі під ефіром.
    Ключі зберігаються тільки на цьому комп’ютері.</p>

  <section>
    <h2>Зараз</h2>
    <div class="big" id="charge">—</div>
    <div id="status" class="dim">Завантаження…</div>
  </section>

  <section>
    <h2>1. Звідки брати заряд</h2>
    <label for="source">Пристрій</label>
    <select id="source">
      <option value="ecoflow">EcoFlow (через офіційний API)</option>
      <option value="battery">ДБЖ через USB або батарея ноутбука</option>
      <option value="simulator">Симулятор — для перевірки, без станції</option>
    </select>
    <p class="dim bad" id="fake" hidden>Симулятор вигадує заряд. Якщо канал підключено, глядачі побачать цей вигаданий заряд.</p>
    <div id="ecoflow">
      <p class="dim">Ключі видає EcoFlow на сайті для розробників developer.ecoflow.com (розділ Access Key).
        Схвалення акаунта розробника може тривати кілька днів.</p>
      <label for="host">Регіон акаунта</label>
      <select id="host"><option value="api-e.ecoflow.com">Європа (Україна)</option><option value="api.ecoflow.com">Інший</option></select>
      <label for="accessKey">Access Key</label><input id="accessKey" autocomplete="off">
      <label for="secretKey">Secret Key</label><input id="secretKey" type="password" autocomplete="off" placeholder="збережено — залиште порожнім">
      <label for="serial">Серійний номер станції</label><input id="serial" autocomplete="off">
    </div>
    <button id="save">Зберегти</button>
  </section>

  <section>
    <h2>2. Підключити до каналу</h2>
    <div id="unlinked">
      <p class="dim">На Twitch відкрийте «Розширення» → «Чи буде ефір?» → «Налаштувати» → «Заряд станції»
        і натисніть «Отримати код».</p>
      <label for="code">Код</label><input id="code" placeholder="ABCD-EF23" autocomplete="off">
      <button id="link">Підключити</button>
    </div>
    <div id="linked" hidden>
      <p>Підключено до каналу <b id="channel"></b>.</p>
      <button class="quiet" id="unlink">Відключити</button>
    </div>
  </section>

  <section>
    <h2>3. Запуск</h2>
    <div class="row"><input type="checkbox" id="autostart"><label for="autostart" style="margin:0">Запускати разом з Windows</label></div>
    <p class="dim" id="version"></p>
    <button class="quiet" id="quit">Закрити програму</button>
  </section>
</main>
<script>
  const $ = (id) => document.getElementById(id);
  const api = (path, body) => fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Station': '1' }, body: JSON.stringify(body),
  }).then((r) => r.json());
  let filled = false;
  function pick() {
    $('ecoflow').hidden = $('source').value !== 'ecoflow';
    $('fake').hidden = $('source').value !== 'simulator';
  }
  function show(state) {
    if (!filled) {
      filled = true;
      $('source').value = state.source;
      $('host').value = state.ecoflow.host;
      $('accessKey').value = state.ecoflow.accessKey;
      $('serial').value = state.ecoflow.serial;
      $('autostart').checked = state.autostart;
      $('version').textContent = 'Версія ' + state.version + (state.update ? ' · ' + state.update : '');
    }
    pick();
    const r = state.reading;
    $('charge').textContent = r ? r.percent + '%' + (r.minutes ? ' · ~' + Math.floor(r.minutes / 60) + ' год ' + (r.minutes % 60) + ' хв' : '') : '—';
    $('status').className = state.error ? 'bad' : 'dim';
    $('status').textContent = state.error || (r ? (r.onBattery === true ? 'Живлення від батареї' : r.onBattery === false ? 'Є світло' : '')
      + (state.sentAt ? ' · надіслано о ' + new Date(state.sentAt).toLocaleTimeString('uk-UA') : ' · ще не надіслано') : 'Ще немає даних');
    $('unlinked').hidden = state.linked; $('linked').hidden = !state.linked;
    $('channel').textContent = state.channelId || '';
  }
  const refresh = () => api('/api/state').then(show).catch(() => { $('status').textContent = 'Програму закрито.'; });
  $('source').onchange = pick;
  $('save').onclick = () => api('/api/settings', { source: $('source').value, ecoflow: { host: $('host').value,
    accessKey: $('accessKey').value.trim(), secretKey: $('secretKey').value.trim(), serial: $('serial').value.trim() } })
    .then((s) => { $('secretKey').value = ''; show(s); });
  $('link').onclick = () => api('/api/link', { code: $('code').value }).then((s) => { if (!s.error) $('code').value = ''; show(s); });
  $('unlink').onclick = () => api('/api/unlink', {}).then(show);
  $('autostart').onchange = () => api('/api/autostart', { on: $('autostart').checked }).then(show);
  $('quit').onclick = () => api('/api/quit', {}).finally(() => { $('status').textContent = 'Програму закрито.'; });
  refresh(); setInterval(refresh, 5000);
</script>
</body>
</html>
`;
