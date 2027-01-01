import { routeAssets } from './star-route.js';
import { toneWav } from './assets.js';
import { setupLessons } from './lessons.js';
import { setupLibrary, displayCoverage } from './library.js';
import { table } from './api-table.js';
import { fields, verdict } from './comparison.js';
import { reference } from './reference.js';
import { activeGems } from './gems.js';
import { validateProject } from './runtime.js';

const get = id => document.getElementById(id);

function comparisonView(pair, status = verdict(pair), reason = '') {
  const view = document.createElement('div');
  view.className = 'comparison';
  const title = document.createElement('strong');
  title.dataset.verdict = status;
  title.textContent = status + (reason ? ' · ' + reason : '');
  view.append(title);
  if (!pair.every(Boolean)) return view;
  const grid = document.createElement('table');
  function line(values, header) {
    const row = grid.insertRow();
    if (!header && values[1] !== values[2]) row.className = 'different';
    values.forEach((value, i) => {
      const cell = document.createElement(header || !i ? 'th' : 'td');
      cell.textContent = value == null ? '—' : value === '' ? '（空）' : value;
      row.append(cell);
    });
  }
  line(['観測項目', ...table.versions], true);
  for (const [key, label] of Object.entries(fields)) {
    const values = pair.map(item => item[key]);
    if (values.every(value => value === undefined)) continue;
    line([label + (values[0] !== values[1] ? ' · 差' : ''), ...values]);
  }
  view.append(grid);
  return view;
}

function crubyResults(cases) {
  const view = document.createElement('div');
  view.className = 'comparison cruby-results';
  const results = document.createElement('table');
  const caption = results.createCaption();
  caption.textContent = 'CRuby 互換性 · 固定した式の出力（例外はクラス名）';
  const header = results.createTHead().insertRow();
  for (const label of ['検証した式', 'mruby ' + table.versions[0], 'CRuby ' + table.cruby.version]) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    header.append(cell);
  }
  const body = results.createTBody();
  for (const item of cases) {
    const row = body.insertRow();
    const verdict = document.createElement('strong');
    verdict.dataset.verdict = verdict.textContent = item.equal ? '一致' : '差あり';
    row.insertCell().append(verdict, ' ', item.expression);
    row.insertCell().textContent = item.mruby;
    row.insertCell().textContent = item.cruby;
  }
  view.append(results);
  return view;
}

