import { dataFiles, dataSize, fileLimit, dataLimit } from './data-files.js';
import { githubOrigin, privateProject, setupGitHub } from './github.js';
import { publication } from './publication.js';
import { comparison } from './revisions.js';
import { incoming, setupPublish, githubProject } from './publish.js';
import { terminalSettings } from './terminal.js';
import { readProjectZip, rubyZip } from './zip.js';
import { validateAssets } from './assets.js';
import { validateGameState } from './editor.js';
import { historyStore } from './history.js';
import { maxFiles, validateProject } from './runtime.js';

const format = 'mruby-playground';
const version = 1;
const key = 'mruby-playground:workspaces';
const byId = id => document.getElementById(id);

function projectData({ data, files, active = 'main.rb', stdin = '', terminal, tests = '', watch = '', assets, gameState, github, publication: settings }) {
  if (Array.isArray(files)) {
    files = files.map(file => typeof file?.source === 'string'
      ? { ...file, source: file.source.replace(/\r\n?/g, '\n') } : file);
  }
  if (typeof tests !== 'string' || tests.length > 32768 || tests.includes('\0')) throw new Error('テストコードが不正です。');
  const error = validateProject(files, stdin);
  if (error) throw new Error(error);
  if (!files.some(file => file.path === active)) throw new Error('選択中のファイルが見つかりません。');
  assets = validateAssets(assets);
  const origin = githubOrigin(github);
  if (github?.private && !origin) throw new Error('非公開の読込情報が不正です。');
  return {
    assets, data: dataFiles(data), github: origin, publication: publication(settings, assets), gameState: validateGameState(gameState),
    active, tests, watch: typeof watch === 'string' ? watch.slice(0, 2048) : '', terminal: terminalSettings(terminal), stdin: stdin.replace(/\r\n?/g, '\n'),
    files: files.map(({ path, source, breakpoints = [], conditions = {} }) => ({
      path, source, conditions: { ...conditions }, breakpoints: [...new Set(breakpoints)]
    }))
  };
}

function parse(text) {
  const data = JSON.parse(text);
  if (data?.format !== format || data.version !== version) {
    throw new Error('このファイルの形式またはバージョンには対応していません。');
  }
  return data;
}

async function readText(file) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new Error(file.name + ' を UTF-8 で読み込めません。');
  }
}

async function readProject(items) {
  if (items.length === 1 && /\.json$/i.test(items[0].name)) {
    // Allow space for escaped control characters and breakpoint lists.
    if (items[0].size > 5 * 1024 * 1024) throw new Error('JSON の上限は 5 MiB です。');
    return projectData({ ...parse(await readText(items[0])), github: undefined });
  }
  if (items.length === 1 && /\.zip$/i.test(items[0].name)) {
    const { files, assets } = await readProjectZip(items[0]);
    const main = files.findIndex(file => file.path === 'main.rb');
    files.push(main < 0 ? { path: 'main.rb', source: '' } : files.splice(main, 1)[0]);
    return projectData({ files, assets });
  }
  if (!items.length || items.length > maxFiles || items.some(item => !item.name.endsWith('.rb'))) {
    throw new Error('Ruby ファイルを 32 件まで、または ZIP・作業用 JSON のいずれか 1 件選んでください。');
  }
  if (items.reduce((n, item) => n + item.size, 0) > 128 * 1024) {
    throw new Error('ソースの上限は全ファイル合計で 128 KiB です。');
  }
  const files = await Promise.all(items.map(async item => ({
    path: item.name === 'main.rb' ? item.name : 'lib/' + item.name,
    source: await readText(item)
  })));
  const main = files.findIndex(file => file.path === 'main.rb');
  files.push(main < 0 ? { path: 'main.rb', source: '' } : files.splice(main, 1)[0]);
  return projectData({ files, active: main < 0 ? files[0].path : 'main.rb' });
}

