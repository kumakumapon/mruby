// Each run owns a Worker. Only the REPL reuses its VM across requests.
const encode = new TextEncoder();
const decode = new TextDecoder();
const pack = strings => encode.encode(strings.join('\0') + '\0');
let vm, text, failed, results, size;

function charge(n) {
  size += n;
  if (size > 65536) throw new Error('出力の上限（64 KiB）を超えました。');
}

function write(s) {
  charge(encode.encode(s).length);
  text += s;
}

// Some WebKit versions bypass the controlling service worker for imports
// inside module workers. Read both artifacts from the same release cache.
async function runtime(legacy) {
  const base = new URL('.', import.meta.url);
  const name = legacy ? 'legacy' : 'run';
  if (self.caches) {
    const version = base.pathname.split('/').at(-2);
    const cacheName = 'mruby:' + new URL('../../', base).href + ':' + version;
    const [module, wasm] = await Promise.all(['.mjs', '.wasm'].map(suffix =>
      caches.match(new URL(name + suffix, base), { cacheName }))).catch(() => []);
    if (module && wasm) {
      const url = URL.createObjectURL(new Blob([await module.text()], { type: 'text/javascript' }));
      try {
        const { default: createVM } = await import(url);
        const wasmBinary = new Uint8Array(await wasm.arrayBuffer());
        return options => createVM({ ...options, wasmBinary, locateFile: file => file });
      } finally { URL.revokeObjectURL(url); }
    }
  }
  return (legacy ? await import('./legacy.mjs') : await import('./run.mjs')).default;
}

async function create(legacy, source) {
  const createVM = await runtime(legacy);
  const bytes = encode.encode(source);
  const lines = [0];
  bytes.forEach((byte, i) => { if (byte === 10) lines.push(i + 1); });
  function lineAt(offset) {
    let lo = 0, hi = lines.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid] <= offset) lo = mid;
      else hi = mid;
    }
    return lo + 1;
  }
  return createVM({
    printErr: s => write(s + '\n'),
    writeBytes(buffer) {
      charge(buffer.length);
      text += decode.decode(buffer);
    },
    syntaxError(path, line, column, reason) {
      write(path + ':' + line + ':' + column + ' ' + reason + '\n');
    },
    test(name, ok, reason) {
      const row = (ok ? '✓ ' : '✗ ') + name + (reason ? '  ' + reason : '');
      charge(encode.encode(row).length + 1);
      results.push(row);
      if (!ok) failed++;
    },
    node(name, depth, start, length) {
      const sample = decode.decode(bytes.subarray(start, start + Math.min(length, 64))).split('\n')[0];
      write(String(lineAt(start)).padStart(4) + '  ' + '  '.repeat(depth) +
        name.slice(3, -5) + '  ' + sample + (length > 64 ? '…' : '') + '\n');
    },
    op(name, depth, offset, line, operands) {
      if (!offset) write('\n' + '  '.repeat(depth) + 'IREP · 深さ ' + depth + '\n');
      write(String(line).padStart(4) + '  ' + '  '.repeat(depth) + String(offset).padStart(5) +
        '  ' + name.padEnd(14) + operands.join(', ') + '\n');
    }
  });
}

self.onmessage = async ({ data: { action, files, source, stdin, tests, legacy } }) => {
  text = '';
  size = failed = 0;
  results = [];
  try {
    vm ??= await create(legacy, action === 'ast' ? source : '');
    let status;
    if (action === 'compare' || action === 'tests') {
      const args = [files.length, pack(files.map(f => f.path)), pack(files.map(f => f.source)), pack([stdin])];
      const types = ['number', 'array', 'array', 'array', 'array'];
      status = action === 'tests'
        ? vm.ccall('run_tests', 'number', types, [...args, pack([tests])])
        : vm.ccall('run_ruby', 'number', [...types, 'number', 'number', 'number'], [...args, pack(['']), 0, 0, 0]);
    } else {
      const mode = { repl: 0, ast: 1, bytecode: 2 }[action];
      status = vm.ccall('study', 'number', ['array', 'number'], [pack([source]), mode]);
    }
    postMessage({ text, results, failed, status });
  } catch (error) {
    postMessage({ fatal: error.message || String(error) });
  }
};
