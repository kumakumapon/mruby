import { libraryIndex, documentation, skeletons } from './library-index.js';
import { download } from './projects.js';
import { readZip, rubyZip } from './zip.js';
import { validateProject } from './runtime.js';

const get = id => document.getElementById(id);
function node(name, text = '') {
  const el = document.createElement(name);
  el.textContent = text;
  return el;
}

function jump(editor, location, label) {
  const button = node('button', label);
  button.onclick = () => {
    get('learn-dialog').close();
    editor.reveal({ file: location.path, line: location.line, offset: location.offset }, true);
  };
  return button;
}

function tree(index, editor) {
  const root = get('library-tree');
  root.replaceChildren();
  const query = get('library-search').value.trim().toLowerCase();
  const groups = new Map();
  function group(key, title, parent) {
    if (!groups.has(key)) {
      const folder = node('details');
      folder.open = true;
      folder.append(node('summary', title));
      parent.append(folder);
      groups.set(key, folder);
    }
    return groups.get(key);
  }
  let count = 0;
  for (const item of index.definitions) {
    if (!(item.path + ' ' + item.full).toLowerCase().includes(query)) continue;
    if (++count > 300) {
      root.append(node('p', '先頭 300 件を表示中です。検索で絞り込めます。'));
      break;
    }
    const folder = group(item.path, item.path, root);
    const parent = groups.get(item.parent?.item) || folder;
    const container = item.kind === 'def' ? parent : group(item, item.kind + ' ' + item.full, parent);
    const row = node('div');
    row.className = 'symbol-row';
    const label = item.kind === 'def' ? item.full + item.args : item.full;
    row.append(node('code', label), jump(editor, item, '定義へ · ' + item.line + ' 行'));
    const uses = index.references.get(item.name.split('::').at(-1)) || [];
    const details = node('details');
    details.append(node('summary', '使用候補 ' + uses.length + ' 件'));
    details.ontoggle = () => {
      if (!details.open || details.childElementCount > 1) return;
      for (const use of uses.slice(0, 100)) details.append(jump(editor, use, use.path + ' · ' + use.line + ' 行'));
      if (uses.length > 100) details.append('先頭 100 件を表示中');
    };
    row.append(details);
    container.append(row);
  }
  if (!count) root.textContent = '該当する定義はありません。';
}

function graph(index, editor) {
  const view = get('library-graph');
  view.replaceChildren();
  function arrow(left, right, label) {
    const row = node('div');
    row.className = 'dependency';
    row.append(left, node('span', '→'), node('code', right), node('small', label));
    view.append(row);
  }
  for (const item of index.inheritance.slice(0, 100)) arrow(jump(editor, item, item.full), item.base, '継承');
  for (const { from, path, names } of index.dependencies.slice(0, 100)) {
    arrow(jump(editor, from, from.path), path, [...names].join(' · '));
  }
  if (!view.childElementCount) view.textContent = '継承・ファイル間の参照候補はありません。';
  if (index.dependencies.length > 100 || index.inheritance.length > 100) view.append('各種の先頭 100 件を表示中');
}

export function displayCoverage(coverage, files, editor) {
  const panel = get('test-coverage');
  panel.replaceChildren();
  let hits = 0, total = 0;
  for (const { path, lines } of coverage) {
    const code = files.find(file => file.path === path).source.split('\n');
    const missed = [];
    let covered = 0, offset = 0;
    lines.forEach((state, i) => {
      // Synthetic returns can map to a trailing blank or comment.
      if (state && code[i].trim() && !code[i].trimStart().startsWith('#')) {
        if (state === 2) covered++;
        else missed.push({ path, line: i + 1, offset });
      }
      offset += code[i].length + 1;
    });
    const count = covered + missed.length;
    hits += covered;
    total += count;
    const details = node('details');
    details.append(node('summary', path + ' · ' + covered + '/' + count + ' 行 · 未実行 ' + missed.length));
    details.ontoggle = () => {
      if (!details.open || details.childElementCount > 1) return;
      for (const loc of missed.slice(0, 200)) {
        details.append(jump(editor, loc, loc.line + ' 行 · ' + code[loc.line - 1].trim().slice(0, 100)));
      }
      if (missed.length > 200) details.append('先頭 200 件を表示中');
    };
    panel.append(details);
  }
  panel.prepend(node('h3', '行カバレッジ · ' + (total ? (100 * hits / total).toFixed(1) + '% · ' +
    hits + '/' + total + ' 行' : '対象行なし')), node('p', '読み込みとテスト中に通った命令の行です。ファイルを開くと未実行行に移動できます。'));
}