export function download(name, blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function setupProjects(editor) {
  const shared = incoming();
  let guest = Boolean(shared);
  if (!byId('embedded')) window.addEventListener('hashchange', () => {
    if (guest || /^#(share|run)=/.test(location.hash)) location.reload();
  });
  const status = byId('save-status');
  const dialog = byId('project-dialog');
  const error = byId('project-error');
  const picker = byId('import-files');
  const history = historyStore();
  let baseline, timer, dirty = false, previous = [];
  const historyStatus = byId('history-status');
  function historyError() {
    historyStatus.textContent = '履歴を利用できません。最新の作業の保存状態はエディターで確認してください。';
  }

  function show(message, warning = false) {
    status.textContent = message;
    status.classList.toggle('stderr', warning);
    byId('save-detail').textContent = message;
    byId('save-detail').classList.toggle('stderr', warning);
    byId('retry-save').hidden = !warning;
  }

  function save({ force = false, beforeUpdate = false } = {}) {
    if (guest) return shared.player;
    clearTimeout(timer);
    if (!dirty && !force && !beforeUpdate) return;
    try {
      // Refuse to overwrite a newer snapshot from another tab or unreadable data.
      if (!force && localStorage.getItem(key) !== baseline) {
        show('保存停止 · 別タブの変更または復元エラー', true);
        return;
      }
      const state = editor.state();
      for (const project of state.projects) {
        const reason = validateProject(project.files, project.stdin);
        if (reason) {
          show('未保存 · ' + reason, true);
          return;
        }
      }
      const text = JSON.stringify({ format, version, ...state });
      if (text !== baseline || force) localStorage.setItem(key, text);
      if (text !== baseline && previous.length) history.archive(previous, state.projects).catch(historyError);
      if (text !== baseline) history.backup(state.projects[state.selected]).catch(historyError);
      previous = state.projects;
      baseline = text;
      dirty = false;
      show('この端末に保存済み');
      return true;
    } catch {
      show('未保存 · 容量とブラウザー設定を確認してください', true);
    }
  }

  try {
    const saved = shared?.player ? null : localStorage.getItem(key);
    if (saved !== null) {
      const { projects, selected } = parse(saved);
      if (!Array.isArray(projects) || !Number.isInteger(selected) || !projects[selected]) {
        throw new Error('保存形式が不正です。');
      }
      const restored = projects.map(data => {
        if (typeof data.label !== 'string') throw new Error('作業領域名が不正です。');
        return { ...projectData(data), label: data.label };
      });
      editor.restore(restored, selected);
      previous = editor.state().projects;
      show('前回の作業を復元しました');
    }
    baseline = saved;
  } catch {
    show('自動保存を停止中 · 復元できませんでした', true);
  }

  if (shared) {
    const note = byId('guest-note');
    const adopt = byId('adopt');
    const original = editor.state();
    const player = shared.player;
    document.body.classList.toggle('player', player);
    byId('guest').hidden = Boolean(byId('embedded'));
    adopt.hidden = player || !!shared.error;
    byId('github-review').hidden = byId('manage-projects').hidden = byId('erase-save').hidden = true;
    if (player) note.textContent = '実行専用 · 内容を確認してから実行してください。';
    if (player && shared.project) {
      const { enabled, graphics } = shared.project.terminal;
      if ((enabled && byId('terminal').disabled) || (graphics && byId('graphics').disabled)) {
        shared.error = 'この作品には JSPI 対応ブラウザーが必要です。Canvas には OffscreenCanvas も必要です。';
        byId('guest').hidden = false;
      }
    }
    if (shared.error) {
      note.textContent = shared.error;
      document.body.classList.add('invalid-share');
    }
    const data = shared.project ?? { files: [{ path: 'main.rb', source: '' }] };
    editor.restore([{ ...projectData(data), label: '共有された作業' }], 0);
    show('共有中 · 自動保存なし');
    adopt.onclick = () => {
      if (!confirm('保存済みの「' + original.projects[original.selected].label + '」を現在の作業領域で置き換えますか？')) return;
      const edited = editor.state();
      const next = original.projects.slice();
      next[original.selected] = { ...editor.current(), label: next[original.selected].label };
      editor.restore(next, original.selected);
      guest = false;
      if (!save({ beforeUpdate: true })) {
        guest = true;
        editor.restore(edited.projects, edited.selected);
        note.textContent = status.textContent;
        byId('retry-save').hidden = true;
        return;
      }
      window.history.replaceState(null, '', location.pathname);
      byId('guest').hidden = true;
      byId('github-review').hidden = byId('manage-projects').hidden = byId('erase-save').hidden = false;
    };
  }

  function scheduleSave() {
    if (guest) return;
    if (!dirty && !status.classList.contains('stderr')) show('保存中…');
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(save, 300);
  }
  window.addEventListener('pagehide', () => save());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) save();
  });
  window.addEventListener('storage', event => {
    if (!guest && (event.key === key || event.key === null) && event.newValue !== baseline) {
      show('別タブで変更されました · 保存停止中', true);
    }
  });
  byId('retry-save').onclick = () => {
    if (confirm('このブラウザーの保存データを、現在開いている全作業領域で置き換えますか？')) save({ force: true });
  };
  byId('erase-save').onclick = async () => {
    if (!confirm('このブラウザーに保存した全作業領域と履歴を削除しますか？ 画面の内容は残り、次の編集で再保存されます。')) return;
    try {
      localStorage.removeItem(key);
      baseline = null;
      dirty = false;
      previous = [];
      try { await history.clear(); }
      catch {
        show('最新の保存データを削除しましたが履歴を削除できませんでした', true);
        return;
      }
      show('削除済み · 次の編集で自動保存');
    } catch {
      show('保存データを削除できません', true);
    }
  };

  if (!byId('embedded')) {
    setupPublish(editor, download);
    setupGitHub(editor, download);
  }
  byId('create-template').onclick = () => {
    const kind = byId('template').value;
    const files = {
      blank: [{ path: 'main.rb', source: '' }],
      library: [{ path: 'lib/greeting.rb', source: 'def greet(name)\n  "Hello, #{name}!"\nend\n' },
        { path: 'main.rb', source: 'puts greet("mruby")\n' }],
      console: [{ path: 'main.rb', source: '3.times do |i|\n  puts "Step #{i + 1}"\nend\n' }]
    };
    dialog.close();
    editor.copy(projectData({ files: files[kind] }), byId('template').selectedOptions[0].textContent);
  };
  byId('github-load').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    error.textContent = '';
    try {
      const data = projectData(await githubProject(byId('github-url').value));
      if (dialog.open) {
        dialog.close();
        editor.importProject(data);
      }
    } catch (e) { error.textContent = e.message; }
    finally { button.disabled = false; }
  };

  const dataPicker = byId('data-import');
  function showData() {
    const list = byId('data-list');
    const files = editor.current().data;
    byId('data-usage').textContent = files.length + ' / ' + fileLimit + ' 件 · ' +
      dataSize(files) + ' / ' + dataLimit + ' バイト';
    list.replaceChildren();
    for (const { path, text } of files) {
      const row = document.createElement('div');
      row.append(action(path, () => download(path, new Blob([text], { type: 'text/plain;charset=utf-8' }))),
        action('削除', () => {
          if (!confirm(path + ' を削除しますか？')) return;
          editor.setData(files.filter(f => f.path !== path));
          showData();
        }));
      list.append(row);
    }
  }
  dataPicker.onchange = async () => {
    const file = dataPicker.files[0];
    dataPicker.value = '';
    if (!file) return;
    const current = editor.current().data;
    try {
      error.textContent = '';
      if (file.size > dataLimit) throw Error('データは 256 KiB までです。');
      const text = await readText(file);
      if (!dialog.open || current !== editor.current().data) return;
      const next = current.filter(f => f.path !== file.name);
      if (next.length !== current.length && !confirm(file.name + ' を上書きしますか？')) return;
      editor.setData(dataFiles([...next, { path: file.name, text }]));
      showData();
    } catch (e) { error.textContent = e.message; }
  };

  byId('project-menu').onclick = () => {
    save();
    error.textContent = '';
    showData();
    const restricted = Boolean(editor.current().github?.private);
    byId('publish').disabled = restricted;
    byId('private-note').hidden = !restricted;
    byId('github-private').hidden = guest || Boolean(byId('embedded'));
    byId('close-project').hidden = byId('projects').selectedIndex === 0;
    const list = byId('ruby-files');
    list.replaceChildren();
    for (const { path, source } of editor.snapshot()) {
      const item = document.createElement('button');
      item.textContent = path;
      item.onclick = () => download(path.split('/').pop(), new Blob([source], { type: 'text/plain;charset=utf-8' }));
      list.append(item);
    }
    dialog.showModal();
  };
  byId('close-project').onclick = () => {
    if (confirm('選択中の作業領域を削除しますか？ 過去の内容は自動保存の履歴に残る場合があります。')) {
      dialog.close();
      editor.closeProject();
    }
  };
  function exportProject(zip) {
    try {
      const data = projectData(editor.current());
      if (zip) {
        download('mruby-source.zip', rubyZip(data.files, data.assets));
      } else {
        delete data.github; // Import history stays on this device.
        const json = JSON.stringify({ format, version, ...data });
        download('mruby-project.json', new Blob([json], { type: 'application/json' }));
      }
      error.textContent = '';
    } catch (e) {
      error.textContent = e.message;
    }
  }
  byId('export-project').onclick = () => exportProject(false);
  byId('export-zip').onclick = () => exportProject(true);
  const privatePicker = byId('github-private-file');
  for (const input of [picker, privatePicker]) input.onchange = async () => {
    const items = Array.from(input.files);
    if (!items.length) return;
    input.value = '';
    input.disabled = true;
    error.textContent = '';
    try {
      let data;
      if (input === privatePicker) {
        if (guest || items.length !== 1 || items[0].size > 1024 * 1024) throw new Error('非公開用 JSON を 1 件選んでください（1 MiB 以内）。');
        data = projectData(privateProject(JSON.parse(await readText(items[0]))));
      } else data = await readProject(items);
      if (dialog.open) {
        dialog.close();
        editor.importProject(data);
      }
    } catch (e) {
      error.textContent = e instanceof SyntaxError ? 'JSON が壊れています。' : e.message;
    } finally {
      input.disabled = false;
    }
  };
  const manager = byId('workspace-dialog');
  function action(text, handler) {
    const button = document.createElement('button');
    button.textContent = text;
    button.onclick = handler;
    return button;
  }

  function restore(data, suffix) {
    try {
      const validated = projectData(data);
      manager.close();
      editor.copy(validated, data.label + ' · ' + suffix);
    } catch (e) { historyStatus.textContent = e.message; }
  }

  byId('save-snapshot').onclick = async event => {
    const input = byId('snapshot-name');
    if (!input.value.trim()) return input.focus();
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const project = editor.current();
      projectData(project);
      await history.snapshot(project, input.value.trim());
      input.value = '';
      showRevisions();
    } catch {
      historyStatus.textContent = '保存できません。入力内容・空き容量・スナップショットの上限（20 件）を確認してください。';
    } finally { button.disabled = false; }
  };

  let revisionRequest = 0;
  async function showRevisions() {
    const request = ++revisionRequest;
    const list = byId('revisions');
    list.replaceChildren();
    try {
      const rows = await history.list();
      if (request !== revisionRequest || !manager.open) return;
      historyStatus.textContent = rows.length ? '' : '履歴はまだありません。';
      rows.reverse().sort((a, b) => b.time - a.time);
      const title = row => [row.name, row.project.label, new Date(row.time).toLocaleString('ja-JP')].filter(Boolean).join(' · ');
      const current = editor.current();
      for (const entry of rows) {
        const { project } = entry;
        const row = document.createElement('div');
        const detail = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = title(entry);
        detail.append(summary);
        detail.ontoggle = () => {
          if (!detail.open || detail.childElementCount > 1) return;
          const select = document.createElement('select');
          select.setAttribute('aria-label', '比較元');
          select.add(new Option('現在 · ' + current.label, ''));
          rows.forEach((item, index) => {
            if (entry !== item) select.add(new Option(title(item), index));
          });
          const diff = document.createElement('section');
          select.onchange = () => comparison(diff, rows[select.value]?.project ?? current, project,
            data => restore(data, '部分復元'));
          detail.append('比較元（−）→ この世代（＋）', select, diff);
          select.onchange();
          const source = document.createElement('details');
          const caption = document.createElement('summary');
          caption.textContent = 'この世代の全ソース';
          const code = document.createElement('code');
          code.textContent = project.files.map(f => f.path + '\n' + f.source).join('\n\n');
          source.append(caption, code);
          detail.append(source, action('全体を復元', () => restore(project, '復元')));
          if (entry.kind) detail.append(action('この記録を削除', async () => {
            if (!confirm('「' + title(entry) + '」を削除しますか？')) return;
            try { await history.remove(entry.key); showRevisions(); }
            catch { historyError(); }
          }));
        };
        row.append(detail);
        list.append(row);
      }
    } catch { historyError(); }
  }

  function manage() {
    const { projects, selected } = editor.state();
    const list = byId('workspace-list');
    list.replaceChildren();
    projects.forEach((data, index) => {
      const row = document.createElement('div');
      const name = document.createElement('input');
      name.value = data.label;
      name.maxLength = 100;
      name.setAttribute('aria-label', '作業領域 ' + (index + 1) + ' の名前');
      const open = action(index === selected ? '選択中' : '開く', () => {
        manager.close();
        byId('projects').selectedIndex = index;
        byId('projects').onchange();
      });
      open.disabled = index === selected;
      row.append(name, open, action('改名', () => {
        if (!name.value.trim()) return name.focus();
        editor.rename(index, name.value.trim());
        save();
        manage();
      }), action('複製', () => {
        manager.close();
        editor.copy(data, data.label + ' · コピー');
      }), action('削除', () => {
        if (!confirm('「' + data.label + '」を削除しますか？')) return;
        editor.closeProject(index);
        save();
        manage();
      }));
      list.append(row);
    });
    showRevisions();
  }
  byId('manage-projects').onclick = () => {
    dialog.close();
    manager.showModal();
    manage();
  };
  byId('clear-revisions').onclick = async () => {
    if (!confirm('このブラウザーの履歴・スナップショット・バックアップをすべて消去しますか？')) return;
    try {
      await history.clear();
      showRevisions();
    } catch { historyError(); }
  };
  return { scheduleSave, saveForUpdate: () => save({ beforeUpdate: true }) };
}
