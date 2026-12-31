// Build-time notes for the Playground's 4.0.0 Wasm build. Each snippet runs
// as main.rb, so print the result explicitly for the version comparison tool.
// Unless specified, expect the original example's transcript without "=> ".
export const alternatives = new Map();

function add(id, reason, source, expected) {
  if (alternatives.has(id)) throw Error('Duplicate alternative: ' + id);
  alternatives.set(id, { reason, source, expected });
}

for (const [name, source] of [
  ['Array', 'p [Array(3), Array(nil)]'],
  ['Float', 'p Float("1.25e2")'],
  ['Hash', 'p Hash(nil)'],
  ['Integer', 'p Integer("ff", 16)'],
  ['String', 'p String(:ruby)'],
  ['block_given?', 'k = Class.new { def given; block_given?; end }\np [k.new.given, k.new.given { 1 }]'],
  ['caller', 'p caller(0).first.is_a?(String)'],
  ['fail', 'begin; fail("stop"); rescue RuntimeError => e; p e.message; end'],
  ['lambda', 'p lambda { |x| x + 1 }.call(4)'],
  ['loop', 'p(loop { break :done })'],
  ['proc', 'mul = proc { |n| n * 3 }\np mul.call(4)'],
  ['throw', 'p catch(:found) { throw(:found, 42) }']
]) {
  add('Kernel.' + name, name + ' は非公開メソッドです。Kernel. を付けずに呼び出します。', source);
}

add('Module#private_class_method', 'private_class_method がないため、特異クラスで private を指定します。公開範囲は実際に呼び出して確認します。',
  'k = Class.new { def self.n; 1; end; class << self; private :n; end }\nbegin; k.n; p true; rescue NoMethodError; p false; end');
add('Module#public_class_method', 'private_class_method と public_class_method がないため、特異クラス内で公開範囲を切り替えます。',
  'k = Class.new { def self.n; 2; end; class << self; private :n; public :n; end }\np k.n');
add('Module#private_constant', 'private_constant がありません。値をローカル変数に置いて外部からの定数参照を避けます。非公開定数そのものは作れません。',
  'mod = Module.new\nx = 1\nmod.define_method(:value) { x }\nbegin; p mod::X; rescue NameError; p :private; end');
add('Module#public_constant', 'private_constant と public_constant がありません。外部から参照する値だけを最初から定数にします。',
  'mod = Module.new\nmod.const_set(:X, 2)\np mod::X');
add('Module#deprecate_constant', 'deprecate_constant がありません。対応する版だけで非推奨に指定し、どちらの版でも定数を参照できます。',
  'mod = Module.new\nmod.const_set(:OLD, 3)\nmod.deprecate_constant(:OLD) if mod.respond_to?(:deprecate_constant)\np mod::OLD');
add('Module#set_temporary_name', 'set_temporary_name がありません。表示用の名前をモジュールとは別に管理します。Module#name は変わりません。',
  'mod = Module.new\nlabels = {mod => "temp"}\np labels[mod]');

for (const [id, source] of [
  ['Fiber#storage', 'p Fiber.new { data = {id: 42}; data[:id] }.resume'],
  ['Fiber#storage=', 'p Fiber.new { data = {id: 3}; data[:id] }.resume'],
  ['Fiber.[]', 'p Fiber.new { data = {color: :red}; data[:color] }.resume'],
  ['Fiber.[]=', 'f = Fiber.new { data = {}; data[:step] = 1; Fiber.yield; data[:step] + 1 }\nf.resume\np f.resume']
]) {
  add(id, 'Fiber の storage や []、[]= がありません。各 Fiber 内でハッシュを作ると中断中も値を保持できます。子 Fiber への継承は行いません。', source);
}

add('MRUBY_PLATFORM', 'プラットフォーム名の定数が未定義です。存在を確認し、取得できない環境では不明と表示します。',
  'p(Object.const_defined?(:MRUBY_PLATFORM) ? MRUBY_PLATFORM : "unknown")', '"unknown"');
