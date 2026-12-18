// An id identifies a documented API across the reference, completions and VM checks.
// Record the provider of an extension separately from the receiver class.
const providers = new Map();
function provides(gem, owner, methods) {
  for (const name of methods.split(' ')) {
    providers.set(owner + (name.startsWith('.') ? '' : '#') + name, 'mruby-' + gem);
  }
}
provides('array-ext', 'Array', 'at include? compact uniq flatten transpose dig fetch fill insert rotate combination permutation product intersection difference assoc bsearch .try_convert append bsearch_index compact! delete_if fetch_values filter! find flatten! intersect? keep_if max member? min prepend rassoc reject! repeated_combination repeated_permutation reverse_each rfind rotate! select! slice! to_h union uniq! values_at & -');
provides('hash-ext', 'Hash', 'fetch invert dig values_at slice except compact fetch_values key transform_keys transform_values .try_convert < <= > >= compact! delete_if each_pair filter flatten keep_if merge! slice! to_proc transform_keys! transform_values! update');
provides('string-ext', 'String', 'strip start_with? end_with? chars ord each_char ljust rjust codepoints ascii_only? delete_prefix delete_suffix center partition lines hex count delete squeeze tr casecmp? succ casecmp chr clear concat delete! delete_prefix! delete_suffix! dump each_codepoint insert lstrip lstrip! next oct prepend rpartition rstrip rstrip! slice! squeeze! strip! succ! swapcase swapcase! tr! tr_s upto .try_convert');
provides('symbol-ext', 'Symbol', 'start_with? end_with? slice capitalize casecmp casecmp? downcase empty? length succ upcase');
provides('enum-ext', 'Enumerable', 'all? any? none? count sort_by group_by each_slice take drop minmax flat_map sum filter_map tally one? each_cons each_with_object take_while drop_while min_by max_by cycle find_index grep_v minmax_by reverse_each zip');
provides('enum-ext', 'Array', 'count sort_by sort_by! minmax zip');
provides('numeric-ext', 'Integer', 'even? odd? gcd lcm bit_length digits ceildiv pow allbits? .sqrt anybits? nobits? modulo remainder');
provides('numeric-ext', 'Numeric', 'zero? positive? negative? nonzero?');
provides('range-ext', 'Range', 'cover? first last max min overlap? size');
provides('proc-ext', 'Proc', 'lambda? curry');
provides('class-ext', 'Module', 'name');
provides('compar-ext', 'Comparable', 'clamp');
provides('pack', 'Array', 'pack');
provides('pack', 'String', 'unpack unpack1');
provides('random', 'Array', 'sample');
provides('random', 'Kernel', 'rand');
provides('sprintf', 'Kernel', 'sprintf');
provides('sprintf', 'String', '%');
provides('catch', 'Kernel', 'catch');
provides('rational', 'Kernel', 'Rational');
provides('complex', 'Kernel', 'Complex');
provides('regexp', 'String', 'scan match match? =~');
provides('regexp', 'Symbol', 'match?');
provides('enumerator', 'Enumerable', 'chunk chunk_while');
provides('enum-lazy', 'Enumerable', 'lazy');
provides('enum-chain', 'Enumerable', 'chain');
provides('set', 'Enumerable', 'to_set');

const libraries = {
  Time: 'time', Set: 'set', Regexp: 'regexp', MatchData: 'regexp', Math: 'math',
  Data: 'data', Complex: 'complex', Rational: 'rational', Struct: 'struct',
  Fiber: 'fiber', Enumerator: 'enumerator', 'Enumerator::Lazy': 'enum-lazy'
};

// Keep general contracts separate from the observed value of a particular example.
const contracts = {
  'Array#map': ['Array（ブロック省略時は Enumerator）', '', ['Array#map!', 'Enumerable#map']],
  'Array#map!': ['変更した Array（ブロック省略時は Enumerator）', 'FrozenError（凍結された配列の変更）', ['Array#map']],
  'Array#fetch': ['指定位置の要素または既定値', 'IndexError（範囲外で既定値・ブロックなし）', ['Array#at', 'Array#fetch_values']],
  'Array#first': ['先頭要素または nil。個数指定時は Array', 'ArgumentError（負の個数）', ['Array#last']],
  'Array#last': ['末尾要素または nil。個数指定時は Array', 'ArgumentError（負の個数）', ['Array#first']],
  'Array#sample': ['個数指定時は Array。省略時は要素または nil', 'ArgumentError（負の個数）', ['Array#first']],
  'Hash#fetch': ['キーに対応する値または既定値', 'KeyError（キーがなく既定値・ブロックなし）', ['Hash#[]', 'Hash#fetch_values']],
  'Hash.new': ['Hash', '', ['Hash#default', 'Hash#default_proc']],
  'String#size': ['Integer（文字数）', '', ['String#bytesize', 'String#length']],
  'String#scan': ['Array（ブロック指定時は元の String）', '', ['String#match', 'Regexp#match?']],
  'String#setbyte': ['Integer（書き込んだ値）', 'IndexError（範囲外）', ['String#getbyte']],
  'String#*': ['String', 'ArgumentError（負の繰り返し回数）', ['String#concat']],
  'Regexp.new': ['Regexp', 'RegexpError（不正なパターン）', ['Regexp.escape', 'Regexp#match']],
  'Regexp#match': ['MatchData または nil（ブロックなし）', '', ['Regexp#match?', 'MatchData#captures']],
  'Integer#div': ['Integer', 'ZeroDivisionError（除数が 0）', ['Integer#divmod', 'Integer#fdiv']],
  'Integer.sqrt': ['Integer', 'ArgumentError（負の整数）', ['Math.sqrt']],
  'Math.sqrt': ['Float', 'Math::DomainError（負数）', ['Integer.sqrt']],
  'Enumerator#next': ['次の要素', 'StopIteration（列挙終了）', ['Enumerator#peek', 'Enumerator#rewind']],
  'Time.now': ['Time', '', ['Time.at', 'Time.utc']],
  'Kernel#rand': ['正の整数を上限にした場合は Integer', '', ['Array#sample']],
  'Kernel#Rational': ['Rational', 'ZeroDivisionError（分母が 0）', ['Rational#numerator', 'Rational#denominator']],
  'Kernel#Complex': ['Complex', '', ['Complex#real', 'Complex#imaginary']],
  'Module#const_get': ['指定した定数の値', 'NameError（未定義）', ['Module#const_defined?']],
  'Fiber#resume': ['中断時の値または最終結果', 'FiberError（終了後に再開）', ['Fiber.yield', 'Fiber#alive?']]
};

export const reference = [];