export function setupLibrary(editor, select, run) {
  let index, generation = 0;
  const note = get('library-status');
  const io = get('library-io');
  const picker = get('library-zip');
  const inputs = get('library-files');
  const results = get('bench-result');
  const search = get('library-search');

  function clear() {
    generation++;
    index = null;
    search.value = '';
    get('library-package').open = false;
    for (const el of [inputs, note, io, results, get('library-tree'), get('library-graph'), get('test-coverage')]) {
      el.replaceChildren();
    }
  }

  function show() {
    if (index) return;
    const { files } = editor.current();
    index = libraryIndex(files);
    note.textContent = files.length + ' ファイル · ' + index.definitions.length + ' 定義';
    tree(index, editor);
    graph(index, editor);
    for (const file of files.slice(0, -1)) {
      const label = node('label');
      const box = node('input');
      box.type = 'checkbox';
      box.checked = true;
      box.value = file.path;
      label.append(box, file.path);
      inputs.append(label);
    }
    if (!inputs.childElementCount) inputs.textContent = '保存するには main.rb 以外のファイルを追加してください。';
  }
  search.oninput = () => tree(index, editor);
  get('library-doc').onclick = () => {
    if (!index.definitions.length) { note.textContent = '定義がありません。'; return; }
    download('API.md', new Blob([documentation(index)], { type: 'text/markdown;charset=utf-8' }));
  };
  get('library-stubs').onclick = () => {
    const tests = get('test-source');
    const stubs = skeletons(index);
    if (!stubs) { note.textContent = 'メソッドの定義がありません。'; return; }
    const next = (tests.value ? tests.value + '\n' : '') + stubs;
    if (next.length > tests.maxLength) { note.textContent = 'テスト欄の上限を超えます。'; return; }
    tests.value = next;
    tests.dispatchEvent(new Event('input'));
    select('tests');
    tests.focus();
    tests.setSelectionRange(next.length, next.length);
  };
  get('library-export').onclick = () => {
    const paths = new Set([...inputs.querySelectorAll(':checked')].map(box => box.value));
    const files = editor.current().files.filter(f => paths.has(f.path) && f.path !== 'main.rb');
    if (!files.length) { io.textContent = 'ファイルを選択してください。'; return; }
    const error = validateProject([...files, { path: 'main.rb', source: '' }], '');
    if (error) { io.textContent = error; return; }
    download('library.zip', rubyZip(files));
    io.textContent = files.length + ' ファイルを保存しました。';
  };
  get('library-import').onclick = () => picker.click();
  picker.onchange = async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    const id = ++generation;
    try {
      const additions = await readZip(file);
      if (id !== generation || !get('learn-dialog').open || get('library').hidden || get('library').inert) return;
      if (additions.some(f => f.path === 'main.rb')) throw new Error('main.rb を含む ZIP はプロジェクトとして読み込んでください。');
      for (const addition of additions) addition.source = addition.source.replace(/\r\n?/g, '\n');
      const project = editor.current();
      project.files.splice(-1, 0, ...additions);
      const error = validateProject(project.files, project.stdin);
      if (error) throw new Error(error);
      project.active = additions[0].path;
      get('learn-dialog').close();
      editor.copy(project, 'ライブラリ追加 · ' + project.label.slice(0, 40));
    } catch (e) {
      if (generation === id) io.textContent = e.message;
    }
  };
  get('library-bench').onclick = () => {
    const { files, stdin } = editor.current();
    results.replaceChildren();
    run('benchmark', { files, stdin }, ({ samples, status, text }) => {
      if (status) { note.textContent = '計測中断'; results.append(node('pre', text)); return; }
      const sorted = [...samples].sort((a, b) => a - b);
      note.textContent = '中央値 ' + sorted[2].toFixed(2) + ' ms · 最小 ' + sorted[0].toFixed(2) +
        ' ms · 最大 ' + sorted[4].toFixed(2) + ' ms';
      results.append(node('p', '同じ全ファイルと標準入力で予備 1 回、計測 5 回。VM 初期化とコンパイルを含みます。'),
        node('pre', samples.map(n => n.toFixed(2)).join(' / ') + ' ms\n' + text));
    }, note);
  };
  return { show, clear };
}
