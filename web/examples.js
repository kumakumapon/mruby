import { routeAssets } from './star-route.js';
import { examples } from './catalog.js';

export { examples };

function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replaceAll('#', '.');
}

function matches(entry, terms) {
  const index = normalize([
    entry.title, entry.category, entry.keywords, entry.description, ...entry.gems,
    ...entry.files.map(file => file.source)
  ].join(' '));
  return terms.every(term => index.includes(term));
}

export function setupExamples({ insert, openProject }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'examples-dialog';
  dialog.setAttribute('aria-labelledby', 'example-heading');
  dialog.innerHTML = `
    <div class="example-heading">
      <h2 id="example-heading">作例を探す</h2>
      <input id="example-search" type="search" aria-label="作例を検索" autofocus
        placeholder="条件分岐、配列、Math.sqrt など" autocomplete="off" spellcheck="false">
      <button id="example-close" type="button" aria-label="閉じる">×</button>
    </div>
    <div class="example-body">
      <div class="example-nav">
        <div id="example-filters" role="group" aria-label="作例の分類">
          <button data-category="">すべて</button>
          <button data-category="文法">文法</button>
          <button data-category="ライブラリ">ライブラリ</button>
        </div>
        <div id="example-list" aria-label="検索結果"></div>
      </div>
      <div id="example-pane">
        <h3 id="example-title"></h3>
        <p id="example-description"></p>
        <div id="example-unavailable" hidden></div>
        <div id="example-preview" hidden>
          <div class="example-files">
            <div id="example-tabs" role="group" aria-label="作例のファイル"></div>
            <button id="example-reset" class="link">元に戻す</button>
          </div>
          <div class="example-editor">
            <pre id="example-lines" aria-hidden="true"></pre>
            <textarea id="example-code" aria-label="作例のコード" wrap="off" spellcheck="false"
              autocapitalize="off" autocorrect="off"></textarea>
          </div>
          <div class="example-guide">
            <div>期待出力<pre id="example-expected"></pre></div>
            <div>停止位置と変数<p id="example-pause"></p></div>
          </div>
          <p class="example-tip">挿入する部分を選択できます。未選択なら表示中のファイル全体を挿入します。</p>
          <div class="example-actions">
            <button id="example-insert">カーソル位置に挿入</button>
            <button id="example-open">新しい作業領域で開く</button>
          </div>
        </div>
      </div>
    </div>`;
  document.body.append(dialog);

  const get = name => dialog.querySelector('#example-' + name);
  const search = get('search');
  const code = get('code');
  const lines = get('lines');
  const list = get('list');
  const filters = get('filters');
  const tabs = get('tabs');
  // Preserve edits across search and file changes without changing the catalog.
  const drafts = new Map();
  let category = '', entry, files, current;

  function drawLines() {
    const count = code.value.split('\n').length;
    const stop = current.breakpoints[0];
    lines.replaceChildren();
    // Don't build a full-size gutter for a long paste in a small preview.
    lines.hidden = count > 1000;
    get('reset').disabled = files.every((file, i) => file.source === entry.files[i].source);
    if (lines.hidden) return;
    for (let n = 1; n <= count; n++) {
      const row = document.createElement('span');
      row.textContent = n;
      if (n === stop) row.className = 'example-stop';
      lines.append(row);
    }
    lines.scrollTop = code.scrollTop;
  }

  function showFile(file) {
    current = file;
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', tab.dataset.path === file.path);
    code.value = file.source;
    code.scrollTop = code.scrollLeft = 0;
    code.setSelectionRange(0, 0);
    drawLines();
  }

  function show(selected) {
    entry = selected;
    for (const button of list.children) button.setAttribute('aria-pressed', button.dataset.example === entry?.id);
    get('pane').scrollTop = 0;
    get('title').textContent = entry?.title ?? '作例が見つかりません';
    get('description').textContent = entry?.description ?? '検索語を短くするか、分類を「すべて」に変えてください。';
    get('preview').hidden = !entry?.available;
    const unavailable = get('unavailable');
    unavailable.hidden = !entry || entry.available;
    if (!entry) return;

    if (!entry.available) {
      const message = entry.missing.length
        ? 'このビルドには ' + entry.missing.join('、') + ' が含まれていません。'
        : 'この環境では利用できません。';
      let alternative = entry;
      while (!alternative.available) alternative = examples.find(item => item.id === alternative.alternative);
      const button = document.createElement('button');
      button.dataset.alternative = alternative.id;
      button.textContent = '代わりに試す　' + alternative.title;
      button.onclick = () => {
        search.value = category = '';
        filter(alternative);
        list.querySelector('[aria-pressed=true]').scrollIntoView({ block: 'nearest' });
      };
      unavailable.replaceChildren(message, button);
      return;
    }

    if (!drafts.has(entry.id)) drafts.set(entry.id, structuredClone(entry.files));
    files = drafts.get(entry.id);
    tabs.replaceChildren();
    for (const file of files) {
      const tab = document.createElement('button');
      tab.textContent = file.path;
      tab.dataset.path = file.path;
      tab.onclick = () => showFile(file);
      tabs.append(tab);
    }
    get('expected').textContent = entry.expected;
    const stop = entry.files.find(file => file.breakpoints.length);
    get('pause').textContent = stop.path + ':' + entry.line + '\n' + entry.variables.join(', ');
    showFile(files[0]);
  }

  function filter(preferred) {
    const terms = normalize(search.value).trim().split(/\s+/);
    const hits = examples.filter(item => (!category || item.category === category) && matches(item, terms));
    // Prefer a named API over a passing reference to it in another example.
    const primary = item => terms.every(term => normalize(item.title).includes(term));
    hits.sort((a, b) => Number(primary(b)) - Number(primary(a)));
    for (const button of filters.children) button.setAttribute('aria-pressed', button.dataset.category === category);
    list.replaceChildren();
    for (const item of hits) {
      const button = document.createElement('button');
      button.dataset.example = item.id;
      button.textContent = item.title;
      if (!item.available) button.append('（未対応）');
      button.onclick = () => show(item);
      list.append(button);
    }
    list.scrollTop = 0;
    show(preferred ?? hits[0]);
  }

  for (const button of filters.children) {
    button.onclick = () => {
      category = button.dataset.category;
      filter();
    };
  }
  search.oninput = () => filter();
  code.onscroll = () => { lines.scrollTop = code.scrollTop; };
  code.oninput = () => {
    current.source = code.value;
    drawLines();
  };
  get('reset').onclick = () => {
    drafts.delete(entry.id);
    show(entry);
  };
  get('insert').onclick = () => {
    const fragment = code.value.slice(code.selectionStart, code.selectionEnd);
    dialog.close();
    insert(fragment || code.value);
  };
  get('open').onclick = () => {
    dialog.close();
    const assets = entry.id === 'star-route' ? routeAssets() : [];
    openProject(structuredClone(files), entry.title, entry.graphics ? { graphics: true } : undefined, assets);
  };
  get('close').onclick = () => dialog.close();
  document.getElementById('examples').onclick = () => {
    dialog.showModal();
    search.value = category = '';
    filter();
  };
}
