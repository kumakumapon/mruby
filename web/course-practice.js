// Each repair keeps the rest of the learner's starting code intact.
function repair(title, problem, starter, before, after, hints, explanation, cases) {
  return { title, problem, starter, hints, solution: starter.replace(before, after), explanation, cases };
}

export const debugging = [
  repair('閉じ忘れたかっこ', '横と縦の長さから長方形の周の長さを返してください。まず構文エラーを直しましょう。',
    `def perimeter(w, h)
  2 * (w + h
end`,
    'w + h', 'w + h)',
    ['エラーが end を指していたら、その前の行も読みましょう。', '足し算を囲む丸かっこの数を左右で比べてください。'],
    '式が閉じられていないので、パーサーは続きを待ったまま end に到達します。和をかっこで囲むと、縦と横の両方を 2 倍できます。',
    [['perimeter(3, 5)', '16'], ['perimeter(1, 1)', '4']]),

  repair('二つの開始と一つの終了', '気温が 0 度未満なら :ice、それ以外は :water を返すメソッドを完成させてください。',
    `def phase(c)
  if c < 0
    :ice
  else
    :water
end`,
    ':water', ':water\n  end',
    ['字下げを追って def と if の範囲を調べましょう。', 'if と def にはそれぞれ end が必要です。else は if の一部です。'],
    '内側の end が if を、外側の end が def を閉じます。0 度は条件 c < 0 を満たさないので else の値を返します。',
    [['phase(-1)', ':ice'], ['phase(0)', ':water'], ['phase(15)', ':water']]),

  repair('配列に並べたい三つの値', '整数 n の一つ前、n 自身、一つ後をこの順に並べた配列を返してください。',
    `def neighbors(n)
  [n - 1, n n + 1]
end`,
    'n n', 'n, n',
    ['配列の中に式が三つあるはずです。', '二つ目の n の直後に区切りを入れてください。'],
    '配列リテラルではカンマで式を区切ります。空白だけでは要素の境界が伝わりません。',
    [['neighbors(4)', '[3, 4, 5]'], ['neighbors(-1)', '[-2, -1, 0]']]),

  repair('見つからない商品数', '単価と数量から代金を返してください。NoMethodError になった名前を引数と照合しましょう。',
    `def payment(price, quantity)
  price * quantiy
end`,
    'quantiy', 'quantity',
    ['入力した名前を一文字ずつ比べてください。', 'quantity の最後の t が計算式から抜けています。'],
    'Ruby は未定義の局所変数の名前を引数なしのメソッド呼び出しとしても探します。引数のつづりと合わせると値を参照できます。',
    [['payment(120, 3)', '360'], ['payment(500, 0)', '0']]),

  repair('文字数を尋ねる相手', '文字列の長さを整数で返してください。空文字列も扱います。',
    `def label_size(text)
  text.lengths
end`,
    'lengths', 'length',
    ['NoMethodError のメッセージで呼び出した名前を確認します。', 'String の length または size を使います。'],
    'メソッド名の末尾に余分な s がありました。length は空文字列なら 0 を返します。',
    [['label_size("ship")', '4'], ['label_size("")', '0']]),

  repair('引数が一つ多い', '整数の配列を受け取り、各要素の間にハイフンを一つずつ挟んだ文字列を返してください。',
    `def serial(numbers)
  numbers.join("-", "-")
end`,
    '"-", "-"', '"-"',
    ['ArgumentError の個数を読んで、join の使い方を確認しましょう。', '区切り文字は一度指定するだけで全ての境界に使われます。'],
    'join に渡せる区切り文字は一つです。要素が一つなら区切り文字は入りません。',
    [['serial([7, 12, 9])', '"7-12-9"'], ['serial([4])', '"4"'], ['serial([])', '""']]),

  repair('番号を文字列につなぐ', '整数 id を受け取り、先頭に # を付けたラベルを返してください。',
    `def ticket(id)
  "#" + id
end`,
    '+ id', '+ id.to_s',
    ['左辺と右辺の型に注目してください。', '整数側に to_s を呼び出してから連結します。'],
    'String の + は文字列を連結します。先に整数を文字列に変換すれば TypeError を防げます。',
    [['ticket(42)', '"#42"'], ['ticket(0)', '"#0"']]),

  repair('名前が展開されない', '引数 name を埋め込み、たとえば Ada には「Hello, Ada!」を返してください。',
    `def hello(name)
  'Hello, #{name}!'
end`,
    "'Hello, #{name}!'", '"Hello, #{name}!"',
    ['結果に #{name} がそのまま出ていませんか。', '式を埋め込めるのは二重引用符で囲んだ文字列です。'],
    '二重引用符の中では #{...} の式を評価して文字列に組み込みます。一重引用符ではこの記号も文字として扱います。',
    [['hello("Ada")', '"Hello, Ada!"'], ['hello("M")', '"Hello, M!"']]),

  repair('合格点ちょうど', '60 点以上は true、それより低い場合は false を返してください。',
    `def passed?(score)
  score > 60
end`,
    '> 60', '>= 60',
    ['59、60、61 のうちどの点だけが誤判定されますか。', '等しい場合も含める比較演算子を使いましょう。'],
    '境界である 60 を含めるには >= を使います。境界とその両隣を試すと比較の誤りが見えます。',
    [['passed?(59)', 'false'], ['passed?(60)', 'true'], ['passed?(61)', 'true']]),

  repair('消えてしまう残席', '残席数が 0 のときだけ :full を、それ以外は :open を返してください。',
    `def seats(left)
  if left = 0
    :full
  else
    :open
  end
end`,
    'left = 0', 'left == 0',
    ['条件を通るたびに left の値が変わっていないか調べます。', '代入の = と等価比較の == を区別しましょう。'],
    '代入式の値は代入した 0 です。Ruby では 0 も真として扱うため、元の条件は常に成立します。',
    [['seats(5)', ':open'], ['seats(0)', ':full']]),

  repair('広すぎる入場条件', '年齢が 6 歳以上かつ 12 歳以下なら true、範囲外なら false を返してください。',
    `def junior?(age)
  age >= 6 || age <= 12
end`,
    '||', '&&',
    ['5 歳や 13 歳のとき、左右の比較を別々に評価してみましょう。', '二つの条件を両方満たすときだけ真にする演算子を使います。'],
    '|| は片方が真なら成立します。&& にすると下限と上限の両方を守れます。',
    [['junior?(5)', 'false'], ['junior?(6)', 'true'], ['junior?(12)', 'true'], ['junior?(13)', 'false']]),

  repair('端数を失った平均', '整数 a と b の平均を、小数部分を残して返してください。',
    `def midpoint(a, b)
  ((a + b) / 2).to_f
end`,
    '((a + b) / 2).to_f', '(a + b) / 2.0',
    ['和が奇数になる例で、to_f の前の値を確認します。', '割られる数か割る数を、割り算の前に浮動小数点数にします。'],
    '整数同士の割り算で失った端数は後で変換しても戻りません。2.0 で割ると最初から小数も計算できます。',
    [['midpoint(3, 4)', '3.5'], ['midpoint(-3, 2)', '-0.5'], ['midpoint(2, 2)', '2.0']]),

  repair('余分な一周', '0 以上の整数 n を受け取り、0 から始まる連番をちょうど n 個配列に入れて返してください。',
    `def indices(n)
  (0..n).to_a
end`,
    '0..n', '0...n',
    ['n が 0 のとき、空配列が必要です。', '範囲の末尾を含めない三つのドットを使いましょう。'],
    '0..n は n も含むため n + 1 個あります。0...n の最後は n - 1 で、配列の添字にも使えます。',
    [['indices(3)', '[0, 1, 2]'], ['indices(0)', '[]'], ['indices(1)', '[0]']]),

  repair('毎回ゼロに戻る合計', '整数の配列を左から足し、各時点の累計を配列で返してください。',
    `def totals(values)
  values.map do |value|
    total = 0
    total += value
  end
end`,
    '  values.map do |value|\n    total = 0', '  total = 0\n  values.map do |value|',
    ['2 周目の先頭で total に残っているべき値は何でしょうか。', '初期化を map の手前に移して一度だけ実行します。'],
    'ブロックの外で用意した変数は繰り返しの間も値を保ちます。加算後の値が map の各要素になります。',
    [['totals([3, 4, -2])', '[3, 7, 5]'], ['totals([1, 0])', '[1, 1]'], ['totals([])', '[]']]),

  repair('最初の一人しか調べない', '配列に一つでも負の整数があれば true、なければ false を返してください。',
    `def debt?(amounts)
  amounts.each do |n|
    return n < 0
  end
  false
end`,
    'return n < 0', 'return true if n < 0',
    ['最初の数が正のとき、2 番目まで処理が進むか確かめましょう。', '負の数が見つかったときだけ return で抜けます。'],
    'each の中の return はメソッド全体を終了します。最後まで該当する数がなかったときだけ末尾の false を返します。',
    [['debt?([7, -1])', 'true'], ['debt?([0, 2])', 'false'], ['debt?([])', 'false']]),

  repair('二倍にしたのに元のまま', '各要素を 2 倍した新しい配列を返してください。',
    `def amplify(samples)
  samples.each { |n| n * 2 }
end`,
    '.each', '.map',
    ['各周で計算した値とメソッド全体の戻り値を区別します。', 'ブロックの戻り値を集めて配列を作る map を使います。'],
    'each の戻り値は元の配列です。map は計算結果を順に集めた別の配列を返します。',
    [['amplify([1, 4])', '[2, 8]'], ['amplify([-2, 0])', '[-4, 0]'], ['amplify([])', '[]']]),

  repair('空の先頭要素', '英単語の配列の先頭を大文字にして返してください。空配列なら空文字列を返します。',
    `def heading(words)
  words.first.upcase
end`,
    'words.first', '(words.first || "")',
    ['空配列で first が返す値を確認します。', 'upcase を呼ぶ前に || で代わりの文字列を用意します。'],
    '空配列の first は nil を返します。文字列に使える upcase を nil に送らないよう、先に空文字列へ置き換えます。',
    [['heading(["red", "blue"])', '"RED"'], ['heading([])', '""']]),

  repair('似ている二つのキー', 'シンボル :name に対応する値を返してください。文字列のキーが同時にある場合も区別します。',
    `def profile_name(profile)
  profile["name"]
end`,
    '["name"]', '[:name]',
    ['ハッシュのキーには値に加えて型もあります。', '二重引用符を外し、name の先頭にコロンを付けます。'],
    '文字列 "name" とシンボル :name は別のキーです。対応するキーがなければ通常のハッシュは nil を返します。',
    [['profile_name({name: "A"})', '"A"'], ['profile_name({"name" => "B", :name => "C"})', '"C"'], ['profile_name({})', 'nil']]),

  repair('false が消える設定', '設定の :sound に指定された真偽値を返してください。キーがないときだけ true を使います。',
    `def sound?(options)
  options[:sound] || true
end`,
    'options[:sound] || true', 'options.fetch(:sound, true)',
    ['キーがない場合と、値に false を指定した場合を分けます。', 'Hash の fetch はキーがないときだけ第 2 引数を返します。'],
    '|| は false も nil も右辺で補います。fetch はキーの有無を見るため、明示的な false が保たれます。',
    [['sound?({sound: false})', 'false'], ['sound?({})', 'true'], ['sound?({sound: true})', 'true']]),

  repair('並べ替えで元データが変わる', '整数の配列を受け取り、元の並びと昇順の並びを二つの配列にして返してください。',
    `def before_after(nums)
  sorted = nums.sort!
  [nums, sorted]
end`,
    'nums.sort!', 'nums.sort',
    ['sorted と nums が同じ配列を指していないか調べます。', '元の配列を変更せずに並べ替える sort を使います。'],
    'sort! は受け取った配列自体を更新します。sort で別の配列を作れば元の並びも返せます。',
    [['before_after([4, 1, 3])', '[[4, 1, 3], [1, 3, 4]]'], ['before_after([0, -1])', '[[0, -1], [-1, 0]]']]),

  repair('全行に同じ印が付く', '縦 2、横 3 のゼロの表を作り、指定された行 y と列 x の交点だけを 1 にしてください。添字は 0 始まりです。',
    `def stamp(y, x)
  grid = Array.new(2, [0, 0, 0])
  grid[y][x] = 1
  grid
end`,
    'Array.new(2, [0, 0, 0])', 'Array.new(2) { [0, 0, 0] }',
    ['別々の行に見えても、中の配列が共有されていることがあります。', 'Array.new にブロックを渡し、行ごとに新しい配列を作りましょう。'],
    '第 2 引数に配列を渡すと同じ配列への参照が各行に入ります。ブロックは要素ごとに実行されるので独立した行ができます。',
    [['stamp(0, 1)', '[[0, 1, 0], [0, 0, 0]]'], ['stamp(1, 2)', '[[0, 0, 0], [0, 0, 1]]']]),

  repair('数のつもりが辞書順', '正の整数を表す文字列の配列を、数が小さい順に並べて返してください。各要素は文字列のままです。',
    `def order_ids(ids)
  ids.sort
end`,
    'ids.sort', 'ids.sort_by { |id| id.to_i }',
    ['"10" と "2" の最初の文字だけを比べると、どちらが先でしょうか。', 'sort_by のブロックの中だけで整数へ変換しましょう。'],
    'sort_by はブロックの値で順序を決め、元の要素を並べます。これで桁数が違っても数値順になり、表記も保てます。',
    [['order_ids(["2", "10", "1"])', '["1", "2", "10"]'], ['order_ids(["11", "003"])', '["003", "11"]']]),

  repair('ゼロで割ったときの処理', '整数 a と b の整数除算の結果を返してください。b が 0 なら nil を返します。',
    `def quotient(a, b)
  a / b
rescue ArgumentError
  nil
end`,
    'ArgumentError', 'ZeroDivisionError',
    ['割る数に 0 を渡したときの例外名を読みましょう。', 'rescue で受け取る例外名を ZeroDivisionError に変えます。'],
    '整数を 0 で割ると ZeroDivisionError が発生します。対象を限定すれば別の種類の不具合を見逃さずに済みます。',
    [['quotient(10, 3)', '3'], ['quotient(4, 0)', 'nil'], ['quotient(0, 7)', '0']]),

  repair('ブロックを渡さない呼び出し', 'ブロックがあれば n を渡してその結果を返し、なければ n 自身を返してください。',
    `def transform(n)
  yield n
end`,
    'yield n', 'return n unless block_given?\n  yield n',
    ['ブロックなしで yield が実行されると何が起きるでしょうか。', 'block_given? が偽なら先に n を返しましょう。'],
    'yield はブロックがないと LocalJumpError になります。ブロックの有無を先に判定すると、呼び出し側が省略できます。',
    [['transform(5)', '5'], ['transform(4) { |x| x * x }', '16'], ['transform(1) { false }', 'false']]),

  repair('初めての品名で止まる集計', '品名のシンボルを受け取り、品名ごとの出現回数をハッシュに集計してください。',
    `def tally_items(items)
  counts = {}
  items.each { |item| counts[item] += 1 }
  counts
end`,
    'counts = {}', 'counts = Hash.new(0)',
    ['初登場の品名をキーにしたとき、加算前の値は何でしょうか。', 'Hash.new に見つからないキーの初期値として 0 を指定します。'],
    '+= では代入前に元の値を読みます。初回に nil + 1 が起きないようにすると、どの品名も 1 から数えられます。',
    [['tally_items([:tea, :bread, :tea])', '{tea: 2, bread: 1}'], ['tally_items([:rice])', '{rice: 1}'], ['tally_items([])', '{}']]),

  repair('覚えていない初期値', '作成時に与えられた温度を、後で reading から取り出せるようにしてください。',
    `class Sensor
  def initialize(value)
    reading = value
  end

  def reading
    @reading
  end
end`,
    'reading = value', '@reading = value',
    ['initialize で代入した名前と reading が読む名前に違いがあります。', 'インスタンスに値を覚えさせる変数には @ を付けます。'],
    '局所変数 reading は initialize の中だけで使えます。@reading なら同じインスタンスの他のメソッドからも読めます。',
    [['Sensor.new(22).reading', '22'], ['Sensor.new(-3).reading', '-3']]),

  repair('クラスに送った呼び出し', '長さをメートルからセンチメートルへ換算します。Unit.cm(3) のようにクラスから直接呼べるようにしてください。',
    `class Unit
  def cm(m)
    m * 100
  end
end`,
    'def cm', 'def self.cm',
    ['呼び出しの受け手は Unit.new と Unit のどちらですか。', 'クラス本体で def self.cm(m) と宣言してください。'],
    'クラス本体での self はそのクラス自身です。そこにメソッドを定義すると Unit へ直接 cm を送れます。',
    [['Unit.cm(3)', '300'], ['Unit.cm(0.5)', '50.0']]),

  repair('親に送りすぎた引数', '荷物の名前と重さを記録して、label で [名前, 重さ] を返してください。',
    `class Cargo
  def initialize(name)
    @name = name
  end
end

class Parcel < Cargo
  def initialize(name, weight)
    super
    @weight = weight
  end

  def label
    [@name, @weight]
  end
end`,
    'super', 'super(name)',
    ['親と子の initialize が受け取る引数の個数を比べます。', 'super には親に渡したい引数 name だけを明記します。'],
    '引数を書かない super は現在のメソッドに渡された引数をそのまま親に転送します。重さは子で保存し、名前だけを親に渡します。',
    [['Parcel.new("tea", 3).label', '["tea", 3]'], ['Parcel.new("book", 1).label', '["book", 1]']]),

  repair('途中で切れる探索', '昇順の整数配列から target を二分探索し、見つかれば添字、なければ nil を返してください。重複はありません。',
    `def locate(nums, target)
  lo = 0
  hi = nums.length - 1
  while lo < hi
    mid = (lo + hi) / 2
    return mid if nums[mid] == target
    if nums[mid] < target
      lo = mid + 1
    else
      hi = mid - 1
    end
  end
  nil
end`,
    'while lo < hi', 'while lo <= hi',
    ['配列の要素が一つだけのとき、比較は何回行われますか。', 'lo と hi は両方とも候補を含むので、同じ添字でも調べます。'],
    'lo == hi は一つの候補が残った状態です。調べた mid は次の範囲から除外されるため、比較を続けても必ず範囲は縮みます。',
    [['locate([6], 6)', '0'], ['locate([1, 4, 8], 8)', '2'], ['locate([2, 5], 3)', 'nil'], ['locate([], 3)', 'nil']]),

  repair('最後の区間が欠ける', '連続する同じ整数を [値, 個数] にまとめ、順番どおり並べてください。空配列は空配列のままです。',
    `def runs(values)
  return [] if values.empty?
  groups = []
  prev = values.first
  count = 0
  values.each do |value|
    if value != prev
      groups << [prev, count]
      prev = value
      count = 0
    end
    count += 1
  end
  groups
end`,
    '  groups\nend', '  groups << [prev, count]\n  groups\nend',
    ['値が一度も変わらない配列で、groups に追加される回数を追います。', '繰り返しの後にも一度、最後の [prev, count] を追加します。'],
    '値の変化を合図に前の区間を保存すると、最後の区間には合図が来ません。繰り返しを抜けてから残りを保存します。',
    [['runs([3, 3, 2, 3])', '[[3, 2], [2, 1], [3, 1]]'], ['runs([7, 7])', '[[7, 2]]'], ['runs([])', '[]']])
];

