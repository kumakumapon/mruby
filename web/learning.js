import { activeGems } from './gems.js';
import { validateProject } from './runtime.js';

const get = id => document.getElementById(id);
const api = [
  ['Array#map { |value| ... }', '配列の各要素を変換して新しい配列を返します。', '[1, 2, 3].map { |n| n * 2 }'],
  ['Array#select { |value| ... }', '条件を満たす要素だけを選びます。', '[1, 2, 3].select { |n| n.odd? }'],
  ['Array#join(separator)', '配列の要素を区切り文字で連結します。', '["a", "b"].join("-")'],
  ['Enumerable#inject(initial) { |sum, n| ... }', '初期値から順に集計します。', '(1..5).inject(0) { |sum, n| sum + n }'],
  ['Hash#fetch(key, default)', 'キーがなければ既定値を返します。', '{ apple: 3 }.fetch(:pear, 0)'],
  ['Hash#keys', 'ハッシュのキーを配列で返します。', '{ a: 1, b: 2 }.keys'],
  ['String#split(separator)', '文字列を区切って配列にします。', '"赤,青".split(",")'],
  ['String#size', 'UTF-8 文字列の文字数を返します。', '"日本語".size'],
  ['Integer#times { |i| ... }', '0 から指定回数だけ繰り返します。', '3.times { |i| puts i }'],
  ['Math.sqrt(x)', '平方根を浮動小数点数で返します。', 'Math.sqrt(81)'],
  ['Range#to_a', '範囲を配列に展開します。', '(1...4).to_a'],
  ['Time.now', '現在時刻を取得します。', 'Time.now.year'],
  ['Kernel#puts(*values)', '値を改行付きで出力します。', 'puts "こんにちは"'],
  ['Kernel#p(*values)', 'inspect による表現を出力します。', 'p [1, nil, :ok]'],
  ['Kernel#gets', '標準入力の次の行を返します。REPL では入力がなく nil です。', 'gets'],
  ['Kernel#sprintf(format, *args)', '書式を指定して文字列を作ります。', 'sprintf("%04d", 7)'],
  ['Fiber#resume', '協調的に処理を再開します。', 'Fiber.new { 6 * 7 }.resume'],
  ['MRUBY_VERSION', '実行中の mruby のバージョンです。', 'MRUBY_VERSION'],
  ['Terminal.read_key', '対話モード専用。キー入力を受け取ります。'],
  ['Screen.open(width, height)', 'Canvas 専用。描画領域を初期化します。'],
  ['Screen.clear(color)', 'Canvas 専用。画面を指定色で塗ります。']
];

function reference(select) {
  const search = get('api-search');
  const list = get('api-list');
  const gems = get('gem-list');
  search.oninput = () => {
    const term = search.value.trim().toLowerCase();
    const matches = activeGems.filter(name => name.includes(term));
    gems.querySelector('summary').textContent = '組み込み mrbgem · ' + matches.length + ' / ' + activeGems.length;
    gems.querySelector('pre').textContent = matches.join('\n');
    gems.open = Boolean(term && matches.length);
    list.replaceChildren();
    for (const [signature, description, example] of api) {
      if (![signature, description, example].join(' ').toLowerCase().includes(term)) continue;
      const row = document.createElement('article');
      const name = document.createElement('code');
      const info = document.createElement('p');
      name.textContent = signature;
      info.textContent = description;
      row.append(name, info);
      if (example) {
        const button = document.createElement('button');
        button.textContent = 'REPL へ';
        button.onclick = () => {
          const input = get('repl-source');
          if (input.value && !confirm('REPL の入力を例で置き換えますか？')) return;
          input.value = example;
          select('repl');
          input.focus();
        };
        const code = document.createElement('code');
        code.textContent = example;
        row.append(button, code);
      }
      list.append(row);
    }
    if (!list.children.length && !matches.length) list.textContent = '該当する項目がありません。';
  };
  search.oninput();
}

