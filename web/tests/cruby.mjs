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
const fixtures = [
  // numbers
  ['Integer#divmod', '(-7).divmod(3)'],
  ['Integer#/', '7 / 3'],
  ['Integer#%', '(-7) % 3'],
  ['Integer#**', '2 ** 40'],
  ['Integer#&', '0xff & 15'],
  ['Integer#<<', '1 << 12'],
  ['Integer#to_s', '42.to_s(16)'],
  ['Numeric#abs', '(-5).abs'],
  ['Float#floor', '3.25.floor'],
  ['Float#ceil', '3.25.ceil'],
  // strings
  ['String#length', '"日本語".length'],
  ['String#bytesize', '"熊".bytesize'],
  ['String#[]', '"a熊b"[1]'],
  ['String#reverse', '"こんにちは".reverse'],
  ['String#upcase', '"abc".upcase'],
  ['String#strip', '" abc ".strip'],
  ['String#split', '"a,b,".split(",", -1)'],
  ['String#gsub', '"ab".gsub("a","x")'],
  ['String#ljust', '"x".ljust(3,"-")'],
  ['String#ord', '"a".ord'],
  // arrays
  ['Array#map', '[1,2,3].map { |n| n * 2 }'],
  ['Array#compact', '[nil,1,nil].compact'],
  ['Array#uniq', '[2,1,2].uniq'],
  ['Array#flatten', '[1,[2,[3]]].flatten'],
  ['Array#sort', '[3,2,1].sort'],
  ['Array#[]', '[1,2,3][-2]'],
  ['Array#[]', '[1,2,3][1,2]'],
  ['Array#join', '[1,2].join(":")'],
  ['Array#reverse', '[1,2].reverse'],
  ['Array#*', '[1,2] * 2'],
  // hashes
  ['Hash#fetch', '({a:7}).fetch(:a)'],
  ['Hash#keys', '{a:1,b:2}.keys'],
  ['Hash#merge', '{a:1}.merge(a:2)[:a]'],
  ['Hash#key?', '{a:1}.key?(:a)'],
  ['Hash#[]', '{}[:missing]'],
  ['Hash.new', 'Hash.new(10)[:x]'],
  ['Hash#delete', '{a:1}.delete(:a)'],
  ['Hash#values', '{a:1,b:2}.values'],
  // enumerable
  ['Range#to_a', '(1..3).to_a'],
  ['Range#to_a', '(1...3).to_a'],
  ['Range#include?', '(1..3).include?(2)'],
  ['Enumerable#select', '(1..4).select { |x| x.even? }'],
  ['Enumerable#inject', '[1,2,3].inject(0) { |s,n| s+n }'],
  ['Enumerable#any?', '[1,2,3].any? { |x| x > 1 }'],
  ['Enumerable#all?', '[].all?'],
  ['Enumerable#find', '[1,2,3].find { |x| x == 2 }'],
  // language
  ['NilClass#nil?', 'nil.nil?'],
  ['BasicObject#!', '!!0'],
  [null, 'false || 3'],
  ['Symbol#to_s', ':a.to_s'],
  ['String#to_sym', '"sym".to_sym'],
  ['Proc#call', '->(x) { x + 1 }.call(3)'],
  ['Module#===', 'Integer === 1'],
  ['Object#is_a?', '1.is_a?(Numeric)'],
  ['Range#===', 'case 4; when 1..5 then :ok; end'],
  [null, 'begin; 42; ensure; 1; end'],
  // exceptions
  ['Integer#/', '1 / 0', true],
  ['Array#fetch', '[].fetch(2)', true],
  ['Hash#fetch', '{}.fetch(:missing)', true],
  ['Kernel#raise', 'raise "test"', true],
  ['Kernel.Integer', 'Integer("xyz")', true],
  [null, 'nil.no_such_method', true],
  ['Integer#+', '1 + "x"', true],
  ['Kernel#raise', 'raise ArgumentError', true],
  // capabilities
  ['Object#respond_to?', '"abc".respond_to?(:scan)'],
  ['Module#const_defined?', 'Object.const_defined?(:File)'],
  ['Module#const_defined?', 'Object.const_defined?(:IO)'],
  ['Module#const_defined?', 'Object.const_defined?(:Thread)'],
  ['Module#const_defined?', 'Object.const_defined?(:Time)'],
  ['Module#const_defined?', 'Object.const_defined?(:Regexp)'],
  ['Module#const_defined?', 'Object.const_defined?(:Struct)'],
  ['Module#const_defined?', 'Object.const_defined?(:Random)'],
  ['String#scan', '"ab12cd34".scan(/[0-9]+/)'],
  ['String#scan', '"赤,青".scan(/[^,]+/)'],
  ['String#scan', '"ab12".scan(/([a-z]+)([0-9]+)/)'],
  ['String#match?', '"abc".match?(/b/)'],
  ['Regexp#source', '/ab/.source'],
  ['Regexp#match?', '/x/.match?("ax")'],
  ['Array#fetch', '[3].fetch(4, 9)'],
  ['Array.new', 'Array.new(3) { |i| i * i }'],
  ['Array#[]', '[1,2,3][5]'],
  ['Array#+', '[1] + [2]'],
  ['Array#-', '[1,2,1] - [1]'],
  ['Array#&', '[1,2] & [2,3]'],
  ['Array#|', '[1,2] | [2,3]'],
  ['Array#<<', '[1] << 2'],
  ['Array#<=>', '[1] <=> [2]'],
  ['Array#[]', '[1,2][0..1]'],
  ['String#*', '"ab" * 3'],
  ['String#+', '"a" + "熊"'],
  ['String#%', '"%03d" % 7'],
  ['String#<<', '"x" << "y"'],
  ['String#<=>', '"a" <=> "b"'],
  ['String#[]', '"日本語"[1,2]'],
  ['Hash#fetch', '{}.fetch(:missing, 5)'],
  ['Hash#dig', '{a: {b: 2}}.dig(:a, :b)'],
  ['Hash#dig', '{}.dig(:a, :b)'],
  ['Array#dig', '[[1]].dig(0, 0)'],
  ['Integer#**', '0 ** 0'],
  ['Integer#>>', '32 >> 3'],
  ['Integer#^', '5 ^ 3'],
  ['Integer#|', '5 | 3'],
  ['Integer#~', '~0'],
  ['Integer#[]', '5[2]'],
  ['Integer#-', '3 - 8'],
  ['Integer#+', '7 + 2'],
  ['Integer#*', '7 * 6'],
  ['Integer#<=>', '3 <=> 3'],
  ['Float#/', '7.0 / 2'],
  ['Float#**', '2.0 ** 3'],
  ['Float#%', '7.5 % 2'],
  ['Kernel.Integer', 'Integer("ff", 16)'],
  ['Kernel.Float', 'Float("2.5")'],
  ['Kernel.Array', 'Array(nil)'],
  ['Kernel.String', 'String(42)'],
  ['Kernel#sprintf', 'sprintf("%04d", 42)'],
  ['Kernel#catch', 'catch(:end) { throw :end, 5 }'],
  ['Class#superclass', 'String.superclass'],
  ['Object#class', 'nil.class'],
  ['Module#name', 'String.name'],
  ['Module#method_defined?', 'Array.method_defined?(:map)'],
  ['Module#const_get', 'Object.const_get(:Array)'],
  ['Proc#arity', '->(x,y) { x+y }.arity'],
  ['Proc#lambda?', '-> { 1 }.lambda?'],
  ['Exception#message', 'RuntimeError.new("boom").message'],
  ['String#split', '"x".split("")'],
  ['Array#fetch', '[1].fetch(-2)', true],
  ['Integer#div', '1.div(0)', true],
  ['String#to_i', '"x".to_i(1)', true],
  ['Array#first', '[1].first(-1)', true],
  ['Array#last', '[1].last(-1)', true],
  ['Array#transpose', '[[1],[]].transpose', true],
  ['Array#*', '[1] * -1', true],
  ['String#*', '"a" * -1', true],
  ['Kernel.Float', 'Float("xyz")', true],
  ['Kernel.Integer', 'Integer(nil)', true],
  ['Integer#to_s', '10.to_s(1)', true],
  ['Hash#fetch', '{}.fetch("not_found")', true]
];