function group(category, mode, entries) {
  for (const [signature, description, source, expected] of entries) {
    const id = signature.split(/[ (]/)[0];
    const owner = id === 'Math::PI' ? 'Math' : id.split(/[.#]/)[0];
    const gem = providers.get(id) || (libraries[owner] && 'mruby-' + libraries[owner]);
    const [returns, exceptions, related] = contracts[id] || [];
    reference.push({
      id, owner, gem, category, mode, signature, description, source, expected,
      parameters: signature.slice(id.length).trim(), returns, exceptions, related: related || []
    });
  }
}

group('配列', 'repl', [
  ['Array#map { |value| ... }', '各要素を変換して新しい配列を返します。', '[1, 2, 3].map { |n| n * 2 }', '=> [2, 4, 6]'],
  ['Array#select { |value| ... }', '条件を満たす要素だけを残します。', '[1, 2, 3].select { |n| n.odd? }', '=> [1, 3]'],
  ['Array#join(separator)', '要素を区切り文字で連結します。', '["a", "b"].join("-")', '=> "a-b"'],
  ['Array.new(size) { |index| ... }', '添字を使って各要素を初期化します。', 'Array.new(4) { |i| i * i }', '=> [0, 1, 4, 9]'],
  ['Array#[](index)', '添字は 0 始まりです。負の添字は末尾から数えます。', '[10, 20, 30][-1]', '=> 30'],
  ['Array#at(index)', '範囲外なら nil を返します。', '[10, 20].at(3)', '=> nil'],
  ['Array#first(count)', '先頭から指定個数を配列で取り出します。', '[1, 2, 3].first(2)', '=> [1, 2]'],
  ['Array#last', '最後の要素を返します。空なら nil です。', '[1, 2, 3].last', '=> 3'],
  ['Array#size', '配列の要素数を返します。', '[nil, 1].size', '=> 2'],
  ['Array#empty?', '要素がなければ true です。', '[].empty?', '=> true'],
  ['Array#include?(value)', '同じ値の要素があるかを調べます。', '[:red, :blue].include?(:red)', '=> true'],
  ['Array#index(value)', '最初に一致する添字を返します。見つからない場合は nil です。', '[3, 2, 2].index(2)', '=> 1'],
  ['Array#push(value)', '末尾に追加して元の配列を返します。', '[1, 2].push(3)', '=> [1, 2, 3]'],
  ['Array#pop', '末尾の要素を削除し、その値を返します。', '[1, 2, 3].pop', '=> 3'],
  ['Array#shift', '先頭の要素を削除し、その値を返します。', '[1, 2].shift', '=> 1'],
  ['Array#unshift(value)', '先頭に追加して元の配列を返します。', '[2, 3].unshift(1)', '=> [1, 2, 3]'],
  ['Array#delete(value)', '一致する全要素を削除し、削除した値を返します。', '[1, 2, 1].delete(1)', '=> 1'],
  ['Array#reverse', '順序を逆にした配列を返します。', '[1, 2, 3].reverse', '=> [3, 2, 1]'],
  ['Array#sort', '要素を昇順に並べた配列を返します。', '[4, 1, 3].sort', '=> [1, 3, 4]'],
  ['Array#compact', 'nil だけを除きます。false は残ります。', '[nil, false, 2].compact', '=> [false, 2]'],
  ['Array#uniq', '重複を取り除き、最初の出現順を保ちます。', '[3, 1, 3].uniq', '=> [3, 1]'],
  ['Array#flatten', '入れ子の配列を平らにします。', '[1, [2, [3]]].flatten', '=> [1, 2, 3]'],
  ['Array#zip(other)', '同じ位置の要素を組にし、不足分を nil で埋めます。', '[1, 2].zip([:a])', '=> [[1, :a], [2, nil]]'],
  ['Array#transpose', '二次元配列の行と列を入れ替えます。', '[[1, 2], [3, 4]].transpose', '=> [[1, 3], [2, 4]]'],
  ['Array#each { |value| ... }', '各要素に対してブロックを実行します。', '[1, 2].each { |n| puts n + 1 }', '2\n3\n=> [1, 2]'],
  ['Array#length', 'size と同じく要素数を返します。', '[1, 2, 3].length', '=> 3'],
  ['Array#<<(value)', '末尾に 1 要素を追加します。', '[1] << 2', '=> [1, 2]'],
  ['Array#concat(other)', '別の配列の全要素を末尾に追加します。', '[1].concat([2, 3])', '=> [1, 2, 3]'],
  ['Array#delete_at(index)', '指定位置の要素を削除して返します。', '[4, 5].delete_at(1)', '=> 5'],
  ['Array#slice(start, length)', '開始位置と長さで部分配列を取り出します。', '[1, 2, 3].slice(1, 2)', '=> [2, 3]']
]);

group('ハッシュ', 'repl', [
  ['Hash.new(default)', '未登録キーを参照したときの既定値を設定します。', 'Hash.new(0)[:absent]', '=> 0'],
  ['Hash#[](key)', 'キーに対応する値を返します。', '{ apple: 3 }[:apple]', '=> 3'],
  ['Hash#fetch(key, default)', 'キーがなければ指定した既定値を返します。', '{ apple: 3 }.fetch(:pear, 0)', '=> 0'],
  ['Hash#keys', 'キーを配列で返します。', '{ a: 1, b: 2 }.keys', '=> [:a, :b]'],
  ['Hash#values', '値を配列で返します。', '{ a: 1, b: 2 }.values', '=> [1, 2]'],
  ['Hash#key?(key)', '値が nil でもキーの存在を判定できます。', '{ x: nil }.key?(:x)', '=> true'],
  ['Hash#merge(other)', '右側の値を優先して新しいハッシュを返します。', '{ x: 1 }.merge({ x: 2 })[:x]', '=> 2'],
  ['Hash#delete(key)', 'キーを削除し、その値を返します。', '{ a: 5 }.delete(:a)', '=> 5'],
  ['Hash#each { |key, value| ... }', 'キーと値を組で順に処理します。', '{ x: 2 }.each { |k, v| puts k, v }; nil', 'x\n2\n=> nil'],
  ['Hash#invert', 'キーと値を入れ替えます。重複する値には注意してください。', '{ red: 1 }.invert[1]', '=> :red'],
  ['Hash#dig(key, ...)', 'ネストしたハッシュや配列をたどります。', '{ a: [3, 4] }.dig(:a, 1)', '=> 4'],
  ['Hash#values_at(*keys)', '指定したキーの順で値を取得します。', '{ a: 1, b: 2 }.values_at(:b, :a)', '=> [2, 1]'],
  ['Hash#size', 'キーと値の組の数を返します。', '{ a: 2 }.size', '=> 1'],
  ['Hash#empty?', 'キーが一つもないかを調べます。', '{}.empty?', '=> true']
]);

group('文字列・シンボル', 'repl', [
  ['String#size', 'UTF-8 文字列の文字数を返します。', '"日本語".size', '=> 3'],
  ['String#bytesize', '文字列のバイト数を返します。', '"日本語".bytesize', '=> 9'],
  ['String#[](start, length)', '開始位置から指定した文字数だけ切り出します。', '"あいうえお"[1, 2]', '=> "いう"'],
  ['String#split(separator)', '区切り文字で分割して配列にします。', '"赤,青".split(",")', '=> ["赤", "青"]'],
  ['String#strip', '前後の空白や改行を取り除きます。', '"  mruby  ".strip', '=> "mruby"'],
  ['String#chomp', '末尾の改行を取り除きます。', '"hello\\n".chomp', '=> "hello"'],
  ['String#upcase', '英小文字を大文字に変換します。', '"Ruby".upcase', '=> "RUBY"'],
  ['String#downcase', '英大文字を小文字に変換します。', '"Ruby".downcase', '=> "ruby"'],
  ['String#capitalize', '先頭を大文字、残りを小文字にします。', '"rUBY".capitalize', '=> "Ruby"'],
  ['String#reverse', '文字の順序を逆にします。', '"あいう".reverse', '=> "ういあ"'],
  ['String#empty?', '文字列が空かを調べます。', '"".empty?', '=> true'],
  ['String#include?(part)', '部分文字列を含むかを調べます。', '"mruby".include?("ruby")', '=> true'],
  ['String#start_with?(prefix)', '指定した文字列で始まるかを調べます。', '"main.rb".start_with?("main")', '=> true'],
  ['String#end_with?(suffix)', '指定した文字列で終わるかを調べます。', '"main.rb".end_with?(".rb")', '=> true'],
  ['String#index(part)', '最初に一致した位置を 0 始まりで返します。', '"abcabc".index("bc")', '=> 1'],
  ['String#sub(pattern, replacement)', '最初の一致箇所を置換します。', '"aba".sub("a", "x")', '=> "xba"'],
  ['String#gsub(pattern, replacement)', '一致する箇所をすべて置換します。', '"aba".gsub("a", "x")', '=> "xbx"'],
  ['String#chars', '文字ごとに分割した配列を返します。', '"赤青".chars', '=> ["赤", "青"]'],
  ['String#bytes', '各バイトを整数にした配列を返します。', '"ABC".bytes', '=> [65, 66, 67]'],
  ['String#ord', '先頭文字のコードポイントを返します。', '"A".ord', '=> 65'],
  ['String#to_i(base = 10)', '指定した基数で整数に変換します。', '"ff".to_i(16)', '=> 255'],
  ['String#to_f', '浮動小数点数に変換します。', '"1.25".to_f', '=> 1.25'],
  ['String#to_sym', '同名のシンボルに変換します。', '"left".to_sym', '=> :left'],
  ['Symbol#to_s', 'シンボル名を文字列にします。', ':left.to_s', '=> "left"'],
  ['Symbol#to_proc', 'メソッド名をブロックとして渡せる形にします。', '[1, 2].map(&:to_s)', '=> ["1", "2"]'],
  ['String#length', 'size と同じく文字数を返します。', '"あいう".length', '=> 3'],
  ['String#slice(start, length)', '開始位置と文字数で部分文字列を返します。', '"abcdef".slice(2, 3)', '=> "cde"'],
  ['String#each_char', '文字単位の列挙を返します。', '"abc".each_char.to_a', '=> ["a", "b", "c"]'],
  ['String#ljust(width, pad)', '指定幅になるように右側に文字を補います。', '"abc".ljust(5, ".")', '=> "abc.."'],
  ['String#rjust(width, pad)', '指定幅になるように左側に文字を補います。', '"7".rjust(3, "0")', '=> "007"']
]);

group('列挙・範囲', 'repl', [
  ['Enumerable#inject(initial) { |sum, n| ... }', '初期値から順に集計します。', '(1..5).inject(0) { |sum, n| sum + n }', '=> 15'],
  ['Enumerable#find { |item| ... }', '条件に合う最初の要素を返します。', '(1..6).find { |n| n > 3 }', '=> 4'],
  ['Enumerable#reject { |item| ... }', '条件に合う要素を除きます。', '(1..5).reject { |n| n.even? }', '=> [1, 3, 5]'],
  ['Enumerable#all? { |item| ... }', '全要素が条件を満たすかを調べます。', '[2, 4].all? { |n| n.even? }', '=> true'],
  ['Enumerable#any? { |item| ... }', '条件に合う要素が一つでもあるかを調べます。', '[1, 3].any? { |n| n.even? }', '=> false'],
  ['Enumerable#none? { |item| ... }', '条件を満たす要素がないかを調べます。', '[1, 2].none? { |n| n < 0 }', '=> true'],
  ['Enumerable#count { |item| ... }', '条件を満たす個数を数えます。', '(1..6).count { |n| n.odd? }', '=> 3'],
  ['Enumerable#min', '最小値を返します。', '[7, 3, 5].min', '=> 3'],
  ['Enumerable#max', '最大値を返します。', '[7, 3, 5].max', '=> 7'],
  ['Enumerable#sort_by { |item| ... }', 'ブロックの値を基準に並べ替えます。', '["bbb", "a", "cc"].sort_by { |s| s.size }', '=> ["a", "cc", "bbb"]'],
  ['Enumerable#group_by { |item| ... }', 'ブロックの値ごとにグループ分けします。', '(1..5).group_by { |n| n.odd? }[true]', '=> [1, 3, 5]'],
  ['Enumerable#partition { |item| ... }', '条件を満たす配列と残りの配列に分けます。', '(1..4).partition { |n| n.even? }', '=> [[2, 4], [1, 3]]'],
  ['Enumerable#each_with_index', '要素と 0 始まりの添字を順に渡します。', '[:x, :y].each_with_index { |v, i| puts "#{i} #{v}" }; nil', '0 x\n1 y\n=> nil'],
  ['Enumerable#each_slice(n)', '先頭から n 件ずつ処理します。', '(1..5).each_slice(2).to_a', '=> [[1, 2], [3, 4], [5]]'],
  ['Enumerable#take(n)', '先頭の n 件を返します。', '(1..6).take(3)', '=> [1, 2, 3]'],
  ['Enumerable#drop(n)', '先頭の n 件を除いた残りを返します。', '(1..5).drop(2)', '=> [3, 4, 5]'],
  ['Enumerable#lazy', '必要な分だけ評価する列挙を作ります。', '(1..100).lazy.map { |i| i * 2 }.take(3).force', '=> [2, 4, 6]'],
  ['Enumerable#chain(other)', '複数の列挙を順番につなぎます。', '[1, 2].chain([3]).to_a', '=> [1, 2, 3]'],
  ['Enumerator#next', '列挙から次の値を取り出します。', '[7, 8].each.next', '=> 7'],
  ['Range#to_a', '範囲を配列に展開します。', '(1...4).to_a', '=> [1, 2, 3]'],
  ['Range#begin', '範囲の開始値を返します。', '(3..7).begin', '=> 3'],
  ['Range#end', '終端を除く範囲でも終端値を返します。', '(3...7).end', '=> 7'],
  ['Range#exclude_end?', '終端を除く範囲かを調べます。', '(3...7).exclude_end?', '=> true'],
  ['Range#include?(value)', '値が範囲に含まれるかを調べます。', '(1...5).include?(5)', '=> false'],
  ['Enumerable#minmax', '最小値と最大値を配列で返します。', '[3, 1, 4].minmax', '=> [1, 4]'],
  ['Enumerable#flat_map { |item| ... }', '変換結果を一段だけ平らにします。', '[1, 2].flat_map { |n| [n, -n] }', '=> [1, -1, 2, -2]']
]);

group('数値・数学', 'repl', [
  ['Integer#times { |i| ... }', '0 から指定回数だけ繰り返します。', '3.times { |i| puts i }', '0\n1\n2\n=> 3'],
  ['Integer#upto(limit)', '1 ずつ増やし、終端を含めて列挙します。', '2.upto(5).to_a', '=> [2, 3, 4, 5]'],
  ['Integer#downto(limit)', '1 ずつ減らし、終端を含めて列挙します。', '3.downto(1).to_a', '=> [3, 2, 1]'],
  ['Integer#even?', '偶数なら true です。', '4.even?', '=> true'],
  ['Integer#odd?', '奇数なら true です。', '5.odd?', '=> true'],
  ['Integer#to_s(base = 10)', '基数を指定して文字列にします。', '255.to_s(16)', '=> "ff"'],
  ['Integer#chr', '文字コードを文字列に変換します。', '65.chr', '=> "A"'],
  ['Integer#divmod(divisor)', '商と余りを配列で返します。', '17.divmod(5)', '=> [3, 2]'],
  ['Integer#gcd(other)', '最大公約数を求めます。', '18.gcd(12)', '=> 6'],
  ['Integer#lcm(other)', '最小公倍数を求めます。', '6.lcm(8)', '=> 24'],
  ['Numeric#abs', '絶対値を返します。', '(-8).abs', '=> 8'],
  ['Numeric#zero?', '値が 0 かを調べます。', '0.zero?', '=> true'],
  ['Comparable#between?(min, max)', '両端を含む範囲内かを調べます。', '5.between?(1, 5)', '=> true'],
  ['Comparable#clamp(min, max)', '上下限を超えた値を境界値に収めます。', '12.clamp(0, 10)', '=> 10'],
  ['Float#round', '最も近い整数へ丸めます。', '3.6.round', '=> 4'],
  ['Float#floor', 'その値以下の最大の整数を返します。', '(-1.2).floor', '=> -2'],
  ['Float#ceil', 'その値以上の最小の整数を返します。', '1.2.ceil', '=> 2'],
  ['Float#to_i', '小数部を切り捨てて整数にします。', '(-1.9).to_i', '=> -1'],
  ['Math.sqrt(x)', '平方根を浮動小数点数で返します。', 'Math.sqrt(81)', '=> 9.0'],
  ['Math.sin(radians)', 'ラジアンで指定した角度の正弦を返します。', 'Math.sin(0)', '=> 0.0'],
  ['Math.cos(radians)', 'ラジアンで指定した角度の余弦を返します。', 'Math.cos(0)', '=> 1.0'],
  ['Math.atan2(y, x)', '座標からラジアン単位の角度を求めます。', 'Math.atan2(0, 1)', '=> 0.0'],
  ['Math.hypot(x, y)', '直角三角形の斜辺の長さを返します。', 'Math.hypot(3, 4)', '=> 5.0'],
  ['Math.log(x)', '自然対数を返します。', 'Math.log(1)', '=> 0.0'],
  ['Math.exp(x)', '自然対数の底の x 乗を返します。', 'Math.exp(0)', '=> 1.0'],
  ['Math::PI', '円周率の定数です。', '(Math::PI * 100).round', '=> 314']
]);

group('オブジェクト・制御', 'repl', [
  ['Object#class', 'オブジェクトのクラスを返します。', '[1].class', '=> Array'],
  ['Object#is_a?(klass)', '指定したクラスまたはその子孫のインスタンスかを調べます。', '1.is_a?(Numeric)', '=> true'],
  ['Object#nil?', 'nil のときだけ true です。', 'false.nil?', '=> false'],
  ['Object#respond_to?(name)', 'メソッドを呼べるかを調べます。', '"abc".respond_to?(:upcase)', '=> true'],
  ['Object#equal?(other)', '同一のオブジェクトかを調べます。', '[1].equal?([1])', '=> false'],
  ['Object#dup', '浅いコピーを作ります。', '[1].dup.push(2)', '=> [1, 2]'],
  ['Object#freeze', 'オブジェクトを変更できない状態にします。', '[1].freeze.frozen?', '=> true'],
  ['Object#inspect', '確認用の文字列表現を返します。', '[1, nil].inspect', '=> "[1, nil]"'],
  ['Object#frozen?', '変更できない状態かを判定します。', '[].frozen?', '=> false'],
  ['Class#new(*args)', 'インスタンスを作り initialize に引数を渡します。', 'Array.new(2, 0)', '=> [0, 0]'],
  ['Module#attr_accessor(*names)', '読み書き用のメソッドを定義します。', 'Class.new { attr_accessor :x }.new.respond_to?(:x)', '=> true'],
  ['Proc#call(*args)', 'ブロックを引数付きで呼び出します。', 'proc { |x| x * 2 }.call(4)', '=> 8'],
  ['Proc#arity', '受け取る引数の個数を調べます。', '->(x, y) { x + y }.arity', '=> 2'],
  ['Fiber#resume', '協調的に処理を再開します。', 'Fiber.new { 6 * 7 }.resume', '=> 42'],
  ['Fiber.yield(value)', '呼び出し側に値を返して中断します。', 'Fiber.new { Fiber.yield 1; 2 }.resume', '=> 1'],
  ['Fiber#alive?', '再開可能な状態かを調べます。', 'Fiber.new { 1 }.alive?', '=> true'],
  ['Kernel#catch(tag)', '対応する throw の値を受け取ります。', 'catch(:stop) { throw :stop, 9 }', '=> 9'],
  ['Kernel#raise(message)', '例外を発生させます。例では rescue で処理します。', 'begin; raise "失敗"; rescue RuntimeError; :caught; end', '=> :caught'],
  ['Module#name', 'モジュール名を取得する。', 'Enumerable.name', '=> "Enumerable"'],
  ['Module#const_defined?(name)', '指定した定数が定義されているか確認する。', 'Math.const_defined?(:PI)', '=> true'],
  ['Module#const_get(name)', '名前を指定して定数の値を取り出す。', 'Math.const_get(:PI).round(2)', '=> 3.14'],
  ['Module#method_defined?(name)', 'インスタンスメソッドが定義済みか調べる。', 'Array.method_defined?(:push)', '=> true'],
  ['Module#include?(mod)', 'モジュールを取り込んでいるか確認する。', 'Array.include?(Enumerable)', '=> true'],
  ['Class#superclass', '直接の親クラスを取得する。', 'Integer.superclass', '=> Numeric'],
  ['Proc#lambda?', 'ラムダとして作られたか調べる。', 'proc { 1 }.lambda?', '=> false'],
  ['Proc#curry', '引数を分けて渡せるようにする。', '->(x,y) { x+y }.curry.call(2).call(3)', '=> 5'],
  ['Proc#[](value)', '角括弧を使って処理を呼び出す。', 'proc { |n| n*2 }[3]', '=> 6'],
  ['Exception#message', '例外の説明を取得する。', 'ArgumentError.new("invalid").message', '=> "invalid"']
]);

group('入出力・環境', 'repl', [
  ['Kernel#puts(*values)', '値を改行付きで出力します。', 'puts "こんにちは"', 'こんにちは\n=> nil'],
  ['Kernel#print(*values)', '末尾に改行を追加せずに出力します。', 'print "a", "b"', 'ab=> nil'],
  ['Kernel#p(*values)', 'inspect による表現を出力します。', 'p [1, nil, :ok]', '[1, nil, :ok]\n=> [1, nil, :ok]'],
  ['Kernel#gets', '標準入力の次の行を返します。REPL では入力がなく nil です。', 'gets', '=> nil'],
  ['Kernel#warn(*values)', '標準エラーにメッセージを書き込みます。', 'warn "注意"', '注意\n=> nil'],
  ['Kernel#sprintf(format, *args)', '書式を指定して文字列を作ります。', 'sprintf("%04d", 7)', '=> "0007"'],
  ['Kernel#rand(limit)', '正の整数を指定すると 0 以上、上限未満の整数を返します。', '(0...10).include?(rand(10))', '=> true'],
  ['MRUBY_VERSION', '実行中の mruby のバージョンです。', 'MRUBY_VERSION', '=> "4.1.0"'],
  ['RUBY_ENGINE', '処理系の名前を返します。', 'RUBY_ENGINE', '=> "mruby"'],
  ['RUBY_VERSION', '処理系が対象とする Ruby の言語バージョンです。', 'RUBY_VERSION', '=> "4.1"']
]);

group('時刻・拡張ライブラリ', 'repl', [
  ['Time.now', '現在時刻を取得します。', 'Time.now.is_a?(Time)', '=> true'],
  ['Time.at(seconds)', 'UNIX 時刻の秒数から時刻を作ります。', 'Time.at(60).to_i', '=> 60'],
  ['Time.utc(year, month, day)', '世界協定時で時刻を作ります。', 'Time.utc(2024, 2, 29).day', '=> 29'],
  ['Time#to_i', 'UNIX 時刻の秒数を整数で返します。', 'Time.utc(1970, 1, 1).to_i', '=> 0'],
  ['Time#year', '西暦年を整数で返します。', 'Time.utc(2024, 1, 1).year', '=> 2024'],
  ['Time#wday', '日曜を 0 とした曜日番号を返します。', 'Time.utc(1970, 1, 1).wday', '=> 4'],
  ['Set.new(values)', '重複しない値の集合を作ります。', 'Set.new([1, 1, 2]).size', '=> 2'],
  ['Set#add(value)', '要素を追加します。既存の要素は重複しません。', 'Set.new([1]).add(2).include?(2)', '=> true'],
  ['Set#include?(value)', '集合に要素があるかを調べます。', 'Set.new([1]).include?(2)', '=> false'],
  ['Struct.new(*names)', '名前付きのメンバーを持つクラスを作ります。', 'Struct.new(:x, :y).new(3, 4).y', '=> 4'],
  ['Data.define(*names)', '値をまとめて扱うデータクラスを定義します。', 'Data.define(:x, :y).new(3, 4).x', '=> 3'],
  ['Kernel#Rational(n, d)', '分子と分母から有理数を作ります。', 'Rational(1, 3) * 3 == 1', '=> true'],
  ['Kernel#Complex(real, imag)', '実部と虚部から複素数を作ります。', 'Complex(3, 4).abs', '=> 5.0'],
  ['Array#pack(format)', '指定した形式で要素をバイナリ文字列に変換します。', '[65, 66].pack("C*")', '=> "AB"'],
  ['String#unpack(format)', 'バイナリ文字列を数値などの配列に変換します。', '"AB".unpack("C*")', '=> [65, 66]']
]);

group('配列', 'repl', [
  ['Array#count(value)', '指定した値と等しい要素を数えます。', '[1, 2, 1].count(1)', '=> 2'],
  ['Array#dig(index, ...)', '添字やキーで入れ子の配列とハッシュをたどります。', '[{ a: 3 }].dig(0, :a)', '=> 3'],
  ['Array#fetch(index, default)', '範囲外の添字なら既定値を返します。', '[1].fetch(4, 0)', '=> 0'],
  ['Array#fill(value, start, count)', '開始位置から指定個数を書き換えます。', '[1, 2, 3].fill(0, 1, 2)', '=> [1, 0, 0]'],
  ['Array#insert(index, value)', '指定位置に挿入し、後続の要素をずらします。', '[1, 3].insert(1, 2)', '=> [1, 2, 3]'],
  ['Array#rotate(count = 1)', '先頭を指定個数だけ末尾に回します。', '[1, 2, 3].rotate(2)', '=> [3, 1, 2]'],
  ['Array#combination(n)', '重複なしの組み合わせを列挙します。', '[1, 2, 3].combination(2).to_a', '=> [[1, 2], [1, 3], [2, 3]]'],
  ['Array#permutation(n)', '順番を区別して並べ方を列挙します。', '[1, 2].permutation(2).to_a', '=> [[1, 2], [2, 1]]'],
  ['Array#product(other)', '二つの配列の直積を返します。', '[1, 2].product([:x])', '=> [[1, :x], [2, :x]]'],
  ['Array#intersection(other)', '両方に含まれる値を重複なしで返します。', '[1, 2, 2].intersection([2, 3])', '=> [2]'],
  ['Array#difference(other)', '指定した配列に含まれる値を除きます。', '[1, 2, 3].difference([2])', '=> [1, 3]'],
  ['Array#assoc(key)', '先頭の値がキーと一致する最初の部分配列を返します。', '[[:a, 1], [:b, 2]].assoc(:b)', '=> [:b, 2]'],
  ['Array#bsearch { ... }', '整列済み配列で条件を満たす最初の値を二分探索します。', '[2, 4, 6].bsearch { |x| x >= 3 }', '=> 4'],
  ['Array#each_index', '添字を順に列挙します。', '[:a, :b].each_index.to_a', '=> [0, 1]'],
  ['Array#map! { ... }', '各要素を変換して元の配列を更新します。', '[1, 2].map! { |x| x + 1 }', '=> [2, 3]'],
  ['Array#clear', '元の配列を空にして返します。', '[1, 2].clear', '=> []'],
  ['Array.try_convert(value)', '配列または to_ary による変換結果を返し、変換できなければ nil です。', 'Array.try_convert(42)', '=> nil'],
  ['Array#&(other)', '共通する値を重複なしで返す。', '[1,2,2] & [2,3]', '=> [2]'],
  ['Array#*(count)', '配列を指定回数繰り返す。', '[1,2] * 2', '=> [1, 2, 1, 2]'],
  ['Array#+(other)', '二つの配列を連結して新しい配列を返す。', '[1,2] + [3]', '=> [1, 2, 3]'],
  ['Array#-(other)', '右辺に含まれる値をすべて除く。', '[1,2,1,3] - [1]', '=> [2, 3]'],
  ['Array#<=>(other)', '先頭から順に比較して大小を判定する。', '[1,3] <=> [1,2]', '=> 1'],
  ['Array#==(other)', '順序も含めて要素が等しいか調べる。', '[1,2] == [2,1]', '=> false'],
  ['Array#append(value)', '末尾に要素を追加する。', '[1].append(2)', '=> [1, 2]'],
  ['Array#bsearch_index { ... }', '整列済み配列で条件を初めて満たす添字を二分探索する。', '[1,3,5,7].bsearch_index { |n| n >= 4 }', '=> 2'],
  ['Array#compact!', '自身から nil を取り除き、変化がなければ nil を返す。', '[1,nil,2].compact!', '=> [1, 2]'],
  ['Array#delete_if { ... }', '条件を満たす要素を自身から削除する。', '[1,2,3].delete_if { |n| n.odd? }', '=> [2]'],
  ['Array#eql?(other)', '要素の型の違いも考慮して比較する。', '[1].eql?([1.0])', '=> false'],
  ['Array#fetch_values(*indexes)', '複数の位置から値を指定順に取り出す。', '[4,5,6].fetch_values(2,0)', '=> [6, 4]'],
  ['Array#filter! { ... }', '条件に合う要素だけを自身に残す。', '[1,2,3].filter! { |n| n > 1 }', '=> [2, 3]'],
  ['Array#find { ... }', '条件を満たす最初の値を取得する。', '[3,4,6].find { |n| n.even? }', '=> 4'],
  ['Array#flatten!(depth)', '指定した深さまで自身の入れ子を展開する。', '[1,[2,[3]]].flatten!(1)', '=> [1, 2, [3]]'],
  ['Array#intersect?(other)', '共通要素があるか調べる。', '[1,2].intersect?([2,3])', '=> true'],
  ['Array#keep_if { ... }', 'ブロックが真になる値だけを自身に残す。', '[2,3,4].keep_if { |n| n.even? }', '=> [2, 4]'],
  ['Array#max', '最大値を取得する。', '[3,7,1].max', '=> 7'],
  ['Array#member?(value)', '指定した値を含むか調べる。', '[:red,:blue].member?(:blue)', '=> true'],
  ['Array#min', '最小値を取得する。', '[3,7,1].min', '=> 1'],
  ['Array#minmax', '最小値と最大値を同時に取得する。', '[3,7,1].minmax', '=> [1, 7]'],
  ['Array#prepend(value)', '先頭に要素を追加する。', '[2,3].prepend(1)', '=> [1, 2, 3]'],
  ['Array#rassoc(value)', '第2要素が一致する最初の組を返す。', '[[:a,1],[:b,2]].rassoc(2)', '=> [:b, 2]'],
  ['Array#reject! { ... }', '条件に合う要素を削除し、変化がなければ nil を返す。', '[2,4].reject! { |n| n.odd? }', '=> nil'],
  ['Array#repeated_combination(n)', '重複を許して順序を区別せずに選ぶ。', '[1,2].repeated_combination(2).to_a', '=> [[1, 1], [1, 2], [2, 2]]'],
  ['Array#repeated_permutation(n)', '重複を許して順序を区別して選ぶ。', '[1,2].repeated_permutation(2).to_a', '=> [[1, 1], [1, 2], [2, 1], [2, 2]]'],
  ['Array#replace(other)', '配列の中身を別の配列の要素で置き換える。', '[1].replace([2,3])', '=> [2, 3]'],
  ['Array#reverse!', '自身の並びを逆順にする。', '[1,2,3].reverse!', '=> [3, 2, 1]'],
  ['Array#reverse_each', '末尾から先頭へ列挙する。', '[1,2,3].reverse_each.to_a', '=> [3, 2, 1]'],
  ['Array#rfind { ... }', '末尾側から条件を満たす値を探す。', '[1,2,3].rfind { |n| n.odd? }', '=> 3'],
  ['Array#rindex(value)', '最後に現れる添字を取得する。', '[1,2,1].rindex(1)', '=> 2'],
  ['Array#rotate!(count = 1)', '指定個数だけ自身の要素を循環移動する。', '[1,2,3].rotate!(-1)', '=> [3, 1, 2]'],
  ['Array#sample(count)', '重複して選ばずに指定個数を抽出する。', '[1,2,3].sample(2).size', '=> 2'],
  ['Array#select! { ... }', '条件に合う値だけ残し、変更がなければ nil を返す。', '[1,2].select! { |n| n > 0 }', '=> nil'],
  ['Array#slice!(start, length)', '指定範囲を取り除いて取り出した要素を返す。', '[3,4,5].slice!(1,2)', '=> [4, 5]'],
  ['Array#sort!', '自身を昇順に整列する。', '[3,1,2].sort!', '=> [1, 2, 3]'],
  ['Array#sort_by { ... }', 'ブロックの結果を基準に並べる。', '["abc","a","ab"].sort_by { |s| s.size }', '=> ["a", "ab", "abc"]'],
  ['Array#sort_by! { ... }', 'ブロックで指定した基準で自身を並べ替える。', '[1,3,2].sort_by! { |n| -n }', '=> [3, 2, 1]'],
  ['Array#to_h', 'キーと値の組をハッシュに変換する。', '[[:a,1],[:b,2]].to_h', '=> {a: 1, b: 2}'],
  ['Array#union(other)', '重複を除いて二つの配列をまとめる。', '[1,2].union([2,3])', '=> [1, 2, 3]'],
  ['Array#uniq!', '自身の重複を取り除く。', '[1,2,1].uniq!', '=> [1, 2]'],
  ['Array#values_at(*indexes)', '指定した位置の値を集め、範囲外は nil にする。', '[1,2].values_at(1,5)', '=> [2, nil]']
]);

group('ハッシュ', 'repl', [
  ['Hash#slice(*keys)', '指定したキーだけを持つ新しいハッシュを返します。', '{ a: 1, b: 2 }.slice(:a).keys', '=> [:a]'],
  ['Hash#except(*keys)', '指定したキーを除いたハッシュを作ります。', '{ a: 1, b: 2 }.except(:a).keys', '=> [:b]'],
  ['Hash#compact', '値が nil の組を除きます。', '{ a: nil, b: false }.compact.keys', '=> [:b]'],
  ['Hash#fetch_values(*keys)', '指定したキー順に値を取得し、未登録キーで例外を発生させます。', '{ a: 1, b: 2 }.fetch_values(:b, :a)', '=> [2, 1]'],
  ['Hash#value?(value)', '値が存在するかを調べます。', '{ a: 3 }.value?(3)', '=> true'],
  ['Hash#key(value)', '一致する値を持つ最初のキーを返します。', '{ x: 4 }.key(4)', '=> :x'],
  ['Hash#default', '未登録のキーに対する既定値を返します。', 'Hash.new(9).default', '=> 9'],
  ['Hash#transform_keys { ... }', 'キーを変換したハッシュを返します。', '{ a: 3 }.transform_keys { |k| k.to_s }.keys', '=> ["a"]'],
  ['Hash#transform_values { ... }', '値を変換したハッシュを返します。', '{ x: 4 }.transform_values { |v| v * 2 }[:x]', '=> 8'],
  ['Hash#compare_by_identity', '同じ内容でも別のオブジェクトなら別のキーとして扱います。', '{}.compare_by_identity.compare_by_identity?', '=> true'],
  ['Hash.try_convert(value)', 'ハッシュに変換できなければ nil を返します。', 'Hash.try_convert(3)', '=> nil'],
  ['Hash#<(other)', 'すべての組が相手に含まれ、相手より小さいか調べる。', '{a: 1} < {a: 1,b: 2}', '=> true'],
  ['Hash#<=(other)', 'すべての組が相手に含まれるか調べる。', '{a: 1} <= {a: 1}', '=> true'],
  ['Hash#==(other)', '挿入順に関係なくキーと値が等しいか調べる。', '{a: 1,b: 2} == {b: 2,a: 1}', '=> true'],
  ['Hash#>(other)', '相手の全組を含み、相手より大きいか調べる。', '{a: 1,b: 2} > {b: 2}', '=> true'],
  ['Hash#>=(other)', '相手の組をすべて含むか調べる。', '{a: 1} >= {a: 1}', '=> true'],
  ['Hash#assoc(key)', 'キーに対応する組を配列で返す。', '{a: 1}.assoc(:a)', '=> [:a, 1]'],
  ['Hash#clear', '自身からすべての組を削除する。', '{a: 1}.clear', '=> {}'],
  ['Hash#compact!', '値が nil の組を自身から削除する。', '{a: nil,b: false}.compact!', '=> {b: false}'],
  ['Hash#compare_by_identity?', 'キーの同一性で比較する設定を調べる。', '{}.compare_by_identity.compare_by_identity?', '=> true'],
  ['Hash#default_proc', '未登録キーの値を計算するブロックを取得する。', 'Hash.new { |h,k| k * 2 }.default_proc.call({},3)', '=> 6'],
  ['Hash#delete_if { ... }', '条件に合う組を自身から削除する。', '{a: 1,b: 2}.delete_if { |k,v| v < 2 }', '=> {b: 2}'],
  ['Hash#each_key', 'キーを順番に列挙する。', '{a: 1,b: 2}.each_key.to_a', '=> [:a, :b]'],
  ['Hash#each_pair', 'キーと値の組を列挙する。', '{a: 1}.each_pair.to_a', '=> [[:a, 1]]'],
  ['Hash#each_value', '値だけを列挙する。', '{a: 1,b: 2}.each_value.to_a', '=> [1, 2]'],
  ['Hash#filter { ... }', '条件に合う組から新しいハッシュを作る。', '{a: 1,b: 2}.filter { |k,v| v.even? }', '=> {b: 2}'],
  ['Hash#flatten', 'キーと値を交互に並べた配列を作る。', '{a: 1,b: 2}.flatten', '=> [:a, 1, :b, 2]'],
  ['Hash#has_key?(key)', '値が nil でもキーが存在するか確認する。', '{a: nil}.has_key?(:a)', '=> true'],
  ['Hash#has_value?(value)', '指定した値に一致する組があるか確認する。', '{a: 5}.has_value?(5)', '=> true'],
  ['Hash#include?(key)', 'キーの有無を判定する。', '{x: 2}.include?(:x)', '=> true'],
  ['Hash#keep_if { ... }', '条件に合う組を自身に残す。', '{a: 1,b: 2}.keep_if { |k,v| k == :a }', '=> {a: 1}'],
  ['Hash#length', '組の数を数える。', '{a: 1,b: 2}.length', '=> 2'],
  ['Hash#merge!(other)', '相手の組を自身に上書きする。', '{a: 1}.merge!(a: 2)', '=> {a: 2}'],
  ['Hash#rassoc(value)', '値に対応する最初の組を返す。', '{x: 2}.rassoc(2)', '=> [:x, 2]'],
  ['Hash#reject { ... }', '条件に合わない組から新しいハッシュを作る。', '{a: 1,b: 2}.reject { |k,v| v.odd? }', '=> {b: 2}'],
  ['Hash#reject! { ... }', '一致する組を自身から削除し、変化がなければ nil を返す。', '{a: 1}.reject! { |k,v| v > 1 }', '=> nil'],
  ['Hash#replace(other)', '自身の内容をまとめて置き換える。', '{a: 1}.replace({b: 2})', '=> {b: 2}'],
  ['Hash#select { ... }', 'ブロックが真になる組を抽出する。', '{a: 1,b: 2}.select { |k,v| v > 1 }', '=> {b: 2}'],
  ['Hash#select! { ... }', '条件に合う組だけを自身に残す。', '{a: 1,b: 2}.select! { |k,v| v < 2 }', '=> {a: 1}'],
  ['Hash#shift', '先頭の組を取り除いて返す。', '{a: 1,b: 2}.shift', '=> [:a, 1]'],
  ['Hash#slice!(*keys)', '指定キーを残し、取り除いた組を返す。', '{a: 1,b: 2}.slice!(:a)', '=> {b: 2}'],
  ['Hash#store(key, value)', '指定キーに値を保存する。', '{}.store(:x,4)', '=> 4'],
  ['Hash#to_proc', 'キーから値を引く処理を Proc にする。', '{a: 1}.to_proc.call(:a)', '=> 1'],
  ['Hash#transform_keys! { ... }', '自身のキーを変換する。', '{a: 1}.transform_keys! { |k| k.to_s }', '=> {"a" => 1}'],
  ['Hash#transform_values! { ... }', '自身の値を変換する。', '{x: 3}.transform_values! { |v| v * 2 }', '=> {x: 6}'],
  ['Hash#update(other)', '相手のキーと値で自身を更新する。', '{x: 1}.update({y: 2})', '=> {x: 1, y: 2}']
]);

group('文字列・シンボル', 'repl', [
  ['String#byteslice(start, length)', 'バイト位置とバイト数で切り出します。文字の境界に注意してください。', '"東京".byteslice(0, 3)', '=> "東"'],
  ['String#getbyte(index)', '指定位置の 1 バイトを整数で返します。', '"ABC".getbyte(1)', '=> 66'],
  ['String#codepoints', '文字のコードポイントを配列で返します。', '"Aあ".codepoints', '=> [65, 12354]'],
  ['String#ascii_only?', 'すべての文字が ASCII の範囲かを調べます。', '"あ".ascii_only?', '=> false'],
  ['String#delete_prefix(prefix)', '一致する接頭辞を一度だけ除きます。', '"lib/main.rb".delete_prefix("lib/")', '=> "main.rb"'],
  ['String#delete_suffix(suffix)', '一致する接尾辞を一度だけ除きます。', '"main.rb".delete_suffix(".rb")', '=> "main"'],
  ['String#center(width, pad)', '左右に文字を補い中央に寄せます。', '"abc".center(7, "-")', '=> "--abc--"'],
  ['String#partition(separator)', '最初の区切りの前、区切り自身、後を返します。', '"x=42".partition("=")', '=> ["x", "=", "42"]'],
  ['String#lines', '行末の改行を残して行に分けます。', '"a\\nb".lines', '=> ["a\\n", "b"]'],
  ['String#hex', '16 進数の表記を整数に変換します。', '"2a".hex', '=> 42'],
  ['String#count(chars)', '指定した文字集合に含まれる文字を数えます。', '"banana".count("an")', '=> 5'],
  ['String#delete(chars)', '指定した文字集合に含まれる文字を取り除きます。', '"a-b-c".delete("-")', '=> "abc"'],
  ['String#squeeze', '連続した同一文字を一つにします。', '"aaabbc".squeeze', '=> "abc"'],
  ['String#tr(from, to)', '対応する文字を一文字ずつ置き換えます。', '"abc".tr("a-c", "A-C")', '=> "ABC"'],
  ['String#casecmp?(other)', '大文字と小文字を区別せず比較します。', '"Ruby".casecmp?("ruby")', '=> true'],
  ['String#succ', '文字列の次の値を返します。', '"a9".succ', '=> "b0"'],
  ['Symbol#start_with?(prefix)', 'シンボルの名前が指定した文字列で始まるかを調べます。', ':move_left.start_with?("move")', '=> true'],
  ['Symbol#end_with?(suffix)', 'シンボルの名前の末尾を判定します。', ':move_left.end_with?("left")', '=> true'],
  ['Symbol#slice(start, length)', '名前の一部を文字列として切り出します。', ':hello.slice(1, 3)', '=> "ell"'],
  ['String#%(value)', '書式に従って値を文字列に埋め込む。', '"%03d" % 7', '=> "007"'],
  ['String#*(count)', '文字列を繰り返す。', '"ab" * 3', '=> "ababab"'],
  ['String#+(other)', '二つの文字列をつなげる。', '"ab" + "cd"', '=> "abcd"'],
  ['String#<<(other)', '末尾に文字列を追記する。', '"ab" << "c"', '=> "abc"'],
  ['String#<=>(other)', '辞書順で比較する。', '"a" <=> "b"', '=> -1'],
  ['String#==(other)', '文字列の内容が等しいか調べる。', '"abc" == "ABC"', '=> false'],
  ['String#=~(regexp)', '正規表現に一致した先頭位置を返す。', '"abc" =~ /b/', '=> 1'],
  ['String#byteindex(part)', '指定文字列が現れるバイト位置を返す。', '"あb".byteindex("b")', '=> 3'],
  ['String#byterindex(part)', '末尾から検索してバイト位置を返す。', '"ababa".byterindex("ba")', '=> 3'],
  ['String#capitalize!', '先頭を大文字にして残りを小文字に書き換える。', '"rUBY".capitalize!', '=> "Ruby"'],
  ['String#casecmp(other)', '英字の大文字と小文字を区別せずに比較する。', '"Ruby".casecmp("RUBY")', '=> 0'],
  ['String#chomp!', '自身の末尾の改行を取り除く。', '"abc\\n".chomp!', '=> "abc"'],
  ['String#chop', '末尾の文字を取り除いた文字列を返す。', '"ruby".chop', '=> "rub"'],
  ['String#chop!', '自身の末尾を切り落とす。', '"abc".chop!', '=> "ab"'],
  ['String#chr', '先頭の1文字を返す。', '"日本語".chr', '=> "日"'],
  ['String#clear', '自身を空の文字列にする。', '"abc".clear', '=> ""'],
  ['String#concat(other)', '末尾に別の文字列を連結する。', '"a".concat("bc")', '=> "abc"'],
  ['String#delete!(pattern)', '指定した文字を自身から取り除く。', '"abc123".delete!("0-9")', '=> "abc"'],
  ['String#delete_prefix!(prefix)', '先頭が一致したときだけ接頭辞を取り除く。', '"pre_test".delete_prefix!("pre_")', '=> "test"'],
  ['String#delete_suffix!(suffix)', '末尾が一致したときだけ接尾辞を取り除く。', '"main.rb".delete_suffix!(".rb")', '=> "main"'],
  ['String#downcase!', '自身の英字を小文字に変換する。', '"Ruby".downcase!', '=> "ruby"'],
  ['String#dump', '制御文字をエスケープした表現を返す。', '"a\\nb".dump', '=> "\\"a\\\\nb\\""'],
  ['String#each_byte', '文字列のバイトを順に列挙する。', '"AB".each_byte.to_a', '=> [65, 66]'],
  ['String#each_codepoint', '文字のコードポイントを列挙する。', '"Aあ".each_codepoint.to_a', '=> [65, 12354]'],
  ['String#each_line', '改行で区切って行を列挙する。', '"x\\ny".each_line.to_a', '=> ["x\\n", "y"]'],
  ['String#gsub!(pattern, replacement)', '一致した部分をすべて自身の中で置き換える。', '"ababa".gsub!("a","x")', '=> "xbxbx"'],
  ['String#insert(index, text)', '指定位置に文字列を挿入する。', '"ac".insert(1,"b")', '=> "abc"'],
  ['String#intern', '同じ名前のシンボルに変換する。', '"hello".intern', '=> :hello'],
  ['String#lstrip', '左側の空白を取り除いた文字列を返す。', '"  x  ".lstrip', '=> "x  "'],
  ['String#lstrip!', '自身の先頭から空白を取り除く。', '"  x".lstrip!', '=> "x"'],
  ['String#next', '次の文字列を返す。', '"a9".next', '=> "b0"'],
  ['String#oct', '8進数として整数に変換する。', '"17".oct', '=> 15'],
  ['String#prepend(text)', '先頭に文字列を追加する。', '"bc".prepend("a")', '=> "abc"'],
  ['String#replace(text)', '自身の内容を別の文字列に置き換える。', '"abc".replace("xyz")', '=> "xyz"'],
  ['String#reverse!', '自身の文字の順序を反転する。', '"abc".reverse!', '=> "cba"'],
  ['String#rindex(part)', '部分文字列の最後の出現位置を返す。', '"abca".rindex("a")', '=> 3'],
  ['String#rpartition(separator)', '最後の区切り位置で3分割する。', '"a/b/c".rpartition("/")', '=> ["a/b", "/", "c"]'],
  ['String#rstrip', '右側の空白を取り除いた文字列を返す。', '"  x  ".rstrip', '=> "  x"'],
  ['String#rstrip!', '自身の末尾から空白を取り除く。', '"x  ".rstrip!', '=> "x"'],
  ['String#setbyte(index, value)', '指定位置のバイトを書き換える。', 's = "abc"; s.setbyte(0,65); s', '=> "Abc"'],
  ['String#slice!(start, length)', '取り除いた部分文字列を返す。', '"abcd".slice!(1,2)', '=> "bc"'],
  ['String#squeeze!', '連続する同じ文字を自身の中で1文字にまとめる。', '"book".squeeze!', '=> "bok"'],
  ['String#strip!', '自身の両端から空白を取り除く。', '"  x  ".strip!', '=> "x"'],
  ['String#sub!(pattern, replacement)', '最初に一致した部分だけ自身の中で置き換える。', '"aba".sub!("a","x")', '=> "xba"'],
  ['String#succ!', '自身を次の文字列に更新する。', '"a8".succ!', '=> "a9"'],
  ['String#swapcase', '英字の大文字と小文字を入れ替える。', '"Ruby".swapcase', '=> "rUBY"'],
  ['String#swapcase!', '自身の英字の大小を反転する。', '"Hello".swapcase!', '=> "hELLO"'],
  ['String#tr!(from, to)', '指定した文字を自身の中で変換する。', '"abca".tr!("a-c","A-C")', '=> "ABCA"'],
  ['String#tr_s(from, to)', '変換した文字の連続を1文字にまとめる。', '"aaab".tr_s("a","x")', '=> "xb"'],
  ['String#unpack1(format)', 'バイナリから最初の値だけを復元する。', '"AB".unpack1("C")', '=> 65'],
  ['String#upcase!', '自身の英字を大文字に変換する。', '"abc".upcase!', '=> "ABC"'],
  ['String#upto(last)', '終了文字列まで順に列挙する。', '"a".upto("c").to_a', '=> ["a", "b", "c"]'],
  ['String.try_convert(value)', '文字列に暗黙変換できなければ nil を返す。', 'String.try_convert(42)', '=> nil'],
  ['Symbol#capitalize', '先頭だけ大文字にしたシンボルを返す。', ':hello.capitalize', '=> :Hello'],
  ['Symbol#casecmp(other)', '英字の大小を無視して名前を比較する。', ':ruby.casecmp(:RUBY)', '=> 0'],
  ['Symbol#casecmp?(other)', '英字の大小を無視して等しいか判定する。', ':ruby.casecmp?(:Ruby)', '=> true'],
  ['Symbol#downcase', '英字を小文字にしたシンボルを返す。', ':RED.downcase', '=> :red'],
  ['Symbol#empty?', '名前が空か調べる。', ':"".empty?', '=> true'],
  ['Symbol#length', '名前の長さを返す。', ':hello.length', '=> 5'],
  ['Symbol#match?(regexp)', '名前が正規表現に一致するか調べる。', ':hello.match?(/ell/)', '=> true'],
  ['Symbol#name', 'シンボルの名前を取得する。', ':red.name', '=> "red"'],
  ['Symbol#succ', '次の名前のシンボルを返す。', ':item1.succ', '=> :item2'],
  ['Symbol#upcase', '英字を大文字にしたシンボルを返す。', ':blue.upcase', '=> :BLUE']
]);

group('列挙・範囲', 'repl', [
  ['Enumerable#sum', 'すべての要素を加算します。', '(1..5).sum', '=> 15'],
  ['Enumerable#filter_map { ... }', 'ブロックの戻り値のうち nil と false 以外を集めます。', '(1..4).filter_map { |x| x * 2 if x.even? }', '=> [4, 8]'],
  ['Enumerable#tally', '値ごとに出現回数を数えます。', '[:x, :y, :x].tally[:x]', '=> 2'],
  ['Enumerable#one? { ... }', '条件を満たす要素がちょうど一つかを調べます。', '[1, 2, 3].one? { |x| x.even? }', '=> true'],
  ['Enumerable#each_cons(n)', '隣り合う n 要素を一つずつずらして列挙します。', '(1..4).each_cons(2).to_a', '=> [[1, 2], [2, 3], [3, 4]]'],
  ['Enumerable#each_with_object(object)', '同じオブジェクトを渡しながら処理し、最後にそれを返します。', '(1..3).each_with_object([]) { |n, a| a << n * 2 }', '=> [2, 4, 6]'],
  ['Enumerable#take_while { ... }', '先頭から条件を満たし続ける間だけ取り出します。', '[1, 4, 2].take_while { |x| x < 3 }', '=> [1]'],
  ['Enumerable#drop_while { ... }', '先頭から条件を満たし続ける間だけ読み飛ばします。', '[1, 4, 2].drop_while { |x| x < 3 }', '=> [4, 2]'],
  ['Enumerable#min_by { ... }', 'ブロックの結果が最小になる要素を返します。', '["ruby", "a"].min_by { |s| s.size }', '=> "a"'],
  ['Enumerable#max_by { ... }', 'ブロックの結果が最大になる要素を返します。', '["ruby", "a"].max_by { |s| s.size }', '=> "ruby"'],
  ['Enumerable#grep(pattern)', 'パターンとの === 比較に一致した要素を集めます。', '[1, "x", 3].grep(Integer)', '=> [1, 3]'],
  ['Enumerable#to_set', '重複を除いて集合に変換します。', '[1, 1, 3].to_set.size', '=> 2'],
  ['Range#===(value)', 'case 式で使う範囲判定を行う。', '(1..5) === 3', '=> true'],
  ['Range#cover?(value)', '上下限の間に含まれるか調べる。', '(1...5).cover?(5)', '=> false'],
  ['Range#each', '範囲内の値を順番に列挙する。', '(2..4).each.to_a', '=> [2, 3, 4]'],
  ['Range#first(count)', '範囲の先頭から指定個数を取得する。', '(3..9).first(3)', '=> [3, 4, 5]'],
  ['Range#last(count)', '範囲の末尾から指定個数を取得する。', '(3..9).last(2)', '=> [8, 9]'],
  ['Range#max', '範囲の最大値を調べる。', '(2...7).max', '=> 6'],
  ['Range#min', '範囲の最小値を調べる。', '(2...7).min', '=> 2'],
  ['Range#overlap?(other)', '二つの範囲が重なるか調べる。', '(1..3).overlap?(3..5)', '=> true'],
  ['Range#size', '範囲内の整数の個数を調べる。', '(2...7).size', '=> 5'],
  ['Enumerable#chunk { ... }', '分類値が同じ連続要素をまとめる。', '[1,3,2,5].chunk { |n| n.odd? }.to_a', '=> [[true, [1, 3]], [false, [2]], [true, [5]]]'],
  ['Enumerable#chunk_while { ... }', '隣接する値が条件を満たす間グループ化する。', '[1,2,4].chunk_while { |a,b| a+1 == b }.to_a', '=> [[1, 2], [4]]'],
  ['Enumerable#cycle(count)', '全要素を指定回数繰り返す。', '(1..2).cycle(2).to_a', '=> [1, 2, 1, 2]'],
  ['Enumerable#find_index { ... }', '条件を満たす最初の位置を返す。', '(3..8).find_index { |n| n > 5 }', '=> 3'],
  ['Enumerable#grep_v(pattern)', 'パターンに一致しない要素を集める。', '(1..5).grep_v(2..4)', '=> [1, 5]'],
  ['Enumerable#map { ... }', '各値を変換して配列を返す。', '(1..3).map { |n| n*n }', '=> [1, 4, 9]'],
  ['Enumerable#minmax_by { ... }', '指定基準で最小と最大の要素を調べる。', '["aa","b","ccc"].minmax_by { |s| s.size }', '=> ["b", "ccc"]'],
  ['Enumerable#reduce(initial) { ... }', '初期値から順に要素を畳み込む。', '(1..4).reduce(1) { |a,n| a*n }', '=> 24'],
  ['Enumerable#reverse_each', '逆順に列挙する。', '(1..3).reverse_each.to_a', '=> [3, 2, 1]'],
  ['Enumerable#select { ... }', '条件に合う値を配列で返す。', '(1..6).select { |n| n.even? }', '=> [2, 4, 6]'],
  ['Enumerable#sort { ... }', 'ブロックで指定した順序に整列する。', '(1..3).sort { |a,b| b <=> a }', '=> [3, 2, 1]'],
  ['Enumerable#zip(other)', '同じ位置の値を組にする。', '(1..2).zip([:a,:b])', '=> [[1, :a], [2, :b]]'],
  ['Enumerator#next_values', '次の値を引数の配列として返す。', '(1..3).each.next_values', '=> [1]'],
  ['Enumerator#peek', '位置を進めずに次の値を調べる。', 'e = (1..3).each; [e.peek,e.next]', '=> [1, 1]'],
  ['Enumerator#peek_values', '位置を進めずに次の引数の配列を調べる。', '(1..3).each.peek_values', '=> [1]'],
  ['Enumerator#rewind', '列挙位置を先頭に戻す。', 'e = (1..3).each; e.next; e.rewind.next', '=> 1'],
  ['Enumerator#with_index(offset = 0)', '指定した番号から添字を付けて列挙する。', '[:a,:b].each.with_index(1).to_a', '=> [[:a, 1], [:b, 2]]'],
  ['Enumerator#with_object(object)', '共通のオブジェクトを渡しながら列挙する。', '(1..3).each.with_object([]) { |n,a| a << n*n }', '=> [1, 4, 9]'],
  ['Enumerator::Lazy#drop(count)', '先頭の指定個数を遅延評価で読み飛ばす。', '(1..5).lazy.drop(3).force', '=> [4, 5]'],
  ['Enumerator::Lazy#drop_while { ... }', '条件が成立する間だけ先頭を読み飛ばす。', '(1..4).lazy.drop_while { |n| n < 3 }.force', '=> [3, 4]'],
  ['Enumerator::Lazy#flat_map { ... }', '変換した配列を一段展開して列挙する。', '(1..2).lazy.flat_map { |n| [n,n] }.force', '=> [1, 1, 2, 2]'],
  ['Enumerator::Lazy#force', '遅延評価の結果を配列にする。', '(1..3).lazy.force', '=> [1, 2, 3]'],
  ['Enumerator::Lazy#grep(pattern)', 'パターンに合う値を遅延評価で抽出する。', '(1..5).lazy.grep(2..3).force', '=> [2, 3]'],
  ['Enumerator::Lazy#map { ... }', '必要な要素のみ順次変換する。', '(1..100).lazy.map { |n| n*2 }.take(3).force', '=> [2, 4, 6]'],
  ['Enumerator::Lazy#reject { ... }', '条件に合う値を読み飛ばす。', '(1..4).lazy.reject { |n| n.even? }.force', '=> [1, 3]'],
  ['Enumerator::Lazy#select { ... }', '必要な値だけを遅延評価で選ぶ。', '(1..5).lazy.select { |n| n.odd? }.force', '=> [1, 3, 5]'],
  ['Enumerator::Lazy#take(count)', '先頭の指定個数に列挙を制限する。', '(1..100).lazy.take(3).force', '=> [1, 2, 3]'],
  ['Enumerator::Lazy#take_while { ... }', '条件が成立する間だけ列挙する。', '(1..9).lazy.take_while { |n| n < 4 }.force', '=> [1, 2, 3]'],
  ['Enumerator::Lazy#uniq', '重複する要素を遅延評価で除く。', '[1,2,1,3].lazy.uniq.force', '=> [1, 2, 3]']
]);

group('数値・数学', 'repl', [
  ['Integer#bit_length', '整数の表現に必要なビット数を返します。', '255.bit_length', '=> 8'],
  ['Integer#digits(base = 10)', '下位の桁から順に配列で返します。', '123.digits', '=> [3, 2, 1]'],
  ['Integer#step(limit, step)', '指定した間隔で値を列挙します。', '1.step(7, 2).to_a', '=> [1, 3, 5, 7]'],
  ['Integer#div(other)', '商を負の無限大方向に丸めて返します。', '(-7).div(3)', '=> -3'],
  ['Integer#ceildiv(other)', '商を正の無限大方向に丸めて返します。', '7.ceildiv(3)', '=> 3'],
  ['Integer#fdiv(other)', '商を浮動小数点数で返します。', '5.fdiv(2)', '=> 2.5'],
  ['Integer#pow(exponent, modulus)', 'べき乗を指定した整数で割った余りを求めます。', '2.pow(10, 7)', '=> 2'],
  ['Integer#allbits?(mask)', 'マスク中の全ビットが立っているかを調べます。', '7.allbits?(3)', '=> true'],
  ['Float#finite?', '有限の値なら true を返します。', '1.0.finite?', '=> true'],
  ['Float#nan?', '非数かを判定します。', 'Float::NAN.nan?', '=> true'],
  ['Float#truncate', '小数部をゼロ方向に切り捨てます。', '(-2.8).truncate', '=> -2'],
  ['Math.log2(x)', '底が 2 の対数を求めます。', 'Math.log2(8)', '=> 3.0'],
  ['Math.log10(x)', '常用対数を求めます。', 'Math.log10(100)', '=> 2.0'],
  ['Math.cbrt(x)', '実数の立方根を求めます。', 'Math.cbrt(27).round', '=> 3'],
  ['Math.tan(radians)', '角度の正接を求めます。', 'Math.tan(0)', '=> 0.0'],
  ['Math.ldexp(x, n)', 'x に 2 の n 乗を掛けます。', 'Math.ldexp(3, 2)', '=> 12.0'],
  ['Integer.sqrt(n)', '平方根の整数部分を求める。', 'Integer.sqrt(17)', '=> 4'],
  ['Integer#%(divisor)', '除算の余りを返す。', '17 % 5', '=> 2'],
  ['Integer#**(exponent)', '整数のべき乗を求める。', '2 ** 10', '=> 1024'],
  ['Integer#&(mask)', 'ビットごとの論理積を求める。', '13 & 7', '=> 5'],
  ['Integer#<<(bits)', '指定ビット数だけ左へシフトする。', '3 << 2', '=> 12'],
  ['Integer#>>(bits)', '指定ビット数だけ右へシフトする。', '16 >> 2', '=> 4'],
  ['Integer#^(mask)', 'ビットごとの排他的論理和を求める。', '6 ^ 3', '=> 5'],
  ['Integer#~', 'ビットを反転する。', '~5', '=> -6'],
  ['Integer#anybits?(mask)', 'マスク中のいずれかのビットが立っているか調べる。', '10.anybits?(3)', '=> true'],
  ['Integer#nobits?(mask)', 'マスク中のビットがすべてゼロか調べる。', '10.nobits?(5)', '=> true'],
  ['Integer#modulo(divisor)', '除数と同じ符号になる剰余を返す。', '(-7).modulo(3)', '=> 2'],
  ['Integer#remainder(divisor)', '被除数と同じ符号になる余りを返す。', '(-7).remainder(3)', '=> -1'],
  ['Integer#round(digits)', '指定桁に丸める。', '156.round(-1)', '=> 160'],
  ['Integer#succ', '次の整数を返す。', '99.succ', '=> 100'],
  ['Integer#to_f', '浮動小数点数に変換する。', '5.to_f', '=> 5.0'],
  ['Numeric#positive?', '正の数かどうかを調べる。', '5.positive?', '=> true'],
  ['Numeric#negative?', '負の数かどうかを調べる。', '(-2).negative?', '=> true'],
  ['Numeric#nonzero?', 'ゼロのときだけ nil を返す。', '[0.nonzero?,5.nonzero?]', '=> [nil, 5]'],
  ['Rational#numerator', '約分した分子を取得する。', 'Rational(6,8).numerator', '=> 3'],
  ['Rational#denominator', '約分した分母を取得する。', 'Rational(6,8).denominator', '=> 4'],
  ['Rational#to_f', '有理数を浮動小数点数に変換する。', 'Rational(3,4).to_f', '=> 0.75'],
  ['Rational#to_i', '小数部分を切り捨てて整数にする。', 'Rational(7,3).to_i', '=> 2'],
  ['Complex#real', '複素数の実部を取り出す。', 'Complex(2,3).real', '=> 2'],
  ['Complex#imaginary', '複素数の虚部を取り出す。', 'Complex(2,3).imaginary', '=> 3'],
  ['Complex#abs', '原点からの距離を求める。', 'Complex(3,4).abs', '=> 5.0'],
  ['Complex#abs2', '絶対値の2乗を求める。', 'Complex(3,4).abs2', '=> 25'],
  ['Complex#conjugate', '虚部の符号を反転した共役複素数を返す。', 'Complex(2,3).conjugate', '=> (2-3i)'],
  ['Complex#rect', '実部と虚部を配列で返す。', 'Complex(2,3).rect', '=> [2, 3]']
]);

group('時刻・拡張ライブラリ', 'repl', [
  ['Set#union(other)', 'どちらかに含まれる値の集合を返します。', 'Set.new([1, 2]).union(Set.new([2, 3])).to_a.sort', '=> [1, 2, 3]'],
  ['Set#intersection(other)', '両方に含まれる値の集合を返します。', 'Set.new([1, 2]).intersection(Set.new([2, 3])).to_a', '=> [2]'],
  ['Set#difference(other)', '相手の集合に含まれない値を残します。', 'Set.new([1, 2]).difference(Set.new([2])).to_a', '=> [1]'],
  ['Set#subset?(other)', '相手の集合に全要素が含まれるかを判定します。', 'Set.new([1]).subset?(Set.new([1, 2]))', '=> true'],
  ['Data#with(**changes)', '指定メンバーだけを変えた新しい値を作ります。', 'Data.define(:x).new(1).with(x: 2).x', '=> 2'],
  ['Data#deconstruct', '各メンバーの値を定義順に配列で返します。', 'Data.define(:x, :y).new(3, 4).deconstruct', '=> [3, 4]'],
  ['Struct#deconstruct', '構造体の各メンバーの値を配列で返します。', 'Struct.new(:x).new(5).deconstruct', '=> [5]'],
  ['Rational#floor', '有理数以下の最大の整数を返します。', 'Rational(7, 3).floor', '=> 2'],
  ['Rational#ceil', '有理数以上の最小の整数を返します。', 'Rational(7, 3).ceil', '=> 3'],
  ['Set#add?(value)', '既に存在する値なら nil を返す。', 'Set.new([1]).add?(1)', '=> nil'],
  ['Set#delete(value)', '指定した値を集合から削除する。', 'Set.new([1,2]).delete(1).to_a', '=> [2]'],
  ['Set#disjoint?(other)', '二つの集合が互いに素か調べる。', 'Set.new([1]).disjoint?(Set.new([2]))', '=> true'],
  ['Set#empty?', '集合が空か判定する。', 'Set.new.empty?', '=> true'],
  ['Set#intersect?(other)', '共通の要素があるか調べる。', 'Set.new([1]).intersect?(Set.new([1,2]))', '=> true'],
  ['Set#merge(other)', '他の要素を自身に追加する。', 'Set.new([1]).merge([1,2]).to_a.sort', '=> [1, 2]'],
  ['Set#proper_subset?(other)', '真部分集合かどうか判定する。', 'Set.new([1]).proper_subset?(Set.new([1,2]))', '=> true'],
  ['Set#size', '重複を除いた要素数を返す。', 'Set.new([1,1,2]).size', '=> 2'],
  ['Set#subtract(other)', '他の集合の要素を自身から取り除く。', 'Set.new([1,2]).subtract([2]).to_a', '=> [1]'],
  ['Set#superset?(other)', '相手の全要素を含むか調べる。', 'Set.new([1,2]).superset?(Set.new([1]))', '=> true']
]);

group('正規表現', 'repl', [
  ['Regexp.new(pattern)', '文字列から正規表現を作ります。', 'Regexp.new("[0-9]+").match("a42")[0]', '=> "42"'],
  ['Regexp#match(string)', '一致した部分やキャプチャを取得します。', '/([a-z]+)[0-9]+/.match("abc12")[1]', '=> "abc"'],
  ['Regexp.escape(string)', '正規表現の特殊文字をエスケープします。', 'Regexp.escape("a.b")', '=> "a\\\\.b"'],
  ['Regexp#match?(string)', '一致するかだけを真偽値で返します。', '/ab/.match?("abc")', '=> true'],
  ['Regexp#source', '正規表現のパターン文字列を返します。', '/ab+/.source', '=> "ab+"'],
  ['Regexp#casefold?', '大文字と小文字の区別を無視する設定か調べます。', '/abc/i.casefold?', '=> true'],
  ['Regexp#names', '名前付きキャプチャの名前を返します。', '/(?<word>abc)/.names', '=> ["word"]'],
  ['String#scan(regexp)', '一致する部分を順番に集めます。', '"a12b34".scan(/[0-9]+/)', '=> ["12", "34"]'],
  ['String#match?(regexp)', '正規表現に一致する部分があれば true です。', '"ruby".match?(/^ru/)', '=> true'],
  ['String#match(regexp)', '一致した位置や文字列を MatchData から取り出せます。', '"abc123".match(/[0-9]+/)[0]', '=> "123"'],
  ['MatchData#captures', '一致全体を除いたキャプチャの配列を返します。', '/(a)(b)/.match("abc").captures', '=> ["a", "b"]'],
  ['MatchData#begin(index)', '指定したキャプチャの開始位置を返します。', '/bc/.match("abcd").begin(0)', '=> 1'],
  ['MatchData#end(index)', '一致範囲の直後の位置を返します。', '/bc/.match("abcd").end(0)', '=> 3'],
  ['MatchData#pre_match', '一致する部分より前の文字列を返します。', '/bc/.match("abcd").pre_match', '=> "a"'],
  ['MatchData#post_match', '一致する部分より後の文字列を返します。', '/bc/.match("abcd").post_match', '=> "d"'],
  ['MatchData#to_a', '一致全体と各キャプチャを配列で返します。', '/(a)b/.match("abc").to_a', '=> ["ab", "a"]'],
  ['MatchData#length', '一致全体を含めた要素数を返します。', '/(a)(b)/.match("ab").length', '=> 3'],
  ['MatchData#offset(index)', '一致の開始位置と終了位置を組で返します。', '/bc/.match("abcd").offset(0)', '=> [1, 3]'],
  ['MatchData#[](index)', '指定した番号のキャプチャを取り出す。', '/(ab)c/.match("abc")[1]', '=> "ab"'],
  ['MatchData#named_captures', '名前付きキャプチャをハッシュで返す。', '/(?<id>[0-9]+)/.match("x12").named_captures', '=> {"id" => "12"}'],
  ['MatchData#names', 'キャプチャ名の一覧を返す。', '/(?<id>[0-9]+)/.match("x12").names', '=> ["id"]'],
  ['MatchData#regexp', '照合に使った正規表現を取得する。', '/ab/.match("abc").regexp.source', '=> "ab"'],
  ['MatchData#size', '一致全体とキャプチャの数を返す。', '/(a)b/.match("ab").size', '=> 2'],
  ['MatchData#string', '照合した元の文字列を返す。', '/b/.match("abc").string', '=> "abc"'],
  ['MatchData#to_s', '一致した文字列全体を取り出す。', '/b+/.match("abba").to_s', '=> "bb"'],
  ['MatchData#values_at(*indexes)', '番号を指定して複数のキャプチャを返す。', '/(a)(b)/.match("ab").values_at(2,1)', '=> ["b", "a"]']
]);

group('対話モード', 'terminal', [
  ['Terminal.read_key(ms = -1)', 'キーを読み取ります。待ち時間はミリ秒、無期限は -1、時間切れは nil です。', 'p Terminal.read_key(500)'],
  ['Terminal.sleep(ms)', 'キーを消費せず、指定ミリ秒だけ待ちます。', 'print "A"\nTerminal.sleep(100)\nputs "B"'],
  ['Terminal.millis', '実行中の経過時間をミリ秒で返します。', 'puts Terminal.millis'],
  ['Terminal.beep(hz = 440, ms = 80)', '効果音を有効にすると音が鳴ります。周波数 20〜16000 Hz、長さ 1〜2000 ミリ秒です。', 'Terminal.beep(660, 120)'],
  ['Terminal.wait_frame(fps = 60)', '次のフレームまで待ち、キー状態を更新します。30 または 60 を指定します。', '3.times { Terminal.wait_frame(30); print "." }'],
  ['Terminal.key_down?(key)', '指定したキーを押している間は true です。', 'Terminal.wait_frame\np Terminal.key_down?(:left)'],
  ['Terminal.key_pressed?(key)', 'フレーム内で押されたキーを判定します。', 'Terminal.wait_frame\np Terminal.key_pressed?("x")'],
  ['Terminal.key_released?(key)', 'フレーム内で離されたキーを判定します。', 'Terminal.wait_frame\np Terminal.key_released?(:space)'],
  ['Terminal.clear', '次の描画用バッファを画面消去とカーソル移動で初期化します。', 'Terminal.clear\nTerminal.draw(0, 0, "Start")\nTerminal.refresh'],
  ['Terminal.draw(x, y, text, color = :default)', '左上を (0, 0) として文字列を描画予約します。', 'Terminal.draw(2, 1, "Hello", :cyan)\nTerminal.refresh'],
  ['Terminal.refresh', '描画予約をまとめて表示します。', 'Terminal.draw(0, 0, "Ready")\nTerminal.refresh'],
  ['IO.select([STDIN], nil, nil, seconds)', '標準入力のみ対応します。秒数内に読み取れると配列、時間切れで nil になります。', 'p IO.select([STDIN], nil, nil, 0)'],
  ['STDIN.sysread(n)', '入力を待ち、最大 n 文字を読みます。例では入力があるときだけ読みます。', 'puts STDIN.sysread(1) if IO.select([STDIN], nil, nil, 0.1)'],
  ['STDOUT.flush', '出力バッファの内容を表示します。', 'print "Ready"\nSTDOUT.flush']
]);

group('Canvas', 'graphics', [
  ['Screen.open(width = 640, height = 480)', '描画領域を初期化します。幅と高さは各 1〜2048 ピクセルです。', 'Screen.open(320, 200)\nScreen.clear(:navy)'],
  ['Screen.clear(color = :black)', '画面全体を指定色で塗ります。色名や 16 進カラーコードが使えます。', 'Screen.clear("#234567")'],
  ['Screen.rect(x, y, width, height, color)', '左上の位置と幅、高さで長方形を塗ります。', 'Screen.rect(20, 30, 160, 80, :orange)'],
  ['Screen.circle(x, y, radius, color)', '中心座標と半径を指定して円を塗ります。', 'Screen.circle(100, 80, 50, :cyan)'],
  ['Screen.line(x1, y1, x2, y2, color)', '始点から終点まで線を引きます。', 'Screen.line(0, 0, 120, 90, :yellow)'],
  ['Screen.text(x, y, text, color = :white, size = 16)', '文字列を描画します。文字サイズは 1〜256 です。', 'Screen.text(20, 30, "Hello", :white, 24)'],
  ['Screen.image(x, y, png, scale = 1)', 'PNG の Base64 文字列を描画します。倍率は 0 より大きく 64 以下です。', 'star = "iVBORw0KGgoAAAANSUhEUgAAAAcAAAAHCAYAAADEUlfTAAAAJklEQVR4nGNgQAL/L4f9Z8AGQBIwjFUQHeNUgFc3hiQ6G6cLQeIAtgFVHsMfH+sAAAAASUVORK5CYII="\nScreen.image(20, 20, star, 12)'],
  ['Screen.loop(fps = 60) { ... }', 'フレームごとに更新します。30 または 60 fps を選び、break で終了します。', 'x = 0\nScreen.loop(30) do\n  Screen.clear\n  x += 5\n  Screen.circle(x, 50, 10, :cyan)\n  break if x >= 100\nend'],
  ['Input.down?(key)', 'キーが押されている間に true になります。', 'Screen.loop do\n  Screen.clear(Input.down?(:left) ? :blue : :green)\n  break\nend'],
  ['Input.pressed?(key)', 'キーを押したフレームを判定します。', 'Screen.loop do\n  Screen.text(10, 20, Input.pressed?(:space).to_s)\n  break\nend'],
  ['Input.released?(key)', 'キーを離したフレームを判定します。', 'Screen.loop do\n  Screen.text(10, 20, Input.released?(:space).to_s)\n  break\nend']
]);

group('単体テスト', 'tests', [
  ['test(name) { ... }', '名前を付けたテストを定義します。StandardError は失敗として記録します。', 'test("足し算") { assert_equal 3, 1 + 2 }'],
  ['assert(value, message = "assertion failed")', 'nil または false のときに失敗します。', 'test("正の数") { assert 3 > 0, "正の数が必要です" }'],
  ['assert_equal(expected, actual)', '期待値と実測値を == で比較します。', 'test("長さ") { assert_equal 2, "東京".size }'],
  ['assert_raises(type) { ... }', '指定した StandardError 系の例外を確認し、例外を返します。', 'test("例外") { assert_raises(ArgumentError) { raise ArgumentError, "bad" } }']
]);

// Link destructive variants and their counterparts without maintaining two lists.
const byId = new Map(reference.map(entry => [entry.id, entry]));
for (const id of [...providers.keys(), ...Object.keys(contracts)]) {
  if (!byId.has(id)) throw Error('Metadata without an example: ' + id);
}
for (const entry of reference) {
  if (!entry.id.endsWith('!')) continue;
  const original = byId.get(entry.id.slice(0, -1));
  if (!original) continue;
  if (!entry.related.includes(original.id)) entry.related.push(original.id);
  if (!original.related.includes(entry.id)) original.related.push(entry.id);
}