add('MRUBY_REVISION', 'リビジョンの定数が未定義です。参照前に定義と値を順に確認します。',
  'p(Object.const_defined?(:MRUBY_REVISION) && !MRUBY_REVISION.empty?)', 'false');
add('GC.stat', 'stat で統計を取得できません。代わりに GC の設定値を確認します。使用量の測定には使えません。',
  'p [GC.interval_ratio, GC.step_ratio]', '[200, 200]');
for (const name of ['step_limit', 'malloc_threshold']) {
  add('GC.' + name, 'GC.' + name + ' がありません。取得できない場合は nil を返し、実際の設定値と区別します。',
    'p(GC.respond_to?(:' + name + ') ? GC.' + name + ' : nil)', 'nil');
}

add('Kernel.caller_locations', 'caller_locations がありません。caller が返す「ファイル名:行番号」の文字列から行番号を読みます。',
  'p caller(0).first.split(":")[1].to_i > 0');
add('Thread.each_caller_location', 'Thread が未定義です。caller の先頭の文字列から行番号を読みます。',
  'caller(0, 1).each { |line| puts line.split(":")[1].to_i > 0 }', 'true');
for (const [name, reason, source] of [
  ['absolute_path', 'caller でファイル名を確認します。仮想ファイルの絶対パスは取得できません。', 'p caller(0).first.split(":").first == __FILE__'],
  ['label', '現在のメソッド名を __method__ で調べます。任意のフレームのラベルは得られません。', 'p Class.new { def check; __method__.to_s; end }.new.check'],
  ['base_label', '現在のメソッド名を使います。ブロックの基底ラベルの取得はできません。', 'p Class.new { def point; __method__.to_s; end }.new.point'],
  ['lineno', 'caller の文字列から行番号を読みます。', 'p caller(0, 1).first.split(":")[1].to_i >= 1'],
  ['path', 'caller の文字列からファイル名を取り出します。', 'p caller(0, 1).first.split(":").first == __FILE__'],
  ['to_s', 'caller は位置を直接文字列で返します。', 'p caller(0).first.include?(__FILE__)'],
  ['inspect', 'caller の文字列を調べます。Location オブジェクトの詳細は得られません。', 'line = caller(0).first; p line.inspect.include?(__LINE__.to_s)']
]) {
  add('Thread::Backtrace::Location#' + name, 'caller_locations がありません。' + reason, source);
}

for (const [type, conversion, value] of [['Array', 'to_ary', 42], ['Hash', 'to_hash', 3], ['String', 'to_str', 42]]) {
  add(type + '.try_convert', 'try_convert がありません。型と ' + conversion + ' の有無を順に確認します。変換結果の型検証は省いています。',
    'v = ' + value + '\np(v.is_a?(' + type + ') ? v : (v.respond_to?(:' + conversion + ') ? v.' + conversion + ' : nil))');
}
add('Array#to_ary', 'Array に to_ary がありません。通常の配列をそのまま取得する場合は to_a が使えます。',
  'p [1, 2].to_a');
add('Hash#compare_by_identity', 'compare_by_identity がありません。キー自身を保持し、equal? で同一のキーを探します。検索は線形時間です。',
  'key = "a"\npairs = [[key, 42]]\nfound = ->(q) { pairs.any? { |k, _| k.equal?(q) } }\np(found.call(key) && !found.call(key.dup))');
add('Hash#compare_by_identity?', '同一性比較のモードを設定・照会できません。代わりに同じ内容の別オブジェクトを equal? で区別します。',
  'key = "a"\np !key.equal?(key.dup)');