function setupReference(select, editor, run) {
  const { cases, different, version } = table.cruby;
  const byApi = new Map();
  for (const item of cases) {
    if (!item.api) continue;
    if (!byApi.has(item.api)) byApi.set(item.api, []);
    byApi.get(item.api).push(item);
  }
  get('cruby-summary').textContent = 'mruby ' + table.versions[0] + ' / CRuby ' + version +
    ' · ' + cases.length + ' 例中 ' + (cases.length - different) + ' 件一致・' + different + ' 件差あり';
  get('cruby-extra').append(crubyResults(cases.filter(item => !item.api || !item.equal)));
  const search = get('api-search');
  const category = get('api-category');
  const list = get('api-list');
  const gems = get('gem-list');
  const dialog = get('learn-dialog');
  const normalize = value => value.normalize('NFKC').toLowerCase().replaceAll('#', '.');
  const status = new Map(table.rows.map(([name, ...values]) => [name, values]));
  const entries = reference.map(entry => {
    const legacy = table.legacy[entry.id];
    const probes = byApi.get(entry.id);
    const badge = !probes ? '' : probes.some(item => !item.equal) ? 'CRuby 差あり' : 'CRuby 一致';
    return {
      ...entry, legacy, probes, badge,
      name: normalize(entry.signature),
      versions: status.get(entry.id),
      resultType: table.resultTypes[entry.id],
      index: normalize([badge, entry.category, entry.signature, entry.description, entry.source, entry.gem,
        entry.returns, entry.exceptions, legacy?.error, legacy?.reason, legacy?.source,
        entry.mode === 'repl' ? 'REPL' : ''].join(' '))
    };
  });
  for (const name of new Set(entries.map(entry => entry.category))) {
    category.add(new Option(name, name));
  }

  const matrix = get('api-matrix');
  const support = get('api-support');
  const versions = get('api-versions');
  const rows = get('api-rows');
  const pages = get('api-pages');
  const page = get('api-page');
  const bottom = get('api-bottom');
  const labels = {
    pass: '例成功', error: '例エラー', defined: '登録', gem: '組込',
    tests: 'テスト', terminal: '対話', graphics: 'Canvas', null: '—'
  };
  const policies = {
    missing: ['専用作例なし', '名前の下に掲載方針を表示します。下線のある名前から関連する作例を開けます。'],
    candidate: ['追加候補', '独立した作例を検討している項目です。'],
    shared: ['既存作例を参照', '別名や共通する呼び出し方を確認できる作例に移動します。'],
    namespace: ['クラス・モジュール', '名前を選ぶと、そのクラスやモジュールに関連する作例を検索します。'],
    restricted: ['環境・状態に依存', '実行環境の制約や、VM 全体への影響を考慮して、専用作例を見送っています。'],
    internal: ['内部処理用', '内部用の値や初期化処理は、通常の呼び出し例の対象外です。']
  };
  const gaps = Object.values(table.gaps);
  for (const [kind, [label]] of Object.entries(policies)) {
    const count = kind === 'missing' ? gaps.length : gaps.filter(gap => gap.kind === kind).length;
    get('api-gap-options').append(new Option(label + '（' + count + '）', kind));
  }
  const examples = new Map(entries.map(entry => [entry.id, entry]));
  const packages = [...new Set(table.gems.flat())].sort().map(name =>
    [name, ...table.gems.map(names => names.includes(name) ? 'gem' : null)]);
  table.versions.forEach((version, i) => {
    versions.querySelectorAll('th')[i + 1].textContent = version;
  });

  // Filter the full catalogue, but only create nodes for the current page.
  // Keep the selector stable while paging, including for keyboard navigation.
  function visible(items, size, index) {
    const count = Math.ceil(items.length / size);
    pages.hidden = bottom.hidden = count < 2;
    if (count < 2) {
      page.replaceChildren();
      return items;
    }
    if (page.length !== count) {
      page.replaceChildren(...Array.from({ length: count }, (_, i) =>
        new Option((i + 1) + ' / ' + count + ' ページ', i)));
    }
    page.selectedIndex = index;
    get('api-prev').disabled = get('api-back').disabled = index === 0;
    get('api-next').disabled = get('api-forward').disabled = index === count - 1;
    bottom.querySelector('span').textContent = page.selectedOptions[0].textContent;
    return items.slice(index * size, (index + 1) * size);
  }

  function release() {
    list.replaceChildren();
    rows.replaceChildren();
  }

  function toggleMatrix() {
    versions.hidden = !versions.hidden;
    matrix.setAttribute('aria-pressed', String(!versions.hidden));
    matrix.textContent = versions.hidden ? 'バージョン別対応表' : '作例一覧に戻る';
    support.hidden = versions.hidden;
    category.hidden = list.hidden = gems.hidden = get('compatibility').hidden = !versions.hidden;
    get('api-hint').textContent = versions.hidden ?
      '例は自動実行されません。表示例は 4.1.0 の初期状態です。' : '下線のある名前から作例を開けます。';
    show();
  }

  function showMatrix(terms, index) {
    const source = support.value === 'gems' ? packages : table.rows;
    const policy = policies[support.value];
    const guide = get('api-gap-guide');
    guide.hidden = !policy;
    guide.textContent = policy?.[1] || '';
    const found = source.filter(([name, current, legacy]) => {
      const example = examples.get(name);
      const gap = table.gaps[name];
      if (policy && (!gap || (support.value !== 'missing' && support.value !== gap.kind))) return false;
      if (support.value === 'examples' && !example) return false;
      if (support.value === 'errors' && !example?.errorSource) return false;
      if (support.value === 'legacy' && !example?.legacy) return false;
      const observed = table.behavior[name];
      if (support.value === 'successful-diff' && (legacy !== 'pass' || observed?.normal.verdict !== '差あり')) return false;
      if (support.value === 'behavior' && observed?.normal.verdict !== '差あり') return false;
      if (support.value === 'invalid' && observed?.invalid?.verdict !== '差あり') return false;
      if (support.value === 'same' && observed?.normal.verdict !== '一致') return false;
      if (support.value === 'unknown' && observed?.normal.verdict !== '未検証' &&
          observed?.invalid?.verdict !== '未検証') return false;
      if (support.value === 'diff' && current === legacy) return false;
      if (support.value === 'common' && !(current && legacy && legacy !== 'error')) return false;
      const text = example ? example.index : normalize(name);
      return terms.every(term => text.includes(term));
    });
    for (const [name, current, legacy] of visible(found, 60, index)) {
      const example = examples.get(name);
      const gap = table.gaps[name];
      const abnormal = support.value === 'invalid' ||
        (support.value === 'unknown' && table.behavior[name]?.invalid?.verdict === '未検証');
      const row = rows.insertRow();
      const title = document.createElement('th');
      title.scope = 'row';
      const target = example || examples.get(gap?.target);
      if (target || gap?.kind === 'namespace') {
        const link = document.createElement('button');
        link.textContent = name;
        link.onclick = () => {
          const owner = name === 'Fixnum' ? 'Integer' : name;
          search.value = target ? target.signature : owner + (owner === 'Thread::Backtrace' ? '::' : '.');
          category.value = target?.category || '';
          toggleMatrix();
          if (['legacy', 'successful-diff', 'behavior', 'invalid', 'same', 'unknown'].includes(support.value)) {
            const details = list.querySelector('details');
            details.addEventListener('toggle', () => {
              const target = support.value === 'legacy' ? '.api-legacy' :
                abnormal ? '.invalid-case' : '.normal-case';
              details.querySelector(target)?.scrollIntoView({ block: 'center' });
            }, { once: true });
            details.open = true;
            details.querySelector('summary').focus();
          } else search.focus();
        };
        title.append(link);
      } else title.textContent = name;
      if (gap) {
        const note = document.createElement('small');
        note.textContent = gap.target ? '→ ' + gap.target : policies[gap.kind][0];
        title.append(note);
      }
      if (table.behavior[name]) {
        const badge = document.createElement('small');
        const key = abnormal ? 'invalid' : 'normal';
        badge.textContent = (key === 'invalid' ? '異常入力 ' : '作例 ') + table.behavior[name][key].verdict;
        title.append(badge);
      }
      row.append(title);
      for (const value of [current, legacy]) {
        const cell = row.insertCell();
        cell.dataset.status = value;
        cell.textContent = !value && example ? '対象外' : labels[value];
      }
    }
    get('api-scroll').scrollTop = 0;
    get('api-count').textContent = (source === packages ? 'mrbgem ' : 'API ') +
      found.length + ' / ' + source.length + ' 件';
  }

  function insertExample(code) {
    const input = get('source');
    if (input.readOnly) return;
    const { selectionStart: start, selectionEnd: end, value } = input;
    if (start !== end && !confirm('選択範囲を作例で置き換えますか？')) return;
    const { files, active } = editor.current();
    files.find(file => file.path === active).source = value.slice(0, start) + code + value.slice(end);
    const error = validateProject(files, '');
    if (error) return alert(error);
    dialog.close();
    editor.insert(code);
  }

  function detailsFor(entry) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = entry.legacy ? '仕様と関連 API · 4.0.0 代替例' : '仕様と関連 API';
    details.append(summary);
    details.ontoggle = () => {
      if (!details.isConnected || !details.open || details.childElementCount > 1) return;
      const spec = document.createElement('dl');
      for (const [label, value] of [
        ['所属', entry.owner + ' · ' + (entry.gem || (entry.mode === 'repl' ? '標準・組み込み' : 'Playground'))],
        ['引数・ブロック', entry.parameters || 'この例では指定なし'],
        ['戻り値（掲載形式）', entry.returns],
        ['例の最終値の型', entry.resultType],
        ['例外の例（4.1.0）', entry.exceptions],
        ['CRuby 互換性', entry.probes ? '' : '未検証']
      ]) {
        if (!value) continue;
        const term = document.createElement('dt');
        const text = document.createElement('dd');
        term.textContent = label;
        text.textContent = value;
        spec.append(term, text);
      }
      details.append(spec);
      if (entry.probes) details.append(crubyResults(entry.probes));
      if (entry.errorSource) {
        const failure = document.createElement('pre');
        failure.className = 'api-failure';
        failure.textContent = entry.errorSource;
        failure.setAttribute('aria-label', '例外を再現するコード');
        details.append(failure);
      }
      const observed = table.behavior[entry.id];
      if (observed) {
        for (const key of ['normal', 'invalid']) {
          const sample = observed[key];
          if (!sample) continue;
          const block = document.createElement('section');
          block.className = key + '-case';
          const title = key === 'normal' ? '通常入力' : '異常入力';
          const source = key === 'normal' ? entry.source : entry.errorSource;
          const button = document.createElement('button');
          button.textContent = title + 'を両版で再実行';
          const result = document.createElement('div');
          result.ariaLive = 'polite';
          const example = { files: [{ path: 'main.rb', source }], stdin: '' };
          button.onclick = () => run('compare', example, pair => {
            const values = pair.map(item => item.observed);
            result.replaceChildren(comparisonView(values, sample.verdict === '未検証' ? '未検証' : verdict(values),
              sample.reason));
            for (const item of pair) if (!item.observed) result.append(item.text);
          }, result, true);
          const code = document.createElement('samp');
          code.textContent = source;
          block.append(title + ' · ', code, comparisonView(sample.pair, sample.verdict, sample.reason), button, result);
          details.append(block);
        }
      }
      if (entry.legacy) {
        const { error, reason, source, output } = entry.legacy;
        const note = document.createElement('div');
        note.className = 'api-legacy';
        const title = document.createElement('strong');
        title.textContent = '4.0.0 でのエラーと代替例';
        const cause = document.createElement('p');
        cause.textContent = error + ' · ' + reason;
        const code = document.createElement('pre');
        code.textContent = source;
        code.setAttribute('aria-label', '4.0.0 の代替コード');
        const result = document.createElement('pre');
        result.textContent = output;
        const play = document.createElement('button');
        play.className = 'run-legacy';
        play.textContent = '4.0.0 で実行';
        const actual = document.createElement('output');
        actual.className = 'legacy-result';
        actual.setAttribute('aria-label', '4.0.0 実行結果');
        play.onclick = () => {
          const files = [{ path: 'main.rb', source }];
          run('compare', { files, stdin: '', legacy: true }, ({ text, status }) => {
            actual.textContent = (status ? 'エラー' : '実行結果') + '\n' + text.trimEnd();
          }, actual);
        };
        const insert = document.createElement('button');
        insert.textContent = '代替コードを挿入';
        insert.disabled = get('source').readOnly;
        insert.onclick = () => insertExample(source);
        const hint = document.createElement('p');
        hint.textContent = '実行するのはこの代替コードだけです。編集中のファイルや標準入力は使いません。';
        note.append(title, cause, code, '4.0.0 での出力例', result, play, insert, actual, hint);
        details.append(note);
      }
      for (const id of entry.related) {
        const button = document.createElement('button');
        button.textContent = id;
        button.onclick = () => {
          const target = examples.get(id);
          category.value = target.category;
          search.value = target.signature;
          show();
          search.focus();
        };
        details.append(button);
      }
    };
    return details;
  }

  function transfer({ mode, source, signature, media }) {
    if (mode === 'tests') {
      const tests = get('test-source');
      const next = tests.value + (tests.value ? '\n' : '') + source + '\n';
      if (next.length > tests.maxLength) {
        alert('テスト欄の文字数上限を超えます。');
        return;
      }
      tests.value = next;
      tests.dispatchEvent(new Event('input'));
      select('tests');
      tests.focus();
      tests.setSelectionRange(next.length, next.length);
    } else if (mode === 'repl') {
      const input = get('repl-source');
      if (input.value && !confirm('REPL の入力を例で置き換えますか？')) return;
      input.value = source;
      select('repl');
      input.focus();
    } else {
      dialog.close();
      const assets = media === 'images' ? routeAssets() :
        media === 'audio' ? [{ name: 'chime.wav', data: toneWav(550, 160) }] : [];
      editor.openProject([{ path: 'main.rb', source }], signature.split('(')[0],
        mode === 'terminal' ? { enabled: true } : { graphics: true }, assets);
    }
  }

  function show(index = 0) {
    const terms = normalize(search.value.trim()).split(/\s+/);
    dialog.scrollTop = 0;
    release();
    if (!versions.hidden) return showMatrix(terms, index);
    const matches = activeGems.filter(name => terms.every(term => name.includes(term)));
    gems.querySelector('summary').textContent = '組み込み mrbgem · ' + matches.length + ' / ' + activeGems.length;
    gems.querySelector('pre').textContent = matches.join('\n');
    gems.open = Boolean(terms[0] && matches.length);
    const found = entries.filter(entry => (!category.value || category.value === entry.category) &&
      terms.every(term => entry.index.includes(term)));
    // Prefer method names over incidental mentions inside other examples.
    const query = normalize(search.value.trim());
    const rank = entry => entry.name === query ? terms.length + 1 :
      terms.filter(term => entry.name.includes(term)).length;
    if (query) found.sort((a, b) => rank(b) - rank(a));
    get('api-count').textContent = '作例 ' + found.length + ' / ' + entries.length +
      ' 件 · 対応表 ' + table.rows.length + ' 項目中 ' +
      (100 * entries.length / table.rows.length).toFixed(1) + '% に作例あり';
    for (const entry of visible(found, 24, index)) {
      const { signature, description, source, expected, mode } = entry;
      const row = document.createElement('article');
      const label = document.createElement('small');
      label.textContent = entry.category;
      if (mode === 'repl') {
        label.textContent += ' · ' + entry.versions.map((value, i) =>
          table.versions[i] + ' ' + labels[value]).join(' / ');
      }
      if (entry.badge) label.textContent += ' · ' + entry.badge;
      const name = document.createElement('code');
      name.textContent = signature;
      const info = document.createElement('p');
      info.textContent = description;
      const sample = document.createElement('pre');
      sample.textContent = source;
      if (expected) {
        const output = document.createElement('span');
        output.textContent = '\n' + expected;
        sample.append(output);
      }
      const button = document.createElement('button');
      button.textContent = mode === 'repl' ? 'REPL へ' :
        mode === 'tests' ? 'テスト欄に追加' : '新しい作業領域で開く';
      button.onclick = () => transfer(entry);
      row.append(label, name, info, sample, button);
      if (mode === 'repl') {
        const insert = document.createElement('button');
        insert.textContent = 'エディターに挿入';
        insert.disabled = get('source').readOnly;
        insert.onclick = () => insertExample(source);
        row.append(insert);
      }
      row.append(detailsFor(entry));
      if (['terminal', 'graphics'].includes(mode) && get(mode).disabled) {
        button.disabled = true;
        row.append('このブラウザーでは利用できません。');
      }
      list.append(row);
    }
    if (!found.length && !matches.length) list.textContent = '該当する項目がありません。';
  }
  matrix.onclick = toggleMatrix;
  search.oninput = category.onchange = support.onchange = () => show();
  page.onchange = () => show(page.selectedIndex);
  function movePage(offset) {
    show(page.selectedIndex + offset);
    page.focus({ preventScroll: true });
  }
  get('api-prev').onclick = get('api-back').onclick = () => movePage(-1);
  get('api-next').onclick = get('api-forward').onclick = () => movePage(1);
  get('api-reset').onclick = () => {
    search.value = category.value = support.value = '';
    show();
    search.focus();
  };
  function help(query) {
    const entry = examples.get(query);
    category.value = support.value = '';
    search.value = entry?.signature || query;
    if (!versions.hidden) toggleMatrix();
    else show();
    if (entry) list.querySelector('details').open = true;
    else search.focus();
  }
  return { show, release, help };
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
  let lessonsReady = false;
  let repl, activeOutput, generation = 0;

  function select(tool) {
    for (const tab of tabs) {
      const selected = tab.dataset.tool === tool;
      tab.setAttribute('aria-pressed', selected);
      get(tab.dataset.tool).hidden = !selected;
    }
    if (tool === 'api-reference') catalogue.show();
    else catalogue.release();
    note.textContent = '';
    if (tool === 'library') library.show();
    if (tool === 'course' && !lessonsReady) {
      setupLessons(run);
      lessonsReady = true;
    }
  }
  tabs.forEach(tab => { tab.onclick = () => select(tab.dataset.tool); });
  const catalogue = setupReference(select, editor, run);
  const library = setupLibrary(editor, select, run);

  function setRunning(output) {
    activeOutput = output;
    const value = Boolean(output);
    stop.disabled = !value;
    get('api-reference').inert = value;
    get('library').inert = value;
    get('course').inert = value;
    for (const control of dialog.querySelectorAll('nav button, .lab-actions button, select, textarea')) {
      if (!get('course').contains(control)) control.disabled = value;
    }
  }

  function cancel() {
    generation++;
    for (const abort of jobs.values()) abort();
    if (activeOutput) activeOutput.textContent = '停止しました。';
    setRunning(null);
  }
  stop.onclick = cancel;
  function reset() {
    repl?.terminate();
    repl = null;
    input.value = log.textContent = note.textContent = '';
  }
  get('repl-reset').onclick = reset;
  let restoreSelection;
  dialog.onclose = () => {
    if (dialog.open) return;
    cancel();
    reset();
    catalogue.release();
    library.clear();
    restoreSelection?.();
    restoreSelection = null;
  };
  get('learn').onclick = () => {
    select('api-reference');
    get('inspect-file').textContent = editor.current().active;
    for (const id of ['inspect-output', 'inspect-guide', 'test-output', 'test-status', 'test-coverage', 'compare-status',
      'compare-detail', 'current-result', 'legacy-result']) get(id).textContent = '';
    dialog.showModal();
  };

  get('context-api').addEventListener('lookup', event => {
    if (!dialog.open) {
      const input = get('source');
      const { selectionStart, selectionEnd, selectionDirection, value, scrollTop, scrollLeft } = input;
      const active = editor.current().active;
      // Chromium may reset the caret when focus returns from an inert dialog.
      restoreSelection = () => {
        if (input.value !== value || editor.current().active !== active) return;
        input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
        input.scrollTop = scrollTop;
        input.scrollLeft = scrollLeft;
      };
      get('learn').click();
    } else select('api-reference');
    catalogue.help(event.detail);
  });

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

  async function run(action, request, display, progress = note, both = false) {
    if (activeOutput) return;
    const error = validateProject(request.files ?? [{ path: 'main.rb', source: request.source }], request.stdin ?? '');
    if (error || request.tests?.includes('\0')) {
      progress.textContent = error || 'テストに NUL 文字は使えません。';
      return;
    }
    const id = ++generation;
    setRunning(progress);
    progress.textContent = '処理中…';
    try {
      const result = both ? await Promise.all([false, true].map(legacy =>
        execute({ action, ...request, legacy }).catch(e => ({ status: 1, text: e.message })))) :
        await execute({ action, ...request });
      if (generation !== id) return;
      note.textContent = result.status ? 'エラー' : '';
      display(result);
    } catch (e) {
      if (generation === id) progress.textContent = e.message;
    } finally { if (generation === id) setRunning(null); }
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
  tests.addEventListener('input', () => get('test-coverage').replaceChildren());
  get('run-tests').onclick = () => {
    const { files, stdin } = editor.current();
    get('test-status').textContent = get('test-output').textContent = get('test-coverage').textContent = '';
    run('tests', { files, stdin, tests: tests.value }, ({ results, failed, status, text, coverage }) => {
      if (!status && results.length) displayCoverage(coverage, files, editor);
      get('test-status').textContent = (status ? '中断 · ' : '') + (results.length
        ? '成功 ' + (results.length - failed) + ' 件 · 失敗 ' + failed + ' 件' : 'テストが実行されませんでした。');
      get('test-output').textContent = results.join('\n') + '\n' + text;
    });
  };
  for (const action of ['ast', 'bytecode']) {
    get(action).onclick = () => {
      get('inspect-output').textContent = '';
      get('inspect-guide').textContent = action === 'ast' ? '行番号 · ノードの種類 · ソース断片（字下げは親子関係）'
        : '↳ L は対応するソース行（先頭 120 文字） · 行番号 · 命令位置 · 命令名 · オペランド（IREP は命令列の単位）';
      run(action, { source: selectedSource() }, ({ text }) => { get('inspect-output').textContent = text; });
    };
  }
  get('run-compare').onclick = async () => {
    if (activeOutput) return;
    const { files, stdin } = editor.current();
    const error = validateProject(files, stdin);
    if (error) { note.textContent = error; return; }
    const id = ++generation;
    setRunning(note);
    note.textContent = '実行中…';
    get('compare-status').textContent = '';
    get('compare-detail').replaceChildren();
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
      const pair = values.map(item => item.observed);
      const status = verdict(pair);
      get('compare-detail').append(comparisonView(pair));
      get('compare-status').textContent = status === '一致' ? '今回の観測結果は同じです。' :
        status === '差あり' ? '観測結果に違いがあります。' : '未検証 · 実行結果を確認してください。';
    }
    note.textContent = '';
    setRunning(null);
  };
}
