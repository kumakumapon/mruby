# mruby Wasm Playground

[公開版を開く](https://kumakumapon.github.io/mruby/)

このリポジトリの mruby と Prism をブラウザーで実行します。ソースと標準入力はサーバーに送りません。ページを開くだけでは実行されません。

## 使い方

1. 初期サンプルの 3 行目（`puts y`）の行番号を押し、**デバッグ**を選びます。
2. コンソールが空のまま `main.rb:3` で停止します。ローカル変数の `x = 21`、`y = 42` と呼び出し元を確認します。
3. **続行**を押すと、同じ VM が再開して `42` が 1 回だけ表示されます。

ブレークポイントなしでデバッグを開始すると、最初の実行可能行で停止します。コメントや空行など命令のない行には停止しません。**ステップイン**は呼び出し先に入り、**ステップオーバー**は現在の深さまで戻って次の行に進みます。変数は読み取り専用で、配列やハッシュは要素数を表示します。プレビューのために Ruby の `inspect` は呼びません。

**実行**はブレークポイントを無視します。標準入力欄は `gets` が 1 行ずつ読み、末尾で `nil` を返します。`print`、`puts`、`p`、`warn` を利用できます。WebAssembly の例外処理とモジュール Worker に対応したブラウザーが必要です。デバッグには追加で [JSPI](https://emscripten.org/docs/porting/asyncify.html) が必要です。未対応ブラウザーでは理由を表示してデバッグを無効にします。

## 作例を探して編集する

**文法・ライブラリ** で「条件分岐」「正規表現」「Math.sqrt」などを検索します。作例には説明、期待出力、停止位置、確認する変数があります。コードはその場で編集できます。

- **新しい作業領域で開く** と作例の全ファイルとブレークポイントが開きます。画面上部で **自分のコード** に切り替えると、元の作業を続けられます。
- **カーソル位置に挿入** はプレビューで選択した部分を現在のファイルに挿入します。選択がなければ表示中のファイル全体を挿入します。
- 作業領域は現在のページのメモリ内にあります。再読み込みやタブを閉じる前に、必要なコードを手元にコピーしてください。

作例の対応状況はビルドで生成する `build/web/mrbgems/active_gems.txt` と [作例カタログ](catalog.js) の必要な gem を照合して決めます。未搭載の機能には理由と代替例を表示します。

## 自作ライブラリをデバッグする

1. **文法・ライブラリ** で「Geometry」を検索し、新しい作業領域で開きます。
2. **構文チェック** で全ファイルをコンパイルします。この操作では利用者のコードを実行しません。エラーのファイル名・行・列を選ぶと、その位置に移動できます。未定義メソッドの呼び出しなど、実行して初めて分かる問題もあります。
3. **デバッグ** すると `lib/geometry.rb` の 4 行目で止まります。`squared` が `25` のとき、まだ出力はありません。コールスタックの `main.rb:3` を選ぶと呼び出し元を表示できます。
4. **続行** すると `5.0` を出力し、同じ行で再び停止します。今度は `squared` が `169` です。もう一度続行すると `13.0` を出力して終了します。

**ファイル追加** で自分の `lib/名前.rb` を作成できます。ライブラリのタブを選ぶと、矢印で読み込み順を変更でき、改名や削除もできます。各ファイルの構文を確認してから、ライブラリを左から 1 回ずつ読み込み、最後に `main.rb` を実行します。`require` や `require_relative` は使いません。クラスやモジュールは共有され、トップレベルのローカル変数はファイルごとに独立します。行番号が同じでもブレークポイントはファイルごとに設定されます。

## ビルド

Linux、ホストの C コンパイラ、Ruby 3.3、Rake、Git、Python 3 を用意し、リポジトリのルートで実行します。

```sh
git clone --depth 1 --branch 4.0.23 https://github.com/emscripten-core/emsdk.git ../emsdk
../emsdk/emsdk install 4.0.23
../emsdk/emsdk activate 4.0.23
. ../emsdk/emsdk_env.sh
web/build.sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory build/web/site
```

<http://127.0.0.1:8000/> を開きます。`file://` では Worker や Wasm を読み込めません。`MRUBY_CONFIG=web rake` で作成するホスト用の mrbc は配布しません。配布先は `build/web/site` だけです。通常版とデバッグ版は別モジュールで、選択した方だけを読み込みます。`LICENSES.txt` に mruby、Prism、Emscripten、musl、compiler-rt の通知を収録します。

## テストと GitHub Pages

```sh
python3 -m pip install playwright==1.62.0
python3 -m playwright install --with-deps chromium firefox webkit
for browser in chromium firefox webkit; do
  python3 web/tests/browser.py --browser "$browser" || exit 1
done
```

テストはローカルで `/mruby/` 以下に配信し、利用可能な全作例の期待出力、複数ファイルの構文チェック・ステップ実行、Wasm の MIME 型、入出力、例外の位置、停止・再開、ループ、再帰、時間制限などを検証します。初回実行時間と 1 万回ループの所要時間は Worker の起動やテスト操作を含む参考値です。WebKit での結果と Safari・iOS 実機での確認は区別します。

[WebAssembly playground](../.github/workflows/web.yml) は PR でビルドとブラウザーテストを実施します。`kumakumapon/mruby` の Settings → Pages → Source で GitHub Actions を選択します。`master` への push または `master` を対象にした Run workflow でテストが成功すると公開します。Pages が無効な場合も配布用アーティファクトを作成します。公開後は次のコマンドで配信先を直接検証できます。

```sh
python3 web/tests/browser.py --browser chromium --url https://kumakumapon.github.io/mruby/
```

## 制限

- 実行ごとに専用 Worker と VM を作成します。停止やタイムアウトでは Worker ごと破棄します。制限時間は読み込みを含む 10 秒で、デバッグ中の操作待ちは除きます。
- 最大 32 ファイル（`main.rb` を含む）です。ライブラリ名は `lib/` と `.rb` の間に文字・数字・ハイフン・アンダースコアを 1〜64 文字使えます。重複名・絶対パス・外部 URL は使えません。
- ソースは全ファイル合計 128 KiB、各ファイル最大 65,535 行です。標準入力は 128 KiB までです。NUL 文字、外部バイトコード、ファイル・ソケット・プロセス操作は受け付けません。
- 出力は標準出力と標準エラーの合計 64 KiB、Wasm の線形メモリは 64 MiB までです。変数は最大 48 個、スタックは最大 24 フレームです。ブラウザー全体の使用メモリはこの上限に含まれません。
- [mruby のセキュリティ方針](../SECURITY.md) に従い、信頼できるコードだけを実行してください。
