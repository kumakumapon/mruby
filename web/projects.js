import { terminalSettings } from './terminal.js';
import { rubyZip } from './zip.js';
import { maxFiles, validateProject } from './runtime.js';

const format = 'mruby-playground';
const version = 1;
const key = 'mruby-playground:workspaces';
const byId = id => document.getElementById(id);

function projectData({ files, active = 'main.rb', stdin = '', terminal, watch = '' }) {
  if (Array.isArray(files)) {
    files = files.map(file => typeof file?.source === 'string'
      ? { ...file, source: file.source.replace(/\r\n?/g, '\n') } : file);
  }
  const error = validateProject(files, stdin);
  if (error) throw new Error(error);
  if (!files.some(file => file.path === active)) throw new Error('選択中のファイルが見つかりません。');
  return {
    active, watch: typeof watch === 'string' ? watch.slice(0, 2048) : '', terminal: terminalSettings(terminal), stdin: stdin.replace(/\r\n?/g, '\n'),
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
    if (items[0].size > 3 * 1024 * 1024) throw new Error('JSON の上限は 3 MiB です。');
    return projectData(parse(await readText(items[0])));
  }
  if (!items.length || items.length > maxFiles || items.some(item => !item.name.endsWith('.rb'))) {
    throw new Error('Ruby ファイルを 32 件まで、または作業用 JSON を 1 件選んでください。');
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

function download(name, blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function setupProjects(editor) {
  const status = byId('save-status');
  const dialog = byId('project-dialog');
  const error = byId('project-error');
  const picker = byId('import-files');
  let baseline, timer, dirty = false;

  function show(message, warning = false) {
    status.textContent = message;
    status.classList.toggle('stderr', warning);
    byId('save-detail').textContent = message;
    byId('save-detail').classList.toggle('stderr', warning);
    byId('retry-save').hidden = !warning;
  }

  function save({ force = false, beforeUpdate = false } = {}) {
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
      baseline = text;
      dirty = false;
      show('この端末に保存済み');
      return true;
    } catch {
      show('未保存 · 容量とブラウザー設定を確認してください', true);
    }
  }

  try {
    const saved = localStorage.getItem(key);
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
      show('前回の作業を復元しました');
    }
    baseline = saved;
  } catch {
    show('自動保存を停止中 · 復元できませんでした', true);
  }

  function scheduleSave() {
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
    if ((event.key === key || event.key === null) && event.newValue !== baseline) {
      show('別タブで変更されました · 保存停止中', true);
    }
  });
  byId('retry-save').onclick = () => {
    if (confirm('このブラウザーの保存データを、現在開いている全作業領域で置き換えますか？')) save({ force: true });
  };
  byId('erase-save').onclick = () => {
    if (!confirm('このブラウザーに保存した全作業領域を削除しますか？ 画面の内容は残り、次の編集で再保存されます。')) return;
    try {
      localStorage.removeItem(key);
      baseline = null;
      dirty = false;
      show('削除済み · 次の編集で自動保存');
    } catch {
      show('保存データを削除できません', true);
    }
  };

  byId('project-menu').onclick = () => {
    save();
    error.textContent = '';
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
    if (confirm('選択中の作業領域とその保存内容を削除しますか？')) {
      dialog.close();
      editor.closeProject();
    }
  };
  function exportProject(zip) {
    try {
      const data = projectData(editor.current());
      if (zip) {
        download('mruby-source.zip', rubyZip(data.files));
      } else {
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
  picker.onchange = async () => {
    const items = Array.from(picker.files);
    if (!items.length) return;
    picker.value = '';
    picker.disabled = true;
    error.textContent = '';
    try {
      const data = await readProject(items);
      if (dialog.open) {
        dialog.close();
        editor.importProject(data);
      }
    } catch (e) {
      error.textContent = e instanceof SyntaxError ? 'JSON が壊れています。' : e.message;
    } finally {
      picker.disabled = false;
    }
  };
  return { scheduleSave, saveForUpdate: () => save({ beforeUpdate: true }) };
}
