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
// Keep the fixtures deterministic and compare output, including line endings.
// Exception cases compare class names; diagnostic wording varies by release.
const groups = {
  numbers: ['(-7).divmod(3)', '7 / 3', '(-7) % 3', '2 ** 40', '0xff & 15', '1 << 12',
    '42.to_s(16)', '(-5).abs', '3.25.floor', '3.25.ceil'],
  strings: ['"日本語".length', '"熊".bytesize', '"a熊b"[1]', '"こんにちは".reverse', '"abc".upcase',
    '" abc ".strip', '"a,b,".split(",", -1)', '"ab".gsub("a","x")', '"x".ljust(3,"-")', '"a".ord'],
  arrays: ['[1,2,3].map { |n| n * 2 }', '[nil,1,nil].compact', '[2,1,2].uniq', '[1,[2,[3]]].flatten',
    '[3,2,1].sort', '[1,2,3][-2]', '[1,2,3][1,2]', '[1,2].join(":")', '[1,2].reverse', '[1,2] * 2'],
  hashes: ['({a:7}).fetch(:a)', '{a:1,b:2}.keys', '{a:1}.merge(a:2)[:a]', '{a:1}.key?(:a)',
    '{}[:missing]', 'Hash.new(10)[:x]', '{a:1}.delete(:a)', '{a:1,b:2}.values'],
  enumerable: ['(1..3).to_a', '(1...3).to_a', '(1..3).include?(2)', '(1..4).select { |x| x.even? }',
    '[1,2,3].inject(0) { |s,n| s+n }', '[1,2,3].any? { |x| x > 1 }', '[].all?', '[1,2,3].find { |x| x == 2 }'],
  language: ['nil.nil?', '!!0', 'false || 3', ':a.to_s', '"sym".to_sym', '->(x) { x + 1 }.call(3)',
    'Integer === 1', '1.is_a?(Numeric)', 'case 4; when 1..5 then :ok; end', 'begin; 42; ensure; 1; end'],
  exceptions: ['1 / 0', '[].fetch(2)', '{}.fetch(:missing)', 'raise "test"', 'Integer("xyz")',
    'nil.no_such_method', '1 + "x"', 'raise ArgumentError'],
  capabilities: ['"abc".respond_to?(:scan)', 'Object.const_defined?(:File)', 'Object.const_defined?(:IO)',
    'Object.const_defined?(:Thread)', 'Object.const_defined?(:Time)', 'Object.const_defined?(:Regexp)',
    'Object.const_defined?(:Struct)', 'Object.const_defined?(:Random)']
};

const differences = new Set(['Object.const_defined?(:File)', 'Object.const_defined?(:IO)']);
const unexpected = [];
let total = 0, different = 0;
for (const [group, cases] of Object.entries(groups)) {
  for (const expression of cases) {
    const source = 'begin; p (' + expression + '); rescue StandardError => e; puts e.class; end';
    output = '';
    const result = vm.ccall('run_ruby', 'number',
      ['number', 'string', 'string', 'string', 'string', 'number', 'number', 'number'],
      [1, 'main.rb', source, '', '', 0, 0, 0]);
    assert.equal(result, 0, source + ': ' + output);
    const native = execFileSync('ruby', ['--disable-gems', '-e', source], { encoding: 'utf8', timeout: 5000 });
    if (group === 'exceptions') assert.match(native, /^[A-Za-z]+Error\n$/, expression);
    const equal = native === output;
    total++;
    if (!equal) different++;
    if (differences.has(expression) ? !(native === 'true\n' && output === 'false\n') : !equal) unexpected.push(expression);
    console.log(JSON.stringify({ group, expression, mruby: output, cruby: native, equal }));
  }
}
console.log('CRuby comparison', { total, different, unexpected });
assert.deepEqual(unexpected, []);