for (const [method, source] of [
  ['start_with?', ':move_left.to_s.start_with?("move")'],
  ['end_with?', ':move_left.to_s.end_with?("left")'],
  ['slice', ':hello.to_s.slice(1, 3)'],
  ['[]', ':hello.to_s[1]'],
  ['succ', ':item1.to_s.succ.to_sym'],
  ['next', ':v9.to_s.next.to_sym']
]) {
  add('Symbol#' + method, 'Symbol に ' + method + ' がないため、to_s で文字列にしてから処理します。', 'p ' + source);
}
for (const [method, source] of [
  ['scrub', 'p "a\\xffb".bytes.map { |b| b == 255 ? 63 : b }.pack("C*")'],
  ['scrub!', 's = "x\\xff"\ns.replace(s.bytes.map { |b| b == 255 ? 33 : b }.pack("C*"))\np s']
]) {
  add('String#' + method, method + ' がありません。この例で既知の不正バイト 0xff だけを置換します。一般の UTF-8 検証には使えません。', source);
}

add('Enumerable#to_set', 'to_set がありません。Set.new に列挙対象を渡します。', 'p Set.new([1, 1, 3]).size');
add('Set#to_set', 'to_set がありません。すでに Set ならそのまま使い、それ以外は変換します。',
  's = Set[1]\np (s.is_a?(Set) ? s : Set.new(s)).equal?(s)');
add('Enumerator::Lazy#tap_each', 'tap_each がありません。遅延 map のブロックで処理後に元の値を返します。',
  'p (1..3).lazy.map { |n| puts n; n }.force');
add('Rational#round', 'Rational に round がありません。この例では浮動小数点数に変換して丸めます。大きな値では精度が落ちます。',
  'p Rational(5, 3).to_f.round');
add('Rational#truncate', 'Rational に truncate がありません。整数へのゼロ方向の丸めには to_i を使えます。', 'p Rational(-7, 3).to_i');
add('Rational#floor', 'Rational に floor がありません。分子を正の分母で整数除算します。',
  'r = Rational(7, 3)\np r.numerator.div(r.denominator)');
add('Rational#ceil', 'Rational に ceil がありません。符号を反転して切り下げ、結果の符号を戻します。',
  'r = Rational(7, 3)\np -((-r.numerator).div(r.denominator))');
add('Data#with', 'with がありません。変更する値と、引き継ぐ値を渡して新しいインスタンスを作ります。',
  'point = Data.define(:x, :y)\na = point.new(1, 3)\np point.new(2, a.y).x');
add('Data#deconstruct', 'deconstruct がありません。必要な属性を順に読み、配列にします。',
  'pt = Data.define(:x, :y).new(3, 4)\np [pt.x, pt.y]');
add('Struct#deconstruct', 'deconstruct がありません。to_a でメンバー順に値を取得します。',
  'p Struct.new(:x).new(5).to_a');
for (const [type, ctor] of [['Struct', 'Struct.new'], ['Data', 'Data.define']]) {
  add(type + '#deconstruct_keys', 'deconstruct_keys がありません。to_h の結果から必要なキーだけを選びます。',
    'pt = ' + ctor + '(:x, :y).new(1, 2)\np pt.to_h.select { |k, v| [:x].include?(k) }');
}
for (const [method, block] of [['each', '|v| a << v'], ['each_pair', '|k, v| a << [k, v]']]) {
  add('Struct#' + method, 'ブロックなしの ' + method + ' が列挙子を返さず、nil を呼び出します。ブロックを渡して値を集めます。',
    'pt = Struct.new(:x, :y).new(1, 2)\na = []\npt.' + method + ' { ' + block + ' }\np a');
}
add('Exception#backtrace_locations', 'backtrace_locations がありません。backtrace の文字列から行番号を読みます。',
  'begin; raise "stop"; rescue => e; p e.backtrace.first.split(":")[1].to_i > 0; end');
add('Exception#cause', 'cause がないため、元の例外を変数に保存して次の例外の処理で参照します。',
  'begin\n  raise "first"\nrescue => cause\n  begin; raise "next"; rescue; p cause.message; end\nend');
add('NameError#receiver', 'receiver がありません。呼び出し先を変数に残しておきます。',
  'target = 7\nbegin; target.not_found; rescue NameError; p target; end');

function regexp(id, reason, source, expected) {
  add(id, 'この 4.0.0 ビルドには mruby-regexp がなく、Regexp が未定義です。' + reason, source, expected);
}