export function setupLearning(editor) {
  if (document.body.classList.contains('player')) return;
  const dialog = get('learn-dialog');
  const note = get('learn-status');
  const stop = get('learn-stop');
  const tabs = [...get('learn-tabs').children];
  const input = get('repl-source');
  const log = get('repl-log');
  const tests = get('test-source');
  const jobs = new Map();
  let repl, busy = false, generation = 0;

  function select(tool) {
    for (const tab of tabs) {
      const selected = tab.dataset.tool === tool;
      tab.setAttribute('aria-pressed', selected);
      get(tab.dataset.tool).hidden = !selected;
    }
    note.textContent = '';
  }
  tabs.forEach(tab => { tab.onclick = () => select(tab.dataset.tool); });
  reference(select);

  function lock(value) {
    busy = value;
    stop.disabled = !value;
    for (const control of dialog.querySelectorAll('nav button, .lab-actions button, select, textarea')) {
      control.disabled = value;
    }
  }

  function cancel() {
    generation++;
    for (const abort of jobs.values()) abort();
    lock(false);
    note.textContent = '停止しました。';
  }
  stop.onclick = cancel;
  function reset() {
    repl?.terminate();
    repl = null;
    input.value = log.textContent = note.textContent = '';
  }
  get('repl-reset').onclick = reset;
  dialog.onclose = () => { cancel(); reset(); };
  get('learn').onclick = () => {
    select('api-reference');
    get('inspect-file').textContent = editor.current().active;
    for (const id of ['inspect-output', 'inspect-guide', 'test-output', 'test-status', 'compare-status',
      'current-result', 'legacy-result']) get(id).textContent = '';
    dialog.showModal();
  };

  function execute(request) {
    const keep = request.action === 'repl';
    return new Promise((resolve, reject) => {
      const worker = (keep && repl) || new Worker(new URL('./study-worker.js', import.meta.url), { type: 'module' });
      const timer = setTimeout(() => finish(null, '実行時間の上限（10 秒）を超えました。'), 10000);
      function finish(data, error) {
        if (!jobs.delete(worker)) return;
        clearTimeout(timer);
        if (error || !keep) {
          worker.terminate();
          if (keep) repl = null;
        } else repl = worker;
        if (error) reject(new Error(error + (keep ? ' REPL を初期化しました。' : '')));
        else resolve(data);
      }
      jobs.set(worker, () => finish(null, '停止'));
      worker.onerror = e => finish(null, e.message || 'Worker を起動できません。');
      worker.onmessage = ({ data }) => finish(data, data.fatal);
      worker.postMessage(request);
    });
  }

  async function run(action, request, display) {
    if (busy) return;
    const error = validateProject(request.files ?? [{ path: 'main.rb', source: request.source }], request.stdin ?? '');
    if (error || request.tests?.includes('\0')) {
      note.textContent = error || 'テストに NUL 文字は使えません。';
      return;
    }
    const id = ++generation;
    lock(true);
    note.textContent = '処理中…';
    try {
      const result = await execute({ action, ...request });
      if (generation !== id) return;
      note.textContent = result.status ? 'エラー' : '';
      display(result);
    } catch (e) {
      if (generation === id) note.textContent = e.message;
    } finally { if (generation === id) lock(false); }
  }

  function selectedSource() {
    const { files, active } = editor.current();
    return files.find(file => file.path === active).source;
  }
  get('repl-copy').onclick = () => { input.value = selectedSource(); input.focus(); };
  get('evaluate').onclick = async () => {
    const source = input.value;
    if (!source.trim()) return;
    await run('repl', { source }, ({ text }) => {
      log.textContent = (log.textContent + '> ' + source + '\n' + text).slice(-131072);
      log.scrollTop = log.scrollHeight;
      input.value = '';
    });
    input.focus();
  };
  input.onkeydown = e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
      e.preventDefault();
      get('evaluate').click();
    }
  };
  get('test-example').onclick = () => {
    const sample = 'test("合計") do\n  assert_equal 6, [1, 2, 3].inject(0) { |s, n| s + n }\nend\n';
    if (tests.value.length + sample.length + 1 > tests.maxLength) return;
    tests.value += (tests.value ? '\n' : '') + sample;
    tests.dispatchEvent(new Event('input'));
    tests.focus();
  };
  get('run-tests').onclick = () => {
    const { files, stdin } = editor.current();
    get('test-status').textContent = get('test-output').textContent = '';
    run('tests', { files, stdin, tests: tests.value }, ({ results, failed, status, text }) => {
      get('test-status').textContent = (status ? '中断 · ' : '') + (results.length
        ? '成功 ' + (results.length - failed) + ' 件 · 失敗 ' + failed + ' 件' : 'テストが実行されませんでした。');
      get('test-output').textContent = results.join('\n') + '\n' + text;
    });
  };
  for (const action of ['ast', 'bytecode']) {
    get(action).onclick = () => {
      get('inspect-output').textContent = '';
      get('inspect-guide').textContent = action === 'ast' ? '行番号 · ノードの種類 · ソース断片（字下げは親子関係）'
        : '行番号 · 命令位置 · 命令名 · オペランド（IREP は命令列の単位）';
      run(action, { source: selectedSource() }, ({ text }) => { get('inspect-output').textContent = text; });
    };
  }
  get('run-compare').onclick = async () => {
    if (busy) return;
    const { files, stdin } = editor.current();
    const error = validateProject(files, stdin);
    if (error) { note.textContent = error; return; }
    const id = ++generation;
    lock(true);
    note.textContent = '実行中…';
    get('compare-status').textContent = '';
    const versions = ['current', 'legacy'].filter(key => {
      const result = get(key + '-result');
      result.textContent = '';
      result.parentElement.hidden = ![key, 'both'].includes(get('versions').value);
      return !result.parentElement.hidden;
    });
    const values = await Promise.all(versions.map(async key => {
      const data = await execute({ action: 'compare', files, stdin, legacy: key === 'legacy' })
        .catch(e => ({ status: 1, text: e.message }));
      if (generation === id) get(key + '-result').textContent =
        (data.status ? 'エラー' : '完了') + '\n' + data.text;
      return data;
    }));
    if (generation !== id) return;
    if (values.length === 2) {
      const [a, b] = values;
      get('compare-status').textContent = a.status === b.status && a.text === b.text
        ? '実行状態と出力は同じです。' : '実行状態または出力に違いがあります。';
    }
    note.textContent = '';
    lock(false);
  };
}
