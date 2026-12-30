import { evaluate } from './watch.js';

const get = id => document.getElementById(id);
function node(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

function variable(item, expanded, path = []) {
  const label = node(item.children ? 'summary' : 'div', item.name + '  ');
  label.append(node('code', item.value + (item.ref ? ' #' + item.ref : '') + (item.cycle ? ' ↩' : item.partial ? ' …' : '')));
  if (!item.children) return label;
  const tree = document.createElement('details');
  const keys = [...path, item.name];
  tree.dataset.key = JSON.stringify(keys);
  tree.open = expanded.has(tree.dataset.key);
  tree.append(label);
  const rows = item.children;
  // Show rows in their actual order; keep individual cells inspectable.
  if (item.value.startsWith('Array(') && rows.every(row => !row.cycle && !row.partial && row.value.startsWith('Array('))) {
    const grid = document.createElement('table');
    grid.setAttribute('aria-label', item.name + ' の二次元配列');
    for (const row of rows) {
      const tr = grid.insertRow();
      tr.append(node('th', row.name));
      for (const cell of row.children ?? []) {
        const td = tr.insertCell();
        td.title = item.name + row.name + cell.name;
        td.textContent = cell.value;
      }
    }
    tree.append(grid);
  }
  for (const field of rows) tree.append(variable(field, expanded, keys));
  const size = /^(?:Array|Hash)\((\d+)\)$/.exec(item.value);
  if (size && Number(size[1]) > rows.length) tree.append(node('small', '以降は省略'));
  return tree;
}

export function setupInspector(canDebug) {
  const locals = get('locals');
  const watch = get('watch');
  const results = get('watch-results');
  const reason = get('debug-reason');
  let snapshot;
  const expanded = new Set();

  function refresh() {
    results.replaceChildren();
    if (!snapshot) return;
    const expressions = watch.value.split('\n').map(line => line.trim()).filter(Boolean);
    for (const expr of expressions.slice(0, 12)) {
      const value = document.createElement('dd');
      try { value.textContent = evaluate(expr, snapshot); }
      catch (error) {
        value.className = 'stderr';
        value.textContent = error.message;
      }
      results.append(node('dt', expr), value);
    }
    if (expressions.length > 12) results.append(node('dt', '12 式まで表示'));
  }
  watch.addEventListener('input', refresh);

  function update(state, event, debug, interactive) {
    const paused = state === 'paused';
    const running = state === 'running';
    for (const name of ['step', 'next', 'continue', 'out']) get(name).disabled = !paused;
    get('frame').disabled = !paused || !interactive;
    get('pause').disabled = !running || !debug;
    get('exceptions').disabled = !canDebug || paused || running;
    reason.textContent = event.conditionError ? '停止条件のエラー　' + event.conditionError :
      ['ステップ', 'ブレークポイント', '手動で一時停止', '例外発生', 'フレーム境界', 'データ変更', '履歴を再現', '再現不一致'][event.reason] || '';
    if (event.exception) reason.textContent += '　' + event.exception;
    // Preserve expanded boards between consecutive steps in the same run.
    if (!paused) {
      expanded.clear();
      if (running && snapshot) {
        for (const el of locals.querySelectorAll('details[open]')) expanded.add(el.dataset.key);
      }
    }
    snapshot = event.locals;
    locals.dataset.empty = paused ? '変数なし' : '一時停止すると値が表示されます';
    locals.replaceChildren(...(snapshot ?? []).map(item => variable(item, expanded)));
    refresh();
    const refs = new Map();
    function link(items, prefix) {
      for (const item of items) {
        const path = prefix + item.name;
        if (item.ref) {
          if (!refs.has(item.ref)) refs.set(item.ref, []);
          refs.get(item.ref).push(path);
        }
        if (item.children) link(item.children, path + (item.value.startsWith('Array(') ? '' : '.'));
      }
    }
    link(snapshot ?? [], '');
    const edges = [...refs].filter(([, names]) => names.length > 1).slice(0, 32);
    get('references').textContent = edges.map(([id, names]) =>
      names.slice(0, 6).join(' · ') + ' → #' + id).join('\n');
    const metrics = get('metrics');
    metrics.replaceChildren();
    if (!event.stats) return;
    const { memory, allocated, live, phase, growth, methods } = event.stats;
    metrics.append(node('div', 'Wasm 線形メモリ　' + (memory / 1048576).toFixed(1) + ' MiB'),
      node('div', 'ヒープ使用量　' + Math.round(allocated / 1024) + ' KiB'),
      node('div', 'GC ' + event.stats.collections + ' 回 · ' + phase + '　生存オブジェクト ' + live),
      node('div', 'GC 後の割当増加　' + Math.round(growth / 1024) + ' KiB'));
    for (const method of methods) {
      const row = node('div', method.file + ' · ' + method.name);
      row.append(node('code', method.ms.toFixed(2) + ' ms'));
      metrics.append(row);
    }
  }
  return { update };
}
