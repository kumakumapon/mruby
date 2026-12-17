// Build-time only. Probe the generated Wasm consoles, never a visitor's code.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const linked = resolve('build/web/linked');
const { reference } = await import('data:text/javascript;base64,' + readFileSync('web/reference.js').toString('base64'));
const key = entry => entry.signature.split(/[ (]/)[0];
const examples = reference.filter(entry => entry.mode === 'repl');
const names = reference.map(key);
assert.equal(new Set(names).size, names.length, 'Duplicate API name');

async function inspect(kind, methods = []) {
  const { default: probe } = await import('../build/web/' + kind + '-index.mjs');
  const entries = new Set();
  await probe({ arguments: methods, print: name => entries.add(name) });
  assert(entries.has('Array#size'), 'Incomplete method index: ' + kind);
  return entries;
}

const kinds = ['run', 'legacy'];
const direct = await Promise.all(kinds.map(kind => inspect(kind)));
const keys = [...new Set([...direct[0], ...direct[1], ...names])].sort();
const methods = keys.filter(name => /[.#]/.test(name));
const available = await Promise.all(kinds.map(async (kind, i) => {
  const resolved = await inspect(kind, methods);
  return new Set([...direct[i], ...resolved]);
}));

// This is the same worker-targeted module the site ships. Supply the bytes
// explicitly, and give each example a fresh mrb_state through run_ruby.
globalThis.self = globalThis;
globalThis.location = { href: import.meta.url };
async function consoleVM(kind) {
  const path = linked + '/' + kind;
  const { default: createVM } = await import(pathToFileURL(path + '.mjs'));
  let output = '';
  const vm = await createVM({
    wasmBinary: readFileSync(path + '.wasm'),
    writeBytes(bytes) { output += new TextDecoder().decode(bytes); },
    printErr() {}, syntaxError() {}
  });
  return source => {
    output = '';
    const status = vm.ccall('run_ruby', 'number',
      ['number', 'string', 'string', 'string', 'string', 'number', 'number', 'number'],
      [1, 'main.rb', source, '', '', 0, 0, 0]);
    return { status, output };
  };
}
const consoles = await Promise.all(kinds.map(consoleVM));
const versions = consoles.map(run => run('puts MRUBY_VERSION').output.trim());
assert.deepEqual(versions, ['4.1.0', '4.0.0']);
const checked = new Map(examples.map(entry => {
  const results = consoles.map(run => run(entry.source).status === 0);
  assert(results[0], 'Current example failed: ' + entry.signature);
  return [key(entry), results];
}));
const special = new Map(reference.filter(e => e.mode !== 'repl').map(e => [key(e), e.mode]));
const rows = keys.map(name => {
  if (special.has(name)) return [name, special.get(name), null];
  if (checked.has(name)) return [name, ...checked.get(name).map(ok => ok ? 'pass' : 'error')];
  return [name, ...available.map(set => set.has(name) ? 'defined' : null)];
});
const gems = ['build/web', 'build/compare40/build/web'].map(dir =>
  readFileSync(dir + '/mrbgems/active_gems.txt', 'utf8').trim().split(/\r?\n/).sort());
writeFileSync(linked + '/api-table.js', 'export const table = ' + JSON.stringify({ versions, rows, gems }) + ';\n');
console.log('API index', rows.length, 'entries,', checked.size, 'examples per console');
