import { reference } from './reference.js';
import { analyze } from './language.js';
import { table } from './api-table.js';

const entries = new Map(reference.map(entry => [entry.id, entry]));
const methods = new Map();
for (const entry of reference) {
  const name = entry.id.split(/[.#]/).at(-1);
  if (!methods.has(name)) methods.set(name, []);
  methods.get(name).push(entry);
}

// A suggestion, never a claim about dispatch. Ignore comments and string contents.
function literal(tokens, i) {
  const token = tokens[i];
  if (!token) return;
  if (/^["']/.test(token.value)) return 'String';
  if (token.kind === 'number') return token.value.includes('.') ? 'Float' : 'Integer';
  if (token.value === '[' || token.value === ']') return 'Array';
  if (token.value === '{' || token.value === '}') return 'Hash';
  if (tokens[i + 1]?.value === '.' && tokens[i + 2]?.value === 'new') return token.value;
}

function receiver(tokens, dot) {
  const name = tokens[dot - 1]?.value;
  if (!name) return '';
  if (/^[A-Z]/.test(name)) return name + '.';
  let type = literal(tokens, dot - 1);
  if (!type && /^[a-z_]\w*$/.test(name)) {
    for (let j = dot - 2; j >= Math.max(0, dot - 256); j--) {
      if (tokens[j].value === name && tokens[j + 1]?.value === '=') {
        type = literal(tokens, j + 2);
        break;
      }
    }
  }
  return type ? type + '#' : '';
}

export function lookup(tokens, i) {
  const t = tokens[i];
  if (!t || ['string', 'comment', 'number'].includes(t.kind)) return [];
  const member = tokens[i - 1]?.value === '.';
  const prefix = member ? receiver(tokens, i - 1) : '';
  const constant = tokens[i - 1]?.value === ':' && tokens[i - 2]?.value === ':'
    ? tokens[i - 3]?.value + '::' + t.value : '';
  const exact = entries.get(constant) || entries.get(prefix + t.value);
  if (exact) return [exact];
  return methods.get(t.value) || [];
}

export function hint(code, pos) {
  const { tokens } = analyze(code);
  const at = tokens.findIndex(t => t.start <= pos && pos <= t.end && /[\w!?]$/.test(t.value));
  const direct = lookup(tokens, at);
  let depth = 0, arg = 0;
  for (let i = tokens.length - 1; i >= 0; i--) {
    const t = tokens[i];
    if (t.start >= pos) continue;
    if ([')', ']', '}'].includes(t.value)) depth++;
    if (['(', '[', '{'].includes(t.value)) {
      if (!depth && t.value === '(') {
        const call = lookup(tokens, i - 1);
        if (call.length) return { direct, call, arg };
      }
      if (depth) depth--;
    }
    if (!depth && t.value === ',') arg++;
  }
  return { direct, call: [], arg };
}

export function qualified(code, prefix) {
  const dot = prefix.lastIndexOf('.');
  if (dot < 0) return [];
  const { tokens } = analyze(code.slice(0, code.length - prefix.length + dot + 1));
  const owner = receiver(tokens, tokens.length - 1);
  if (!owner) return [];
  return reference.filter(e => e.id.startsWith(owner + prefix.slice(dot + 1)))
    .map(e => [prefix.slice(0, dot + 1) + e.id.slice(owner.length), e]).slice(0, 12);
}

export function describe(entry) {
  const support = entry.mode !== 'repl' ? entry.mode : table.legacy[entry.id]
    ? '4.1.0 · 4.0.0 作例エラー' : '4.1.0 / 4.0.0 作例成功';
  return entry.description + ' · ' + support;
}

export function diagnostics(files, legacy) {
  const issues = [];
  for (const file of files) {
    const { tokens } = analyze(file.source);
    const counts = new Map();
    for (const t of tokens) counts.set(t.value, (counts.get(t.value) || 0) + 1);
    let line = 1, last = 0;
    for (let i = 0; i < tokens.length && issues.length < 100; i++) {
      const t = tokens[i];
      line += file.source.slice(last, t.start).split('\n').length - 1;
      last = t.start;
      const add = (message, id) => issues.push({ file, line, token: t, message, id });
      if (/^[a-z]\w*$/.test(t.value) && !t.kind && counts.get(t.value) === 1 &&
          /^\s*=(?!=|>|~)/.test(file.source.slice(t.end, t.end + 80))) add('未使用の候補 · ' + t.value);
      if (!legacy) continue;
      if (/^[A-Z]/.test(t.value)) {
        const name = tokens[i + 1]?.value === ':' && tokens[i + 2]?.value === ':'
          ? t.value + '::' + tokens[i + 3]?.value : t.value;
        if (table.legacy[name]) add('要確認 · ' + name + ' · ' + table.legacy[name].reason, name);
      }
      if (t.kind !== 'method' || tokens[i - 1]?.value !== '.') continue;
      const candidates = (methods.get(t.value) || []).filter(e =>
        table.legacy[e.id] || table.behavior[e.id]?.normal.verdict === '差あり');
      if (!candidates.length) continue;
      const owner = receiver(tokens, i - 1);
      for (const e of candidates) {
        if (owner && e.id !== owner + t.value) continue;
        const reason = table.legacy[e.id]?.reason || '両版で作例に成功しましたが観測結果が異なります。';
        add((owner ? '要確認' : '呼び出し先不明') + ' · ' + e.id + ' · ' + reason, e.id);
      }
    }
  }
  return issues;
}

// Suggest an API from a diagnostic line without evaluating the receiver.
export function errorAPI(code, line) {
  const { tokens } = analyze(code.split('\n')[line - 1] || '');
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (tokens[i].kind !== 'method') continue;
    const matches = lookup(tokens, i);
    if (matches.length) return matches.length === 1 ? matches[0].id : tokens[i].value;
  }
}
