import { createSession, supportsDebug } from './runtime.js';

const byId = id => document.getElementById(id);
const source = byId('source');
const input = byId('stdin');
const output = byId('console');
const gutter = byId('gutter');
const colors = byId('colors');
const marker = byId('marker');
const breakpoints = new Set();
const canDebug = supportsDebug();
const session = createSession(onEvent);
const labels = {
  idle: '準備完了', running: '実行中', paused: '一時停止',
  done: '完了', stopped: '停止', error: 'エラー'
};
let currentLine = 0;
let lineCount = 0;

function element(tag, text) {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}

// Highlight common tokens for readability. The textarea is the only source
// of program text; never interpret user code or VM output as HTML.
function highlight() {
  const code = source.value;
  const enabled = code.length < 32000;
  source.classList.toggle('highlighted', enabled);
  colors.replaceChildren();
  if (!enabled) return;
  const tokens = /#.*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\b(?:def|end|if|else|elsif|unless|case|when|do|while|until|class|module|return|begin|rescue|ensure|break|next|nil|true|false|puts|print|gets|raise|\d+(?:\.\d+)?)\b|\b\w+(?=\()/g;
  const fragment = document.createDocumentFragment();
  let offset = 0;
  for (const { index, 0: token } of code.matchAll(tokens)) {
    const span = element('span', token);
    span.className = token[0] === '#' ? 'comment' :
      /^["']/.test(token) ? 'string' : /^\d/.test(token) ? 'number' :
      code[index + token.length] === '(' ? 'method' : 'keyword';
    fragment.append(code.slice(offset, index), span);
    offset = index + token.length;
  }
  fragment.append(code.slice(offset), '\n');
  colors.append(fragment);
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
    button.setAttribute('aria-pressed', breakpoints.has(n));
    if (n === currentLine) button.setAttribute('aria-current', 'line');
    button.disabled = source.readOnly || !canDebug;
    nodes.append(button);
  }
  gutter.replaceChildren(nodes);
}

function drawBreakpoints() {
  const list = byId('breakpoints');
  list.replaceChildren();
  for (const line of [...breakpoints].sort((a, b) => a - b)) {
    const button = element('button', line + ' 行 ×');
    button.disabled = source.readOnly;
    button.setAttribute('aria-label', line + ' 行目のブレークポイントを解除');
    button.onclick = () => toggleBreakpoint(line);
    list.append(button);
  }
  byId('count').textContent = breakpoints.size;
}

function toggleBreakpoint(line) {
  if (breakpoints.has(line)) breakpoints.delete(line);
  else breakpoints.add(line);
  drawBreakpoints();
  drawEditor();
}
gutter.onclick = event => {
  const line = Number(event.target.dataset.line);
  if (line && canDebug && !source.readOnly) toggleBreakpoint(line);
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
  const lines = source.value.slice(0, source.selectionStart).split('\n');
  byId('position').textContent = lines.length + ' 行 ' + (lines.at(-1).length + 1) + ' 列';
}
document.addEventListener('selectionchange', updatePosition);

function updateCode() {
  lineCount = source.value.split('\n').length;
  for (const line of breakpoints) {
    if (line > lineCount) breakpoints.delete(line);
  }
  gutter.style.width = (String(lineCount).length + 5) + 'ch';
  highlight();
  updatePosition();
  setState('idle');
}
source.oninput = updateCode;

function setState(state, event = {}) {
  const paused = state === 'paused';
  const busy = paused || state === 'running';
  document.body.dataset.state = state;
  currentLine = event.line > 0 && event.line <= lineCount ? event.line : 0;
  byId('status').textContent = labels[state];
  byId('location').textContent = currentLine ? 'main.rb:' + currentLine : '';
  source.readOnly = input.readOnly = busy;
  byId('run').disabled = busy;
  byId('debug').disabled = busy || !canDebug;
  byId('stop').disabled = !busy;
  for (const name of ['step', 'next', 'continue']) byId(name).disabled = !paused;
  const locals = byId('locals');
  const stack = byId('stack');
  locals.replaceChildren();
  stack.replaceChildren();
  locals.dataset.empty = paused ? 'ローカル変数なし' : '一時停止すると値が表示されます';
  for (const { name, value } of event.locals ?? []) {
    locals.append(element('dt', name), element('dd', value));
  }
  for (const { name, line } of event.stack ?? []) {
    const row = document.createElement('li');
    row.append(element('span', name), element('code', 'main.rb:' + line));
    stack.append(row);
  }
  drawBreakpoints();
  drawEditor(true);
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

function onEvent(event) {
  if (event.type === 'output') return writeOutput(event.text, event.stream);
  if (event.type === 'error') writeOutput(event.message, 'stderr');
  setState(event.type, event);
}

function start(debug) {
  output.replaceChildren();
  setState('running');
  session.start({ source: source.value, stdin: input.value, debug, breakpoints: [...breakpoints] });
}

byId('run').onclick = () => start(false);
byId('debug').onclick = () => start(true);
byId('stop').onclick = () => session.stop();
byId('clear').onclick = () => output.replaceChildren();
for (const command of ['step', 'next', 'continue']) {
  byId(command).onclick = () => {
    setState('running');
    session.resume(command);
  };
}
byId('unsupported').hidden = canDebug;
byId('hint').hidden = !canDebug;
updateCode();
