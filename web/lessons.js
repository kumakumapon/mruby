import { units, validateLesson, format, maxFile } from './course.js';
import { download } from './projects.js';
import { errorHelp } from './error-help.js';

const get = name => document.getElementById('course-' + name);
const key = 'mruby-playground:lessons:v1:';
const custom = 'custom';
const review = 'review';
const maxCustom = 30;

function read(id, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key + id)) ?? fallback;
  } catch {
    get('storage').textContent = '学習記録を読み込めません。ブラウザーの保存設定を確認してください。';
    return fallback;
  }
}

function save(id, value) {
  try {
    localStorage.setItem(key + id, JSON.stringify(value));
  } catch {
    get('storage').textContent = '保存できません。容量や設定を確認してください。再読み込みすると変更が失われます。';
  }
}

function summary(rows) {
  const passed = rows.filter(r => r.ok).length;
  return (passed === rows.length ? '正解' : '要復習') + ' · ' + passed + ' / ' + rows.length + ' 件成功';
}

function renderResult(rows, cases, source) {
  const target = get('results');
  target.replaceChildren();
  rows.forEach(({ ok, error, output, line }, i) => {
    const block = document.createElement('div');
    const title = document.createElement('code');
    title.textContent = (ok ? '✓ ' : '✗ ') + cases[i][0];
    block.append(title);
    block.className = ok ? 'passed' : 'failed';
    if (output) {
      const log = document.createElement('pre');
      log.textContent = output;
      block.append(log);
    }
    if (error) {
      const guide = errorHelp(error, line ? () => {
        const lines = source.value.split('\n');
        const start = lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
        source.focus();
        source.setSelectionRange(start, start + (lines[line - 1]?.length || 0));
        source.scrollTop = (line - 3) * parseFloat(getComputedStyle(source).lineHeight);
      } : null);
      guide.open = i === rows.findIndex(r => r.error);
      block.append(guide);
    }
    target.append(block);
  });
}

function record(id) {
  const saved = read(id, {});
  return {
    draft: typeof saved.draft === 'string' ? saved.draft.slice(0, 8192) : undefined,
    tries: Number.isSafeInteger(saved.tries) ? saved.tries : 0,
    status: ['正解', '要復習'].includes(saved.status) ? saved.status : ''
  };
}

