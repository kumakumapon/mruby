# mruby Wasm Playground

このリポジトリの mruby と Prism をブラウザーで実行します。ソースと標準入力はサーバーに送りません。ページを開くだけでは実行されません。

## 使い方

1. 初期サンプルの 3 行目（`puts y`）の行番号を押し、**デバッグ**を選びます。
2. コンソールが空のまま `main.rb:3` で停止します。ローカル変数の `x = 21`、`y = 42` と呼び出し元を確認します。
3. **続行**を押すと、同じ VM が再開して `42` が 1 回だけ表示されます。

ブレークポイントなしでデバッグを開始すると、最初の実行可能行で停止します。コメントや空行など命令のない行には停止しません。**ステップイン**は呼び出し先に入り、**ステップオーバー**は現在の深さまで戻って次の行に進みます。変数は読み取り専用で、配列やハッシュは要素数を表示します。プレビューのために Ruby の `inspect` は呼びません。

**実行**はブレークポイントを無視します。標準入力欄は `gets` が 1 行ずつ読み、末尾で `nil` を返します。`print`、`puts`、`p`、`warn` を利用できます。WebAssembly の例外処理とモジュール Worker に対応したブラウザーが必要です。デバッグには追加で [JSPI](https://emscripten.org/docs/porting/asyncify.html) が必要です。未対応ブラウザーでは理由を表示してデバッグを無効にします。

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

テストはローカルで `/mruby/` 以下に配信し、Wasm の MIME 型、入出力、例外の位置、停止・再開、ループ、再帰、時間制限などを検証します。初回実行時間と 1 万回ループの所要時間は Worker の起動やテスト操作を含む参考値です。WebKit での結果と Safari・iOS 実機での確認は区別します。

[WebAssembly playground](../.github/workflows/web.yml) は PR でビルドとブラウザーテストを実施します。`kumakumapon/mruby` の Settings → Pages → Source で GitHub Actions を選択します。`master` への push または `master` を対象にした Run workflow でテストが成功すると公開します。Pages が無効な場合も配布用アーティファクトを作成します。公開後は次のコマンドで配信先を直接検証できます。

```sh
python3 web/tests/browser.py --browser chromium --url https://kumakumapon.github.io/mruby/
```

## 制限

- 実行ごとに専用 Worker と VM を作成します。停止やタイムアウトでは Worker ごと破棄します。制限時間は読み込みを含む 10 秒で、デバッグ中の操作待ちは除きます。
- ソースと標準入力は各 128 KiB、ソースは最大 65,535 行です。NUL 文字、外部バイトコード、ファイル・ソケット・プロセス操作は受け付けません。
- 出力は標準出力と標準エラーの合計 64 KiB、Wasm の線形メモリは 64 MiB までです。変数は最大 48 個、スタックは最大 24 フレームです。ブラウザー全体の使用メモリはこの上限に含まれません。
- [mruby のセキュリティ方針](../SECURITY.md) に従い、信頼できるコードだけを実行してください。
