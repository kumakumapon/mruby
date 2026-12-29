import { route } from './star-route.js';
// Only list APIs used by the examples, not every gem linked into the build.
import { activeGems } from './gems.js';

const grammar = [
  {
    id: 'if', title: '条件分岐 · if / else',
    keywords: '条件式 比較 判定 もし 分岐',
    description: '点数が 60 以上なら合格です。score の値を変えて、どちらの枝を通るか確かめます。',
    source: `score = 72
if score >= 60
  puts "合格"
else
  puts "再挑戦"
end`,
    expected: '合格\n', line: 2, variables: ['score']
  },
  {
    id: 'while', title: '反復 · while',
    keywords: '繰り返し くり返し ループ 加算 合計',
    description: '1 から 3 までの数を順に加えます。続行するたびに合計が 1、3、6 と変わります。',
    source: `n = 1
total = 0
while n <= 3
  total += n
  n += 1
end
puts total`,
    expected: '6\n', line: 5, variables: ['n', 'total']
  },
  {
    id: 'method', title: 'メソッド · def',
    keywords: '関数 引数 戻り値 呼び出し 定義 return',
    description: '単価と個数を引数にして金額を返します。メソッドの最後に評価した式が戻り値になります。',
    source: `def subtotal(price, count)
  price * count
end

puts subtotal(120, 3)`,
    expected: '360\n', line: 2, variables: ['price', 'count']
  },
  {
    id: 'block', title: 'ブロック · map',
    keywords: 'do end 配列 反復 繰り返し Array#map Enumerable#map',
    description: '配列の各要素をブロックで 2 倍にし、新しい配列を作ります。n は 2、3、5 の順で渡されます。',
    source: `numbers = [2, 3, 5]
doubled = numbers.map do |n|
  n * 2
end
puts doubled.join(", ")`,
    expected: '4, 6, 10\n', line: 3, variables: ['n']
  },
  {
    id: 'lambda', title: 'ラムダ · lambda',
    keywords: 'ブロック 無名関数 Proc#call ->',
    description: 'ラムダを変数に入れ、call で呼び出します。ラムダの外で決めた倍率も使えます。',
    source: `factor = 3
scale = ->(n) { n * factor }
result = scale.call(7)
puts result`,
    expected: '21\n', line: 4, variables: ['factor', 'result']
  },
  {
    id: 'class', title: 'クラス · class',
    keywords: 'インスタンス オブジェクト 初期化 initialize new メソッド',
    description: 'Counter.new で初期値を渡し、インスタンス変数に保存します。add は加算後の値を返します。',
    source: `class Counter
  def initialize(value)
    @value = value
  end

  def add(step)
    @value += step
  end
end

counter = Counter.new(10)
puts counter.add(2)`,
    expected: '12\n', line: 7, variables: ['step']
  },
  {
    id: 'module', title: 'モジュール · module',
    keywords: '名前空間 自作ライブラリ メソッド self',
    description: '長さの変換を Units にまとめます。self.cm と定義すると Units.cm で呼び出せます。',
    source: `module Units
  def self.cm(meters)
    meters * 100
  end
end

puts Units.cm(3)`,
    expected: '300\n', line: 3, variables: ['meters']
  },
  {
    id: 'rescue', title: '例外処理 · rescue',
    keywords: 'エラー 例外 捕捉 raise begin ensure ArgumentError',
    description: '個数が 0 なら例外を投げ、rescue で受け取ります。ensure は例外の有無にかかわらず動きます。',
    source: `count = 0
begin
  raise ArgumentError, "個数を指定" if count == 0
  puts 120 / count
rescue ArgumentError => error
  puts error.message
ensure
  puts "終了"
end`,
    expected: '個数を指定\n終了\n', line: 6, variables: ['error']
  }
];