regexp('Kernel#!~', 'ASCII の数字が一つもないか、文字ごとに調べます。',
  'p("ruby".chars.none? { |c| "0" <= c && c <= "9" })');
regexp('NilClass#=~', 'nil の場合は検索を省き、それ以外は固定文字列の位置を調べます。',
  's = nil\np(s && s.index("a"))');
regexp('String#=~', '固定文字列の最初の位置は index で取得できます。',
  'p("abc".index("b"))');
regexp('Symbol#match?', 'シンボルを文字列に変換し、固定文字列を含むか調べます。',
  'p(:hello.to_s.include?("ell"))');
regexp('Symbol#=~', 'シンボルを文字列に変換し、固定文字列の開始位置を探します。',
  'p(:abc.to_s.index("b"))');
regexp('Symbol#match', '固定文字列の開始位置と長さから一致部分を切り出します。',
  's = :hello.to_s\nkey = "ell"\ni = s.index(key)\np(i && s[i, key.size])');
regexp('Regexp.new', '数字以外を空白に変え、先頭の ASCII 数字列を取り出します。',
  'p("a42".tr("^0-9", " ").split.first)');
regexp('Regexp#match', '先頭から英小文字を集め、直後に数字が続けばその英字部分を返します。',
  's = "abc12"\nword = s.chars.take_while { |c| "a" <= c && c <= "z" }.join\np (word if !word.empty? && ("0".."9").include?(s[word.size]))');
regexp('Regexp.escape', 'この例のピリオドだけを手動でエスケープします。任意のパターンには使えません。',
  'p("a.b".chars.map { |c| c == "." ? "\\\\." : c }.join)');
regexp('Regexp#match?', '固定文字列を含むかどうかを調べます。',
  'p("abc".include?("ab"))');
regexp('Regexp#source', 'パターン文字列を検索条件として自分で保存します。正規表現としての解析は行いません。',
  'rule = {source: "ab+"}\np(rule[:source])');
regexp('Regexp#casefold?', '大文字小文字を無視するかどうかを検索条件に含め、設定を読み取ります。',
  'rule = {text: "abc", mode: :ignore_case}\np(rule[:mode] == :ignore_case)');
regexp('Regexp#names', '取り出す部分に自分で名前を付け、キーの一覧を取得します。',
  'fields = {"word" => "abc"}\np(fields.keys)');
regexp('String#scan', '数字以外を空白に置き換え、連続した ASCII 数字を順に集めます。',
  'p("a12b34".tr("^0-9", " ").split)');
regexp('String#match?', '文字列全体の先頭だけを対象に、指定の文字列で始まるか調べます。',
  'p("ruby".start_with?("ru"))');
regexp('String#match', 'ASCII 数字のまとまりに分割し、最初の要素を取得します。',
  'p("abc123".tr("^0-9", " ").split.first)');
regexp('MatchData#captures', '固定文字列に一致した部分を、1文字ずつ分けて返します。',
  's = "abc"\ni = s.index("ab")\np(i && s[i, 2].chars)');
regexp('MatchData#begin', '固定文字列の開始位置を index で調べます。',
  'p("abcd".index("bc"))');
regexp('MatchData#end', '固定文字列の開始位置に長さを加えて、一致直後の位置を求めます。',
  'key = "bc"\ni = "abcd".index(key)\np(i && i + key.size)');
regexp('MatchData#pre_match', '固定文字列が見つかった場合だけ、その前の部分を切り出します。',
  's = "abcd"\ni = s.index("bc")\np(i && s[0, i])');
regexp('MatchData#post_match', '固定文字列で3つに分割し、一致した場合にその後の部分を返します。',
  'before, match, after = "abcd".partition("bc")\np (after unless match.empty?)');
regexp('MatchData#to_a', '固定文字列に一致した部分全体と、先頭1文字を配列にします。',
  'm = "abc".partition("ab")[1]\np ([m, m[0]] unless m.empty?)');
regexp('MatchData#length', '一致部分の各文字を別々に取り出す例では、文字数に全体の1件を加えます。',
  'm = "ab".partition("ab")[1]\np (m.length + 1 unless m.empty?)');
