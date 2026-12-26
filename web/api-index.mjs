// Build-time only. Probe the generated Wasm consoles, never a visitor's code.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { classifyGaps } from './api-coverage.mjs';
import { alternatives } from './legacy-examples.mjs';

const linked = resolve('build/web/linked');
const { reference } = await import('data:text/javascript;base64,' + readFileSync('web/reference.js').toString('base64'));

const examples = reference.filter(entry => entry.mode === 'repl');
const names = reference.map(entry => entry.id);
assert.equal(new Set(names).size, names.length, 'Duplicate API name');

const ids = new Set(names);
assert(reference.length >= 1077, 'Expected at least 1077 documented APIs');
for (const entry of reference) {
  for (const key of ['id', 'owner', 'category', 'signature', 'description', 'source']) {
    assert(entry[key]?.trim(), 'Missing ' + key + ' for ' + entry.signature);
  }
  assert(['repl', 'graphics', 'terminal', 'tests'].includes(entry.mode), entry.id);
  if (entry.mode === 'repl') {
    assert(entry.expected?.trim() && entry.returns?.trim(), 'Incomplete example: ' + entry.id);
    assert(entry.related.length, 'Missing related API: ' + entry.id);
  }
  for (const target of entry.related) {
    assert(ids.has(target) && target !== entry.id, 'Invalid link: ' + entry.id + ' -> ' + target);
  }
}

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
  return (source, repl = false) => {
    output = '';
    const status = repl ? vm.ccall('study', 'number', ['string', 'number'], [source, 0])
      : vm.ccall('run_ruby', 'number',
        ['number', 'string', 'string', 'string', 'string', 'number', 'number', 'number'],
        [1, 'main.rb', source, '', '', 0, 0, 0]);
    return { status, output };
  };
}
const consoles = await Promise.all(kinds.map(consoleVM));
const versions = consoles.map(run => run('puts MRUBY_VERSION').output.trim());
assert.deepEqual(versions, ['4.1.0', '4.0.0']);

// Query the exception class in a fresh VM instead of parsing a backtrace
// (which can include changing object addresses and paths).
function raisedClass(run, source, id) {
  const failure = run('begin\n' + source +
    '\nrescue Exception => error\nputs ""\nputs error.class\nelse\nputs "no exception"\nend');
  assert.equal(failure.status, 0, id);
  const type = failure.output.trimEnd().split('\n').at(-1);
  assert(/^[A-Z]\w*(?:::[A-Z]\w*)*$/.test(type), 'Missing exception: ' + id);
  return type;
}

// Validate the transcript in the same persistent REPL used by the browser.
const resultTypes = {};
const legacy = {};
const checked = new Map(examples.map(entry => {
  const results = consoles.map(run => run(entry.source).status === 0);
  assert(results[0], 'Current example failed: ' + entry.signature);
  const transcript = consoles[0](entry.source, true);
  assert.equal(transcript.status, 0, entry.id);
  assert.equal(transcript.output.trimEnd(), entry.expected, entry.id);
  // A chained expression can have a different type from the documented method.
  const type = consoles[0]('value = begin\n' + entry.source + '\nend\nputs ""\nputs value.class');
  assert.equal(type.status, 0, entry.id);
  resultTypes[entry.id] = type.output.trimEnd().split('\n').at(-1);
  assert(/^[A-Z]\w*(?:::[A-Z]\w*)*$/.test(resultTypes[entry.id]), entry.id);
  if (entry.errorSource) {
    assert.equal(raisedClass(consoles[0], entry.errorSource, entry.id), entry.errorType, entry.id);
  }
  if (!results[1]) {
    const note = alternatives.get(entry.id);
    assert(note?.reason.trim() && note.source.trim(), 'Missing 4.0.0 alternative: ' + entry.id);
    const error = raisedClass(consoles[1], entry.source, entry.id);
    const retry = consoles[1](note.source);
    assert.equal(retry.status, 0, '4.0.0 alternative failed: ' + entry.id);
    const output = retry.output.trimEnd();
    assert.equal(output, note.expected ?? entry.expected.replace(/^=> /m, ''), entry.id);
    legacy[entry.id] = { error, reason: note.reason, source: note.source, output };
  }
  return [entry.id, results];
}));
const special = new Map(reference.filter(e => e.mode !== 'repl').map(e => [e.id, e.mode]));
const rows = keys.map(name => {
  if (special.has(name)) return [name, special.get(name), null];
  if (checked.has(name)) return [name, ...checked.get(name).map(ok => ok ? 'pass' : 'error')];
  return [name, ...available.map(set => set.has(name) ? 'defined' : null)];
});
const gems = ['build/web', 'build/compare40/build/web'].map(dir =>
  readFileSync(dir + '/mrbgems/active_gems.txt', 'utf8').trim().split(/\r?\n/).sort());
for (const entry of reference) {
  if (entry.gem) assert(gems[0].includes(entry.gem), 'Unknown gem: ' + entry.gem);
}
const gaps = classifyGaps(keys, ids);
assert.equal(Object.keys(gaps).length + ids.size, rows.length);
assert.equal(Object.keys(legacy).length, alternatives.size, 'Obsolete 4.0.0 alternatives');
const errors = examples.filter(entry => entry.errorSource).length;
assert(errors >= 217, 'Expected at least 217 exception cases');
const table = { versions, rows, gems, resultTypes, gaps, legacy };
writeFileSync(linked + '/api-table.js', 'export const table = ' + JSON.stringify(table) + ';\n');
console.log('API index', rows.length, 'entries,', checked.size, 'examples per console,',
  errors, 'exception cases,', alternatives.size, 'verified 4.0.0 alternatives');
