const byId = id => document.getElementById(id);

export function setupUpdates(saveForUpdate) {
  const current = new URL('.', import.meta.url).pathname.split('/').at(-2);
  const notice = byId('update-notice');
  const message = byId('update-message');
  const show = byId('show-update');
  let latest = current;
  let checking = false;

  // Keep the shareable URL clean after a cache-bypassing navigation.
  const page = new URL(location.href);
  if (page.searchParams.has('refresh')) {
    page.searchParams.delete('refresh');
    history.replaceState(history.state, '', page);
  }

  async function check() {
    if (checking || document.hidden) return;
    checking = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      // Bypass both the browser cache and the Pages edge cache.
      const url = new URL('./version.json', location.href);
      url.searchParams.set('t', Date.now());
      const response = await fetch(url, {
        cache: 'no-store', signal: controller.signal, referrerPolicy: 'no-referrer'
      });
      if (!response.ok) return;
      const { version } = await response.json();
      if (typeof version !== 'string' || !/^[a-f0-9]{12}-[a-f0-9]{16}$/.test(version) ||
          version === latest) return;
      latest = version;
      notice.hidden = latest === current;
      show.hidden = true;
      message.textContent = '新しいバージョンがあります。';
    } catch {
      // A transient network error must not interrupt editing or execution.
    } finally {
      clearTimeout(timer);
      checking = false;
    }
  }

  byId('later').onclick = () => {
    notice.hidden = true;
    show.hidden = false;
  };
  show.onclick = () => {
    notice.hidden = false;
    show.hidden = true;
  };
  byId('apply-update').onclick = () => {
    if (latest === current || byId('apply-update').disabled) return;
    if (!saveForUpdate()) {
      message.textContent = '保存できないため更新を中止しました。「ファイル」で保存状態を確認してください。';
      return;
    }
    const url = new URL(location.href);
    url.searchParams.set('refresh', latest);
    location.replace(url);
  };

  check();
  setupOffline(current);
  window.addEventListener('online', check);
  setInterval(check, 5 * 60 * 1000);
  window.addEventListener('focus', check);
  window.addEventListener('pageshow', event => { if (event.persisted) check(); });
  document.addEventListener('visibilitychange', check);

  // Pages may have removed the old Worker or Wasm since the last check.
  return async function checkAfterLoadFailure() {
    await check();
    if (latest !== current) {
      notice.hidden = false;
      show.hidden = true;
      message.textContent = '実行環境を読み込めません。新しいバージョンに更新してください。';
    }
  };
}

function setupOffline(current) {
  const button = byId('offline');
  const status = byId('offline-status');
  if (!navigator.serviceWorker || !window.caches) {
    button.disabled = true;
    status.textContent = 'オフライン保存には HTTPS と Service Worker が必要です。';
    return;
  }
  const scope = new URL('./', location.href).href;
  async function refresh() {
    const registration = await navigator.serviceWorker.getRegistration(scope);
    if (registration?.scope !== scope || !registration.active) return;
    const cached = await caches.match(new URL('./assets/' + current + '/entry.html', scope), {
      cacheName: 'mruby:' + scope + ':' + current
    });
    if (cached) {
      status.textContent = 'この版はオフラインで利用できます。';
      button.textContent = 'オフライン版を更新';
    }
    if (navigator.onLine) await registration.update();
  }
  const sync = () => refresh().catch(() => {});
  window.addEventListener('online', sync);
  navigator.serviceWorker.addEventListener('controllerchange', sync);
  sync();
  button.onclick = async () => {
    button.disabled = true;
    status.textContent = '実行環境を保存中…';
    try {
      const registration = await navigator.serviceWorker.register('./offline.js', { updateViaCache: 'none' });
      const worker = registration.installing || registration.waiting || registration.active;
      if (worker.state !== 'activated') await new Promise((resolve, reject) => {
        worker.onstatechange = () => {
          if (worker.state === 'activated') resolve();
          if (worker.state === 'redundant') reject(new Error());
        };
      });
      const entry = new URL('./assets/' + current + '/entry.html', scope);
      if (!await caches.match(entry, { cacheName: 'mruby:' + scope + ':' + current })) throw new Error();
      status.textContent = 'この版はオフラインで利用できます。';
      button.textContent = 'オフライン版を更新';
    } catch {
      status.textContent = '保存できません。接続・容量・更新の有無を確認してください。';
    } finally { button.disabled = false; }
  };
}
