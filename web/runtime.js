export const limit = 128 * 1024;
const timeout = 10_000;
export const maxFiles = 32;

export function validatePath(path) {
  if (typeof path !== 'string' || path.length > 256 || path === 'main.rb' ||
      !/^(?:[\p{L}\p{N}_-]{1,64}\/){0,8}[\p{L}\p{N}_-]{1,64}\.rb$/u.test(path.normalize())) {
    return '相対パス（例 lib/math/point.rb）を指定してください。各名前は文字・数字・_・- の 1〜64 文字です。';
  }
  return '';
}

// Paths are labels for in-memory sources. The last file is always the entry point.
export function validateProject(files, stdin) {
  if (!Array.isArray(files) || !files.length || files.length > maxFiles) {
    return 'ファイル数の上限は main.rb を含めて ' + maxFiles + ' 件です。';
  }
  if (typeof stdin !== 'string' || stdin.includes('\0')) return '標準入力が不正です。';
  const encoder = new TextEncoder();
  if (stdin.length > limit || encoder.encode(stdin).length > limit) {
    return '標準入力の上限は 128 KiB です。';
  }
  const paths = new Set();
  let total = 0;
  for (const [index, file] of files.entries()) {
    const { path, source, breakpoints = [] } = file ?? {};
    if (typeof path !== 'string') return 'ファイル名を指定してください。';
    const key = path.normalize();
    if (paths.has(key)) return 'ファイル名が重複しています。';
    paths.add(key);
    if (index === files.length - 1) {
      if (path !== 'main.rb') return '最後のファイルは main.rb にしてください。';
    } else {
      const error = validatePath(path);
      if (error) return error;
    }
    if (typeof source !== 'string' || source.includes('\0')) {
      return 'ソースは NUL 文字を含まない文字列にしてください。';
    }
    // Reject oversized input before allocating a UTF-8 copy.
    if (source.length > limit - total || (total += encoder.encode(source).length) > limit) {
      return 'ソースの上限は全ファイル合計で 128 KiB です。';
    }
    const conditions = Object.entries(file.conditions ?? {});
    if (conditions.length > 128 || conditions.some(([line, expr]) =>
        !Array.isArray(breakpoints) || !breakpoints.includes(Number(line)) ||
        String(Number(line)) !== line || typeof expr !== 'string' || expr.length > 160)) {
      return '停止条件は各ファイル 128 件、各式 160 文字までです。';
    }
    const lines = source.split('\n').length;
    if (lines > 65535) return path + ' の行数の上限は 65,535 行です。';
    if (!Array.isArray(breakpoints) || breakpoints.length > lines ||
        breakpoints.some(n => !Number.isInteger(n) || n < 1 || n > lines)) {
      return path + ' のブレークポイントが不正です。';
    }
  }
  return '';
}

export function supportsDebug() {
  return typeof WebAssembly.Suspending === 'function' &&
    typeof WebAssembly.promising === 'function';
}

// WebKit cannot decode a PNG Blob inside an opaque file:// worker. Decode only
// the already size-checked PNG and return its pixels, never a user-supplied URL.
async function decodeFile(encoded) {
  try {
    const image = new Image();
    image.src = 'data:image/png;base64,' + encoded;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, canvas.width, canvas.height);
  } catch { return null; }
}

// The page owns the deadline. Even a worker stuck inside Wasm can be killed.
export function createSession(report) {
  let worker, run = 0, paused = false;
  let timer, started, remaining;

  function finish(event) {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    paused = false;
    report(event);
  }

  function arm() {
    started = performance.now();
    timer = setTimeout(() => finish({
      type: 'error', message: '実行時間の上限（10 秒）を超えました。'
    }), remaining);
  }

  function start({ source, stdin = '', debug = false, exceptions = false, terminal = false, graphics = false, inputLog, trace, assets, gameState, dataFiles, breakpoints = [], checkOnly = false,
                   files = [{ path: 'main.rb', source, breakpoints }] }) {
    if (worker) finish({ type: 'stopped' });
    const error = validateProject(files, stdin);
    if (error) return finish({ type: 'error', message: error });
    if (graphics) terminal = true;
    if (checkOnly) debug = terminal = graphics = false;
    if ((debug || terminal) && !supportsDebug()) {
      return finish({ type: 'error', message: 'このブラウザーは JSPI に対応していません。' });
    }

    const id = ++run;
    const localFile = graphics && location.protocol === 'file:';
    remaining = timeout;
    try {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onerror = event => {
        if (id === run && worker) {
          finish({ type: 'error', loadFailed: true, message: event.message || 'Worker を起動できません。' });
        }
      };
      worker.onmessage = ({ data }) => {
        if (!worker || data.id !== run) return;
        // Only a suspended terminal call can disable the watchdog. Re-arm
        // before returning to user code, even for a non-blocking poll.
        if (terminal && (data.type === 'waiting' || data.type === 'awake')) {
          clearTimeout(timer);
          remaining = timeout;
          if (data.type === 'awake') arm();
          return;
        }
        if (debug && data.type === 'progress') return report(data);
        if (graphics && (data.type === 'save' || data.type === 'audio')) return report(data);
        if (localFile && data.type === 'decode') {
          decodeFile(data.encoded).then(pixels => {
            if (id === run) worker?.postMessage({ id, decoded: true, pixels }, pixels ? [pixels.data.buffer] : []);
          });
          return;
        }
        if (graphics && data.type === 'canvas') {
          report(data);
          worker?.postMessage({ id, displayed: true });
          return;
        }
        if (terminal && (data.type === 'tone' || data.type === 'playback')) return report(data);
        if (data.type === 'paused') {
          clearTimeout(timer);
          remaining -= performance.now() - started;
          paused = true;
        } else if (data.type !== 'output') {
          return finish(data);
        }
        report(data);
      };
      arm();
      // Structured cloning freezes this run's source order and breakpoints.
      const wasmBinary = globalThis.embeddedWasm?.(debug || terminal);
      worker.postMessage({ id, wasmBinary, files, stdin, debug, exceptions, terminal, graphics, inputLog, checkOnly, trace, assets, gameState, dataFiles, localFile });
    } catch (error) {
      finish({ type: 'error', message: error.message });
    }
  }

  function resume(command) {
    if (!paused || !['step', 'next', 'continue', 'out', 'frame'].includes(command)) return;
    paused = false;
    arm();
    worker.postMessage({ id: run, command });
  }

  function key(event) {
    if (worker && (!paused || event.hidden != null)) worker.postMessage({ ...event, id: run });
  }

  return { start, resume, key, pause() { key({ interrupt: true }); }, stop() { if (worker) finish({ type: 'stopped' }); } };
}