export function setupLessons(run) {
  const unit = get('unit');
  const item = get('item');
  const source = get('source');
  const score = get('score');
  const builtIn = units.flatMap(([group, , lessons]) => lessons.map((lesson, index) => {
    const id = group + '-' + (index + 1);
    return { group, id, lesson, state: record(id) };
  }));
  const added = [];
  try {
    for (const { id, lesson } of read(custom, []).slice(0, maxCustom)) {
      if (!/^custom-[a-f0-9-]{36}$/.test(id)) throw new Error();
      added.push({ group: custom, id, lesson: validateLesson(lesson), state: record(id) });
    }
  } catch {
    get('storage').textContent = '追加教材の一部を復元できませんでした。';
  }
  const all = () => [...builtIn, ...added];
  let current, visible, hint;
  const groups = [...units.map(([id, title]) => [id, title]), [custom, '追加教材'], [review, '要復習']];
  const matches = (entry, id) => id === review ? entry.state.status === '要復習' : entry.group === id;
  function progress() {
    const passed = builtIn.filter(e => e.state.status === '正解').length;
    get('meter').max = builtIn.length;
    get('meter').value = passed;
    get('progress').textContent = passed + ' / ' + builtIn.length + ' 問正解';
    groups.forEach(([id, title], index) => {
      const entries = all().filter(e => matches(e, id));
      const prefix = id === review ? '' : entries.filter(e => e.state.status === '正解').length + ' / ';
      unit.options[index].textContent = title + '（' + prefix + entries.length + '）';
    });
    if (current) {
      const { status, tries } = current.state;
      get('record').textContent = '前回の採点 · ' + (status || '未挑戦') + '　挑戦 ' + tries + ' 回';
    }
  }
  function clearResult() {
    score.textContent = '';
    get('results').replaceChildren();
  }
  function choose(id, graded = false) {
    visible = all().filter(e => matches(e, unit.value));
    // Keep a just-solved review visible until the learner moves on.
    const selected = all().find(e => e.id === id);
    if (graded && unit.value === review && selected && !visible.includes(selected)) visible.push(selected);
    current = visible.find(e => e.id === id) ?? visible[0];
    item.replaceChildren();
    visible.forEach(({ lesson, state, id }, i) => {
      const marker = state.status === '正解' ? '✓ ' : state.status ? '△ ' : '';
      item.add(new Option(marker + (i + 1) + '. ' + lesson.title, id));
    });
    get('next').hidden = visible.length < 2;
    document.getElementById('exercise').hidden = !current;
    get('empty').hidden = Boolean(current);
    progress();
    if (!current) {
      get('empty').textContent = unit.value === review ? '復習が必要な問題はありません。' :
        '教材を作成するか、配布された教材を読み込んでください。';
      return;
    }
    item.value = current.id;
    if (graded) return;
    save('last', current.id);
    const { lesson, state } = current;
    get('warning').hidden = get('remove').hidden = current.group !== custom;
    get('title').textContent = lesson.title;
    get('problem').textContent = lesson.problem;
    get('cases').replaceChildren(...lesson.cases.map(([call, expected]) => {
      const example = document.createElement('code');
      example.textContent = call + ' → ' + expected;
      return example;
    }));
    source.value = state.draft ?? lesson.starter;
    hint = 0;
    get('hints').replaceChildren();
    get('hint').textContent = 'ヒント 1';
    get('hint').hidden = get('answer').open = false;
    get('solution').textContent = lesson.solution;
    get('explanation').textContent = lesson.explanation;
    clearResult();
  }
  function select(id) {
    unit.value = all().find(e => e.id === id)?.group ?? units[0][0];
    choose(id);
  }
  for (const [id, title] of groups) unit.add(new Option(title, id));
  unit.onchange = () => choose();
  item.onchange = () => choose(item.value);
  get('next').onclick = () => choose(visible[(item.selectedIndex + 1) % visible.length].id);
  source.oninput = () => {
    clearResult();
    current.state.draft = source.value;
    save(current.id, current.state);
  };
  get('reset').onclick = () => {
    if (source.value !== current.lesson.starter && confirm('解答を初期コードに戻しますか？')) {
      source.value = current.lesson.starter;
      source.oninput();
    }
  };
  get('hint').onclick = () => {
    const p = document.createElement('p');
    p.textContent = 'ヒント ' + (hint + 1) + ' · ' + current.lesson.hints[hint++];
    get('hints').append(p);
    get('hint').hidden = hint === current.lesson.hints.length;
    if (!get('hint').hidden) get('hint').textContent = 'ヒント ' + (hint + 1);
  };
  get('grade').onclick = () => {
    clearResult();
    const { cases } = current.lesson;
    run('grade', { source: source.value, cases }, ({ rows }) => {
      current.state.tries++;
      current.state.status = rows.every(r => r.ok) ? '正解' : '要復習';
      save(current.id, current.state);
      choose(current.id, true);
      score.textContent = summary(rows);
      renderResult(rows, cases, source);
    }, score);
  };
  const saveCustom = () => save(custom, added.map(({ id, lesson }) => ({ id, lesson })));
  function add(lesson) {
    if (added.length >= maxCustom) throw new Error('追加教材は 30 件までです。');
    const json = JSON.stringify({ format, lesson }, null, 2);
    if (new Blob([json]).size > maxFile) throw new Error('教材の上限は 128 KiB です。');
    const id = 'custom-' + crypto.randomUUID();
    added.push({ group: custom, id, lesson, state: record(id) });
    saveCustom();
    select(id);
    get('title').scrollIntoView({ block: 'center' });
  }
  get('remove').onclick = () => {
    if (current.group !== custom || !confirm('この追加教材と解答・進捗を削除しますか？')) return;
    added.splice(added.indexOf(current), 1);
    saveCustom();
    save(current.id, null);
    choose();
  };
  get('export').onclick = () => {
    const json = JSON.stringify({ format, lesson: current.lesson }, null, 2);
    download('lesson.json', new Blob([json], { type: 'application/json' }));
  };
  get('import').onclick = () => get('file').click();
  get('file').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    try {
      if (file.size > maxFile) throw new Error('教材の上限は 128 KiB です。');
      const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()));
      if (document.getElementById('course').inert) throw new Error('処理の終了後にもう一度読み込んでください。');
      if (data?.format !== format) throw new Error('教材の形式が違います。');
      add(validateLesson(data.lesson));
      get('io').textContent = '教材を追加しました。コードはまだ実行していません。';
    } catch (e) {
      get('io').textContent = e instanceof SyntaxError || e instanceof TypeError ? 'JSON を読み込めません。' : e.message;
    }
  };
  setupAuthor(run, add, () => current.lesson);
  select(read('last', null));
}

