// One worker and one VM per invocation. Only a stopped VM receives commands.
self.onmessage = async ({ data: { id, source, stdin, debug, breakpoints } }) => {
  self.onmessage = null;
  const send = event => postMessage({ id, ...event });
  let diagnostics = '';
  let line;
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

  function pause(snapshot) {
    flush();
    return new Promise(resolve => {
      self.onmessage = ({ data }) => {
        if (data.id !== id) return;
        self.onmessage = null;
        resolve({ continue: 0, step: 1, next: 2 }[data.command]);
      };
      send(snapshot);
    });
  }

  try {
    const { default: createVM } = debug ? await import('./debug.mjs') : await import('./run.mjs');
    const vm = await createVM({
      writeBytes, printErr, pause,
      syntaxError(row, column, message) {
        line = row;
        printErr('SyntaxError: main.rb:' + row + ':' + column + ': ' + message);
      }
    });
    const result = await vm.ccall('run_ruby', 'number', ['string', 'string', 'string'],
      [source, stdin, breakpoints.join(',')], { async: debug });
    flush();
    if (result) {
      // mruby prints callers first, then the exception's location without indentation.
      line ??= Number(diagnostics.match(/^main\.rb:(\d+)/m)?.[1]) || undefined;
      send({ type: 'error', line, message: diagnostics || 'mruby の実行に失敗しました。' });
    } else {
      if (diagnostics) send({ type: 'output', stream: 'stderr', text: diagnostics });
      send({ type: 'done' });
    }
  } catch (error) {
    flush();
    send({ type: 'error', message: error.message || String(error) });
  }
};
