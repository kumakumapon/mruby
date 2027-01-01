// Use a bounded longest common subsequence table. For very large edits retain
// common edges and present the changed middle as a single selectable block.
export function blocks(before, after) {
  const a = before.split('\n'), b = after.split('\n');
  let i = 0, j = 0, n = a.length, m = b.length;
  while (i < n && j < m && a[i] === b[j]) { i++; j++; }
  while (n > i && m > j && a[n - 1] === b[m - 1]) { n--; m--; }
  const changes = [];
  const width = m - j + 1;
  const size = (n - i + 1) * width;
  const lengths = new Uint16Array(size <= 1000000 ? size : 0);
  const at = (x, y) => (x - i) * width + y - j;
  if (lengths.length) {
    for (let x = n - 1; x >= i; x--) {
      for (let y = m - 1; y >= j; y--) {
        const p = at(x, y);
        lengths[p] = a[x] === b[y] ? lengths[p + width + 1] + 1
          : Math.max(lengths[p + width], lengths[p + 1]);
      }
    }
  }
  let x = i, y = j;
  while (x < n || y < m) {
    if (x < n && y < m && a[x] === b[y]) { x++; y++; continue; }
    const start = x, dest = y;
    if (!lengths.length || changes.length >= 100) {
      x = n;
      y = m;
    } else {
      while ((x < n || y < m) && (x === n || y === m || a[x] !== b[y])) {
        if (y === m || (x < n && lengths[at(x + 1, y)] >= lengths[at(x, y + 1)])) x++;
        else y++;
      }
    }
    changes.push({ start, dest, removed: a.slice(start, x), added: b.slice(dest, y) });
  }
  return changes;
}

export function differences(base, target) {
  const changes = [];
  const sequence = files => files.map(f => f.path);
  for (const path of new Set([...sequence(base.files), ...sequence(target.files)])) {
    const from = base.files.find(f => f.path === path);
    const to = target.files.find(f => f.path === path);
    if (!from || !to) {
      changes.push({ path, file: to, start: 0, dest: 0, removed: from ? from.source.split('\n') : [],
        added: to ? to.source.split('\n') : [] });
    } else {
      for (const change of blocks(from.source, to.source)) changes.push({ path, ...change });
    }
  }
  return changes;
}

export function applyChanges(base, target, changes) {
  const files = base.files.slice();
  for (const change of changes.slice().reverse()) {
    const { path, start, removed, added } = change;
    const index = files.findIndex(file => file.path === path);
    if ('file' in change) {
      if (change.file) {
        const order = target.files.map(f => f.path);
        const next = files.findIndex(f => order.indexOf(f.path) > order.indexOf(path));
        files.splice(next, 0, change.file);
      } else files.splice(index, 1);
    } else {
      const lines = files[index].source.split('\n');
      files[index] = { path, source: [...lines.slice(0, start), ...added,
        ...lines.slice(start + removed.length)].join('\n') };
    }
  }
  return { ...base, files, active: files.some(f => f.path === base.active) ? base.active : 'main.rb' };
}

// One scrolling surface keeps matching blocks aligned even when a side wraps.
// Use two text nodes per block, not one DOM subtree per source line.
export function renderDiff(container, changes, note = '') {
  const preview = document.createElement('pre');
  preview.className = 'source-diff';
  container.replaceChildren();
  if (note) container.append(note);
  if (!changes.length) {
    preview.textContent = 'ソースの差分なし';
    container.append(preview);
    return;
  }
  const toggle = document.createElement('button');
  toggle.type = 'button';
  const layout = split => {
    preview.classList.toggle('split', split);
    toggle.textContent = split ? '上下に表示' : '左右に表示';
  };
  layout(matchMedia('(min-width: 700px)').matches);
  toggle.onclick = () => layout(!preview.classList.contains('split'));
  function span(style, text) {
    const element = document.createElement('span');
    element.className = style;
    element.textContent = text;
    return element;
  }
  function lines(values, sign, start) {
    return values.map((line, i) => (start + i + 1) + '  ' + sign + ' ' + line).join('\n');
  }
  changes.forEach(({ path, start, dest, removed, added }, i) => {
    const group = span('diff-block', '');
    const operation = !removed.length ? '追加' : !added.length ? '削除' : '変更';
    const title = '#' + (i + 1) + '  ' + path + ' · ' + operation;
    group.append(span('diff-heading', title),
      span('diff-before', lines(removed, '-', start)),
      span('diff-after', lines(added, '+', dest)));
    preview.append(group);
  });
  container.append(toggle, preview);
}

export function comparison(container, base, target, restore) {
  const changes = differences(base, target);
  const labels = { data: '仮想ファイル', stdin: '標準入力', tests: 'テスト', watch: 'ウォッチ', terminal: '画面設定',
    assets: '素材', gameState: 'セーブ', publication: '配布設定' };
  const different = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
  const other = Object.keys(labels).filter(k => different(base[k], target[k])).map(k => labels[k]);
  const settings = project => project.files.map(({ source, ...rest }) => rest);
  if (different(settings(base), settings(target))) other.push('ファイル構成・停止設定');
  renderDiff(container, changes, other.length ? 'その他の変更：' + other.join('、') : '');
  if (!changes.length) return;
  if (target.github?.private && (!base.github?.private || base.github.repoId !== target.github.repoId)) {
    container.append('非公開の変更を別のリポジトリや作業領域に部分復元できません。');
    return;
  }
  const button = document.createElement('button');
  button.textContent = '選択部分を復元';
  button.disabled = true;
  const boxes = changes.map(({ path, start }, i) => {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.onchange = () => { button.disabled = !boxes.some(b => b.checked); };
    label.append(box, ' #' + (i + 1) + ' ' + path + ' L' + (start + 1));
    container.append(label);
    return box;
  });
  button.onclick = () => restore(applyChanges(base, target, changes.filter((_, i) => boxes[i].checked)));
  container.append(button);
}
