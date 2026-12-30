import { encode as qrMatrix } from './uqr.js';
import { validateProject, limit } from './runtime.js';
import { terminalSettings } from './terminal.js';
import { rubyZip } from './zip.js';
import { encode, validateAssets } from './assets.js';

const get = id => document.getElementById(id);
const maxLink = 16000;
const base = document.getElementById('embedded') ? null : new URL('.', import.meta.url);

// Allow-list the portable fields in both directions, including on untrusted links.
function portable({ files, terminal, assets }) {
  if (!Array.isArray(files)) throw new Error('ファイルがありません。');
  const sources = files.map(({ path, source }) => ({ path, source }));
  const reason = validateProject(sources, '');
  if (reason) throw new Error(reason);
  // Keep existing links compact and never include the player's save data.
  const project = { files: sources, terminal: terminalSettings(terminal) };
  const media = validateAssets(assets);
  if (media.length) project.assets = media;
  return project;
}

export function incoming() {
  const embedded = get('embedded');
  const match = /^#(share|run)=/.exec(location.hash);
  if (!embedded && !match) return null;
  const player = Boolean(embedded || match[1] === 'run');
  try {
    if (!embedded && location.hash.length > maxLink) throw new Error();
    const data = embedded ? embedded.textContent : location.hash.slice(match[0].length);
    const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
    return { player, project: portable(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))) };
  } catch {
    return { player, error: '共有データが不正です。リンク全体を確認してください。' };
  }
}

async function asset(name) {
  const response = await fetch(new URL(name, base));
  if (!response.ok) throw new Error('配布用ファイルを取得できません。更新を確認してください。');
  return response;
}

// Runs in the exported HTML. Build a graph of local module URLs so file://
// needs neither a web server nor network access, even for the module Worker.
function boot(resources) {
  const urls = new Map();
  function resolve(name) {
    if (urls.has(name)) return urls.get(name);
    const type = name.endsWith('.css') ? 'text/css'
      : name.endsWith('.txt') ? 'text/plain;charset=utf-8' : 'text/javascript';
    let data = Uint8Array.from(atob(resources[name]), c => c.charCodeAt(0));
    if (type === 'text/javascript') {
      data = new TextDecoder().decode(data).replace(/(['"])\.\/([\w-]+\.(?:m?js|wasm))\1/g,
        (literal, quote, file) => {
          if (!resources[file]) return literal;
          // file:// workers cannot import blob: modules in some browsers.
          return JSON.stringify(name === 'worker.js'
            ? 'data:text/javascript;base64,' + resources[file] : resolve(file));
        });
    }
    const url = URL.createObjectURL(new Blob([data], { type }));
    urls.set(name, url);
    return url;
  }
  for (const file of ['style.css', 'examples.css']) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = resolve(file);
    document.head.append(link);
  }
  document.querySelector('footer a').href = resolve('LICENSES.txt');
  window.embeddedWasm = debug => Uint8Array.from(atob(resources[debug ? 'debug.wasm' : 'run.wasm']), c => c.charCodeAt(0));
  import(resolve('app.js')).catch(() => {
    document.getElementById('retry-load').hidden = false;
  });
}

async function standalone(payload) {
  const assets = await (await asset('files.json')).json();
  const resources = {};
  await Promise.all(assets.filter(name => !name.startsWith('legacy.') && !/\.(svg|webmanifest)$/.test(name)).map(async name => {
    resources[name] = encode(new Uint8Array(await (await asset(name)).arrayBuffer()));
  }));
  // Only base64 passes through the HTML parser, never raw user code.
  const body = new TextDecoder().decode(Uint8Array.from(atob(resources['entry.html']), c => c.charCodeAt(0)));
  delete resources['entry.html'];
  const start = body.slice(0, body.indexOf('<script>'));
  const content = body.slice(body.indexOf('<body'), body.indexOf('</body>'));
  return start + '</head>\n' + content +
    '<script id="embedded" type="application/octet-stream">' + payload + '</script>\n' +
    '<script type="module">(' + boot.toString() + ')(' + JSON.stringify(resources) + ')</script></body></html>';
}

export async function githubProject(value) {
  const url = new URL(value.trim());
  const [, owner, repo, kind, ref, ...parts] = url.pathname.split('/');
  if (url.origin !== 'https://github.com' || url.username || url.password || kind !== 'blob' ||
      !owner || !repo || !ref || !parts.at(-1)?.endsWith('.rb')) {
    throw new Error('公開 GitHub の .rb ファイルの URL を指定してください。');
  }
  const raw = new URL('https://raw.githubusercontent.com');
  raw.pathname = [owner, repo, ref, ...parts].join('/');
  const response = await fetch(raw, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('GitHub から読み込めません。公開設定と URL を確認してください。');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let source = '', size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > limit) throw new Error('ソースの上限は 128 KiB です。');
      source += decoder.decode(value, { stream: true });
    }
    return { files: [{ path: 'main.rb', source: source + decoder.decode() }] };
  } finally { reader.cancel(); }
}

export function setupPublish(editor, download) {
  const field = get('share-url');
  const error = get('publish-error');
  const dialog = get('publish-dialog');
  const qr = get('show-qr');
  const panel = get('qr-panel');
  const canvas = get('qr-code');
  function resetQR() {
    panel.hidden = qr.disabled = true;
    canvas.width = 0;
  }
  qr.onclick = () => {
    error.textContent = '';
    try {
      const { size, data } = qrMatrix(field.value, { ecc: 'M', border: 4 });
      canvas.width = canvas.height = size * 6;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#000';
      data.forEach((row, y) => row.forEach((black, x) => {
        if (black) ctx.fillRect(x * 6, y * 6, 6, 6);
      }));
      panel.hidden = false;
      canvas.scrollIntoView({ block: 'nearest' });
    } catch {
      panel.hidden = true;
      error.textContent = 'QR コードに収まりません。URL をコピーするか、HTML・ZIP で配布してください。';
    }
  };
  get('save-qr').onclick = () => canvas.toBlob(blob => {
    if (blob) download('mruby-qr.png', blob);
  });
  get('publish').onclick = () => {
    resetQR();
    field.value = error.textContent = '';
    dialog.showModal();
  };
  for (const kind of ['share', 'run', 'html', 'pages']) {
    const button = get('make-' + kind);
    button.onclick = async () => {
      resetQR();
      error.textContent = field.value = '';
      button.disabled = true;
      try {
        const data = portable(editor.current());
        const payload = encode(new TextEncoder().encode(JSON.stringify(data)));
        if (kind === 'share' || kind === 'run') {
          const url = location.origin + location.pathname + '#' + kind + '=' + payload;
          if (url.length > maxLink) throw new Error('リンクが長すぎます。HTML または ZIP を利用してください。');
          field.value = url;
          qr.disabled = false;
          field.select();
        } else {
          const html = await standalone(payload);
          if (kind === 'html') download('index.html', new Blob([html], { type: 'text/html' }));
          else download('pages.zip', rubyZip([
            { path: 'index.html', source: html },
            { path: 'LICENSES.txt', source: await (await asset('LICENSES.txt')).text() },
            { path: '.nojekyll', source: '' }
          ]));
        }
      } catch (e) { error.textContent = e.message; }
      finally { button.disabled = false; }
    };
  }
  get('copy-share').onclick = async () => {
    if (!field.value) return;
    field.select();
    try {
      await navigator.clipboard.writeText(field.value);
      error.textContent = 'コピーしました。';
    } catch { error.textContent = '選択した URL を手動でコピーしてください。'; }
  };
}
