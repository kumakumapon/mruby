// Text cells, never HTML. A null cell is the second half of a wide glyph.
const palette = ['#657188', '#ff7182', '#82dcac', '#efbd68', '#80acff', '#cf97ff', '#6edede', '#eee',
  '#9199a8', '#ff576b', '#50ef96', '#ffe375', '#659aff', '#e286ff', '#50edff', '#fff'];
const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' });

function width(s) {
  if (/^[\uFF61-\uFF9F]/u.test(s)) return 1;
  return /[\p{Emoji_Presentation}\uFE0F\u20E3\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE6F\uFF01-\uFF60\uFFE0-\uFFE6\u{20000}-\u{3FFFD}]/u.test(s) ? 2 : 1;
}

function indexed(n) {
  if (!(n >= 0 && n <= 255)) return '';
  if (n < 16) return palette[n];
  if (n >= 232) return 'rgb(' + Array(3).fill((n - 232) * 10 + 8).join(',') + ')';
  const levels = [0, 95, 135, 175, 215, 255];
  return 'rgb(' + [36, 6, 1].map(d => levels[Math.floor((n - 16) / d) % 6]).join(',') + ')';
}

function plain(row) {
  return Array.from(row || [], cell => cell === null ? '' : cell?.text ?? ' ').join('');
}

export function createScreen(output, cols, height) {
  const history = [];
  let rows = [[]], x = 0, y = 0, saved = [0, 0], escape = '';
  let fg = '', bg = '', intensity = 0, inverse = false;
  function newline() {
    x = 0;
    if (++y >= height) {
      history.push(plain(rows.shift()));
      if (history.length > 1000) history.shift();
      y = height - 1;
    }
    rows[y] ??= [];
  }

  function style(args) {
    for (let i = 0; i < args.length; i++) {
      const n = args[i];
      if (!n || n === 39) fg = '';
      if (!n || n === 49) bg = '';
      if (!n || n === 22) intensity = 0;
      if (!n || n === 27) inverse = false;
      if (n === 7) inverse = true;
      if (n === 1 || n === 2) intensity = n;
      if (n >= 30 && n <= 37) fg = palette[n - 30];
      if (n >= 40 && n <= 47) bg = palette[n - 40];
      if (n >= 90 && n <= 97) fg = palette[n - 82];
      if (n >= 100 && n <= 107) bg = palette[n - 92];
      if (n === 38 || n === 48) {
        const mode = args[++i];
        let color;
        if (mode === 5) color = indexed(args[++i]);
        if (mode === 2 && i + 3 < args.length) {
          color = 'rgb(' + args.slice(i + 1, i + 4).map(v => Math.min(255, v)).join(',') + ')';
          i += 3;
        }
        if (color && n === 38) fg = color;
        if (color && n === 48) bg = color;
      }
    }
  }

  function erase(row, start, end) {
    if (!row) return;
    if (row[start] === null) start--;
    if (row[end] === null) end++;
    if (end >= row.length) row.length = Math.min(row.length, start);
    else row.fill(undefined, start, end);
  }

  function control(command, args) {
    const [a, b] = args;
    const count = a || 1;
    switch (command) {
      case 'H': case 'f': y = count - 1; x = (b || 1) - 1; break;
      case 'A': y -= count; break;
      case 'B': y += count; break;
      case 'C': x += count; break;
      case 'D': x -= count; break;
      case 'G': x = count - 1; break;
      case 'd': y = count - 1; break;
      case 's': saved = [x, y]; return;
      case 'u': [x, y] = saved; break;
      case 'J':
        if (a === 3) history.length = 0;
        if (a === 2) { rows = [[]]; x = y = 0; }
        if (!a) { erase(rows[y], x, cols); rows.splice(y + 1); }
        if (a === 1) { rows.fill(undefined, 0, y); erase(rows[y], 0, x + 1); }
        return;
      case 'K': erase(rows[y], a ? 0 : x, a === 1 ? x + 1 : cols); return;
      case 'm': return style(args);
      default: return;
    }
    x = Math.max(0, Math.min(cols - 1, x));
    y = Math.max(0, Math.min(height - 1, y));
  }

  function put(text, stream) {
    let size = width(text);
    // A combining mark or ZWJ sequence may cross a worker message boundary.
    if (x && /[^\x00-\x7f]/.test(text)) {
      const prev = rows[y]?.[x - 1] === null ? x - 2 : x - 1;
      const last = rows[y]?.[prev];
      if (last && last.text.length < 64 && [...segmenter.segment(last.text + text)].length === 1) {
        text = last.text + text;
        size = width(text);
        erase(rows[y], prev, x);
        x = prev;
      }
    }
    if (x + size > cols) newline();
    const row = rows[y] ??= [];
    if (row[x] === null) row[x - 1] = undefined;
    if (row[x + size] === null) row[x + size] = undefined;
    const color = stream === 'stderr' ? palette[9] : fg;
    row[x++] = { text, size, intensity, fg: inverse ? bg || '#101520' : color,
      bg: inverse ? color || '#eee' : bg };
    if (size === 2) row[x++] = null;
  }

  function write(text, stream) {
    for (const part of text.match(/[^\x00-\x1f]+|[\x00-\x1f]/g) || []) {
      if (part === '\x1b') { escape = part; continue; }
      if (part === '\n') { escape = ''; newline(); continue; }
      if (part === '\r') { x = 0; continue; }
      if (part === '\b') { x = Math.max(0, x - 1); continue; }
      if (part === '\t') { x = Math.min(cols, x + 8 - x % 8); continue; }
      if (part < ' ') continue;
      let i = 0;
      while (escape && i < part.length) {
        const c = part[i++];
        escape += c;
        if (escape.length < 64 && /^\x1b\[\??[0-9;]*$/.test(escape)) continue;
        if (/^\x1b\[[0-9;]*[A-Za-z]$/.test(escape)) {
          control(c, escape.slice(2, -1).split(';').map(Number));
        }
        escape = '';
      }
      const run = part.slice(i);
      if (/^[\x20-\x7e]+$/.test(run)) {
        for (const c of run) put(c, stream);
      } else {
        for (const { segment } of segmenter.segment(run)) put(segment.slice(0, 64), stream);
      }
    }
  }

  function paint() {
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < rows.length; i++) {
      if (i) fragment.append('\n');
      let last, span;
      for (const cell of rows[i] || []) {
        if (cell === null) continue;
        const { text = ' ', size = 1, fg, bg, intensity } = cell || {};
        const style = [fg, bg, intensity, size].join('/');
        if (style !== last || /[^\x20-\x7e]/.test(text)) {
          span = document.createElement('span');
          if (fg) span.style.color = fg;
          if (bg) span.style.backgroundColor = bg;
          if (intensity === 1) span.style.fontWeight = 'bold';
          if (intensity === 2) span.style.opacity = '.5';
          span.append(document.createTextNode(''));
          fragment.append(span);
          last = style;
        }
        span.firstChild.appendData(text);
        if (/[^\x20-\x7e]/.test(text)) {
          span.style.display = 'inline-block';
          span.style.width = size + 'ch';
          last = null;
        }
      }
    }
    output.replaceChildren(fragment);
  }
  return { write, paint, transcript: () => history.concat(Array.from(rows, plain)).join('\n') };
}