regexp('MatchData#offset', '固定文字列の開始位置と、終了直後の位置を計算します。',
  'key = "bc"\ni = "abcd".index(key)\np(i && [i, i + key.size])');
regexp('MatchData#[]', '固定文字列に一致した箇所から、指定の長さだけ取り出します。',
  's = "abc"\ni = s.index("abc")\np(i && s[i, 2])');
regexp('MatchData#named_captures', '最初の ASCII 数字のまとまりに自分で名前を付け、ハッシュに格納します。',
  'id = "x12".tr("^0-9", " ").split.first\np(id && {"id" => id})');
regexp('MatchData#names', '数字列に名前を付け、ハッシュのキーを取得します。',
  'id = "x12".tr("^0-9", " ").split.first\nfields = id ? {"id" => id} : {}\np(fields.keys)');
regexp('MatchData#regexp', '見つかった位置と検索に使った固定文字列を一緒に保存し、参照します。',
  'key = "ab"\nresult = {pattern: key, at: "abc".index(key)}\np(result[:pattern])');
regexp('MatchData#size', '全体と先頭1文字を配列にまとめ、その要素数を数えます。',
  'm = "ab".partition("ab")[1]\np ([m, m[0]].size unless m.empty?)');
regexp('MatchData#string', '元の文字列を検索結果と一緒に保存しておきます。',
  's = "abc"\nresult = {input: s, at: s.index("b")}\np(result[:input])');
regexp('MatchData#to_s', '最初の b から連続する b だけを集め、文字列に戻します。',
  's = "abba"\ni = s.index("b")\np(i && s[i..-1].chars.take_while { |c| c == "b" }.join)');
regexp('MatchData#values_at', '固定文字列に一致した部分を1文字ずつ分け、配列から指定順に取得します。',
  'm = "ab".partition("ab")[1]\np ([m, *m.chars].values_at(2, 1) unless m.empty?)');
regexp('Regexp.compile', 'a が1文字以上あるかを判定する処理をラムダとして再利用します。',
  'has_a = ->(s) { s.include?("a") }\np(has_a.call("aaa"))');
regexp('Regexp.quote', 'この例のプラス記号だけを手動でエスケープします。任意のパターンには使えません。',
  'p("a+b".chars.map { |c| c == "+" ? "\\\\+" : c }.join)');
regexp('Regexp.union', '固定文字列の候補を配列に並べ、どれか一つでも入力に含まれるか調べます。',
  'p(["cat", "dog"].any? { |word| "dog".include?(word) })');
regexp('Regexp#===', '固定文字列の部分一致をラムダにし、case 式の条件として使います。',
  'contains_ab = ->(s) { s.include?("ab") }\np(case "abc"; when contains_ab then true; else false; end)');
regexp('Regexp#=~', '検索する固定文字列を index の引数に指定します。',
  'p("abcd".index("bc"))');
regexp('Regexp#==', '検索語と照合方法を配列にまとめ、設定の違いを比較します。',
  'p(["ruby", :exact] == ["ruby", :ignore_case])');
regexp('Regexp#eql?', '検索語とオプションを同じ形式で保存し、配列として比較します。',
  'a = ["abc", :exact]\nb = ["abc", :exact]\np(a.eql?(b))');
regexp('Regexp#inspect', '検索語と設定から、この例の表示形式を組み立てます。特殊文字の処理は省略します。',
  'key = "abc"\nignore_case = true\np("/" + key + "/" + (ignore_case ? "i" : ""))');
regexp('Regexp#named_captures', '自分で定義した項目名の順序から、名前ごとに1始まりの番号を集めます。',
  'names = ["id"]\nids = {}\nnames.each_with_index { |name, i| (ids[name] ||= []) << i + 1 }\np(ids)');
regexp('Regexp#options', '検索オプションを記号の配列に保存し、指定があるか確認します。',
  'options = [:ignore_case]\np(options.include?(:ignore_case))');