function setupAuthor(run, add, selected) {
  const author = document.getElementById('author');
  const field = name => document.getElementById('author-' + name);
  const message = field('result');
  const tests = field('tests');
  const names = ['title', 'problem', 'starter', 'solution', 'explanation'];
  let dirty = false;
  author.oninput = () => {
    dirty = true;
    message.textContent = '';
  };
  function test(call = '', expected = '') {
    const row = document.createElement('div');
    row.className = 'course-bar';
    for (const [label, value] of [['呼び出し式', call], ['期待値の式', expected]]) {
      const input = document.createElement('textarea');
      input.rows = 2;
      input.spellcheck = false;
      input.setAttribute('aria-label', label);
      input.placeholder = label;
      input.value = value;
      input.maxLength = 512;
      row.append(input);
    }
    const remove = document.createElement('button');
    remove.textContent = '削除';
    remove.onclick = () => {
      row.remove();
      field('add').hidden = false;
      author.oninput();
    };
    row.append(remove);
    tests.append(row);
    field('add').hidden = tests.childElementCount >= 10;
  }
  function open(lesson) {
    if (dirty && !confirm('作成中の教材を置き換えますか？')) return;
    dirty = false;
    author.hidden = false;
    message.textContent = '';
    for (const name of names) field(name).value = lesson?.[name] ?? '';
    field('first').value = lesson?.hints[0] ?? '';
    field('second').value = lesson?.hints[1] ?? '';
    tests.replaceChildren();
    for (const pair of lesson?.cases ?? [['', '']]) test(...pair);
    field('title').focus();
    field('title').scrollIntoView({ block: 'center' });
  }
  function collect() {
    const lesson = Object.fromEntries(names.map(name => [name, field(name).value]));
    lesson.hints = [field('first').value, field('second').value];
    lesson.cases = [...tests.children].map(row => [...row.querySelectorAll('textarea')].map(input => input.value));
    return validateLesson(lesson);
  }
  field('add').onclick = () => { test(); author.oninput(); };
  field('close').onclick = () => { author.hidden = true; };
  get('create').onclick = () => {
    if (dirty && author.hidden) {
      author.hidden = false;
      field('title').focus();
    } else open();
  };
  get('copy').onclick = () => open(selected());
  field('save').onclick = () => {
    try {
      add(collect());
      author.hidden = true;
      dirty = false;
      get('io').textContent = '教材を追加しました。';
    } catch (e) { message.textContent = e.message; }
  };
  field('check').onclick = () => {
    try {
      const { solution, cases } = collect();
      run('grade', { source: solution, cases }, ({ rows }) => {
        message.textContent = [summary(rows), ...rows.map(r => r.output)].join('\n');
      }, message);
    } catch (e) { message.textContent = e.message; }
  };
}
