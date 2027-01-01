import { disk } from './data-files.js';
import { accept, evaluate } from './watch.js';
import { createProfiler } from './profile.js';
import { createGraphics } from './graphics.js';
import { frameController } from './frame.js';

// Prism reports one-based UTF-8 byte columns. Count code points for the
// displayed column and UTF-16 code units for textarea.setSelectionRange().
function sourcePosition(source, line, byteColumn) {
  const lines = source.split('\n');
  const text = lines[line - 1];
  if (text === undefined || !byteColumn) return {};
  const prefix = new TextEncoder().encode(text).subarray(0, byteColumn - 1);
  const before = new TextDecoder('utf-8', { ignoreBOM: true }).decode(prefix);
  const start = lines.slice(0, line - 1).reduce((n, row) => n + row.length + 1, 0);
  return { column: [...before].length + 1, offset: start + before.length };
}

// One worker and one VM per invocation.
self.onmessage = async ({ data: { id, wasmBinary, files, stdin, debug, exceptions, terminal, graphics: canvas, inputLog, trace, checkOnly, assets = [], gameState = '', dataFiles, localFile } }) => {
  const send = event => postMessage({ id, ...event });
  const profiler = createProfiler(files, trace, evaluate, data =>
    send({ type: 'progress', stats: { trace: data } }));
  let interrupted = false, lastPoll = 0, drew = false;
  let diagnostics = '';
  const errors = [];
  let bytes = 0, audioCommands = 0, saves = 0;
  let pending = '';
  let stream;
  let lastFlush = -Infinity;
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  function account(size) {
    bytes += size;
    if (bytes > 65536) throw new Error('出力の上限（64 KiB）を超えました。');
  }

  function flush() {
    if (!pending) return;
    send({ type: 'output', stream, text: pending });
    lastFlush = performance.now();
    pending = '';
  }

  function writeBytes(buffer, err) {
    account(buffer.length);
    drew = true;
    const target = err ? 'stderr' : 'stdout';
    if (stream !== target) flush();
    stream = target;
    pending += decoder.decode(buffer);
    if (!terminal && (pending.length >= 4096 || performance.now() - lastFlush >= 50)) flush();
  }

  function printErr(text) {
    account(encoder.encode(text).length + 1);
    diagnostics += text + '\n';
  }

  let graphics, resume, resolveImage, hidden = false;
  // The VM suspends on each load, so there is at most one pending PNG.
  function decodeFile(encoded) {
    return new Promise(resolve => {
      resolveImage = resolve;
      send({ type: 'decode', encoded });
    });
  }
  let frame = performance.now();
  const controller = frameController(send, inputLog, flush, () => {
    const now = performance.now();
    if (now - frame >= 16) {
      bytes = audioCommands = saves = 0;
      frame = now;
    }
  }, profiler.clock);
  self.onmessage = ({ data }) => {
    if (data.id !== id) return;
    if (debug && data.interrupt && !resume) {
      interrupted = true;
      controller.interrupt();
      return;
    }
    if (data.displayed) return graphics?.displayed();
    if (data.decoded) {
      resolveImage(data.pixels);
      resolveImage = null;
      return;
    }
    if (data.hidden != null) hidden = data.hidden;
    if (resume) {
      const mode = { continue: 0, step: 1, next: 2, out: 3, frame: 4 }[data.command];
      if (!Number.isInteger(mode)) return;
      controller.suspend(hidden);
      profiler.suspend(false);
      resume(mode);
      resume = null;
    } else if (terminal) controller.input(data);
  };

  async function pause(snapshot) {
    profiler.suspend(true);
    interrupted = false;
    // Automatic stepping still honors conditional line breakpoints.
    if (trace && snapshot.reason === 0 &&
        files.find(f => f.path === snapshot.file)?.breakpoints?.includes(snapshot.line) &&
        accept(snapshot, files)) snapshot.reason = 1;
    snapshot.stats = vm.stats;
    await graphics?.present();
    flush();
    controller.suspend(true);
    return new Promise(resolve => {
      resume = resolve;
      send(snapshot);
    });
  }

  let vm;
  try {
    const { default: createVM } = debug || terminal ? await import('./debug.mjs') : await import('./run.mjs');
    // A module worker can bypass the service worker when streaming Wasm.
    // Use this tab's cached bytes if its release has already left the server.
    // Standalone HTML already supplies its own bytes.
    if (!wasmBinary && self.caches) {
      const base = new URL('.', import.meta.url);
      const cacheName = 'mruby:' + new URL('../../', base).href + ':' + base.pathname.split('/').at(-2);
      const url = new URL(debug || terminal ? 'debug.wasm' : 'run.wasm', base);
      const hit = await caches.match(url, { cacheName }).catch(() => null);
      if (hit) wasmBinary = new Uint8Array(await hit.arrayBuffer());
    }
    const storage = disk(dataFiles);
    const audio = new Set();
    const saveDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    if (canvas) {
      for (const { name } of assets) if (/\.(wav|mp3|ogg)$/i.test(name)) audio.add(name);
      graphics = createGraphics(pixels => postMessage({ id, type: 'canvas', pixels }, [pixels.data.buffer]),
        assets, localFile ? decodeFile : undefined);
    }
    if (canvas || debug) {
      const wait = controller.api.waitKey;
      controller.api.waitKey = async (...args) => {
        // Begin sampling before yielding to the page. A quick tap while the
        // frame is in flight must count towards the incoming frame.
        if (interrupted) return false;
        profiler.suspend(true);
        drew = false;
        const [key] = await Promise.all([wait(...args), graphics?.present()]);
        profiler.suspend(false);
        return key;
      };
    }
    vm = await createVM({
      ...(wasmBinary && { wasmBinary, locateFile: file => file }),
      gameAudio(command, name, volume, loop, fade) {
        if (command === 4) return Number(audio.has(name));
        if (command < 2 && !audio.has(name)) return 0;
        if (++audioCommands > 16) throw new Error('音声命令の上限を超えました。');
        send({ type: 'audio', command, name, volume, loop, fade });
        return 1;
      },
      dataFile: storage.access,
      loadGame: () => gameState,
      saveGame(data) {
        let value;
        try { value = saveDecoder.decode(data); } catch { return 0; }
        if (value !== gameState) {
          if (++saves > 16) throw new Error('セーブ回数の上限を超えました。');
          account(data.length + 1);
          gameState = value;
          send({ type: 'save', value });
        }
        return 1;
      },
      traceMode: trace ? (trace.auto ? 2 : 1) : 0, visit: profiler.visit,
      graphics, profiler, stopOnException: Boolean(exceptions),
      frameReady: () => drew || graphics?.painted(),
      accept: snapshot => accept(snapshot, files),
      requested: poll => interrupted || (poll && performance.now() - lastPoll >= 12),
      async poll() {
        // No SharedArrayBuffer or special Pages headers are needed. Yield
        // periodically so a CPU-bound VM can receive pause requests.
        profiler.suspend(true);
        await new Promise(resolve => setTimeout(resolve, 0));
        lastPoll = performance.now();
        profiler.suspend(false);
        return interrupted;
      },
      writeBytes, printErr, pause, flush, ...controller.api,
      syntaxError(file, line, byteColumn, reason) {
        const source = files.find(f => f.path === file).source;
        const pos = sourcePosition(source, line, byteColumn);
        const label = [file, line, pos.column].filter(Boolean).join(':');
        const message = 'SyntaxError: ' + label + ': ' + reason;
        printErr(message);
        errors.push({ file, line, ...pos, message });
      }
    });
    // The bridge reads parallel lists of NUL-terminated strings. Passing byte
    // arrays avoids ccall reserving four bytes per character on the Wasm stack.
    const pack = strings => encoder.encode(strings.join('\0') + '\0');
    const points = debug ? files.flatMap(({ breakpoints = [] }, index) =>
      breakpoints.map(line => index + ':' + line)).join(',') : '';
    const result = await vm.ccall('run_ruby', 'number',
      ['number', 'array', 'array', 'array', 'array', 'number', 'number', 'number'],
      [files.length, pack(files.map(f => f.path)), pack(files.map(f => f.source)),
        pack([stdin]), pack([points]), Number(checkOnly), Number(debug), canvas ? 2 : Number(terminal)], { async: debug || terminal });
    await graphics?.present();
    flush();
    if (result) {
      // The last mruby frame (unindented) is the site of the exception.
      const frame = diagnostics.match(/^([^\s:]+):(\d+)/m);
      const file = files.find(f => f.path === frame?.[1]);
      const position = errors.length ? { ...errors[0], diagnostics: errors } :
        file ? { file: file.path, line: Number(frame[2]) } : {};
      send({ type: 'error', stats: vm.stats, ...position,
        message: diagnostics || 'mruby の実行に失敗しました。' });
    } else {
      if (diagnostics) send({ type: 'output', stream: 'stderr', text: diagnostics });
      send({ type: 'done', checkOnly, dataFiles: storage.snapshot(), stats: vm.stats });
    }
  } catch (error) {
    flush();
    send({ type: 'error', loadFailed: !vm, message: error.message || String(error) });
  }
};
