// Only fixed fixtures are executed on the host. Never run user projects here.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

globalThis.self = globalThis;
globalThis.location = { href: import.meta.url };
const base = new URL('../../build/web/linked/', import.meta.url);
const { default: create } = await import(new URL('run.mjs', base));
let output;
const vm = await create({
  wasmBinary: readFileSync(new URL('run.wasm', base)),
  writeBytes(bytes) { output += new TextDecoder().decode(bytes); }
});
const fixtures = [
  'p [1,2,3].map { |n| n * 2 }',
  'puts "日本語".length',
  'p (-7).divmod(3)',
  'p ({a: 7}).fetch(:a)',
  'begin; 1 / 0; rescue => e; puts e.class; end',
  'p "abc".respond_to?(:scan)',
  'p Object.const_defined?(:File)'
];
for (const source of fixtures) {
  output = '';
  const result = vm.ccall('run_ruby', 'number',
    ['number', 'string', 'string', 'string', 'string', 'number', 'number', 'number'],
    [1, 'main.rb', source, '', '', 0, 0, 0]);
  assert.equal(result, 0, source);
  const native = execFileSync('ruby', ['--disable-gems', '-e', source], { encoding: 'utf8' });
  console.log(JSON.stringify({ source, mruby: output.trim(), cruby: native.trim(), equal: output === native }));
}
