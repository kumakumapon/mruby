// Each pair is run by the build in the same mruby VM configuration as the lessons.
export const guides = new Map([
  ['SyntaxError', ['文の区切りや括弧の対応を確認しましょう。エラーの行の直前で、引用符や end が抜けていることもあります。',
    'puts (2 + 3', 'puts (2 + 3)']],
  ['NoMethodError', ['この値には指定したメソッドがありません。ドットの左側の値と型、メソッド名のつづりを確認しましょう。',
    'puts 3.upcase', 'puts "abc".upcase']],
  ['NameError', ['名前が見つかりません。定義する位置や大文字と小文字、別ファイルなら読み込み順を確認しましょう。',
    'puts Total', 'Total = 3\nputs Total']],
  ['ArgumentError', ['引数の数や値がメソッドの条件と合っていません。呼び出しと定義を見比べてみましょう。',
    'def twice(x) = x * 2\nputs twice()', 'def twice(x) = x * 2\nputs twice(4)']],
  ['TypeError', ['処理に必要な型と渡された値の型が異なります。値を p で表示し、必要に応じて型を変換します。',
    'puts "点数 " + 5', 'puts "点数 " + 5.to_s']],
  ['ZeroDivisionError', ['整数を 0 で割っています。割り算や余りを求める前に、割る数が 0 の場合を分けます。',
    'n = 0\nputs 12 / n', 'n = 0\nputs(n == 0 ? "計算不可" : 12 / n)']],
  ['IndexError', ['指定した位置に要素がありません。先頭は 0 です。要素数を調べてから位置を選びましょう。',
    'puts [3, 5].fetch(2)', 'puts [3, 5].fetch(1)']],
  ['KeyError', ['指定したキーが見つかりません。文字列とシンボルは別のキーです。keys で一覧を確認できます。',
    'puts({a: 1}.fetch("a"))', 'puts({a: 1}.fetch(:a))']],
  ['FrozenError', ['変更できない状態のオブジェクトです。変更する必要があれば dup で複製してから操作します。',
    'a = [1].freeze\na << 2', 'a = [1].freeze\np(a.dup << 2)']],
  ['LocalJumpError', ['ブロックや戻り先が必要な場所です。yield に対応するブロックや return の位置を確認しましょう。',
    'def show\n  yield 3\nend\nshow', 'def show\n  yield 3\nend\nshow { |x| puts x }']],
  ['StopIteration', ['列挙できる値が残っていません。next を呼ぶ回数を調べるか、最後まで処理するなら each を使います。',
    '[].each.next', '[].each { |x| puts x }']],
  ['RangeError', ['値が処理できる範囲を外れました。渡せる最小値・最大値を確認しましょう。chr で文字に変換できる番号にも範囲があります。',
    'puts (-1).chr', 'puts 65.chr']],
  ['FloatDomainError', ['無限大や数値でない値を整数に変換しようとしました。計算の途中で 0.0 で割っていないか確認しましょう。',
    'Float::INFINITY.round', 'x = Float::INFINITY\nputs x.round if x.finite?']],
  ['Math::DomainError', ['数学関数に扱えない値を渡しました。実数の平方根なら 0 以上、対数なら正の値かを確認しましょう。',
    'puts Math.sqrt(-1)', 'x = -1\nputs Math.sqrt(x) if x >= 0']],
  ['FiberError', ['ファイバーの状態を確認しましょう。すでに終了したファイバーを再開することはできません。',
    'f = Fiber.new { 1 }\nf.resume\nf.resume', 'f = Fiber.new { 1 }\nf.resume\nf.resume if f.alive?']],
  ['UncaughtThrowError', ['throw の飛び先が見つかりません。同じタグの catch ブロックの中で呼び出しましょう。',
    'throw(:done, 1)', 'catch(:done) { throw(:done, 1) }']],
  ['NotImplementedError', ['この環境では利用できない機能です。API の制約を確認してください。例えば module_eval にはブロックを渡します。',
    'Module.new.module_eval("def x; end")', 'Module.new.module_eval { def x; end }']],
  ['RegexpError', ['正規表現の書き方に誤りがあります。文字の集合を示す角括弧やグループの丸括弧が対になっているか確認しましょう。',
    'Regexp.new("[")', 'Regexp.new("[abc]")']],
  ['RuntimeError', ['処理中に例外が発生しました。メッセージと raise の条件を確認し、そのときの値を調べましょう。',
    'n = -1\nraise "negative" if n < 0', 'n = 3\nraise "negative" if n < 0']]
]);

export function errorHelp(kind, jump) {
  const guide = document.createElement('details');
  guide.className = 'error-help';
  const label = document.createElement('summary');
  label.textContent = '日本語で解説 · ' + kind;
  guide.append(label);
  const [message, before, after] = guides.get(kind) || [
    '例外の種類とメッセージを確認し、該当行の直前で引数や変数の値を p で表示してみましょう。'
  ];
  guide.append(message);
  if (jump) {
    const button = document.createElement('button');
    button.textContent = '該当行へ';
    button.onclick = jump;
    guide.append(button);
  }
  if (before) {
    for (const [name, source] of [['例外を再現するコード', before], ['修正例', after]]) {
      const sample = document.createElement('details');
      const title = document.createElement('summary');
      title.textContent = name;
      const code = document.createElement('code');
      code.textContent = source;
      sample.append(title, code);
      guide.append(sample);
    }
  }
  return guide;
}
