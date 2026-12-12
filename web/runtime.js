const limit = 128 * 1024;
const timeout = 10_000;

export function supportsDebug() {
  return typeof WebAssembly.Suspending === 'function' &&
    typeof WebAssembly.promising === 'function';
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

  function start({ source, stdin = '', debug = false, breakpoints = [] }) {
    if (worker) finish({ type: 'stopped' });
    const encoder = new TextEncoder();
    if ([source, stdin].some(s => encoder.encode(s).length > limit) ||
        source.split('\n').length > 65535) {
      return finish({ type: 'error', message: '入力の上限は各 128 KiB、ソースは 65535 行までです。' });
    }
    if (source.includes('\0') || stdin.includes('\0')) {
      return finish({ type: 'error', message: '入力に NUL 文字は使用できません。' });
    }
    if (debug && !supportsDebug()) {
      return finish({ type: 'error', message: 'このブラウザーは JSPI に対応していません。' });
    }

    const id = ++run;
    remaining = timeout;
    try {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onerror = event => {
        if (id === run && worker) {
          finish({ type: 'error', message: event.message || 'Worker を起動できません。' });
        }
      };
      worker.onmessage = ({ data }) => {
        if (!worker || data.id !== run) return;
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
      worker.postMessage({ id, source, stdin, debug, breakpoints });
    } catch (error) {
      finish({ type: 'error', message: error.message });
    }
  }

  function resume(command) {
    if (!paused || !['step', 'next', 'continue'].includes(command)) return;
    paused = false;
    arm();
    worker.postMessage({ id: run, command });
  }

  return { start, resume, stop() { if (worker) finish({ type: 'stopped' }); } };
}
