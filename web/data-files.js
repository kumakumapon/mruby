export const dataLimit = 256 * 1024;
export const fileLimit = 64;
const encoder = new TextEncoder();
export const dataSize = files => files.reduce((sum, f) => sum + encoder.encode(f.text).length, 0);

// Immutable arrays are also the unit of autosave, history and replay.
export function dataFiles(files = []) {
  if (!Array.isArray(files) || files.length > fileLimit) throw Error('データファイルは 64 件までです。');
  const paths = new Set();
  let total = 0;
  return files.map(({ path, text }) => {
    if (!validName(path) || paths.has(path)) throw Error('データ名は重複のない英数字・_・- と .csv / .json / .txt で指定してください。');
    paths.add(path);
    if (typeof text !== 'string' || /[\0\uD800-\uDFFF]/u.test(text) ||
        text.length > dataLimit || (total += encoder.encode(text).length) > dataLimit) {
      throw Error('データは NUL を含まない UTF-8、合計 256 KiB までです。');
    }
    if (path.endsWith('.json')) {
      try { JSON.parse(text); } catch { throw Error('JSON の形式を確認してください。'); }
    }
    return { path, text };
  });
}

function validName(path) {
  return typeof path === 'string' && /^[a-zA-Z0-9_-]{1,64}\.(csv|json|txt)$/.test(path);
}

export function disk(initial) {
  let files = dataFiles(initial);
  return {
    snapshot: () => files,
    access(path, op, bytes) {
      if (!validName(path)) return -2;
      const file = files.find(item => item.path === path);
      if (!op) return file?.text ?? -1;
      const next = files.filter(item => item !== file);
      try {
        if (op === 1) next.push({ path, text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) });
        files = dataFiles(next);
        return Number(Boolean(file));
      } catch { return -2; }
    }
  };
}
