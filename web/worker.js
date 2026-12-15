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
self.onmessage = async ({ data: { id, files, stdin, debug, terminal, graphics: canvas, inputLog, checkOnly } }) => {
  const send = event => postMessage({ id, ...event });
  let diagnostics = '';
  const errors = [];
  let bytes = 0;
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

  let graphics, resume, hidden = false;
  let frame = performance.now();
  const controller = frameController(send, inputLog, flush, () => {
    const now = performance.now();
    if (now - frame >= 16) {
      bytes = 0;
      frame = now;
    }
  });
  self.onmessage = ({ data }) => {
    if (data.id !== id) return;
    if (data.displayed) return graphics?.displayed();
    if (data.hidden != null) hidden = data.hidden;
    if (resume) {
      const mode = { continue: 0, step: 1, next: 2 }[data.command];
      if (!Number.isInteger(mode)) return;
      controller.suspend(hidden);
      resume(mode);
      resume = null;
    } else if (terminal) controller.input(data);
  };

  async function pause(snapshot) {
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
    if (canvas) {
      graphics = createGraphics(pixels => postMessage({ id, type: 'canvas', pixels }, [pixels.data.buffer]));
      const wait = controller.api.waitKey;
      controller.api.waitKey = async (...args) => {
        // Begin sampling before yielding to the page. A quick tap while the
        // frame is in flight must count towards the incoming frame.
        const [key] = await Promise.all([wait(...args), graphics.present()]);
        return key;
      };
    }
    vm = await createVM({
      graphics,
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
      send({ type: 'error', ...position,
        message: diagnostics || 'mruby の実行に失敗しました。' });
    } else {
      if (diagnostics) send({ type: 'output', stream: 'stderr', text: diagnostics });
      send({ type: 'done', checkOnly });
    }
  } catch (error) {
    flush();
    send({ type: 'error', loadFailed: !vm, message: error.message || String(error) });
  }
};
