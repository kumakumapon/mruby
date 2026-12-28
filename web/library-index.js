import { analyze } from './language.js';

const classHeader = /^(class|module)[ \t]+((?:[\p{Lu}][\p{L}\p{N}_]*::)*[\p{Lu}][\p{L}\p{N}_]*)(?:\s*<\s*([\p{L}\p{N}_:]+))?/u;
const methodHeader = /^def[ \t]+(?:(self|[\p{Lu}][\p{L}\p{N}_:]*)\.)?([\p{L}_][\p{L}\p{N}_]*[!?=]?|\[\]=?|<=>|==|<<|>>|[-+*\/%<>])/u;

// No evaluation or constant lookup. Keep the bytecode's file order and
// source offsets in UTF-16 for the editor, even for Japanese identifiers.
export function libraryIndex(files) {
  const definitions = [], references = new Map(), owners = new Map();
  const inheritance = [], dependencies = new Map();
  for (const { path, source } of files) {
    const { tokens, pairs } = analyze(source);
    const lines = source.split('\n');
    const scopes = [];
    let line = 1, last = 0, lineStart = 0, headerEnd = -1;
    for (const token of tokens) {
      const { start, kind, value } = token;
      while (last < start) {
        if (source[last++] === '\n') {
          line++;
          lineStart = last;
        }
      }
      while (scopes.length && scopes.at(-1).end <= start) scopes.pop();
      if (start < headerEnd || kind === 'comment' || kind === 'string') continue;
      const parent = scopes.at(-1);
      const location = { path, line, offset: start };
      const header = kind === 'keyword' && ['def', 'class', 'module'].includes(value)
        ? source.slice(start, start + 512).split(/[;\n]/, 1)[0] : '';
      const group = header && classHeader.exec(header);
      const method = header && methodHeader.exec(header);
      if (!group && !method) {
        if (/^[\p{L}_]/u.test(value)) {
          if (!references.has(value)) references.set(value, []);
          references.get(value).push(location);
        }
        continue;
      }
      const owner = parent?.full || '';
      const name = (group || method)[2];
      const receiver = method?.[1];
      const full = group ? [owner, name].filter(Boolean).join('::') :
        receiver ? (receiver === 'self' ? owner || 'self' : receiver) + '.' + name :
          (owner ? owner + '#' : '') + name;
      const args = method ? header.slice(method[0].length).split('#', 1)[0].trim() : '';
      const comments = [];
      if (start === lineStart + lines[line - 1].search(/\S/)) {
        for (let row = line - 2; row >= 0 && /^\s*#/.test(lines[row]); row--) {
          comments.push(lines[row].replace(/^\s*# ?/, ''));
        }
      }
      const item = { ...location, name, full, args, kind: value, parent, base: group?.[3], comments: comments.reverse() };
      definitions.push(item);
      if (group || !owner && !receiver) {
        const short = name.split('::').at(-1);
        if (!owners.has(short)) owners.set(short, new Set());
        owners.get(short).add(path);
        if (item.base) inheritance.push(item);
      }
      headerEnd = start + (method ? method[0].length : header.indexOf(name) + name.length);
      const end = pairs.get(start)?.start;
      if (group && end && scopes.length < 32) scopes.push({ full, end, item });
    }
  }
  for (const [name, uses] of references) {
    if (!owners.has(name)) continue;
    for (const use of uses) {
      for (const path of owners.get(name)) {
        if (use.path === path) continue;
        const key = use.path + ':' + path;
        if (!dependencies.has(key)) dependencies.set(key, { from: use, path, names: new Set() });
        dependencies.get(key).names.add(name);
      }
    }
  }
  return { definitions, references, inheritance, dependencies: [...dependencies.values()] };
}

function signature(item) {
  const { full, args, base } = item;
  return full + (args ? (args.startsWith('(') ? args : '(' + args + ')') : '') + (base ? ' < ' + base : '');
}

export function documentation(index) {
  const lines = ['# mruby API', '', '字句解析による定義候補。引数は定義行から取得。', ''];
  for (const item of index.definitions) {
    lines.push('    ' + item.kind + ' ' + signature(item) + '    (' + item.path + ':' + item.line + ')');
    for (const comment of item.comments) lines.push('      ' + comment);
    lines.push('');
  }
  return lines.join('\n');
}

export function skeletons(index) {
  return index.definitions.filter(d => d.kind === 'def').map(item => {
    const call = signature(item).replace('#', '.new.').replaceAll('\r', ' ');
    // Never evaluate extracted arguments or mark an unfinished test as passing.
    return 'test(' + JSON.stringify(item.full) + ') do\n  # ' + item.path + ':' + item.line +
      '\n  # assert_equal expected, ' + call + '\n  raise "期待値と引数を設定してください"\nend\n';
  }).join('\n');
}