const libraries = [
  route,
  {
    id: 'orbit', title: 'Canvas · 図形を動かす', graphics: true,
    keywords: 'グラフィックス キー 移動 円 効果音',
    description: '新しい作業領域で開くと Canvas が選ばれます。矢印を押し続けて円を動かし、X で色を変更、Q で終了します。',
    source: `Screen.open(480, 300)
x, y = 240, 150
color = "#57e2cb"
Screen.loop do
  break if Input.pressed?("q")
  x -= 4 if Input.down?(:left) && x > 24
  x += 4 if Input.down?(:right) && x < 456
  y -= 4 if Input.down?(:up) && y > 62
  y += 4 if Input.down?(:down) && y < 278
  if Input.pressed?("x")
    color = color == "#57e2cb" ? "#ff956b" : "#57e2cb"
    Terminal.beep(660, 90)
  end
  Screen.clear("#10182b")
  Screen.text(18, 16, "MOVE   /   矢印で移動    X  色    Q  終了")
  Screen.rect(8, 46, 464, 246, "#1e3048")
  Screen.circle(x, y, 16, color)
  Screen.circle(x - 5, y - 5, 4, :white)
end`,
    expected: '青緑色の円が矢印の方向に動きます。', line: 4, variables: ['x', 'y', 'color']
  },
  {
    id: 'maze', title: 'Canvas · 星を探す迷路', graphics: true,
    keywords: 'グラフィックス 迷路探索 画像 PNG ゲーム',
    description: '矢印を一度押すと一歩進みます。壁を避けて星を目指しましょう。星の画像は Base64 で埋め込んだ PNG です。Q で終了します。',
    source: `Screen.open(416, 336)
star = "iVBORw0KGgoAAAANSUhEUgAAAAcAAAAHCAYAAADEUlfTAAAAJklEQVR4nGNgQAL/L4f9Z8AGQBIwjFUQHeNUgFc3hiQ6G6cLQeIAtgFVHsMfH+sAAAAASUVORK5CYII="
map = [
  "#############",
  "#...#.......#",
  "###.#.#####.#",
  "#...#...#...#",
  "#.#####.#.###",
  "#.....#.#...#",
  "#.###.#.###.#",
  "#...#.......#",
  "#############"
]
x, y = 1, 1
steps = 0
Screen.loop(30) do
  break if Input.pressed?("q")
  dx, dy = 0, 0
  if Input.pressed?(:up)
    dy = -1
  elsif Input.pressed?(:down)
    dy = 1
  elsif Input.pressed?(:left)
    dx = -1
  elsif Input.pressed?(:right)
    dx = 1
  end
  if (dx != 0 || dy != 0) && map[y+dy][x+dx] == "."
    x += dx
    y += dy
    steps += 1
  end
  Screen.clear("#10182b")
  map.each_with_index do |row, j|
    row.size.times do |i|
      Screen.rect(i*32+1, j*32+1, 30, 30, "#355790") if row[i] == "#"
    end
  end
  Screen.image(322, 226, star, 4)
  Screen.circle(x*32+16, y*32+16, 11, "#57e2cb")
  if x == 10 && y == 7
    Terminal.beep(880, 200)
    Screen.text(16, 302, "GOAL!   #{steps} 歩", "#ffd356", 20)
    break
  end
  Screen.text(16, 302, "矢印で移動    Q 終了    #{steps} 歩")
end`,
    expected: '青い迷路と星、歩数を表示します。', line: 15, variables: ['map', 'x', 'y']
  },
  {
    id: 'waves', title: 'Canvas · 三角関数のグラフ', graphics: true,
    keywords: 'グラフィックス 数学 グラフ 関数 正弦 余弦 Math.sin Math.cos',
    gems: ['mruby-math'], alternative: 'orbit',
    description: '角度をラジアンに変換し、隣り合う点を直線でつなぎます。振幅や周期を変更してみましょう。',
    source: `Screen.open(560, 320)
Screen.clear("#10182b")
amp = 100
Screen.text(24, 15, "sin(x)", "#57e2cb", 20)
Screen.text(112, 15, "cos(x)", "#ff956b", 20)
9.times do |i|
  x = 24 + 64*i
  Screen.line(x, 48, x, 284, "#334965")
end
Screen.line(24, 168, 536, 168, "#a1b4cd")
512.times do |i|
  x = 24 + i
  a = i * Math::PI / 128
  b = (i+1) * Math::PI / 128
  Screen.line(x, 168-amp*Math.sin(a), x+1, 168-amp*Math.sin(b), "#57e2cb")
  Screen.line(x, 168-amp*Math.cos(a), x+1, 168-amp*Math.cos(b), "#ff956b")
end
Screen.text(22, 290, "0")
Screen.text(268, 290, "2π")
Screen.text(522, 290, "4π")`,
    expected: '正弦波を青緑、余弦波をオレンジで描きます。', line: 4, variables: ['amp']
  },
  {
    id: 'frames', title: '対話モード · 30 FPS と効果音',
    keywords: 'フレーム ゲーム 同時押し 仮想パッド リプレイ Terminal.wait_frame',
    description: '対話モードで左右を押し続けて移動します。X を押すと色が変わります。画面設定で効果音を有効にすると音も鳴ります。Q で終了します。',
    source: `x = 4
color = :green
if Object.const_defined?(:Terminal)
  loop do
    Terminal.wait_frame(30)
    break if Terminal.key_pressed?("q")
    x -= 1 if Terminal.key_down?(:left) && x > 0
    x += 1 if Terminal.key_down?(:right) && x < 9
    if Terminal.key_pressed?("x")
      color = color == :green ? :yellow : :green
      Terminal.beep(660, 80)
    end
    Terminal.clear
    Terminal.draw(x, 1, "@", color)
    Terminal.refresh
  end
else
  puts " " * x + "@"
end`,
    expected: '    @\n', line: 3, variables: ['x', 'color']
  },
  {
    id: 'terminal', title: '対話モード · キーで移動',
    keywords: 'ターミナル 操作 リアルタイム ゲーム ANSI Terminal.read_key',
    description: 'コンソールの「対話モード」をオンにして実行します。左右の矢印キーで @ を移動し、q で終了します。通常実行では開始位置だけを表示します。',
    source: `x = 5
loop do
  line = "." * x + "@" + "." * (10 - x)
  unless Object.const_defined?(:Terminal)
    puts line
    break
  end
  print "\\e[H", line
  key = Terminal.read_key
  break if key == "q"
  x -= 1 if key == "\\e[D" && x > 0
  x += 1 if key == "\\e[C" && x < 10
end`,
    expected: '.....@.....\n', line: 4, variables: ['line']
  },
  {
    id: 'array', title: 'Array · 重複を除く',
    keywords: '配列 Array#uniq Array#join 重複排除 一意',
    description: 'uniq は各値が最初に現れた順序を保ちます。元の配列と作り直した配列の要素数を比べてみます。',
    gems: ['mruby-array-ext'], alternative: 'block',
    source: `colors = ["青", "空", "青"]
unique = colors.uniq
puts unique.join("・")`,
    expected: '青・空\n', line: 3, variables: ['colors', 'unique']
  },
  {
    id: 'hash', title: 'Hash · キーで検索',
    keywords: 'ハッシュ 連想配列 辞書 Hash#fetch シンボル デフォルト 既定値',
    description: 'fetch の第 2 引数はキーが見つからないときの値です。:pear を :apple に変えて比べます。',
    gems: ['mruby-hash-ext'], alternative: 'if',
    source: `stock = { apple: 3, orange: 5 }
count = stock.fetch(:pear, 0)
puts count`,
    expected: '0\n', line: 3, variables: ['stock', 'count']
  },
  {
    id: 'enumerable', title: 'Enumerable · 抽出と合計',
    keywords: '列挙 配列 ブロック Enumerable#select Enumerable#sum フィルター 集計 偶数',
    description: 'select で条件に合う要素を選び、sum で合計します。ここでは偶数だけを足します。',
    gems: ['mruby-enum-ext'], alternative: 'while',
    source: `items = [1, 2, 3, 4]
evens = items.select { |n| n % 2 == 0 }
total = evens.sum
puts total`,
    expected: '6\n', line: 4, variables: ['evens', 'total']
  },
  {
    id: 'math', title: 'Math · 平方根',
    keywords: '数学 計算 ルート Math.sqrt 浮動小数点',
    description: '正方形の面積から一辺の長さを求めます。sqrt は答えが整数になるときも浮動小数点数を返します。',
    gems: ['mruby-math'], alternative: 'method',
    source: `area = 25
side = Math.sqrt(area)
puts side`,
    expected: '5.0\n', line: 3, variables: ['area', 'side']
  },
  {
    id: 'set', title: 'Set · 集合',
    keywords: '集合 重複 要素数 Set.new Set#size',
    description: 'Set は同じ値を一つだけ保持します。値を三つ渡しても、異なる値は二つです。',
    gems: ['mruby-set'], alternative: 'array',
    source: `numbers = Set.new([1, 1, 2])
size = numbers.size
puts size`,
    expected: '2\n', line: 3, variables: ['size']
  },
  {
    id: 'regexp', title: 'Regexp · 正規表現',
    keywords: '文字列 パターン 一致 検索 マッチ Regexp#match?',
    description: '文字列にパターンが含まれるかを真偽値で受け取ります。text を変えて一致しない場合も試せます。',
    gems: ['mruby-regexp'], alternative: 'if',
    source: `text = "mruby"
found = /mruby/.match?(text)
puts found`,
    expected: 'true\n', line: 3, variables: ['text', 'found']
  },
  {
    id: 'geometry', title: 'Geometry · 2 ファイルで計算',
    keywords: '自作ライブラリ 複数ファイル モジュール 図形 数学 三平方の定理 平方根 デバッグ Geometry.distance',
    description: '原点からの距離を lib/geometry.rb で求めます。main.rb:3 から 2 回呼ばれ、squared は 25、169 の順に変わります。',
    gems: ['mruby-math'], alternative: 'module',
    library: {
      path: 'lib/geometry.rb',
      source: `module Geometry
  def self.distance(x, y)
    squared = x * x + y * y
    Math.sqrt(squared)
  end
end`
    },
    source: `pairs = [[3, 4], [5, 12]]
pairs.each do |x, y|
  value = Geometry.distance(x, y)
  puts value
end`,
    expected: '5.0\n13.0\n', line: 4, variables: ['x', 'y', 'squared']
  },
  {
    id: 'require_relative', title: 'require_relative · ファイルの読み込み',
    keywords: 'require 外部ファイル 自作ライブラリ',
    description: 'この環境は実行中にファイルを探して読み込めません。代わりに lib のファイルをタブの順に一度ずつ読み込み、最後に main.rb を実行します。',
    unsupported: true, alternative: 'geometry'
  },
  {
    id: 'file', title: 'File.read · ファイルの読み取り',
    keywords: 'IO ファイル入力 外部ファイル',
    description: 'ブラウザーから端末のファイルを直接読むことはできません。配列にデータを書いて試すか、標準入力に貼り付けて gets で読み取れます。',
    unsupported: true, alternative: 'array'
  }
];

function prepare({ source, library, gems = [], ...entry }, category) {
  const missing = gems.filter(gem => !activeGems.includes(gem));
  const files = [];
  if (library) files.push({ ...library, breakpoints: [entry.line] });
  if (source) files.push({ path: 'main.rb', source, breakpoints: library ? [] : [entry.line] });
  return { ...entry, category, files, gems, missing, available: !entry.unsupported && !missing.length };
}

export const examples = [
  ...grammar.map(entry => prepare(entry, '文法')),
  ...libraries.map(entry => prepare(entry, 'ライブラリ'))
];
