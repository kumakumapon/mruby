import { hint, qualified, describe, lookup } from './context.js';
import { setupReview } from './review.js';
import { analyze, candidates, format, indentation } from './language.js';
import { createSession, limit, validateProject } from './runtime.js';

const get = id => document.getElementById(id);

export function setupAssist({ source, current, select, snapshot }) {
  const popup = get('completions');
  const dialog = get('search-dialog');
  const query = get('query');
  const results = get('matches');
  const replace = get('replacement');
  const notice = get('match-count');
  const pane = get('reference');
  const path = get('reference-path');
  const syntax = get('live-check');
  let timer, checking, diagnostic, definition, splitProject;

  function stopCheck() {
    clearTimeout(timer);
    const job = checking;
    checking = null;
    job?.stop();
    syntax.hidden = true;
    get('syntax-line').hidden = true;
    diagnostic = null;
  }

  // A syntax-only session never owns the execution console or debugger.
  function schedule() {
    stopCheck();
    if (document.body.classList.contains('player')) return;
    timer = setTimeout(() => {
      const job = createSession(event => {
        if (checking !== job || event.type === 'output') return;
        checking = null;
        diagnostic = event.type === 'error' ? event : null;
        syntax.hidden = false;
        syntax.textContent = diagnostic ? event.file ? event.file + ' · ' + event.line + ' 行' : '確認不可' : '構文 OK';
        syntax.title = diagnostic?.message || '全ファイルの構文を確認しました';
        syntax.classList.toggle('stderr', !!diagnostic);
        syntax.disabled = !event.file;
        markError();
      });
      checking = job;
      job.start({ files: snapshot(), checkOnly: true });
    }, 550);
  }

  function jump(file, offset, length = 0) {
    select(file);
    source.focus();
    source.setSelectionRange(offset, offset + length);
    const line = source.value.slice(0, offset).split('\n').length;
    source.scrollTop = Math.max(0, (line - 3) * parseFloat(getComputedStyle(source).lineHeight));
    source.scrollLeft = 0;
  }
  syntax.onclick = () => {
    const file = current().files.find(f => f.path === diagnostic?.file);
    if (file) jump(file, diagnostic.offset ?? 0, 1);
  };

  function edit(start, end, text, mode = 'end') {
    if (source.readOnly) return;
    if (source.value.length - (end - start) + text.length > limit && text.length > end - start) {
      alert('ソースの上限は全ファイル合計で 128 KiB です。');
      return;
    }
    source.focus();
    source.setRangeText(text, start, end, mode);
    source.oninput();
  }

  function comment() {
    const text = source.value;
    const start = source.selectionStart ? text.lastIndexOf('\n', source.selectionStart - 1) + 1 : 0;
    const cursor = Math.max(source.selectionStart, source.selectionEnd - 1);
    const nl = text.indexOf('\n', cursor);
    const end = nl < 0 ? text.length : nl;
    const lines = text.slice(start, end).split('\n');
    const remove = lines.every(line => !line.trim() || /^\s*#/.test(line));
    edit(start, end, lines.map(line => !line.trim() ? line :
      remove ? line.replace(/^(\s*)# ?/, '$1') : line.replace(/^(\s*)/, '$1# ')).join('\n'), 'select');
  }

  function complete() {
    const end = source.selectionStart;
    const prefix = /[@$\p{L}\p{N}_.!?]*$/u.exec(source.value.slice(Math.max(0, end - 256), end))[0];
    const choices = qualified(source.value.slice(0, end), prefix);
    const names = choices.length ? choices.map(([name]) => name) : candidates(current().files, prefix);
    popup.replaceChildren();
    for (const name of names) {
      const button = document.createElement('button');
      button.textContent = name;
      const entry = choices.find(([n]) => n === name)?.[1] || lookup([{ value: name }], 0)[0];
      if (entry) {
        const info = document.createElement('small');
        info.textContent = entry.signature + ' · ' + describe(entry);
        button.append(info);
      }
      button.onclick = () => edit(end - prefix.length, end, name);
      popup.append(button);
    }
    if (!names.length) popup.textContent = '候補なし';
    popup.hidden = false;
    popup.querySelector('button')?.focus();
  }
  popup.onkeydown = e => {
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const index = [...popup.children].indexOf(e.target);
      popup.children[(index + (e.key === 'ArrowDown' ? 1 : -1) + popup.children.length) % popup.children.length]?.focus();
    } else if (e.key === 'Escape') {
      popup.hidden = true;
      source.focus();
    }
  };
  document.addEventListener('pointerdown', e => {
    if (!popup.contains(e.target) && e.target !== get('complete')) popup.hidden = true;
  });
  popup.onfocusout = e => {
    if (e.relatedTarget && !popup.contains(e.relatedTarget)) popup.hidden = true;
  };

  function selection() {
    const a = source.selectionStart, b = source.selectionEnd;
    if (b > a) return source.value.slice(a, b);
    return source.value.slice(Math.max(0, a - 256), a).match(/[\p{L}\p{N}_!?]*$/u)[0] +
      source.value.slice(b, b + 256).match(/^[\p{L}\p{N}_!?]*/u)[0];
  }

  const api = get('context-api');
  const tip = get('argument-tip');
  const line = get('syntax-line');
  function markError() {
    line.hidden = !diagnostic?.line || diagnostic.file !== current().active?.path;
    if (!line.hidden) {
      const style = getComputedStyle(source);
      line.style.top = (parseFloat(style.paddingTop) + (diagnostic.line - 1) *
        parseFloat(style.lineHeight) - source.scrollTop) + 'px';
    }
  }
  source.addEventListener('scroll', markError);

  function help(query) {
    api.dispatchEvent(new CustomEvent('lookup', { detail: query }));
  }
  function openHelp() {
    const { direct, call } = hint(source.value, source.selectionStart);
    const found = direct.length ? direct : call;
    if (source.selectionEnd > source.selectionStart) return help(selection().trim());
    help(found.length === 1 ? found[0].id : selection() || found[0]?.id.split('#').at(-1) || '');
  }
  api.onclick = openHelp;
  setupReview({ source, current, snapshot, selection, jump, help });

  let pending;
  function updateHint() {
    clearTimeout(pending);
    tip.hidden = true;
    if (source.readOnly || source.value.length >= 32000 || document.activeElement !== source) return;
    pending = setTimeout(() => {
      const { call, arg } = hint(source.value, source.selectionStart);
      if (!call.length) return;
      const entry = call[0];
      const mark = document.createElement('strong');
      const parts = entry.signature.match(/^[^(]*\(([^)]*)\)/)?.[1].split(',');
      mark.textContent = '第 ' + (arg + 1) + ' 引数 ' + (parts?.[arg]?.trim() || '');
      tip.replaceChildren(mark, ' · ' + entry.signature + (call.length > 1 ? ' ほかの候補あり' : ''));
      tip.onclick = () => help(call.length === 1 ? entry.id : entry.id.split('#').at(-1));
      tip.hidden = false;
    }, 100);
  }
  source.addEventListener('input', updateHint);
  source.addEventListener('keyup', updateHint);
  source.addEventListener('click', updateHint);
  // The textarea overlays the highlighted source. Hit-test its mirror without
  // moving the caret, even with mixed-width Japanese text.
  let hover;
  source.addEventListener('mousemove', event => {
    clearTimeout(hover);
    hover = setTimeout(() => {
      const span = [...get('colors').querySelectorAll('.method')].find(el => {
        const rect = el.getBoundingClientRect();
        return rect.left <= event.clientX && event.clientX <= rect.right &&
          rect.top <= event.clientY && event.clientY <= rect.bottom;
      });
      const token = span && hint(source.value, Number(span.dataset.start)).direct[0];
      source.title = token ? token.signature + ' · ' + describe(token) + '（候補・F1 で詳細）' : '';
    }, 120);
  });
  source.addEventListener('mouseleave', () => { clearTimeout(hover); source.title = ''; });

  function search() {
    results.replaceChildren();
    notice.textContent = '';
    const term = query.value;
    get('replace-all').disabled = !term || definition;
    if (!term) return;
    let hits = 0;
    for (const file of current().files) {
      const locations = [];
      if (definition) {
        for (const entry of analyze(file.source).definitions) if (entry.name === term) locations.push(entry.offset);
      } else {
        let pos = file.source.indexOf(term);
        while (pos >= 0) {
          locations.push(pos);
          pos = file.source.indexOf(term, pos + term.length);
        }
      }
      let line = 1, from = 0;
      for (const offset of locations) {
        if (++hits > 200) continue;
        line += file.source.slice(from, offset).split('\n').length - 1;
        from = offset;
        const button = document.createElement('button');
        const label = document.createElement('strong');
        label.textContent = file.path + ' · ' + line;
        const preview = document.createElement('code');
        const first = offset ? file.source.lastIndexOf('\n', offset - 1) + 1 : 0;
        preview.textContent = file.source.slice(Math.max(first, offset - 30), offset + 80).split('\n')[0];
        button.append(label, preview);
        button.onclick = () => {
          dialog.close();
          jump(file, offset, term.length);
        };
        results.append(button);
      }
    }
    notice.textContent = hits + ' 件' + (hits > 200 ? '（先頭 200 件を表示）' : '');
    get('replace-all').disabled = !hits || definition;
  }

  function find(definitions) {
    definition = definitions;
    get('search-title').textContent = definition ? '定義へ移動' : '全ファイルを検索・置換';
    get('replace-row').hidden = definition;
    query.value = selection().split('\n')[0].slice(0, 256);
    search();
    if (definition && results.childElementCount === 1) return results.firstElementChild.click();
    dialog.showModal();
    query.select();
  }
  query.oninput = search;
  get('replace-all').onclick = () => {
    const term = query.value;
    if (!term || definition) return;
    const files = snapshot();
    for (const file of files) {
      const parts = file.source.split(term);
      if (file.source.length + (parts.length - 1) * (replace.value.length - term.length) > limit) {
        notice.textContent = '置換後のソースが 128 KiB を超えます。';
        return;
      }
      file.source = parts.join(replace.value);
    }
    const error = validateProject(files, get('stdin').value);
    if (error) { notice.textContent = error; return; }
    if (!confirm('作業領域内の全ファイルで「' + term + '」を置換しますか？')) return;
    const project = current();
    files.forEach((file, i) => { project.files[i].source = file.source; });
    dialog.close();
    source.value = project.active.source;
    source.oninput();
    source.focus();
  };

  function refreshSplit() {
    const project = current();
    if (project !== splitProject) {
      splitProject = project;
      pane.hidden = true;
      get('split').setAttribute('aria-pressed', 'false');
    }
    if (pane.hidden) return;
    const selected = path.value;
    if (project.files.length !== path.length || project.files.some((file, i) => path.options[i].value !== file.path)) {
      path.replaceChildren(...project.files.map(f => new Option(f.path, f.path)));
      path.value = project.files.some(f => f.path === selected) ? selected :
        (project.files.find(f => f !== project.active) ?? project.active).path;
    }
    const view = get('reference-text');
    const content = project.files[path.selectedIndex].source;
    if (view.value !== content) view.value = content;
  }
  path.onchange = refreshSplit;
  get('split').onclick = () => {
    pane.hidden = !pane.hidden;
    get('split').setAttribute('aria-pressed', String(!pane.hidden));
    refreshSplit();
  };
  get('format').onclick = () => {
    try {
      const text = format(source.value);
      if (text !== source.value) edit(0, source.value.length, text, 'preserve');
    } catch (error) { alert(error.message); }
  };
  get('complete').onclick = complete;
  get('comment').onclick = comment;
  get('find').onclick = () => find(false);
  get('definition').onclick = () => find(true);
  source.addEventListener('keydown', e => {
    if (source.readOnly || e.isComposing || e.altKey) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'F1') openHelp();
    else if (mod && e.key === '/') comment();
    else if (mod && e.code === 'Space') complete();
    else if (mod && e.key.toLowerCase() === 'f') find(false);
    else if (e.key === 'F12') find(true);
    else if (!mod && e.key === 'Enter') {
      const start = source.selectionStart, end = source.selectionEnd;
      const before = source.value.slice(0, start);
      const indent = indentation(before);
      if (indent || start !== end) edit(start, end, '\n' + indent);
      else return;
    } else return;
    e.preventDefault();
  });

  return function update(locked, modified) {
    popup.hidden = true;
    for (const button of get('edit-tools').querySelectorAll('button:not(#split, #live-check)')) button.disabled = locked;
    markError();
    updateHint();
    if (locked) stopCheck();
    else if (modified) schedule();
    refreshSplit();
  };
}
