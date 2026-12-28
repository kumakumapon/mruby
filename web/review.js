import { analyze } from './language.js';
import { diagnostics } from './context.js';
import { validateProject, limit } from './runtime.js';

const get = id => document.getElementById(id);
function button(parent, text, action) {
  const b = document.createElement('button');
  b.textContent = text;
  b.onclick = action;
  parent.append(b);
}

export function setupReview({ source, current, snapshot, selection, jump, help }) {
  const dialog = get('review-dialog');
  const version = get('review-version');
  const from = get('rename-from'), to = get('rename-to');
  const apply = get('apply-name'), preview = get('rename-list');
  let edits = [];
  function visit(file, token) {
    dialog.close();
    jump(file, token.start, token.end - token.start);
  }
  function review() {
    const list = get('review-list');
    list.replaceChildren();
    for (const { file, line, token, message, id } of diagnostics(current().files, version.value === '4.0.0')) {
      const item = document.createElement('p');
      button(item, file.path + ' · ' + line + ' 行', () => visit(file, token));
      item.append(' ' + message + ' ');
      if (id) button(item, 'API・代替例', () => { dialog.close(); help(id); });
      list.append(item);
    }
    if (!list.childElementCount) list.textContent = '候補なし（互換性を保証するものではありません）';
  }

  function outline() {
    const file = current().active;
    const view = get('folded'), canvas = get('mini');
    view.replaceChildren();
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const { pairs, tokens } = analyze(file.source);
    const lines = file.source.split('\n');
    let parent = view, offset = 0, index = 0;
    const first = Math.max(0, file.source.slice(0, source.selectionStart).split('\n').length - 201);
    if (lines.length > 500) {
      view.append('カーソル付近の最大 500 行を表示。上のミニマップで別の行へ移動できます。');
    }
    const stack = [];
    const starts = [];
    for (const [i, line] of lines.entries()) {
      const start = offset;
      starts.push(start);
      offset += line.length + 1;
      while (index < tokens.length && tokens[index].start < start) index++;
      const token = tokens[index];
      const close = token && token.start < offset && pairs.get(token.start);
      const block = close?.value === 'end' && close.start >= offset && stack.length < 40;
      ctx.fillStyle = block ? '#7de0be' : '#849fc8';
      ctx.fillRect(i * canvas.width / lines.length, 64, Math.ceil(canvas.width / lines.length), -Math.min(64, line.length));
      if (lines.length > 500 && (i < first || i >= first + 500)) continue;
      if (block) {
        const section = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = (i + 1) + '  ' + line;
        section.append(summary);
        parent.append(section);
        stack.push({ parent, end: close.start });
        parent = section;
      }
      if (line.trim()) button(parent, (i + 1) + '  ' + line, () => visit(file, { start, end: start + line.length }));
      while (stack.length && stack.at(-1).end < offset) parent = stack.pop().parent;
    }
    canvas.onclick = e => {
      const start = starts[Math.min(lines.length - 1, Math.floor(e.offsetX / canvas.clientWidth * lines.length))];
      visit(file, { start, end: start });
    };
  }
  function reset() {
    apply.disabled = true;
    edits = [];
    preview.replaceChildren();
  }
  from.oninput = to.oninput = reset;
  get('preview-name').onclick = () => {
    reset();
    const identifier = /^[@$]?[\p{L}_][\p{L}\p{N}_]*[!?]?$/u;
    if (![from.value, to.value].every(name => identifier.test(name) && !analyze(name).tokens[0].kind) ||
        from.value === to.value) {
      preview.textContent = '異なる識別子を指定してください。';
      return;
    }
    for (const [i, file] of current().files.entries()) {
      const lines = file.source.split('\n');
      let row = 0, last = 0;
      for (const t of analyze(file.source).tokens) {
        if (t.value !== from.value) continue;
        if (edits.length >= 500) {
          reset();
          preview.textContent = '変更候補が 500 件を超えました。';
          return;
        }
        row += file.source.slice(last, t.start).split('\n').length - 1;
        last = t.start;
        const label = document.createElement('label');
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = true;
        label.append(check, file.path + ' · ' + (row + 1) + ' 行  ' + lines[row].slice(0, 120));
        preview.append(label);
        edits.push({ i, t, check, original: file.source });
      }
    }
    apply.disabled = !edits.length;
    if (!edits.length) preview.textContent = '候補なし';
  };
  apply.onclick = () => {
    const files = snapshot();
    const selected = edits.filter(e => e.check.checked);
    if (!selected.length || selected.some(e => files[e.i]?.source !== e.original)) return reset();
    for (const { i, t } of selected.reverse()) {
      const file = files[i];
      file.source = file.source.slice(0, t.start) + to.value + file.source.slice(t.end);
      if (file.source.length > limit) return alert('ファイルが上限を超えます。');
    }
    const error = validateProject(files, get('stdin').value);
    if (error) return alert(error);
    if (!confirm(selected.length + ' 箇所を「' + to.value + '」に変更しますか？')) return;
    files.forEach((file, i) => { current().files[i].source = file.source; });
    dialog.close();
    source.value = current().active.source;
    source.oninput();
    source.focus();
  };
  version.onchange = review;
  get('outline').ontoggle = () => { if (get('outline').open) outline(); };
  dialog.onclose = () => {
    reset();
    get('outline').open = false;
    get('folded').replaceChildren();
    get('review-list').replaceChildren();
  };
  get('review-code').onclick = () => {
    from.value = selection();
    to.value = '';
    review();
    dialog.showModal();
  };
}
