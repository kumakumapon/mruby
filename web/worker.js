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
self.onmessage = async ({ data: { id, files, stdin, debug, terminal, checkOnly } }) => {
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
    if (pending.length >= 4096 || performance.now() - lastFlush >= 50) flush();
  }

  function printErr(text) {
    account(encoder.encode(text).length + 1);
    diagnostics += text + '\n';
  }

  const keys = [];
  let resume, wake;
  let frame = performance.now();
  self.onmessage = ({ data }) => {
    if (data.id !== id) return;
    if (resume) {
      const mode = { continue: 0, step: 1, next: 2 }[data.command];
      if (!Number.isInteger(mode)) return;
      resume(mode);
      resume = null;
    } else if (terminal && typeof data.key === 'string') {
      if (wake) wake(data.key);
      else if (keys.length < 128) keys.push(data.key);
    }
  };

  function pause(snapshot) {
    flush();
    return new Promise(resolve => {
      resume = resolve;
      send(snapshot);
    });
  }

  async function waitKey(ms, sleepOnly) {
    flush();
    send({ type: 'waiting' });
    const key = await new Promise(resolve => {
      let timer;
      function finish(value) {
        clearTimeout(timer);
        wake = null;
        resolve(value);
      }
      // Yield to the worker event queue even on a zero-timeout poll.
      if (!sleepOnly && keys.length) setTimeout(() => finish(keys.shift()), 0);
      else {
        if (!sleepOnly) wake = finish;
        if (ms >= 0) timer = setTimeout(() => finish(null), ms);
      }
    });
    const now = performance.now();
    if (now - frame >= 16) {
      bytes = 0;
      frame = now;
    }
    send({ type: 'awake' });
    return key;
  }

  let vm;
  try {
    const { default: createVM } = debug || terminal ? await import('./debug.mjs') : await import('./run.mjs');
    vm = await createVM({
      writeBytes, printErr, pause, waitKey,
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
        pack([stdin]), pack([points]), Number(checkOnly), Number(debug), Number(terminal)], { async: debug || terminal });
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
