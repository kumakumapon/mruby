// Keep the surrounding program visible while the learner fills in one part.
function fill(title, problem, template, answer, first, second, explanation, ...cases) {
  const code = body => template.replace('___', body);
  return {
    title, problem, starter: code('nil # ここを書き換えます'), hints: [first, second],
    solution: code(answer), explanation, cases
  };
}

function method(title, problem, signature, answer, first, second, explanation, ...examples) {
  const name = signature.split('(')[0];
  const cases = examples.map(([args, value]) => [name + '(' + args + ')', value]);
  return fill(title, problem, 'def ' + signature + '\n  ___\nend', answer, first, second, explanation, ...cases);
}

export const basics = [
  // Values and expressions
  method('最初の文字列', 'def と end の間の nil を書き換え、いつでも文字列「こんにちは」を返しましょう。name はまだ使いません。',
    'hello(name)', '"こんにちは"',
    '文字列は二重引用符で囲みます。', '「」の部分を " に置き換えます。',
    'メソッドは最後に計算した値を返します。puts は画面に表示して nil を返すので、ここでは文字列だけを書きます。',
    ['"Yui"', '"こんにちは"'], ['""', '"こんにちは"']),
  method('引数を返す', '受け取った value をそのまま返します。数値も文字列も渡されます。',
    'echo(value)', 'value',
    '丸括弧の中の名前が引数です。', '引用符を付けずに引数の名前を書きます。',
    '呼び出すたびに引数の値が変わります。"value" は常に同じ文字列です。',
    ['42', '42'], ['"青"', '"青"']),
  method('個数を倍にする', '一箱に n 個入ったお菓子が二箱あります。全部で何個でしょう。',
    'double(n)', 'n * 2',
    '掛け算の記号は * です。', '左に n、右に箱の数を置きます。',
    '整数同士を掛けると整数が返ります。0 個のときも同じ式が使えます。',
    ['4', '8'], ['0', '0'], ['21', '42']),
  method('次の整理番号', '整理番号 number の次の番号を整数で返します。',
    'successor(number)', 'number + 1',
    '番号は一つずつ増えます。', '足し算には + を使います。',
    'number + 1 は新しい値を作ります。元の変数に代入し直す必要はありません。',
    ['0', '1'], ['99', '100']),
  method('チケットの合計', '大人は 500 円、子どもは 200 円です。それぞれの人数から合計金額を返します。',
    'tickets(adults, kids)', '500 * adults + 200 * kids',
    'まず種類別に料金を求めます。', '二つの掛け算を + でつなぎます。',
    '掛け算は足し算より先に計算されるので、人数に応じた料金が足されます。',
    ['2, 1', '1200'], ['0, 3', '600']),
  method('満員の車の台数', '人数 people を 4 人ずつ車に乗せます。満員になる台数だけを返します。',
    'full_cars(people)', 'people / 4',
    '人数を定員で割ります。', 'どちらも整数のまま / で割ります。',
    '整数の割り算は小数部分を負の無限大側に丸めます。正の人数では端数を切り捨てた台数が求まります。',
    ['11', '2'], ['12', '3'], ['1', '0']),
  method('分けた残り', '飴 n 個を 3 人で同じ数ずつ分けたときに残る個数を返します。',
    'leftover(n)', 'n % 3',
    'ほしいのは商ではなく余りです。', '余りの演算子は % です。',
    '3 の倍数なら余りは 0 です。3 個未満でも同じ式が使えます。',
    ['8', '2'], ['9', '0'], ['1', '1']),
  method('小数を含む平均', '二つの整数の平均を、小数部分も残して返します。',
    'mean(a, b)', '(a + b) / 2.0',
    '先に足し算をするため括弧を使います。', '2 の代わりに 2.0 で割ります。',
    '割る側を浮動小数点数にすると、合計が奇数のときにも 0.5 が残ります。',
    ['2, 3', '2.5'], ['-4, 1', '-1.5']),
  method('途中の値に名前を付ける', '縦 h、横 w の長方形の周囲の長さを返します。縦と横の和を変数に入れてみましょう。',
    'perimeter(h, w)', 'half = h + w\n  half * 2',
    '縦と横がそれぞれ二辺あります。', 'half = h + w と書いて次の行で half を倍にします。',
    '= は計算した値に名前を付ける代入です。この half はこのメソッド内だけで使えます。',
    ['2, 5', '14'], ['3, 3', '12']),
  method('立方体の体積', '一辺が side の立方体の体積を返します。',
    'volume(side)', 'side ** 3',
    '同じ値を三つ掛けます。', '累乗には ** が使えます。',
    '** の右の 3 は指数です。side * side * side と同じ値になります。',
    ['2', '8'], ['5', '125']),
  method('代入で残額を更新', '所持金 balance から cost を払い、さらに 10 円の還元を受けた後の残額を返します。',
    'cashback(balance, cost)', 'balance -= cost\n  balance += 10',
    '二つの操作を上から順番に書きます。', '減らすときは -=、増やすときは += が使えます。',
    'balance -= cost は balance = balance - cost の略です。最後の代入式も値を返します。',
    ['500, 320', '190'], ['100, 100', '10']),
  method('秒数を分と秒に分解', '合計秒数を [分, 残りの秒] の形で返します。1 分は 60 秒です。',
    'split_time(seconds)', '[seconds / 60, seconds % 60]',
    '分は商、残りの秒は余りです。', '[ ] の中に二つの式をカンマで区切って並べます。',
    '角括弧で配列を作ると、一つの戻り値に複数の値をまとめられます。',
    ['125', '[2, 5]'], ['60', '[1, 0]'], ['7', '[0, 7]']),

  // Predicates and branches
  method('合格ライン', '60 点以上なら true、それ以外なら false を返します。',
    'pass?(score)', 'score >= 60',
    '境界の 60 点も合格です。', '以上は >= で表します。',
    '比較式そのものが真偽値を返します。末尾に ? を付けると判定用のメソッドだと分かります。',
    ['59', 'false'], ['60', 'true'], ['98', 'true']),
  method('暗証番号の一致', '二つの文字列が完全に一致したときだけ true を返します。先頭の 0 も区別します。',
    'same_pin?(input, saved)', 'input == saved',
    '数値に変換すると先頭の 0 が消えます。', '等しいかは == で比較します。',
    '文字列の == は内容を比較します。= を一つだけ書くと代入になります。',
    ['"007", "7"', 'false'], ['"123", "123"', 'true']),
  method('営業時間の範囲', '時刻 hour が 9 時以上かつ 17 時未満なら true を返します。',
    'open_now?(hour)', 'hour >= 9 && hour < 17',
    '開店時刻と閉店時刻を別々に判定します。', '両方を満たす条件は && でつなぎます。',
    '&& は左が真のときだけ右を調べます。9 と 17 の境界をそれぞれ試してください。',
    ['8', 'false'], ['9', 'true'], ['17', 'false']),
  method('週末の判定', '月曜が 1、日曜が 7 の曜日番号です。土曜か日曜なら true を返します。',
    'weekend?(day)', 'day == 6 || day == 7',
    '土曜は 6 です。', '二つの比較式を || でつなぎます。',
    '|| はどちらか一方が真なら成立します。day == 6 || 7 と書くと右辺は整数になってしまいます。',
    ['5', 'false'], ['6', 'true'], ['7', 'true']),
  method('スイッチを反転', '真偽値 on を逆にした真偽値を返します。',
    'toggle(on)', '!on',
    '真と偽を入れ替える操作は否定です。', '引数の前に ! を書きます。',
    '! は後ろの式を条件として読み、その判定を反転します。',
    ['true', 'false'], ['false', 'true']),
  method('奇数を見つける', '負の整数も含め、n が奇数なら true を返します。',
    'odd_number?(n)', 'n % 2 != 0',
    '偶数を 2 で割った余りは 0 です。', '等しくないことを != で調べます。',
    '余りが 0 以外かを調べれば、負数でも奇数を選べます。整数の odd? も同じ判定をします。',
    ['-3', 'true'], ['0', 'false'], ['8', 'false']),
  method('未設定とオフを区別', '値が nil のときだけ true を返します。false は設定済みとして扱います。',
    'unset?(value)', 'value.nil?',
    'if の条件では nil と false が同じ扱いになります。', '値に .nil? を付けて呼び出します。',
    'nil? は nil 自身だけで真になります。0 や空文字列も未設定にはなりません。',
    ['nil', 'true'], ['false', 'false'], ['0', 'false']),
  method('名前の既定値', '名前が nil なら "ゲスト"、文字列なら空文字列も含めてそのまま返します。',
    'display_name(name)', 'name || "ゲスト"',
    'nil の場合だけ別の値を選びます。', '|| の右に既定値を書きます。',
    '|| は左が真として扱われると、その値を返します。mruby では空文字列も真です。',
    ['nil', '"ゲスト"'], ['""', '""'], ['"凛"', '"凛"']),
  method('二つの運賃', '12 歳未満なら 80 円、12 歳以上なら 160 円を返します。',
    'fare(age)', 'age < 12 ? 80 : 160',
    '年齢を 12 と比較します。', '条件 ? 真のときの値 : 偽のときの値 という書き方があります。',
    '三項演算子はどちらか一方の式だけを評価し、その値を返します。',
    ['11', '80'], ['12', '160']),
  method('まとめ買いの割引', '合計 total が 1000 円以上のとき 100 円引きにします。支払額を返します。',
    'payment(total)', 'if total >= 1000\n    total - 100\n  else\n    total\n  end',
    'if で割引がある場合を先に書きます。', 'else の下は元の合計です。if 用の end も必要です。',
    'if 式全体が選ばれた側の値になります。そのままメソッドの戻り値にできます。',
    ['999', '999'], ['1000', '900'], ['2500', '2400']),
  method('会員以外の送料', '会員なら価格をそのまま返し、会員以外なら 300 円を加えて返します。',
    'with_shipping(price, member)', 'price += 300 unless member\n  price',
    'member は真偽値です。', 'unless member を加算の後ろに置いてみます。',
    '後置の unless は条件が偽のときだけ左の処理を行います。最後に必ず価格を返します。',
    ['600, true', '600'], ['600, false', '900']),
  method('数の符号を分類', '正なら 1、負なら -1、ゼロなら 0 を返します。',
    'sign(n)', 'if n > 0\n    1\n  elsif n < 0\n    -1\n  else\n    0\n  end',
    '0 より大きい場合と小さい場合を考えます。', '二番目の条件は elsif で続けます。',
    '最初に成立した条件の値が選ばれます。最後の else に残るのは 0 だけです。',
    ['-9', '-1'], ['0', '0'], ['2', '1']),
  method('信号の色とシンボル', 'シンボル :red なら "停止"、:green なら "進行"、それ以外は "確認" を返します。',
    'signal(color)', 'case color\n  when :red then "停止"\n  when :green then "進行"\n  else "確認"\n  end',
    ':red は名前を表すシンボルで、文字列とは区別されます。', 'case color に続けて when :red then と書けます。',
    'case は対象を一度だけ評価し、上から順に when の候補と照合します。',
    [':red', '"停止"'], [':green', '"進行"'], [':yellow', '"確認"']),
  method('範囲で月を分類', '1 から 12 の月について 3〜5 月は :spring、6〜8 月は :summer、それ以外は :other を返します。',
    'season(month)', 'case month\n  when 3..5 then :spring\n  when 6..8 then :summer\n  else :other\n  end',
    '連続した番号は範囲で表せます。', 'when 3..5 は両端の月を含みます。',
    'when に範囲を書くと、対象の数がその範囲に入るかを調べます。',
    ['2', ':other'], ['5', ':spring'], ['6', ':summer'], ['9', ':other']),
  method('ゼロ除算を防ぐ', '整数の割り算 a / b を行い、b が 0 なら nil を返します。',
    'safe_div(a, b)', 'return nil if b == 0\n  a / b',
    '割る前に b を確認します。', 'return nil でそこで処理を終了できます。',
    '例外になる入力を先に除くと、残りの処理を浅い字下げで書けます。',
    ['8, 0', 'nil'], ['9, 2', '4']),

  // Strings, arguments and return values
  method('文字列に値を埋め込む', '名前と整数の点数を "空さんは95点" の形式にまとめます。',
    'report(name, score)', '"#{name}さんは#{score}点"',
    '二重引用符で囲った文字列を使います。', '#{score} と書くと数値も文字列の中に埋め込めます。',
    '式展開では #{ } の中を評価し、結果を文字列に変換して挿入します。',
    ['"空", 95', '"空さんは95点"'], ['"Aya", 0', '"Ayaさんは0点"']),
  method('数字と文字の足し算', '数字だけの文字列 text を整数にして 5 を加えます。',
    'plus_five(text)', 'text.to_i + 5',
    '"12" と 12 では型が違います。', '文字列に .to_i を付けると整数に変換できます。',
    '数値に変換してから + を使えば、文字の連結ではなく数の加算になります。',
    ['"12"', '17'], ['"003"', '8']),
  method('棒グラフを作る', '文字列 "#" を n 個並べた文字列を返します。0 なら空文字列です。',
    'bar(n)', '"#" * n',
    '文字列にも * を使えます。', '繰り返したい文字列を左側に置きます。',
    '文字列に非負の整数を掛けると、その回数分を連結した新しい文字列になります。',
    ['0', '""'], ['4', '"####"']),
  method('省略できる引数', '数 n に step を足します。step を省略したら 1 を足します。',
    'advance(n, step = 1)', 'n + step',
    'def の引数に初期値が書かれています。', '本体ではどちらの呼び出し方でも step を使えます。',
    '既定値は引数が省略されたときだけ使われます。明示した 0 はそのまま渡ります。',
    ['5', '6'], ['5, 0', '5'], ['5, 7', '12']),
  method('和と差をまとめて返す', 'a と b の和、a から b を引いた差を、この順に一度に返します。',
    'sum_diff(a, b)', 'return a + b, a - b',
    'return の後に複数の値を並べられます。', '二つの式の間にカンマを書きます。',
    'カンマで複数の戻り値を指定すると配列になります。受け取る側は多重代入も使えます。',
    ['8, 3', '[11, 5]'], ['1, 4', '[5, -3]']),
  method('二つの値を入れ替える', '長さ 2 の配列 pair を受け取り、逆順の新しい配列を返します。多重代入を使ってみましょう。',
    'swap(pair)', 'a, b = pair\n  [b, a]',
    '配列を二つの変数に分けます。', 'a, b = pair と書くと先頭の値が a に入ります。',
    '多重代入は配列を左から順に割り当てます。元の配列を書き換えずに逆順で組み直せます。',
    ['[1, 2]', '[2, 1]'], ['["A", nil]', '[nil, "A"]']),
  method('添字の一覧', '長さ n の配列で使える 0 以上の添字を小さい順に並べます。n は非負整数です。',
    'indices(n)', '(0...n).to_a',
    '最後の添字は n - 1 です。', '... は右端を含まない範囲です。to_a で配列にします。',
    '0...n は 0 から n の手前までを表します。n が 0 なら範囲は空になります。',
    ['3', '[0, 1, 2]'], ['0', '[]']),

  // Loops
  method('while で桁を数える', '正の整数 n が十進数で何桁あるかを、10 で繰り返し割って求めます。',
    'digits_count(n)', 'count = 0\n  while n > 0\n    n /= 10\n    count += 1\n  end\n  count',
    '整数を 10 で割ると右端の一桁が落ちます。', 'n が 0 になるまで割り、割った回数を数えます。',
    'while は最初に条件を確認します。ループの中で n を更新することで、必ず終了に近づきます。',
    ['5', '1'], ['100', '3'], ['2409', '4']),
  method('until で目標に到達', '0 から 3 ずつ増やし、非負の目標 target 以上になる最初の値を返します。',
    'reach(target)', 'value = 0\n  until value >= target\n    value += 3\n  end\n  value',
    'until には終了する条件を書きます。', '目標を通り越すことがあるので == は使いません。',
    'until は条件が真になるまで繰り返します。目標が 0 なら一度も加算されません。',
    ['0', '0'], ['6', '6'], ['7', '9']),
  method('times で倍増', '1 枚の紙を n 回半分に折ると何層になるでしょう。1 回で層の数が倍になります。',
    'layers(n)', 'count = 1\n  n.times { count *= 2 }\n  count',
    '初めの層は 1 です。', 'n.times { ... } の中で現在の値を 2 倍にします。',
    'ブロックの外で用意した count は繰り返すたびに更新され、最後の値を外から読めます。',
    ['0', '1'], ['3', '8'], ['6', '64']),
  method('範囲を一周する', '整数 a から b まで両端を含めて足します。a が大きい場合は 0 を返します。',
    'range_sum(a, b)', 'total = 0\n  (a..b).each do |n|\n    total += n\n  end\n  total',
    '.. は最後の数を含む範囲です。', 'each do |n| の中で一つずつ total に足します。',
    '各整数がブロック引数 n に順番に渡ります。逆向きの範囲は空なので、初期値がそのまま返ります。',
    ['2, 4', '9'], ['-2, 0', '-3'], ['5, 2', '0']),
  method('break で探索を終える', '整数配列の最初の負数を返します。一つもなければ nil です。',
    'first_negative(numbers)', 'found = nil\n  numbers.each do |n|\n    if n < 0\n      found = n\n      break\n    end\n  end\n  found',
    '見つかるまでは結果を nil にしておきます。', '負数を記録したら break で繰り返しを抜けます。',
    'break 以降の要素は調べません。後から現れた負数で答えが上書きされることもありません。',
    ['[0, -2, -7]', '-2'], ['[2, 1]', 'nil'], ['[]', 'nil']),
  method('next で欠測値を飛ばす', '整数と nil が入った測定結果から、nil を除いて合計します。',
    'reading_sum(rows)', 'total = 0\n  rows.each do |n|\n    next if n.nil?\n    total += n\n  end\n  total',
    'nil を足すと例外になります。', '次の要素に進むには next を使います。',
    'next は今回の残りの処理だけを飛ばします。欠測値の後の数も合計できます。',
    ['[4, nil, -1]', '3'], ['[nil, nil]', '0']),
  method('二重ループで座席番号', 'rows 行、cols 列の座席を、1 行目の左から順に "行-列" の配列にします。行と列は 1 から数えます。',
    'seats(rows, cols)', 'list = []\n  (1..rows).each do |r|\n    (1..cols).each do |c|\n      list << "#{r}-#{c}"\n    end\n  end\n  list',
    '行のループの中で列を一周します。', '空配列に << で座席番号を一つずつ追加します。',
    '外側の行番号を固定したまま内側の列番号が変わります。内側のループが終わると次の行に進みます。',
    ['2, 2', '["1-1", "1-2", "2-1", "2-2"]'], ['1, 3', '["1-1", "1-2", "1-3"]'], ['0, 2', '[]']),

  // Flexible calls, blocks and error handling
  method('個数の決まらない引数', '好きな個数の引数を受け取り、渡された引数の数を返します。',
    'arity_of(*items)', 'items.length',
    '*items は引数を配列にまとめています。', '配列の長さは length で分かります。',
    '引数が一つもないときは空配列になります。配列自体を一つ渡した場合は、引数一つとして数えます。',
    ['', '0'], ['1, 2, 3', '3'], ['[1, 2]', '1']),
  method('キーワードで面積を指定', '必須の幅 width と省略可能な高さ height から面積を返します。高さの既定値は 1 です。',
    'area(width:, height: 1)', 'width * height',
    '引数名に続くコロンがキーワード引数の目印です。', '本体ではコロンを付けずに幅と高さを掛けます。',
    'キーワードで値を渡すので、呼び出し側で順番を変えても正しく対応します。',
    ['width: 6', '6'], ['height: 4, width: 3', '12']),
  fill('yield で処理を渡す', 'apply_twice は受け取った処理を x に適用し、その結果にもう一度同じ処理を適用します。',
    'def apply_twice(x)\n  ___\nend', 'once = yield(x)\n  yield(once)',
    'yield(x) でブロックを呼び出します。', '一回目の戻り値を変数に入れて二回目に渡します。',
    '呼び出し側がブロックで処理を選べます。加算の処理も乗算の処理も同じメソッドで二回行えます。',
    ['apply_twice(2) { |x| x + 3 }', '8'], ['apply_twice(3) { |x| x * 2 }', '12']),
  fill('ブロックの省略', 'decorate はブロック付きなら text を渡して結果を返し、なければ text をそのまま返します。',
    'def decorate(text)\n  ___\nend', 'return text unless block_given?\n  yield(text)',
    'ブロックのない呼び出しで yield を使うと例外になります。', 'block_given? でブロックが渡されたか調べます。',
    'ブロックがないときに先に return すると、残る経路では必ずブロックを呼べます。',
    ['decorate("abc")', '"abc"'], ['decorate("abc") { |s| "[" + s + "]" }', '"[abc]"']),
  fill('ラムダで倍率を記憶', 'multiplier(k) は数を受け取り k 倍するラムダを返します。返したラムダは call で呼び出されます。',
    'def multiplier(k)\n  ___\nend', '->(n) { n * k }',
    '->(n) { ... } は引数を一つ受け取るラムダです。', 'ブロック内から外側の引数 k を読めます。',
    'ラムダは作られた場所の変数を保持します。multiplier が終了した後も、それぞれの倍率を使えます。',
    ['multiplier(3).call(4)', '12'], ['multiplier(-1).call(5)', '-5']),
  fill('ブロックを変数で受け取る', 'pair_with は元の値とブロックで変換した値を二要素の配列にします。&transform を使います。',
    'def pair_with(x, &transform)\n  ___\nend', '[x, transform.call(x)]',
    '& 付きの引数がブロックを Proc として受け取ります。', 'transform.call(x) が変換後の値です。',
    '本体では & を外した変数名を使います。Proc は通常の値と同様、別のメソッドにも渡せます。',
    ['pair_with(3) { |n| n ** 2 }', '[3, 9]'], ['pair_with("ab") { |s| s.upcase }', '["ab", "AB"]']),
  method('例外を捕まえる', '整数 a を b で割ります。ZeroDivisionError が発生したときは :undefined を返します。',
    'divide_or_symbol(a, b)', 'begin\n    a / b\n  rescue ZeroDivisionError\n    :undefined\n  end',
    '例外が起きる可能性のある式を begin と rescue の間に置きます。', 'rescue ZeroDivisionError の後に代わりの値を書きます。',
    'rescue に例外の種類を指定すると、別の種類の不具合まで隠してしまうことを防げます。',
    ['10, 3', '3'], ['1, 0', ':undefined']),
  fill('不正な値を例外で知らせる', 'check_age は負数なら ArgumentError を発生させ、それ以外なら年齢をそのまま返します。',
    'def check_age(age)\n  ___\nend', 'raise ArgumentError, "年齢は 0 以上です" if age < 0\n  age',
    '不正な引数には ArgumentError を使えます。', 'raise の後に例外クラスとメッセージを書きます。',
    'raise で通常の処理を中断します。呼び出し側は rescue でこの種類の例外を処理できます。',
    ['check_age(0)', '0'], ['check_age(12)', '12'], ['begin; check_age(-1); rescue ArgumentError; :invalid; end', ':invalid']),
  fill('ensure で後片付け', 'tracked は配列 log に :start を追加してブロックを実行し、成功しても失敗しても最後に :end を追加します。例外は呼び出し側に渡します。',
    'def tracked(log)\n  ___\nend', 'log << :start\n  begin\n    yield\n  ensure\n    log << :end\n  end',
    'ブロックの途中で例外が起こると、直後の行は実行されません。', 'begin の中に yield を置き、ensure 節に最後の記録を書きます。',
    'ensure は例外があっても実行されます。例外を捕まえないため、呼び出し側も失敗を検知できます。',
    ['begin; log = []; tracked(log) { log << :work }; log; end', '[:start, :work, :end]'],
    ['begin; log = []; tracked(log) { raise "中断" }; rescue RuntimeError; log; end', '[:start, :end]'])
];