// Each call expands to one independent program with a fresh receiver.
function calls(owner, receiver, methods) {
  for (const call of methods) {
    const method = call.split(/[ (]/)[0];
    fixtures.push([owner + method, receiver + '.' + call]);
  }
}
calls('Array#', '[3,1,2]', [
  'size', 'length', 'first', 'last(2)', 'at(-1)', 'empty?', 'include?(2)', 'index(2)', 'rindex(1)',
  'push(4)', 'pop', 'shift', 'unshift(4)', 'delete(1)', 'delete_at(2)', 'slice(1,2)', 'concat([4])',
  'rotate', 'insert(1,4)', 'fill(0,1,2)', 'count(2)', 'sort_by { |n| -n }', 'min', 'max', 'minmax',
  'select { |n| n.odd? }', 'zip([4,5])', 'join', 'values_at(1,0)', 'reverse!', 'clear', 'replace([4])'
]);
calls('String#', '"abc123"', [
  'size', 'empty?', 'include?("c")', 'start_with?("ab")', 'end_with?("23")', 'index("bc")',
  'rindex("1")', 'capitalize', 'downcase', 'chars', 'bytes', 'codepoints', 'ascii_only?', 'getbyte(1)',
  'byteslice(1,2)', 'slice(2,2)', 'sub("b","B")', 'count("a-z")', 'delete("a")', 'tr("a","A")',
  'partition("c")', 'rpartition("1")', 'center(8,".")', 'rjust(8,"0")', 'delete_prefix("ab")',
  'delete_suffix("23")', 'chop', 'swapcase', 'clear', 'concat("!")', 'prepend("!")', 'intern'
]);
calls('String#', '"  42 "', ['lstrip', 'rstrip', 'to_i', 'to_f']);
calls('String#', '"aabb\\n"', ['squeeze', 'chomp', 'lines']);
calls('Hash#', '({a:1,b:2})', [
  'size', 'length', 'empty?', 'value?(2)', 'key(1)', 'include?(:a)', 'default', 'values_at(:b,:c)',
  'fetch_values(:b,:a)', 'assoc(:a)', 'rassoc(2)', 'flatten', 'clear', 'delete(:c)'
]);
calls('Integer#', '42', [
  'even?', 'odd?', 'gcd(18)', 'lcm(6)', 'bit_length', 'digits', 'div(5)', 'modulo(5)', 'remainder(5)',
  'succ', 'next', 'to_f', 'integer?', 'chr', 'to_i', 'round', 'floor', 'ceil', 'truncate'
]);
calls('Float#', '(-2.5)', ['abs', 'to_i', 'truncate', 'round', 'finite?', 'nan?', 'infinite?', 'div(2)']);
calls('Numeric#', '(-3)', ['zero?', 'positive?', 'negative?', 'nonzero?']);
calls('Range#', '(1...5)', ['begin', 'end', 'exclude_end?', 'first', 'last', 'min', 'max', 'cover?(5)', 'size']);
calls('Enumerable#', '(1..4)', [
  'map { |n| n*2 }', 'count { |n| n.even? }', 'none? { |n| n < 0 }', 'one? { |n| n == 1 }',
  'all? { |n| n > 0 }', 'reject { |n| n.even? }', 'take(2)', 'drop(1)', 'minmax', 'sum',
  'partition { |n| n.odd? }', 'reduce(:+)', 'find_index(3)', 'flat_map { |n| [n,n] }'
]);
calls('Symbol#', ':ruby', ['length', 'size', 'empty?', 'to_sym', 'upcase', 'downcase', 'capitalize']);
calls('Time#', 'Time.utc(2024,2,29,12,34,56)', [
  'year', 'month', 'day', 'hour', 'min', 'sec', 'wday', 'yday', 'to_i', 'utc?'
]);
calls('Math.', 'Math', ['sqrt(81)', 'sin(0)', 'cos(0)', 'exp(0)', 'log(1)', 'hypot(3,4)']);

const differences = new Set(['Object.const_defined?(:File)', 'Object.const_defined?(:IO)']);
const unexpected = [];
const seen = new Set();
const cases = [];
function ruby(source) {
  return execFileSync('ruby', ['--disable-gems', '-e', source], { encoding: 'utf8', timeout: 5000 });
}
const version = ruby('abort unless RUBY_ENGINE == "ruby"; print RUBY_VERSION');
for (const [api, expression, exception] of fixtures) {
  assert(!seen.has(expression), expression);
  seen.add(expression);
  const source = 'begin; p (' + expression + '); rescue StandardError => e; puts e.class; end';
  output = '';
  const result = vm.ccall('run_ruby', 'number',
    ['number', 'string', 'string', 'string', 'string', 'number', 'number', 'number'],
    [1, 'main.rb', source, '', '', 0, 0, 0]);
  assert.equal(result, 0, source + ': ' + output);
  const native = ruby(source);
  const equal = native === output;
  const known = differences.has(expression);
  if (known ? !(native === 'true\n' && output === 'false\n') :
      !equal || Boolean(exception) !== /^[A-Za-z]+Error\n$/.test(native)) {
    unexpected.push({ expression, native, output });
  }
  cases.push({ api, expression, mruby: output, cruby: native, equal });
}
const different = cases.filter(c => !c.equal).length;
console.log('CRuby comparison', { version, total: cases.length, different, unexpected });
assert(cases.length >= 200);
assert.deepEqual(unexpected, []);
assert.equal(different, differences.size);
export const cruby = { version, cases, different };
