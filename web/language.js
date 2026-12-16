// Lightweight lexical hints only. The Wasm compiler is authoritative for syntax.
const words = new Set(('def end if else elsif unless while until class module return begin rescue ensure ' +
  'break next nil true false puts print yield do case when for in then and or not super self raise').split(' '));
const brackets = new Map([['(', ')'], ['[', ']'], ['{', '}']]);
const branches = new Set(['else', 'elsif', 'when', 'rescue', 'ensure']);
const ident = /[@$]?[\p{L}_][\p{L}\p{N}_]*[?!]?/gu;
const pattern = /#[^\n]*|"(?:[^"\\]|\\[\s\S])*"?|'(?:[^'\\]|\\[\s\S])*'?|`(?:[^`\\]|\\[\s\S])*`?|(?:^|(?<=[=(,~]))[ \t]*\/(?:[^/\\\n]|\\.)+\/[imxo]*|[@$]?[\p{L}_][\p{L}\p{N}_]*[?!]?|\d+(?:\.\d+)?|[^\s]/gmu;

export function analyze(code) {
  const tokens = [], stack = [], pairs = new Map(), definitions = [];
  let row = 0, pos = 0, last, first, loop = false, unsafe = false;
  const levels = [0];
  for (const match of code.matchAll(pattern)) {
    const value = match[0], start = match.index;
    while (pos < start) {
      if (code[pos++] === '\n') {
        levels[++row] = stack.length;
        first = last = undefined;
        loop = false;
      }
    }
    const token = { value, start, end: start + value.length };
    tokens.push(token);
    const member = last === '.' || last === ':';
    const keyword = !member && words.has(value);
    if (value.startsWith('#')) token.kind = 'comment';
    else if (/^["'`]|^\s*\/.+\//.test(value)) {
      token.kind = 'string';
      if (value.includes('\n') || (/^["'`]/.test(value) && (value.length === 1 || value.at(-1) !== value[0]))) unsafe = true;
    } else if (/^\d/.test(value)) token.kind = 'number';
    else if (keyword) token.kind = 'keyword';
    else if (last === '.' || last === 'def') token.kind = 'method';

    if (!member && ['def', 'module', 'class'].includes(value)) {
      const name = /^\s*(?:self\.)?([\p{L}_][\p{L}\p{N}_]*[?!]?)/u.exec(code.slice(token.end, token.end + 256));
      if (name) definitions.push({ name: name[1], offset: token.end + name[0].length - name[1].length });
    }
    if (!first && /^(?:else|elsif|when|rescue|ensure|end|[)}\]])$/.test(value)) levels[row] = Math.max(0, stack.length - 1);
    const leading = !last || [';', '=', '(', '[', '{', ',', 'then', 'return'].includes(last);
    if (keyword && leading && ['while', 'until', 'for'].includes(value)) loop = true;
    if (brackets.has(value)) stack.push({ token, close: brackets.get(value) });
    else if (keyword && (['def', 'class', 'module', 'case', 'begin', 'for'].includes(value) ||
        (value === 'do' && !loop) || (leading && ['if', 'unless', 'while', 'until'].includes(value)))) {
      stack.push({ token, close: 'end' });
    } else if (stack.length && stack.at(-1).close === value && !member) {
      const open = stack.pop().token;
      pairs.set(open.start, token);
      pairs.set(start, open);
    } else if (keyword && branches.has(value) && stack.length) pairs.set(start, stack.at(-1).token);
    else if (value === 'end' && !member || /^[)}\]]$/.test(value)) unsafe = true;
    first ??= value;
    last = value;
  }
  const depth = stack.length;
  // Do not rewrite literal content or Ruby data sections.
  unsafe ||= /<<[-~]?['"`]?\w|%[qQwWiIxrs]?[^\s\w=]|^(?:=begin|__END__)\b/m.test(code);
  return { tokens, pairs, definitions, levels, depth, unsafe };
}

export function indentation(before) {
  const line = before.slice(before.lastIndexOf('\n') + 1);
  const prefix = line.match(/^[ \t]*/)[0];
  const { depth, unsafe } = analyze(line);
  return prefix + (!unsafe && (depth || /^(?:else|elsif|when|rescue|ensure)\b/.test(line.trimStart())) ? '  ' : '');
}

export function format(code) {
  const { levels, depth, unsafe } = analyze(code);
  if (unsafe || depth || levels.some(n => n > 64)) throw new Error('複雑なリテラルや不一致があるため整形を見送りました。');
  return code.split('\n').map((line, i) => line.trim() ? '  '.repeat(levels[i] ?? 0) + line.trim() : '').join('\n');
}

const api = ('Array Hash String Integer Float Math Math.sqrt Math.sin Math.cos puts print gets ' +
  'each each_with_index times map select length size attr_reader attr_accessor initialize ' +
  'Screen.open Screen.clear Screen.loop Screen.circle Screen.rect Screen.line Screen.text Screen.image ' +
  'Input.down? Input.pressed? Input.released? Terminal.read_key Terminal.wait_frame Terminal.sleep ' +
  'Terminal.key_down? Terminal.key_pressed? Terminal.key_released? Terminal.millis Terminal.beep').split(' ');

export function candidates(files, prefix) {
  const names = new Set([...words, ...api]);
  for (const file of files) {
    for (const match of file.source.matchAll(ident)) {
      if (names.size >= 4096) break;
      names.add(match[0]);
    }
  }
  const hits = [...names].filter(s => s.startsWith(prefix) && s !== prefix);
  const dot = prefix.lastIndexOf('.');
  if (!hits.length && dot >= 0) {
    for (const name of names) {
      if (!name.includes('.') && name.startsWith(prefix.slice(dot + 1)) && !words.has(name)) {
        hits.push(prefix.slice(0, dot + 1) + name);
      }
    }
  }
  return hits.slice(0, 12);
}