export const objects = [
  // Building instances and keeping state
  fill('初めてのクラス', 'ベルのクラス Bell に、呼ぶと "リン" を返す ring メソッドを追加します。',
    `class Bell
  ___
end`, 'def ring\n    "リン"\n  end',
    'class と end の内側に def を書きます。', 'メソッドは def ring で始め、専用の end で閉じます。',
    'Bell.new がベルを一つ作ります。クラスに定義したメソッドはどのベルでも呼べます。',
    ['Bell.new.ring', '"リン"'], ['Bell.new.ring + Bell.new.ring', '"リンリン"']),
  fill('メソッドで挨拶', 'Greeter の greet に渡した名前へ、"こんにちは、空" の形式で挨拶します。',
    `class Greeter
  def greet(name)
    ___
  end
end`, '"こんにちは、#{name}"',
    '呼び出しの括弧の中身が name に入ります。', '式展開で「、」の直後に名前を挿入します。',
    'インスタンスメソッドも通常のメソッドと同じように引数を受け取れます。',
    ['Greeter.new.greet("空")', '"こんにちは、空"'], ['Greeter.new.greet("Mr. Ruby")', '"こんにちは、Mr. Ruby"']),
  fill('初期化で名前を覚える', 'Pet.new に渡された名前を覚え、name で取り出せるようにします。',
    `class Pet
  def initialize(name)
    ___
  end

  def name
    @name
  end
end`, '@name = name',
    'new は生成したオブジェクトの initialize を呼びます。', '後で読む @name に引数 name の値を代入します。',
    'name は初期化中だけの変数です。@name はペットごとに保存され、別のメソッドからも参照できます。',
    ['Pet.new("ポチ").name', '"ポチ"'], ['Pet.new("タマ").name', '"タマ"']),
  fill('複数の状態から面積を計算', 'Rectangle の幅と高さを使い、area で長方形の面積を返します。',
    `class Rectangle
  def initialize(width, height)
    @width = width
    @height = height
  end

  def area
    ___
  end
end`, '@width * @height',
    'initialize の引数は area の中では直接読めません。', '先頭に @ の付いた二つの変数を掛けます。',
    '幅と高さをオブジェクトに持たせると、area を呼び出すたびに引数を指定せずに済みます。',
    ['Rectangle.new(4, 3).area', '12'], ['Rectangle.new(7, 0).area', '0']),
  fill('クリック数を記録', 'Clicker の click を呼ぶたびに回数を 1 増やし、増やした後の回数を返します。',
    `class Clicker
  def initialize
    @count = 0
  end

  def click
    ___
  end
end`, '@count += 1',
    '最初の値は 0 です。', '次回にも残るように @count へ新しい値を書き戻します。',
    '同じインスタンスを使っている限り、前回の値が次の計算に使われます。代入式は代入した値を返します。',
    ['Clicker.new.click', '1'], ['begin; c = Clicker.new; [c.click, c.click, c.click]; end', '[1, 2, 3]']),
  fill('独立した二つの貯金箱', 'Bank の deposit に渡した額をその箱だけに加算します。balance でそれぞれの残高を確認します。',
    `class Bank
  def initialize
    @yen = 0
  end

  def deposit(amount)
    ___
  end

  def balance
    @yen
  end
end`, '@yen += amount',
    '金額を保存している変数は @yen です。', '今の金額と引数の和を @yen に代入します。',
    '同じクラスから作っても @yen の保管先は別々です。a への入金で b の残高は変わりません。',
    ['begin; a = Bank.new; b = Bank.new; a.deposit(10); [a.balance, b.balance]; end', '[10, 0]'],
    ['begin; a = Bank.new; a.deposit(20); a.deposit(50); a.balance; end', '70']),
  fill('読み取り専用の属性', 'Book.new に渡した題名を title で読めるようにします。代入用の title= は用意しません。',
    `class Book
  ___

  def initialize(title)
    @title = title
  end
end`, 'attr_reader :title',
    '読み取り用のメソッドを一行で作れます。', 'attr_reader に属性名をシンボルで渡します。',
    'attr_reader :title は @title を返すメソッドを定義します。属性名に @ は付けません。',
    ['Book.new("入門").title', '"入門"'], ['Book.new("ABC").title', '"ABC"'],
    ['Book.new("ABC").respond_to?(:title=)', 'false']),
  fill('書き込み用の属性', 'Lamp に on= を用意します。true を設定すると label は "点灯"、false なら "消灯" です。',
    `class Lamp
  ___

  def label
    @on ? "点灯" : "消灯"
  end
end`, 'attr_writer :on',
    'lamp.on = true は on= というメソッドを呼びます。', 'attr_writer に :on を渡してみましょう。',
    '書き込み用メソッドは引数を @on に記録します。状態の読み取り方は label が決めます。',
    ['begin; lamp = Lamp.new; lamp.on = true; lamp.label; end', '"点灯"'],
    ['begin; lamp = Lamp.new; lamp.on = false; lamp.label; end', '"消灯"']),
  fill('座標の読み書き', 'Point の x と y をどちらも読み書きできるようにします。',
    `class Point
  ___

  def initialize(x, y)
    @x, @y = x, y
  end
end`, 'attr_accessor :x, :y',
    '読み取りと書き込みを同時に作る仕組みがあります。', 'attr_accessor の後で属性名をカンマで並べます。',
    'attr_accessor は一つの属性につき読み取りと書き込みの二つのメソッドを用意します。',
    ['begin; pt = Point.new(1, 2); pt.x += 3; [pt.x, pt.y]; end', '[4, 2]'],
    ['begin; pt = Point.new(5, 0); pt.y = -1; [pt.x, pt.y]; end', '[5, -1]']),
  fill('属性の範囲を守る', 'Volume の level= に負の値を渡したら 0、10 を超えたら 10、それ以外はそのまま記録します。',
    `class Volume
  attr_reader :level

  def level=(n)
    ___
  end
end`, '@level = n.clamp(0, 10)',
    '読み取り用のメソッドは用意されています。設定時に値を調整します。', 'n.clamp(0, 10) は n を範囲内に収めます。',
    '書き込みメソッドを自作すると、オブジェクトが保持する値に制約を付けられます。結果は level で読み直します。',
    ['begin; v = Volume.new; v.level = -3; v.level; end', '0'],
    ['begin; v = Volume.new; v.level = 6; v.level; end', '6'],
    ['begin; v = Volume.new; v.level = 15; v.level; end', '10']),

  // Method receivers, class-level behavior and representation
  fill('同じインスタンスのメソッドを使う', 'Item の total は subtotal の値に送料 50 円を加えて返します。',
    `class Item
  def initialize(price, count)
    @price, @count = price, count
  end

  def subtotal
    @price * @count
  end

  def total
    ___
  end
end`, 'subtotal + 50',
    '小計を計算するメソッドが用意されています。', '自分自身のメソッドは名前だけでも呼び出せます。',
    'subtotal は self.subtotal と同じ商品を対象にします。計算方法を一か所にまとめると変更しやすくなります。',
    ['Item.new(120, 2).total', '290'], ['Item.new(80, 5).total', '450']),
  fill('self で代入先を明示', 'Meter の reset は value= を使って値を 0 に戻します。現在値は value で読めます。',
    `class Meter
  attr_accessor :value

  def reset
    ___
  end
end`, 'self.value = 0',
    'value = 0 だけでは新しいローカル変数を作ります。', '自分自身を指す self に対して書き込みます。',
    'self.value = 0 は value= メソッドを呼びます。明示的な呼び出しでローカル変数への代入と区別できます。',
    ['begin; m = Meter.new; m.value = 8; m.reset; m.value; end', '0'],
    ['begin; m = Meter.new; m.reset; m.value; end', '0']),
  fill('メソッドをつなぐ', 'List の add は品物を末尾に追加した後、続けて add を呼べるようにリスト自身を返します。',
    `class List
  attr_reader :items

  def initialize
    @items = []
  end

  def add(item)
    @items << item
    ___
  end
end`, 'self',
    '最後の行が add の戻り値になります。', '今 add を受け取っているオブジェクトは self です。',
    '配列を返すと次の呼び出し先は配列になります。self を返せば、同じ List に次の操作を頼めます。',
    ['List.new.add("茶").items', '["茶"]'], ['List.new.add(2).add(5).items', '[2, 5]']),
  fill('クラスに定数を置く', 'Hour の中に 1 時間の分数を表す MINUTES を定義します。to_minutes は時間数を分に直します。',
    `class Hour
  ___

  def to_minutes(hours)
    hours * MINUTES
  end
end`, 'MINUTES = 60',
    '定数名は大文字で始めます。', 'クラスの直下で MINUTES に 60 を代入します。',
    'クラスの外では Hour::MINUTES と書きます。同じ名前の定数を別のクラスにも定義できます。',
    ['Hour::MINUTES', '60'], ['Hour.new.to_minutes(3)', '180']),
  fill('クラスメソッドを定義', 'インスタンスを作らず Unit.km(meters) と呼べるメソッドを用意し、メートルをキロメートルに直します。',
    `class Unit
  ___
end`, 'def self.km(meters)\n    meters / 1000.0\n  end',
    'クラスの直下での self はクラス自身です。', 'def self.km(meters) と書き、1000.0 で割ります。',
    'クラスメソッドはクラスを呼び出し先にします。単位変換のように個別の状態を持たない処理をまとめられます。',
    ['Unit.km(500)', '0.5'], ['Unit.km(2000)', '2.0']),
  fill('別の単位から生成', 'Timer.minutes(n) で、指定した分数を秒に直して保持する Timer を返します。',
    `class Timer
  attr_reader :seconds

  def initialize(seconds)
    @seconds = seconds
  end

  def self.minutes(n)
    ___
  end
end`, 'new(n * 60)',
    '必要なのは秒数を持つインスタンスです。', 'クラスメソッドの中で new に秒数を渡します。',
    'この場所での new は Timer.new を意味します。作成手順に名前を付けると引数の単位が分かりやすくなります。',
    ['Timer.minutes(2).seconds', '120'], ['Timer.minutes(0).seconds', '0']),
  fill('オブジェクトの文字列表現', 'Price を文字列に埋め込むと "350円" のように金額と単位が表示されるようにします。',
    `class Price
  def initialize(yen)
    @yen = yen
  end

  def to_s
    ___
  end
end`, '"#{@yen}円"',
    '文字列に埋め込むときは to_s が呼ばれます。', '二重引用符の中で @yen を式展開し、その直後に円と書きます。',
    'to_s で人が読む表示形式を定義できます。戻り値は文字列にします。',
    ['Price.new(350).to_s', '"350円"'], ['"代金は#{Price.new(50)}"', '"代金は50円"']),
  fill('値で等しさを判定', 'Card は相手も Card で、番号が同じなら等しいと判定します。異なる種類の相手には false を返します。',
    `class Card
  attr_reader :number

  def initialize(number)
    @number = number
  end

  def ==(other)
    ___
  end
end`, 'other.is_a?(Card) && number == other.number',
    '番号を読む前に相手の種類を調べます。', 'other.is_a?(Card) の判定と番号の比較を && でつなぎます。',
    '== もメソッドです。二つの別々のインスタンスを、必要な属性の値で比較できるようにします。',
    ['Card.new(7) == Card.new(7)', 'true'], ['Card.new(7) == Card.new(8)', 'false'], ['Card.new(7) == 7', 'false']),

  // Inheritance, mixins and collaboration
  fill('継承で機能を受け継ぐ', 'Vehicle を継承する Bike クラスを作ります。親と同じように move で距離を計算できるようにします。',
    `class Vehicle
  def move(speed, hours)
    speed * hours
  end
end

___`, 'class Bike < Vehicle\nend',
    '子クラスの宣言に親クラスを指定します。', 'class 子 < 親 の順です。最後に end も書きます。',
    '子に move が見つからないと、親で同じ名前のメソッドが検索されます。計算をもう一度書く必要はありません。',
    ['Bike.new.is_a?(Vehicle)', 'true'], ['Bike.new.move(12, 3)', '36']),
  fill('子クラスで動作を変える', 'Animal の sound は "..." です。Cat だけが "にゃあ" と答えるようにします。',
    `class Animal
  def sound
    "..."
  end
end

class Cat < Animal
  ___
end`, 'def sound\n    "にゃあ"\n  end',
    '親のメソッドはそのまま残します。', 'Cat の中で親と同じ名前の sound を定義します。',
    '同じ名前のメソッドを子で定義すると、子の実装が優先されます。これをオーバーライドと呼びます。',
    ['Cat.new.sound', '"にゃあ"'], ['[Animal.new.sound, Cat.new.sound]', '["...", "にゃあ"]']),
  fill('super で親の結果を利用', 'Express の fee は親の基本料金に 150 円を加えた額を返します。',
    `class Delivery
  def fee(weight)
    100 + weight * 20
  end
end

class Express < Delivery
  def fee(weight)
    ___
  end
end`, 'super(weight) + 150',
    '基本料金の式を親に任せます。', 'super(weight) で親の fee を呼び出せます。',
    'super は上位の同名メソッドを呼び出します。親の料金計算が変わっても追加料金の式はそのままです。',
    ['Express.new.fee(1)', '270'], ['Express.new.fee(5)', '350']),
  fill('親と子を一緒に初期化', 'Student の初期化で、親に名前を記録させ、子で学年を記録します。',
    `class Person
  attr_reader :name

  def initialize(name)
    @name = name
  end
end

class Student < Person
  attr_reader :grade

  def initialize(name, grade)
    ___
  end
end`, 'super(name)\n    @grade = grade',
    '親は引数を一つだけ受け取ります。', 'super(name) の次の行で grade を @grade に保存します。',
    '引数を省いた super は子で受け取った引数を親に転送します。この例では必要な名前だけを指定します。',
    ['Student.new("Yui", 3).name', '"Yui"'], ['Student.new("Kei", 4).grade', '4'],
    ['begin; s = Student.new("Sora", 2); [s.name, s.grade]; end', '["Sora", 2]']),
  fill('モジュールで機能を共有', 'Named の label を Robot のインスタンスから呼べるようにします。',
    `module Named
  def label
    "[" + name + "]"
  end
end

class Robot
  ___
  attr_reader :name

  def initialize(name)
    @name = name
  end
end`, 'include Named',
    'モジュールのメソッドをクラスに取り込みます。', 'クラスの中で include とモジュール名を書きます。',
    '取り込まれた label の中で name を呼ぶと、Robot 自身の名前が返ります。別のクラスでも同じ機能を再利用できます。',
    ['Robot.new("R2").label', '"[R2]"'], ['Robot.new("A").label', '"[A]"']),
  fill('名前空間で区別する', 'City::Map と Game::Map のうち、シンボル :city が来たら前者、それ以外なら後者の新しいインスタンスを返します。',
    `module City
  class Map
  end
end

module Game
  class Map
  end
end

def choose_map(kind)
  ___
end`, 'kind == :city ? City::Map.new : Game::Map.new',
    'Map という同じ名前が二つあります。', 'モジュールとクラスを :: でつなぎ、選んだクラスに new を送ります。',
    'モジュールを名前空間として使うと、同じ短い名前のクラスを両方定義できます。',
    ['choose_map(:city).class', 'City::Map'], ['choose_map(:dungeon).class', 'Game::Map'],
    ['choose_map(:city).equal?(choose_map(:city))', 'false']),
  fill('別のオブジェクトに任せる', 'Car に渡した Engine の power を使って、"出力80" の形式で仕様を返します。',
    `class Engine
  attr_reader :power

  def initialize(power)
    @power = power
  end
end

class Car
  def initialize(engine)
    @engine = engine
  end

  def spec
    ___
  end
end`, '"出力#{@engine.power}"',
    '車の中にはエンジンそのものが保存されています。', '@engine.power でそのエンジンの出力を読みます。',
    '別のオブジェクトを部品として持つ設計です。どのエンジンを渡すかで車の表示を変えられます。',
    ['Car.new(Engine.new(80)).spec', '"出力80"'], ['Car.new(Engine.new(120)).spec', '"出力120"']),
  fill('共通の振る舞いに注目', 'announce は渡された道具の play を呼び、その音の末尾に "!" を付けます。クラス名で分岐せずに書きましょう。',
    `class Drum
  def play
    "ドン"
  end
end

class Flute
  def play
    "ピッ"
  end
end

def announce(instrument)
  ___
end`, 'instrument.play + "!"',
    '二つの道具はどちらも play を持っています。', 'instrument.play が返す文字列に "!" を連結します。',
    '同じメソッドを呼べるものを同じように扱う考え方がダックタイピングです。新しい楽器を増やしても呼び出し側は同じです。',
    ['announce(Drum.new)', '"ドン!"'], ['announce(Flute.new)', '"ピッ!"']),
  fill('Enumerable の土台を作る', 'Countdown の each は n から 1 まで降順にブロックへ数を渡します。Enumerable の map と select が使えるようにします。',
    `class Countdown
  include Enumerable

  def initialize(n)
    @n = n
  end

  def each
    ___
  end
end`, '@n.downto(1) { |i| yield i }',
    'Enumerable の多くの機能は each を呼び出します。', 'downto(1) でカウントし、各整数を yield で渡します。',
    'each に順序を定義すると map や select がそれに従って動きます。@n 自体は変えず、何回でも列挙できます。',
    ['Countdown.new(3).map { |i| i * 2 }', '[6, 4, 2]'],
    ['Countdown.new(4).select { |i| i.odd? }', '[3, 1]'], ['Countdown.new(0).to_a', '[]']),
  fill('Comparable で順序を定義', 'Score の点数の大小を <、>=、== で比べられるよう、同じ Score 同士を比べる <=> を完成させます。',
    `class Score
  include Comparable
  attr_reader :points

  def initialize(points)
    @points = points
  end

  def <=>(other)
    ___
  end
end`, 'points <=> other.points',
    '自分と相手の点数はどちらも整数です。', '整数同士の <=> は小さければ -1、等しければ 0、大きければ 1 を返します。',
    'Comparable は <=> の結果から各比較演算の答えを決めます。大小を判断する基準を一か所で管理できます。',
    ['Score.new(3) < Score.new(8)', 'true'], ['Score.new(9) >= Score.new(12)', 'false'], ['Score.new(7) == Score.new(7)', 'true']),
  fill('足し算を定義する', 'Vector 同士を + で足したとき、x と y をそれぞれ合計した新しい Vector を返します。元の座標は変更しません。',
    `class Vector
  attr_reader :x, :y

  def initialize(x, y)
    @x, @y = x, y
  end

  def +(other)
    ___
  end
end`, 'Vector.new(x + other.x, y + other.y)',
    'a + b は a の + メソッドに b を渡します。', 'Vector.new に二つの和を渡して結果を作ります。',
    '既存の値を変更せず新しいインスタンスを返すと、足す前の座標を後でも使えます。',
    ['(Vector.new(1, 2) + Vector.new(3, -5)).y', '-3'],
    ['begin; a = Vector.new(2, 1); b = a + Vector.new(6, 0); [a.x, b.x]; end', '[2, 8]']),
  fill('仕上げの買い物かご', 'Basket の add に商品と個数を渡すと、その小計を合計に足してかご自身を返します。個数の省略時は 1 個です。',
    `class Product
  attr_reader :price

  def initialize(price)
    @price = price
  end
end

class Basket
  attr_reader :total

  def initialize
    @total = 0
  end

  def add(product, count = 1)
    ___
  end
end`, '@total += product.price * count\n    self',
    '価格は渡された product のメソッドで取り出します。', '@total に小計を足した後、最後の行で self を返します。',
    '商品は単価を管理し、かごが個数と合計を扱います。かご自身を返すことで購入操作を続けて書けます。',
    ['Basket.new.add(Product.new(80)).total', '80'],
    ['Basket.new.add(Product.new(50), 3).add(Product.new(120)).total', '270'],
    ['Basket.new.add(Product.new(100), 0).total', '0'])
];
