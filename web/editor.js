import { publication } from './publication.js';
import { analyze } from './language.js';
import { setupAssist } from './assist.js';
import { maxFiles, validatePath } from './runtime.js';
import { validateAssets } from './assets.js';

const byId = id => document.getElementById(id);

export function validateGameState(value = '') {
  // Reject unpaired surrogates from JSON before the UTF-8 conversion can replace them.
  if (typeof value !== 'string' || value.length > 16384 || /[\0\uD800-\uDFFF]/u.test(value) ||
      new TextEncoder().encode(value).length > 16384) {
    throw new Error('ゲームのセーブデータは NUL 文字を含まない 16 KiB 以内の文字列にしてください。');
  }
  return value;
}

function element(tag, text) {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}

// Each workspace owns its files, including their cursor, viewport and stops.
// Renaming and reordering only change the path or order of these same objects.
function makeFile({ path, source = '', breakpoints = [], conditions = {} }) {
  const lines = source.split('\n').length;
  const stops = new Set(breakpoints.filter(line => line > 0 && line <= lines));
  return { path, source, breakpoints: stops, conditions: { ...conditions }, start: 0, end: 0, top: 0, left: 0 };
}

export function setupEditor({ canDebug, onChange, onEdit, screen }) {
  const source = byId('source');
  const input = byId('stdin');
  const gutter = byId('gutter');
  const colors = byId('colors');
  const marker = byId('marker');
  const tabs = byId('tabs');
  const projects = byId('projects');
  input.oninput = onEdit;
  const tests = byId('test-source');
  tests.oninput = onEdit;
  const watch = byId('watch');
  watch.addEventListener('input', onEdit);
  const workspaces = [];
  let initialized = false;
  let project;
  let lineCount;
  let location;
  let currentLine = 0;

  const assist = setupAssist({ source, current: () => project, select, snapshot });
  const marks = new Map();
  let matching = new Map(), highlighted = [];

  function highlight() {
    const code = source.value;
    const enabled = code.length < 32000;
    source.classList.toggle('highlighted', enabled);
    colors.replaceChildren();
    marks.clear();
    if (!enabled) return;
    const { tokens, pairs } = analyze(code);
    matching = pairs;
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const token of tokens) {
      if (!token.kind && !pairs.has(token.start)) continue;
      const span = element('span', token.value);
      if (token.kind === 'method') span.dataset.start = token.start;
      if (token.kind) span.className = token.kind;
      if (pairs.has(token.start)) marks.set(token.start, span);
      fragment.append(code.slice(offset, token.start), span);
      offset = token.end;
    }
    fragment.append(code.slice(offset), '\n');
    colors.append(fragment);
  }

  function showPair() {
    for (const mark of highlighted) mark.classList.remove('paired');
    highlighted = [];
    const caret = source.selectionStart;
    for (let start = caret; start >= Math.max(0, caret - 6); start--) {
      const mark = marks.get(start);
      if (!mark || start + mark.textContent.length < caret) continue;
      highlighted = [mark, marks.get(matching.get(start).start)];
      for (const item of highlighted) item.classList.add('paired');
      break;
    }
  }

  // A virtual gutter keeps a file with many short lines cheap to edit.
  function drawEditor(center = false) {
    const style = getComputedStyle(source);
    const height = parseFloat(style.lineHeight);
    const top = parseFloat(style.paddingTop);
    const y = top + (currentLine - 1) * height;
    if (center && currentLine) {
      if (y < source.scrollTop || y + height > source.scrollTop + source.clientHeight) {
        source.scrollTop = y - source.clientHeight / 2;
      }
      source.scrollLeft = 0;
    }
    colors.style.width = source.clientWidth + 'px';
    colors.style.height = source.clientHeight + 'px';
    colors.scrollTop = source.scrollTop;
    colors.scrollLeft = source.scrollLeft;
    marker.hidden = !currentLine;
    marker.style.top = (y - source.scrollTop) + 'px';

    const first = Math.max(1, Math.floor((source.scrollTop - top) / height) + 1);
    const end = Math.min(lineCount, first + Math.ceil(source.clientHeight / height) + 1);
    const nodes = document.createDocumentFragment();
    for (let n = first; n <= end; n++) {
      const button = element('button', n);
      button.dataset.line = n;
      button.style.top = (top + (n - 1) * height - source.scrollTop) + 'px';
      button.setAttribute('aria-label', n + ' 行目のブレークポイント');
      button.setAttribute('aria-pressed', project.active.breakpoints.has(n));
      if (n === currentLine) button.setAttribute('aria-current', 'line');
      button.disabled = source.readOnly || !canDebug;
      nodes.append(button);
    }
    gutter.replaceChildren(nodes);
  }

  function drawBreakpoints() {
    const list = byId('breakpoints');
    list.replaceChildren();
    for (const file of project.files) {
      for (const line of [...file.breakpoints].sort((a, b) => a - b)) {
        const label = file.path + ':' + line;
        const button = element('button', label + ' ×');
        button.disabled = source.readOnly;
        button.setAttribute('aria-label', label + ' のブレークポイントを解除');
        button.onclick = () => toggleBreakpoint(file, line);
        const row = element('div', '');
        const condition = document.createElement('input');
        condition.setAttribute('aria-label', label + ' の停止条件');
        condition.placeholder = '条件なし';
        condition.maxLength = 160;
        condition.disabled = source.readOnly;
        condition.value = file.conditions[line] || '';
        condition.oninput = () => {
          if (condition.value && !file.conditions[line] && Object.keys(file.conditions).length >= 128) {
            condition.value = '';
            condition.setCustomValidity('停止条件はファイルごとに 128 件までです。');
            condition.reportValidity();
            condition.setCustomValidity('');
            return;
          }
          if (condition.value) file.conditions[line] = condition.value;
          else delete file.conditions[line];
          onEdit();
        };
        row.append(button, condition);
        list.append(row);
      }
    }
    byId('count').textContent = list.childElementCount;
  }

  function toggleBreakpoint(file, line) {
    if (file.breakpoints.has(line)) {
      file.breakpoints.delete(line);
      delete file.conditions[line];
    }
    else file.breakpoints.add(line);
    drawBreakpoints();
    drawEditor();
    onEdit();
  }
  gutter.onclick = event => {
    const line = Number(event.target.dataset.line);
    if (line && canDebug && !source.readOnly) toggleBreakpoint(project.active, line);
  };
  gutter.onwheel = event => {
    if (source.scrollHeight > source.clientHeight) {
      event.preventDefault();
      source.scrollTop += event.deltaY;
    }
  };
  source.onscroll = () => drawEditor();
  new ResizeObserver(() => drawEditor()).observe(source);

  function updatePosition() {
    showPair();
    const lines = source.value.slice(0, source.selectionStart).split('\n');
    byId('position').textContent = lines.length + ' 行 ' + (Array.from(lines.at(-1)).length + 1) + ' 列';
  }
  document.addEventListener('selectionchange', updatePosition);

  function updateCode() {
    const file = project.active;
    file.source = source.value;
    lineCount = file.source.split('\n').length;
    for (const line of file.breakpoints) {
      if (line > lineCount) {
        file.breakpoints.delete(line);
        delete file.conditions[line];
      }
    }
    gutter.style.width = (String(lineCount).length + 5) + 'ch';
    highlight();
    updatePosition();
  }

  source.oninput = () => {
    updateCode();
    onChange();
  };

  function insert(code) {
    source.focus();
    source.setRangeText(code, source.selectionStart, source.selectionEnd, 'end');
    source.oninput();
  }

  function controls() {
    const { files, active } = project;
    const index = files.indexOf(active);
    const locked = source.readOnly;
    projects.disabled = locked;
    byId('add-file').disabled = locked || files.length >= maxFiles;
    byId('file-tools').hidden = files.length === 1;
    byId('library-tools').hidden = active.path === 'main.rb';
    byId('rename-file').disabled = byId('delete-file').disabled = locked;
    byId('move-left').disabled = locked || index === 0;
    byId('move-right').disabled = locked || index >= files.length - 2;
  }

  function drawTabs() {
    tabs.replaceChildren();
    project.files.forEach((file, index) => {
      const active = file === project.active;
      const tab = element('button', file.path);
      tab.id = 'file-' + index;
      tab.title = file.path;
      tab.dataset.path = file.path;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', 'buffer');
      tab.setAttribute('aria-selected', active);
      tab.tabIndex = active ? 0 : -1;
      tab.onclick = () => {
        select(file);
        if (!source.readOnly) onEdit();
        tabs.children[index].focus({ preventScroll: true });
      };
      if (active) byId('buffer').setAttribute('aria-labelledby', tab.id);
      tabs.append(tab);
    });
    controls();
    const tab = tabs.querySelector('[aria-selected="true"]');
    tabs.scrollLeft = tab.offsetLeft + tab.offsetWidth / 2 - tabs.clientWidth / 2;
  }

  tabs.onkeydown = event => {
    const n = project.files.length;
    const index = project.files.indexOf(project.active);
    const keys = { ArrowLeft: (index + n - 1) % n, ArrowRight: (index + 1) % n, Home: 0, End: n - 1 };
    if (Object.hasOwn(keys, event.key)) {
      event.preventDefault();
      tabs.children[keys[event.key]].click();
    }
  };

  function remember() {
    Object.assign(project.active, {
      start: source.selectionStart, end: source.selectionEnd, direction: source.selectionDirection,
      top: source.scrollTop, left: source.scrollLeft
    });
  }

  function select(file) {
    if (project.active === file) return;
    if (project.active) remember();
    project.active = file;
    source.value = file.source;
    source.setSelectionRange(file.start, file.end, file.direction);
    source.setAttribute('aria-label', file.path + ' の Ruby ソースコード');
    drawTabs();
    updateCode();
    assist(source.readOnly, false);
    source.scrollTop = file.top;
    source.scrollLeft = file.left;
    currentLine = location?.file === file.path ? location.line : 0;
    drawEditor();
  }

  function switchProject(index) {
    if (project) {
      remember();
      project.stdin = input.value;
      project.tests = tests.value;
      project.watch = watch.value;
      project.terminal = screen.settings();
    }
    project = workspaces[index];
    projects.value = index;
    projects.hidden = workspaces.length === 1;
    input.value = project.stdin;
    tests.value = project.tests;
    watch.value = project.watch;
    screen.restore(project.terminal);
    const file = project.active ?? project.files.at(-1);
    project.active = null;
    select(file);
    if (initialized) onChange(true);
  }
  projects.onchange = () => switchProject(projects.selectedIndex);

  function addProject({ data = [], files, label, stdin = '', active, terminal, tests = '', watch = '', assets = [], gameState = '', github, publication: settings }) {
    const entries = files.map(makeFile);
    const index = workspaces.length;
    workspaces.push({ data, files: entries, stdin, label, terminal, tests, watch, assets, gameState, github, publication: settings,
      active: entries.find(f => f.path === active) });
    projects.add(new Option(label, index));
  }

  function openProject(files, title, terminal, assets = []) {
    const index = workspaces.length;
    const label = index ? '作例 ' + index + (title ? ' · ' + title : '') : '自分のコード';
    addProject({ files, label, terminal, assets: validateAssets(assets) });
    switchProject(index);
  }

  function setAssets(assets) {
    project.assets = validateAssets(assets);
    project.publication = publication(project.publication, project.assets);
    onEdit();
  }

  function setPublication(settings) {
    project.publication = publication(settings, project.assets);
    onEdit();
  }

  function setGameState(value) {
    if (value === project.gameState) return;
    project.gameState = validateGameState(value);
    onEdit();
  }

  function importProject(data) {
    const index = workspaces.length;
    addProject({ ...data, label: '読込 ' + index + ' · ' + data.files[0].path });
    switchProject(index);
  }

  function rename(index, label) {
    workspaces[index].label = label;
    projects.options[index].textContent = label;
    onEdit();
  }

  function copy(data, label) {
    addProject({ ...data, label });
    switchProject(workspaces.length - 1);
  }

  function closeProject(index = projects.selectedIndex) {
    const active = project;
    if (workspaces.length === 1) addProject({ label: '自分のコード', files: [{ path: 'main.rb', source: '' }] });
    workspaces.splice(index, 1);
    projects.remove(index);
    Array.from(projects.options).forEach((option, i) => { option.value = i; });
    switchProject(Math.max(0, workspaces.indexOf(active)));
  }

  function restore(restored, selected) {
    project = null;
    workspaces.length = 0;
    projects.replaceChildren();
    restored.forEach(addProject);
    switchProject(selected);
  }

  function move(delta) {
    const { files, active } = project;
    const i = files.indexOf(active);
    if (i + delta < 0 || i + delta >= files.length - 1) return;
    files.splice(i, 1);
    files.splice(i + delta, 0, active);
    drawTabs();
    onChange();
  }
  byId('move-left').onclick = () => move(-1);
  byId('move-right').onclick = () => move(1);

  const dialog = byId('file-dialog');
  const name = byId('file-name');
  const error = byId('file-error');
  function editFile(action) {
    const deleting = action === 'delete';
    const adding = action === 'add';
    byId('file-title').textContent = deleting ? 'ファイルの削除' : adding ? 'ライブラリの追加' : 'ファイル名の変更';
    byId('name-field').hidden = byId('save-file').hidden = deleting;
    byId('delete-message').hidden = byId('confirm-delete').hidden = !deleting;
    byId('delete-message').textContent = project.active.path + ' とそのブレークポイントを削除します。この操作は取り消せません。';
    byId('save-file').textContent = adding ? '追加' : '変更';
    error.textContent = '';
    name.value = adding ? 'lib/library.rb' : project.active.path;
    dialog.showModal();
    if (deleting) byId('cancel-file').focus();
    else {
      name.focus();
      name.setSelectionRange(4, name.value.length - 3);
    }
    byId('file-form').onsubmit = event => {
      event.preventDefault();
      const { files, active } = project;
      if (deleting) {
        files.splice(files.indexOf(active), 1);
        select(files.at(-1));
      } else {
        const path = name.value;
        const duplicate = files.some(file => file.path.normalize() === path.normalize() && (adding || file !== active));
        error.textContent = validatePath(path) || (duplicate ? '同じ名前のファイルがすでにあります。' : '');
        if (error.textContent) return name.focus();
        if (adding) {
          const file = makeFile({ path });
          files.splice(files.length - 1, 0, file);
          select(file);
        } else {
          active.path = path;
          source.setAttribute('aria-label', path + ' の Ruby ソースコード');
          drawTabs();
        }
      }
      dialog.close();
      onChange();
      source.focus();
    };
  }
  byId('add-file').onclick = () => editFile('add');
  byId('rename-file').onclick = () => editFile('rename');
  byId('delete-file').onclick = () => editFile('delete');
  byId('cancel-file').onclick = () => dialog.close();

  function reveal(position, focus = false) {
    location = position;
    const file = project.files.find(file => file.path === position.file);
    if (!file) return;
    select(file);
    currentLine = position.line;
    drawEditor(true);
    if (focus) source.focus();
    // Compiler offsets have already been converted from UTF-8 bytes to UTF-16.
    if (position.offset != null) {
      source.setSelectionRange(position.offset, position.offset);
      updatePosition();
    }
  }

  function resetLocation(locked) {
    location = null;
    currentLine = 0;
    source.readOnly = input.readOnly = locked;
    controls();
    assist(locked, !locked && document.body.dataset.state === 'idle' && initialized);
    drawBreakpoints();
    drawEditor();
  }

  function snapshot(entry = project) {
    return entry.files.map(({ path, source, breakpoints, conditions }) => ({
      path, source, breakpoints: [...breakpoints], conditions: { ...conditions }
    }));
  }

  function serialize(entry) {
    return {
      label: entry.label, data: entry.data, github: entry.github, publication: entry.publication,
      assets: entry.assets.map(asset => ({ ...asset })),
      gameState: entry.gameState,
      tests: entry === project ? tests.value : entry.tests,
      watch: entry === project ? watch.value : entry.watch,
      terminal: entry === project ? screen.settings() : entry.terminal,
      active: entry.active?.path ?? 'main.rb',
      stdin: entry === project ? input.value : entry.stdin,
      files: snapshot(entry)
    };
  }

  function state() {
    return { projects: workspaces.map(serialize), selected: projects.selectedIndex };
  }

  openProject([{ path: 'main.rb', source: source.value }]);
  initialized = true;
  return { insert, openProject, reveal, resetLocation, snapshot, restore, state, setAssets, setData(data) { project.data = data; onEdit(); }, setPublication, setGameState,
    current: () => serialize(project), importProject, closeProject, rename, copy };
}