regexp('Regexp#fixed_encoding?', '文字コードの指定を自分で管理し、指定されているかを調べます。自動判定は行いません。',
  'rule = {text: "abc"}\np(rule.key?(:encoding))');
regexp('Regexp#to_s', '有効なオプションと無効なオプションを分けて、この例の表記を組み立てます。',
  'key = "abc"\non = "i"\noff = "imx".delete(on)\np("(?#{on}-#{off}:#{key})")');
regexp('MatchData#==', '入力・検索語・一致位置をひとまとめにして比較します。',
  'find = ->(s, key) { [s, key, s.index(key)] }\np(find.call("abc", "b") == find.call("abc", "b"))');
regexp('MatchData#eql?', '固定文字列の検索結果を配列で表し、内容が等しいか調べます。',
  'find = ->(s, key) { [s, key, s.index(key)] }\np(find.call("xx", "x").eql?(find.call("xx", "x")))');
regexp('MatchData#inspect', '固定文字列に一致した部分と、その先頭1文字を配列として表示します。',
  'm = "abc".partition("b")[1]\np ([m, m[0]] unless m.empty?)', '["b", "b"]');
regexp('MatchData#hash', '入力・検索語・一致位置を配列にまとめてハッシュ値を比較します。',
  'find = ->(s, key) { [s, key, s.index(key)] }\np(find.call("ax", "x").hash == find.call("ax", "x").hash)');
regexp('Regexp#hash', '検索語とオプションを含む配列のハッシュ値を比較します。',
  'a = ["abc", :ignore_case]\nb = ["abc", :ignore_case]\np(a.hash == b.hash)');
regexp('Regexp.last_match', '取り出した最初の数字列を変数に保存し、後で参照します。自動更新はされません。',
  'last = "item42".tr("^0-9", " ").split.first\np(last)');
regexp('Regexp::EXTENDED', '検索語から半角空白を除きます。コメントやエスケープは解釈しません。',
  'key = "a b".delete(" ")\np("ab".include?(key))');
regexp('Regexp::FIXEDENCODING', '文字コードは固定できないため、検索語と入力を ASCII に限定して比較します。',
  'key = "ab"\ns = "abc"\np(key.ascii_only? && s.ascii_only? && s.include?(key))');
regexp('Regexp::IGNORECASE', '英字を小文字にそろえてから、固定文字列を検索します。',
  'p("Ruby".downcase.include?("ruby".downcase))');
regexp('Regexp::MULTILINE', '改行も含めて任意の1文字を挟む a と b を、連続する3文字ごとに調べます。',
  'p("a\\nb".chars.each_cons(3).any? { |a, _, b| a == "a" && b == "b" })');
regexp('Regexp::NOENCODING', 'オプションの取得はできません。バイト単位の検索には byteindex を使います。',
  's = "abc".b\np(!s.byteindex("ab".b).nil?)');
regexp('Regexp::PARSE_DEPTH_LIMIT', '正規表現用の上限は取得できません。独自の括弧解析で深さの上限を設ける例です。',
  'limit = 8\ndepth = 0\n"((a))".each_char do |c|\n  depth += 1 if c == "("\n  depth -= 1 if c == ")"\n  raise "too deep" if depth > limit\nend\np(depth)', '0');
regexp('Regexp::STACK_LIMIT', '正規表現用の上限は取得できません。括弧を対応付ける自前のスタックに上限を設けます。',
  'stack = []\nlimit = 16\n"(x)".each_char do |c|\n  raise "full" if c == "(" && stack.size >= limit\n  stack << c if c == "("\n  stack.pop if c == ")"\nend\np(stack.empty?)', 'true');
regexp('Regexp::STEP_LIMIT', '正規表現用の上限は取得できません。自分で探索する文字数に上限を設けます。',
  'limit = 100\np("abc"[0, limit].index("b"))', '1');
regexp('RegexpError', '正規表現の検証はできません。簡単な入力規則を設けて、角括弧の数が合わなければ例外を出します。',
  'p (begin\n  s = "["; raise ArgumentError if s.count("[") != s.count("]")\nrescue ArgumentError\n  :invalid_pattern\nend)');

