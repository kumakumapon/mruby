// A small, read-only expression language shared by watches and stop conditions.
// Only the bounded debugger snapshot is visible. Never call into the VM.
const priorities = new Map([
  ['||', 1], ['&&', 2], ['==', 3], ['!=', 3], ['<', 4], ['>', 4], ['<=', 4], ['>=', 4],
  ['+', 5], ['-', 5], ['*', 6], ['/', 6], ['%', 6]
]);
const truth = value => !['false', 'nil'].includes(value);
const fail = message => { throw new Error(message); };

function numeric(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n))) fail('数値の範囲外です');
  return n;
}

function binary(op, left, right) {
  if (op === '==' || op === '!=') return String((left === right) === (op === '=='));
  const a = numeric(left), b = numeric(right);
  if (!b && (op === '/' || op === '%')) fail('ゼロ除算です');
  switch (op) {
    case '<': return String(a < b);
    case '<=': return String(a <= b);
    case '>': return String(a > b);
    case '>=': return String(a >= b);
    case '+': return String(numeric(a + b));
    case '-': return String(numeric(a - b));
    case '*': return String(numeric(a * b));
    case '/': return String(numeric(a / b));
    case '%': return String(numeric(a - Math.floor(a / b) * b));
  }
}

export function evaluate(expression, locals) {
  if (!expression || expression.length > 160) fail('式は 1〜160 文字です');
  const tokens = expression.match(/@?[\p{L}_][\p{L}\p{N}_]*|:[\p{L}_][\p{L}\p{N}_]*|\d+(?:\.\d+)?|"(?:[^"\\]|\\.)*"|'[^']*'|==|!=|>=|<=|&&|\|\||\S/gu) || [];
  if (tokens.length > 64) fail('式が複雑すぎます');
  let pos = 0;
  const expect = token => { if (tokens[pos++] !== token) fail('式を確認してください'); };
  const lookup = (items, key) => items?.find(item => item.name === key) || fail(key + ' は参照できません');

  function primary(skip) {
    const token = tokens[pos++];
    if (!token) fail('式が途中です');
    if (token === '(') {
      const value = parse(1, skip);
      expect(')');
      return value;
    }
    if (token === '!' || token === '-') {
      const value = primary(skip);
      return skip ? 'nil' : token === '!' ? String(!truth(value)) : String(-numeric(value));
    }
    if (/^\d/.test(token)) return String(numeric(token));
    if (token.length > 1 && token.startsWith("'")) return JSON.stringify(token.slice(1, -1));
    if (token.length > 1 && token.startsWith('"')) return JSON.stringify(JSON.parse(token));
    if ((token.startsWith(':') && token.length > 1) || ['true', 'nil', 'false'].includes(token)) return token;
    if (!/^@?[\p{L}_]/u.test(token)) fail('未対応の式です');
    let item = skip ? null : lookup(locals, token);
    while (tokens[pos] === '[' || tokens[pos] === '.') {
      if (tokens[pos++] === '[') {
        const key = parse(1, skip);
        expect(']');
        if (!skip) item = lookup(item.children, item.value.startsWith('Array(') ? '[' + key + ']' : key);
      } else {
        const field = tokens[pos++];
        if (field === 'size' || field === 'length') {
          if (skip) return 'nil';
          return /^(?:Array|Hash)\((\d+)\)$/.exec(item.value)?.[1] || fail('配列かハッシュを指定してください');
        }
        if (!field?.startsWith('@')) fail('メソッド呼び出しはできません');
        if (!skip) item = lookup(item.children, field);
      }
    }
    if (skip) return 'nil';
    if (item.partial || item.cycle) fail('表示範囲外です');
    return item.value;
  }

  function parse(min, skip) {
    let left = primary(skip);
    while (priorities.get(tokens[pos]) >= min) {
      const op = tokens[pos++];
      const ignore = skip || (op === '&&' && !truth(left)) || (op === '||' && truth(left));
      const right = parse(priorities.get(op) + 1, ignore);
      if (ignore) continue;
      if (op === '&&' || op === '||') left = right;
      else {
        if ([left, right].some(v => /^(Array\(|Hash\(|<)/.test(v))) fail('要素を指定してください');
        left = binary(op, left, right);
      }
    }
    return left;
  }
  const value = parse(1, false);
  if (pos !== tokens.length) fail('代入・呼び出し・未対応の演算は使えません');
  return value;
}

export function accept(snapshot, files) {
  const expr = files.find(f => f.path === snapshot.file)?.conditions?.[snapshot.line];
  if (!expr?.trim()) return true;
  try {
    return truth(evaluate(expr, snapshot.locals));
  } catch (error) {
    snapshot.conditionError = error.message;
    return true;
  }
}
