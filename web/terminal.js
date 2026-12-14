// A bounded text screen. Only recognized CSI sequences change presentation.
// Program text never becomes markup, a URL, or a CSS value.
const palette = ['#657188', '#ff7182', '#82dcac', '#efbd68', '#80acff', '#cf97ff', '#6edede', '#eee',
  '#9199a8', '#ff576b', '#50ef96', '#ffe375', '#659aff', '#e286ff', '#50edff', '#fff'];
const keys = { ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D',
  Enter: '\n', Escape: '\x1b', Backspace: '\x7f' };

export function setupTerminal(output, send) {
  const mode = document.getElementById('terminal');
  const controls = document.getElementById('terminal-keys');
  const running = () => mode.checked && document.body.dataset.state === 'running';
  output.addEventListener('keydown', event => {
    if (!running() || event.metaKey || event.altKey || event.isComposing) return;
    const key = event.ctrlKey ? { c: '\x03', d: '\x04' }[event.key] :
      keys[event.key] || (Array.from(event.key).length === 1 ? event.key : null);
    if (!key || typeof key !== 'string') return;
    event.preventDefault();
    send(key);
  });
  for (const button of controls.querySelectorAll('button')) {
    button.onclick = () => {
      if (running()) send(keys[button.dataset.key] || button.dataset.key);
      output.focus();
    };
  }

  let rows, x, y, color, intensity, escape;
  function clear() {
    rows = [[]];
    x = y = intensity = 0;
    color = -1;
    escape = '';
    output.replaceChildren();
  }
  mode.onchange = () => {
    document.body.classList.toggle('interactive', mode.checked);
    controls.hidden = !mode.checked;
    document.getElementById('limit').textContent = mode.checked ? "入力待ちの間は時間制限なし" : "制限時間 10 秒";
    clear();
  };
  clear();

  function control(command, args) {
    const [a, b] = args;
    if (command === 'H' || command === 'f') {
      y = Math.min(24, (a || 1) - 1);
      x = Math.min(79, (b || 1) - 1);
    } else if (command === 'J' && a === 2) {
      rows = [[]];
      x = y = 0;
    } else if (command === 'K') {
      rows[y]?.splice(a === 2 ? 0 : x);
    } else if (command === 'm') {
      for (const n of args) {
        if (!n || n === 39) color = -1;
        if (!n || n === 22) intensity = 0;
        if (n === 1 || n === 2) intensity = n;
        if (n >= 30 && n <= 37) color = n - 30;
        if (n >= 90 && n <= 97) color = n - 82;
      }
    }
  }

  function newline() {
    x = 0;
    if (++y > 24) {
      rows.shift();
      y = 24;
    }
    rows[y] ??= [];
  }

  function write(text, stream) {
    for (const c of text) {
      if (escape) {
        escape += c;
        if (escape === '\x1b[') continue;
        if (escape.length < 40 && /^\x1b\[\??[0-9;]*$/.test(escape)) continue;
        if (/^\x1b\[[0-9;]*[A-Za-z]$/.test(escape)) {
          control(c, escape.slice(2, -1).split(';').map(Number));
        }
        escape = '';
      } else if (c === '\x1b') escape = c;
      else if (c === '\n') newline();
      else if (c === '\r') x = 0;
      else if (c === '\b') x = Math.max(0, x - 1);
      else if (c === '\t') x = Math.min(80, x + 8 - x % 8);
      else if (c >= ' ') {
        if (x >= 80) newline();
        rows[y] ??= [];
        rows[y][x++] = [c, stream === 'stderr' ? 9 : color, intensity];
      }
    }

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < rows.length; i++) {
      if (i) fragment.append('\n');
      let last, node;
      for (const cell of rows[i] || []) {
        const [c, fg, weight] = cell || [' ', -1, 0];
        const style = fg * 3 + weight;
        if (style !== last) {
          const span = document.createElement('span');
          if (fg >= 0) span.style.color = palette[fg];
          if (weight === 1) span.style.fontWeight = 'bold';
          if (weight === 2) span.style.opacity = '.5';
          node = document.createTextNode('');
          span.append(node);
          fragment.append(span);
          last = style;
        }
        node.appendData(c);
      }
    }
    output.replaceChildren(fragment);
  }
  return { clear, write };
}
