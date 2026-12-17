// Signature, description, runnable example, and (for REPL entries) exact transcript.
export const reference = [];

function group(category, mode, entries) {
  for (const [signature, description, source, expected] of entries) {
    reference.push({ category, mode, signature, description, source, expected });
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
  ['Kernel#raise(message)', '例外を発生させます。例では rescue で処理します。', 'begin; raise "失敗"; rescue RuntimeError; :caught; end', '=> :caught']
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
  ['Array.try_convert(value)', '配列または to_ary による変換結果を返し、変換できなければ nil です。', 'Array.try_convert(42)', '=> nil']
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
  ['Hash.try_convert(value)', 'ハッシュに変換できなければ nil を返します。', 'Hash.try_convert(3)', '=> nil']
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
  ['Symbol#slice(start, length)', '名前の一部を文字列として切り出します。', ':hello.slice(1, 3)', '=> "ell"']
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
  ['Enumerable#to_set', '重複を除いて集合に変換します。', '[1, 1, 3].to_set.size', '=> 2']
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
  ['Math.ldexp(x, n)', 'x に 2 の n 乗を掛けます。', 'Math.ldexp(3, 2)', '=> 12.0']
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
  ['Rational#ceil', '有理数以上の最小の整数を返します。', 'Rational(7, 3).ceil', '=> 3']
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
  ['MatchData#offset(index)', '一致の開始位置と終了位置を組で返します。', '/bc/.match("abcd").offset(0)', '=> [1, 3]']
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