add('String#sum', 'sum がないためバイトを加算し、下位 4 ビットを残します。',
  'p "ABC".bytes.inject(0) { |s, b| s + b } & 15');
add('Range#step', 'Range に step がないため整数の step を使います。', 'p 2.step(8, 3).to_a');
add('Range#%', 'Range に % がないため終端を除いた整数まで step で進めます。', 'p 1.step(6, 2).to_a');
add('Enumerable#compact', '列挙を配列にして Array の compact を使います。', 'p [1, nil, false].each.to_a.compact');
add('Enumerable#slice_when', 'slice_when がないため、隣接値の差が 1 以下の間まとめます。',
  'p [1, 2, 5].chunk_while { |a, b| b - a <= 1 }.to_a');
add('Enumerable#slice_before', 'slice_before がないため、次が奇数の間まとめます。',
  'p (1..4).chunk_while { |a, b| b.odd? }.to_a');
add('Enumerable#slice_after', 'slice_after がないため、直前が奇数の間まとめます。',
  'p (1..4).chunk_while { |a, b| a.odd? }.to_a');
add('Integer#[]', '整数の添字参照がないため、右にシフトして最下位ビットを取り出します。', 'p (10 >> 1) & 1');
add('Rational#div', 'div がないため、正の整数で割るこの例では分母に除数を掛けて整数除算します。',
  'x = Rational(-7, 2); p x.numerator / (x.denominator * 2)');
for (const op of ['%', 'modulo', 'divmod']) {
  add('Rational#' + op, 'この演算がないため、正の整数で割る場合の商を整数除算で求め、元の値から商と除数の積を引きます。',
    'x = Rational(' + (op === '%' ? '-7' : '7') + ', 2); q = x.numerator / (x.denominator * 2); r = x - q * 2; ' +
      (op === 'divmod' ? 'p [q, r.to_s]' : 'p r.to_s'));
}
add('Rational#remainder', 'remainder がないため、商の整数部を使って余りを求めます。',
  'x = Rational(-7, 2); p (x - (x / 2).to_i * 2).to_s');
for (const field of ['key', 'receiver']) {
  add('KeyError#' + field, '例外から取得できないため、検索対象とキーを手元に残します。',
    'receiver = {}; key = :id; begin; receiver.fetch(key); rescue KeyError; p ' + field + '; end');
}
regexp('MatchData#deconstruct', '固定幅の文字列から 1 文字ずつ取り出します。', 'p "ab".chars');
regexp('MatchData#deconstruct_keys', '既知の位置を切り出し、名前を付けて扱います。', 'p({tag: "ab"[0, 2]}[:tag])');
add('Set#compare_by_identity', '同一性による比較を設定できないため、配列に同じオブジェクトがないときだけ追加します。',
  's = []; [[1], [1]].each { |v| s << v unless s.any? { |a| a.equal?(v) } }; p s.size');
add('Set#compare_by_identity?', '設定の照会がないため、同じ値の別オブジェクトを区別するか試します。',
  'p Set.new([[1], [1]]).size == 2');
add('Symbol#id2name', 'id2name がないため to_s を使います。', 'p :hello.to_s');

for (const [method, source] of [
  ['chunk', 'p [1, 3, 2].chunk { |i| i.odd? }.take(1)'],
  ['chunk_while', 'p [1, 2, 5].chunk_while { |a, b| b == a + 1 }.to_a'],
  ['compact', 'p [nil, false, 3].compact.take(1)'],
  ['filter', 'p (1..8).select { |n| n.even? }.take(2)'],
  ['filter_map', 'p (1..4).select { |i| i.odd? }.map { |i| i * 2 }'],
  ['slice_after', 'p (1..5).chunk_while { |a, b| a != 2 }.take(1)'],
  ['slice_before', 'p (1..5).chunk_while { |a, b| b != 3 }.take(1)']
]) {
  add('Enumerator::Lazy#' + method, 'この遅延列挙の式をそのまま実行できません。有限の入力を通常の列挙で処理します。', source);
}
