import { limit, maxFiles, validatePath } from './runtime.js';
import { assetLimit, maxAssets, validAssetName, encode, decode } from './assets.js';

// ZIP with UTF-8 names and stored entries. Project validation bounds both
// the entry count and total byte size well below the ZIP64 thresholds.
function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return ~crc;
}

export function rubyZip(files, assets = []) {
  const encoder = new TextEncoder();
  const entries = [];
  const directory = [];
  let offset = 0;
  let size = 0;
  const items = files.concat(assets.map(asset => ({ path: 'assets/' + asset.name, bytes: decode(asset.data) })));
  for (const file of items) {
    const name = encoder.encode(file.path);
    const data = file.bytes ?? encoder.encode(file.source);
    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(6, 0x800, true); // UTF-8
    header.setUint16(12, 33, true); // 1980-01-01
    header.setUint32(14, crc32(data), true);
    header.setUint32(18, data.length, true);
    header.setUint32(22, data.length, true);
    header.setUint16(26, name.length, true);
    entries.push(header, name, data);

    const record = new DataView(new ArrayBuffer(46));
    record.setUint32(0, 0x02014b50, true);
    record.setUint16(4, 20, true);
    new Uint8Array(record.buffer, 6).set(new Uint8Array(header.buffer, 4));
    record.setUint32(42, offset, true);
    directory.push(record, name);
    offset += header.byteLength + name.length + data.length;
    size += record.byteLength + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, items.length, true);
  end.setUint16(10, items.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...entries, ...directory, end], { type: 'application/zip' });
}

// Read in memory only. Validate the directory and local records before
// decompressing, then enforce the size again on the actual stream.
async function inflate(input, size) {
  let stream;
  try { stream = new DecompressionStream('deflate-raw'); }
  catch { throw new Error('このブラウザーは ZIP の Deflate 展開に対応していません。'); }
  const output = new Uint8Array(size);
  let offset = 0;
  try {
    for await (const chunk of new Blob([input]).stream().pipeThrough(stream)) {
      if (chunk.length > size - offset) throw new Error();
      output.set(chunk, offset);
      offset += chunk.length;
    }
    if (offset !== size) throw new Error();
  } catch { throw new Error('ZIP の展開サイズか圧縮データが不正です。'); }
  return output;
}

// Library import remains Ruby-only. Project import passes raw media through
// projectData for the same content checks as JSON and localStorage.
export async function readZip(file) {
  return (await readArchive(file, false)).files;
}

export function readProjectZip(file) {
  return readArchive(file, true);
}

async function readArchive(file, withAssets) {
  if (file.size > 3 * 1024 * 1024) throw new Error('ZIP の上限は 3 MiB です。');
  const data = await file.arrayBuffer();
  const view = new DataView(data);
  const u16 = at => view.getUint16(at, true);
  const u32 = at => view.getUint32(at, true);
  const check = valid => {
    if (!valid) throw new Error('ZIP が破損しているか、未対応の形式です。');
  };
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let end = data.byteLength - 22;
  const min = Math.max(0, end - 65535);
  while (end >= min && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== data.byteLength)) end--;
  check(end >= min && u32(end + 4) === 0);
  const count = u16(end + 10);
  let pos = u32(end + 16);
  const directory = pos;
  check(count <= 288 && count === u16(end + 8) && pos + u32(end + 12) === end);
  const entries = [], ranges = [], names = new Set();
  let total = 0, sourceCount = 0, assetBytes = 0, assetCount = 0;
  for (let i = 0; i < count; i++) {
    check(pos + 46 <= end && u32(pos) === 0x02014b50);
    const flags = u16(pos + 8), method = u16(pos + 10);
    const crc = u32(pos + 16), packed = u32(pos + 20), size = u32(pos + 24);
    const length = u16(pos + 28), next = pos + 46 + length + u16(pos + 30) + u16(pos + 32);
    const local = u32(pos + 42), type = u32(pos + 38) >>> 28;
    check(next <= end && length > 0 && length <= 1024 && u16(pos + 34) === 0);
    check(!(flags & ~0x80e) && (method === 0 || method === 8));
    check(local + 30 <= directory && u32(local) === 0x04034b50 && u16(local + 6) === flags &&
      u16(local + 8) === method && u16(local + 26) === length);
    const start = local + 30 + length + u16(local + 28);
    check(start + packed <= directory);
    const path = decoder.decode(new Uint8Array(data, pos + 46, length));
    check(path === decoder.decode(new Uint8Array(data, local + 30, length)));
    let stop = start + packed;
    let meta = local + 14;
    if (flags & 8) {
      check(stop + 12 <= directory);
      meta = stop + (u32(stop) === 0x08074b50 ? 4 : 0);
      stop = meta + 12;
    }
    check(stop <= directory && u32(meta) === crc && u32(meta + 4) === packed && u32(meta + 8) === size);
    check(!ranges.some(([a, b]) => local < b && stop > a));
    ranges.push([local, stop]);
    pos = next;
    const name = path.normalize();
    if (names.has(name)) throw new Error('ZIP 内の名前が重複しています。');
    names.add(name);
    if (path.endsWith('/')) {
      check((!type || type === 4) && !size && !crc && /^(?:[\p{L}\p{N}_-]{1,64}\/){1,8}$/u.test(name));
      continue;
    }
    check(!type || type === 8);
    const asset = withAssets && path.startsWith('assets/') && validAssetName(path.slice(7));
    if (asset) {
      if (++assetCount > maxAssets || (assetBytes += size) > assetLimit) {
        throw new Error('ZIP 内の素材の上限は 16 件、合計 1 MiB です。');
      }
    } else {
      if (path !== 'main.rb' && validatePath(path)) throw new Error('ZIP 内のパスが不正です。');
      if (++sourceCount > maxFiles || (total += size) > limit) throw new Error('ZIP 展開後の上限は 32 件、合計 128 KiB です。');
    }
    entries.push({ path, asset, start, packed, size, method, crc });
  }
  check(pos === end && sourceCount > 0);
  const files = [], assets = [];
  for (const { path, asset, start, packed, size, method, crc } of entries) {
    const bytes = new Uint8Array(data, start, packed);
    const output = method ? await inflate(bytes, size) : bytes;
    check(output.length === size && (crc32(output) >>> 0) === crc);
    if (asset) assets.push({ name: path.slice(7), data: encode(output) });
    else files.push({ path, source: decoder.decode(output).replace(/^\uFEFF/, '') });
  }
  return { files, assets };
}