// Each step of the courier game can also be played as a standalone lesson.
function game(title, problem, signature, body, hints, explanation, cases) {
  const method = code => `def ${signature}\n  ${code}\nend`;
  return {
    title: '月の郵便船 · ' + title, problem, starter: method('# ここに処理を書きます\n  nil'),
    hints, solution: method(body), explanation, cases
  };
}

export const games = [
  game('操縦キー', '月の郵便船で手紙を届けます。まず操作を移動量に変換しましょう。:left は -1、:right は 1、それ以外は 0 を返してください。',
    'thrust(key)',
    `case key
  when :left then -1
  when :right then 1
  else 0
  end`,
    ['一度の入力で左へ 1、右へ 1、または停止のどれかです。', 'case key の二つの when で左右を選び、else に停止を書きます。'],
    '操作を数値に変換しておけば、位置に移動量を足すだけで船を動かせます。未対応のキーを押しても移動しません。',
    [['thrust(:right)', '1'], ['thrust(:left)', '-1'], ['thrust(:wait)', '0'], ['thrust(:other)', '0']]),

  game('航路の端', '航路は 0 から 5 の 6 マスです。位置 x に移動量 dx（-1、0、1 のいずれか）を加えた位置を返してください。端を越える場合はその場に留まります。',
    'move_ship(x, dx)',
    `next_x = x + dx
  return x if next_x < 0 || next_x > 5
  next_x`,
    ['まず次の位置を候補として計算します。', '候補が 0 より小さいか 5 より大きければ、元の位置 x を返します。'],
    '移動できるかを調べてから位置を確定します。範囲の両端 0 と 5 に着くこと自体は許します。',
    [['move_ship(0, -1)', '0'], ['move_ship(4, 1)', '5'], ['move_ship(5, 1)', '5'], ['move_ship(2, -1)', '1']]),

  game('燃料計', '移動も待機も 1 ターンに燃料を 1 消費します。残量 fuel から turns ターン後の残量を求め、燃料が尽きたら 0 を返してください。引数はどちらも 0 以上の整数です。',
    'fuel_left(fuel, turns)',
    '[fuel - turns, 0].max',
    ['燃料が足りるときは単純な引き算です。', '引き算の結果と 0 を並べ、大きい方を選びます。'],
    'max を使って残量の下限を 0 にすると、長い操作記録を渡しても負の残量になりません。',
    [['fuel_left(8, 3)', '5'], ['fuel_left(3, 3)', '0'], ['fuel_left(1, 4)', '0'], ['fuel_left(7, 0)', '7']]),

  game('手紙の受け取り', '2 番のマスは郵便局です。移動前に手紙を持っていたかを表す真偽値 loaded と、移動後の位置 x から、手紙を持っているかを返してください。一度拾った手紙は持ち続けます。',
    'pickup(loaded, x)',
    'loaded || x == 2',
    ['すでに手紙があれば、郵便局を離れても true のままです。', '以前から持っている条件と、今郵便局に着いた条件を || でつなぎます。'],
    '以前の状態も入力に含めると、過去に通った場所を全て記録せずに手紙の有無を更新できます。',
    [['pickup(false, 2)', 'true'], ['pickup(false, 3)', 'false'], ['pickup(true, 4)', 'true']]),

  game('配達先の灯台', '灯台は 5 番のマスです。位置 x が灯台で、かつ手紙を持っているときだけ配達成功です。真偽値を返してください。',
    'delivered?(x, loaded)',
    'x == 5 && loaded',
    ['灯台に着いても、手紙がなければ配達できません。', '位置の比較と手紙の有無を && でつなぎます。'],
    '成功条件だけを独立したメソッドにすると、燃料や得点を考えずに配達の判定を試せます。',
    [['delivered?(5, true)', 'true'], ['delivered?(5, false)', 'false'], ['delivered?(4, true)', 'false']]),

  game('文字で描く航路', '6 マスを左から一行の文字列で描きます。空きマスは .、2 番の郵便局は P、5 番の灯台は L、位置 x の船は S を使います。船が建物に重なるときは船を優先してください。',
    'draw_route(x)',
    `cells = Array.new(6, ".")
  cells[2] = "P"
  cells[5] = "L"
  cells[x] = "S"
  cells.join`,
    ['6 要素の配列を用意し、各記号を対応する添字に入れます。', 'S を最後に書き込み、join で区切りなしの一行にします。'],
    '先に背景、次に建物、最後に船を置くと、位置が重なっても船が見えます。毎回描き直すので船が去った建物も元に戻ります。',
    [['draw_route(0)', '"S.P..L"'], ['draw_route(2)', '"..S..L"'], ['draw_route(5)', '"..P..S"']]),

  game('燃料ボーナス', '配達成功なら基本点 100 に残った燃料 1 あたり 10 点を加えます。配達に失敗した場合は残量に関係なく 0 点です。成功したかを表す真偽値 success と残量 fuel から得点を返してください。',
    'delivery_score(success, fuel)',
    `return 0 unless success
  100 + fuel * 10`,
    ['成功と失敗のうち、計算が要らない方を先に処理します。', 'unless success で 0 を返してから、残量を使って得点を計算します。'],
    '先に失敗の場合を除けば、基本点もボーナスも成功したときにだけ加算されます。',
    [['delivery_score(true, 4)', '140'], ['delivery_score(true, 0)', '100'], ['delivery_score(false, 3)', '0']]),

  game('最後の一滴', 'ターン終了時の状態を返します。5 番で手紙があれば :won、それ以外で燃料が 0 なら :lost、まだ続くなら :flying です。最後の燃料で配達した場合も成功とします。',
    'flight_status(x, loaded, fuel)',
    `return :won if x == 5 && loaded
  return :lost if fuel == 0
  :flying`,
    ['成功と燃料切れが同時に起きたとき、どちらを優先するか決めます。', '成功を先に return してから燃料を調べ、どちらでもなければ :flying を返します。'],
    '条件の順序もルールの一部です。成功を先に判定することで最後の一滴での配達が認められます。',
    [['flight_status(5, true, 0)', ':won'], ['flight_status(5, false, 0)', ':lost'], ['flight_status(3, true, 2)', ':flying']]),

  game('一つのターン', '飛行中の状態 [位置, 手紙の有無, 燃料] と移動量 dx（-1、0、1）から次の状態を返します。位置は 0〜5 の端で止まり、2 番で手紙を拾って保持します。待機や端での足止めでも燃料は 1 減ります。開始時の燃料は 1 以上です。',
    'fly_turn(state, dx)',
    `x, loaded, fuel = state
  x += dx if (0..5).include?(x + dx)
  loaded = true if x == 2
  [x, loaded, fuel - 1]`,
    ['配列の三つの値にそれぞれ名前を付け、位置、手紙、燃料の順に更新しましょう。', '移動先が 0..5 の範囲なら位置を更新します。その後で 2 番か調べ、最後に燃料を減らします。'],
    '手紙は移動後の位置で拾います。位置を変えられない場合にも燃料を減らすため、引き算は移動の条件の外に置きます。',
    [['fly_turn([1, false, 5], 1)', '[2, true, 4]'], ['fly_turn([2, true, 3], -1)', '[1, true, 2]'],
      ['fly_turn([0, false, 2], -1)', '[0, false, 1]'], ['fly_turn([3, true, 1], 0)', '[3, true, 0]']]),

  game('航海のリプレイ', '0 番から手紙なし、燃料 7 で出発します。moves 内の移動量（-1、0、1）を順に処理します。位置は 0〜5 の範囲で動き、2 番で手紙を拾い、燃料は毎回 1 減ります。5 番に手紙を届けたらすぐに 100 + 残量 × 10 点を返し、配達前に燃料か操作が尽きたら 0 点を返してください。',
    'replay(moves)',
    `x = 0
  loaded = false
  fuel = 7
  moves.each do |dx|
    x += dx if (0..5).include?(x + dx)
    loaded = true if x == 2
    fuel -= 1
    return 100 + fuel * 10 if x == 5 && loaded
    break if fuel == 0
  end
  0`,
    ['各ターンで位置を更新し、手紙を拾い、燃料を減らします。配達後の操作は無視してください。', 'each の中で配達に成功したら return し、その後に燃料切れを判定します。ループを抜けたら 0 点です。'],
    '一連の入力を配列で表すと、同じ航海を何度も再現できます。最短経路、燃料ぴったり、操作不足、時間切れを試してルールを確認しましょう。',
    [['replay([1, 1, 1, 1, 1, -1])', '120'], ['replay([-1, 1, 1, 0, 1, 1, 1])', '100'],
      ['replay([1, 1, 1])', '0'], ['replay([0, 0, 0, 1, 1, 1, 1, 1])', '0']])
];
