import { setupMobile } from './mobile.js';
import { setupTimeline } from './timeline.js';
import { setupAssets } from './assets.js';
import { errorHelp } from './error-help.js';
import { errorAPI } from './context.js';
import { setupLearning } from './learning.js';
import { setupInspector } from './inspector.js';
import { setupTerminal } from './terminal.js';
import { setupUpdates } from './updates.js';
import { setupProjects } from './projects.js';
import { createSession, supportsDebug } from './runtime.js';
import { setupEditor } from './editor.js';
import { setupExamples } from './examples.js';

const byId = id => document.getElementById(id);
const output = byId('console');
const canDebug = supportsDebug();
const session = createSession(onEvent);
const mode = byId('terminal');
const graphics = byId('graphics');
const canDraw = canDebug && typeof OffscreenCanvas === 'function';
if (!canDraw) graphics.parentElement.title = 'Canvas には JSPI と OffscreenCanvas が必要です。';
const screen = setupTerminal(output, session.key, () => projects?.scheduleSave());
mode.disabled = !canDebug;
graphics.disabled = !canDraw;
const timeline = setupTimeline(request => {
  session.stop();
  start(true, false, request);
});
const inspector = setupInspector(canDebug);
let interactive = false, debugging = false;
let projects;
const editor = setupEditor({
  onEdit: () => projects?.scheduleSave(),
  canDebug, screen,
  onChange(switched) {
    if (switched || byId('diagnostic')) output.replaceChildren();
    setState('idle');
    projects?.scheduleSave();
  }
});
const labels = {
  idle: '準備完了', running: '実行中', paused: '一時停止',
  done: '完了', stopped: '停止', error: 'エラー'
};

function element(tag, text) {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}

function formatLocation({ file, line, column }) {
  return file + ':' + line + (column ? ':' + column : '');
}

function setState(state, event = {}) {
  const paused = state === 'paused';
  const busy = paused || state === 'running';
  const checked = state === 'done' && event.checkOnly;
  document.body.dataset.state = state;
  screen.state(state);
  byId('status').textContent = checked ? '構文 OK' : labels[state];
  output.dataset.empty = checked ? 'すべてのファイルの構文を確認しました。' : '実行結果がここに表示されます';
  byId('location').textContent = paused ? formatLocation(event) : '';
  for (const name of ['run', 'check', 'examples', 'learn', 'assets-open', 'project-menu', 'apply-update']) byId(name).disabled = busy;
  byId('adopt').disabled = busy;
  if (document.body.classList.contains('invalid-share')) byId('run').disabled = true;
  mode.disabled = busy || !canDebug;
  graphics.disabled = busy || !canDraw;
  if (interactive && state === 'running') output.focus();
  byId('debug').disabled = busy || !canDebug;
  byId('stop').disabled = !busy;
  timeline.update(state, event);
  inspector.update(state, event, debugging, interactive);
  const stack = byId('stack');
  stack.replaceChildren();
  for (const frame of event.stack ?? []) {
    const row = document.createElement('li');
    const jump = document.createElement('button');
    jump.append(element('span', frame.name), element('code', formatLocation(frame)));
    jump.onclick = () => editor.reveal(frame);
    row.append(jump);
    stack.append(row);
  }
  editor.resetLocation(busy);
  if (event.file && event.line) editor.reveal(event);
}

let scrollPending = false;
function writeOutput(text, stream) {
  if (!text) return;
  const last = output.lastElementChild;
  if (last && last.className === stream) {
    last.firstChild.appendData(text);
  } else {
    const span = element('span', text);
    span.className = stream;
    output.append(span);
  }
  if (!scrollPending) {
    scrollPending = true;
    requestAnimationFrame(() => {
      output.scrollTop = output.scrollHeight;
      scrollPending = false;
    });
  }
}

function showError(event) {
  if (!event.file || !event.line) return writeOutput(event.message, 'stderr');
  if (output.textContent && !output.textContent.endsWith('\n')) output.append('\n');
  for (const problem of event.diagnostics ?? [event]) {
    const label = formatLocation(problem);
    const jump = element('button', label);
    jump.className = 'diagnostic';
    if (!byId('diagnostic')) jump.id = 'diagnostic';
    jump.onclick = () => editor.reveal(problem, true);
    const file = editor.current().files.find(f => f.path === problem.file);
    const api = file && !document.body.classList.contains('player') && errorAPI(file.source, problem.line);
    if (api) {
      const link = element('button', 'API 候補 · ' + api);
      link.onclick = () => {
        editor.reveal(problem, true);
        byId('context-api').dispatchEvent(new CustomEvent('lookup', { detail: api }));
      };
      output.append(link, ' ');
    }
    const reason = problem.message.replace('SyntaxError: ' + label + ': ', 'SyntaxError: ');
    output.append(jump, element('span', reason.trimEnd() + '\n'));
    if (!document.body.classList.contains('player')) {
      const kind = reason.startsWith('SyntaxError:') ? 'SyntaxError' :
        reason.trimEnd().match(/\(([\w:]+)\)$/)?.[1];
      if (kind) output.append(errorHelp(kind, jump.onclick));
    }
  }
  byId('diagnostic').scrollIntoView({ block: 'nearest' });
}

function onEvent(event) {
  if (event.type === 'done' && !event.checkOnly && timeline.saving() &&
      JSON.stringify(event.dataFiles) !== JSON.stringify(editor.current().data)) editor.setData(event.dataFiles);
  if (event.type === 'progress') return timeline.update('running', event);
  if (event.type === 'canvas') return screen.paint(event.pixels);
  if (event.type === 'playback') return screen.playback(event);
  if (event.type === 'audio') return screen.audio(event);
  if (event.type === 'save') return timeline.saving() && editor.setGameState(event.value);
  if (event.type === 'tone') return screen.tone(event);
  if (interactive && event.type === 'output') return screen.write(event.text, event.stream);
  if (event.type === 'output') return writeOutput(event.text, event.stream);
  if (event.type === 'error') showError(event);
  if (event.loadFailed) checkAfterLoadFailure();
  setState(event.type, event);
}

function start(debug, checkOnly = false, replay) {
  debugging = debug;
  screen.clear();
  interactive = (mode.checked || graphics.checked) && !checkOnly;
  const { assets, gameState } = interactive && graphics.checked ? editor.current() : {};
  const inputLog = interactive ? screen.begin(assets) : undefined;
  const request = replay || { dataFiles: editor.current().data, assets, gameState, files: editor.snapshot(), exceptions: byId('exceptions').checked, stdin: interactive ? '' : byId('stdin').value, debug, checkOnly, terminal: interactive, graphics: graphics.checked, inputLog };
  timeline.begin(request);
  setState('running');
  session.start(request);
}

byId('check').onclick = () => start(false, true);
byId('run').onclick = () => start(false);
byId('debug').onclick = () => start(true);
byId('stop').onclick = () => session.stop();
byId('clear').onclick = screen.clear;
byId('pause').onclick = () => {
  byId('pause').disabled = true;
  session.pause();
};
for (const command of ['step', 'next', 'continue', 'out', 'frame']) {
  byId(command).onclick = () => {
    setState('running');
    session.resume(command);
  };
}
byId('unsupported').hidden = canDebug;
byId('hint').hidden = !canDebug;
projects = setupProjects(editor);
setupMobile(editor, screen);
setupLearning(editor);
setupAssets(editor);
const checkAfterLoadFailure = byId('embedded') ? () => {} : setupUpdates(projects.saveForUpdate);
setupExamples({ insert: editor.insert, openProject: editor.openProject });
setState('idle');
