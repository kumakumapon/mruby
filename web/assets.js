// Store portable files as data only. An asset name never resolves to a URL.
export const assetLimit = 1024 * 1024;
export const maxAssets = 16;
const mime = { png: 'image/png', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg' };
const extension = name => name.slice(-3).toLowerCase();

export function validAssetName(name) {
  return typeof name === 'string' &&
    /^[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_. -]{0,63}\.(?:png|wav|mp3|ogg)$/iu.test(name);
}

export function encode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export function decode(data) {
  return Uint8Array.from(atob(data), c => c.charCodeAt(0));
}

function checkHeader(name, bytes) {
  const tag = offset => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  const view = new DataView(bytes.buffer);
  switch (extension(name)) {
    case 'png':
      if (bytes.length < 45 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
          view.getUint32(8) !== 13 || tag(12) !== 'IHDR' || tag(bytes.length - 8) !== 'IEND') break;
      for (const dim of [view.getUint32(16), view.getUint32(20)]) {
        if (!dim || dim > 512) throw new Error('PNG は幅・高さともに 1〜512 px にしてください。');
      }
      return;
    case 'wav':
      if (bytes.length >= 44 && tag(0) === 'RIFF' && tag(8) === 'WAVE' &&
          view.getUint32(4, true) <= bytes.length - 8) return;
      break;
    case 'ogg':
      if (bytes.length > 27 && tag(0) === 'OggS' && bytes[4] === 0) return;
      break;
    case 'mp3': {
      let start = 0;
      if (tag(0).startsWith('ID3')) {
        if (bytes.length < 10 || bytes.subarray(6, 10).some(n => n > 127)) break;
        start = 10 + bytes.subarray(6, 10).reduce((n, b) => n * 128 + b, 0);
      }
      if (start + 4 < bytes.length && bytes[start] === 255 && (bytes[start + 1] & 0xe6) === 0xe2) return;
    }
  }
  throw new Error('素材の形式と拡張子を確認してください。' + name);
}

export function validateAssets(value = []) {
  if (!Array.isArray(value) || value.length > maxAssets) throw new Error('素材は 16 件までです。');
  let remaining = assetLimit;
  const names = new Set();
  return value.map(item => {
    const { name, data } = item ?? {};
    if (!validAssetName(name)) throw new Error('素材名は 64 文字以内で、拡張子は .png、.wav、.mp3、.ogg が使えます。');
    const key = name.normalize().toLowerCase();
    if (names.has(key)) throw new Error('素材名が重複しています。' + name);
    names.add(key);
    if (typeof data !== 'string' || !data) throw new Error('素材のデータがありません。');
    if (data.length > 4 * Math.ceil(remaining / 3)) throw new Error('素材は合計 1 MiB までです。');
    let bytes;
    try {
      bytes = decode(data);
      if (encode(bytes) !== data) throw new Error();
    } catch { throw new Error('素材の Base64 データが不正です。'); }
    remaining -= bytes.length;
    if (remaining < 0) throw new Error('素材は合計 1 MiB までです。');
    checkHeader(name, bytes);
    return { name, data };
  });
}

const get = id => document.getElementById(id);
const bytesOf = ({ data }) => data.length * 3 / 4 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
const url = ({ name, data }) => 'data:' + mime[extension(name)] + ';base64,' + data;

// A mono PCM effect with a short attack and decay, generated locally.
function effect() {
  const hz = get('sound-hz').valueAsNumber;
  const ms = get('sound-ms').valueAsNumber;
  if (!get('sound-hz').checkValidity() || !get('sound-ms').checkValidity() || !hz || !ms) {
    throw new Error('周波数は 40〜4000 Hz、長さは 20〜1200 ms の整数にしてください。');
  }
  return toneWav(hz, ms, get('sound-wave').value);
}

export function toneWav(hz, ms, wave = 'sine') {
  const rate = 22050;
  const count = Math.round(rate * ms / 1000);
  const bytes = new Uint8Array(44 + 2 * count);
  const view = new DataView(bytes.buffer);
  const tag = (i, s) => bytes.set(new TextEncoder().encode(s), i);
  tag(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) {
    const sine = Math.sin(2 * Math.PI * hz * i / rate);
    const sample = wave === 'square' ? Math.sign(sine) : wave === 'triangle' ? 2 * Math.asin(sine) / Math.PI : sine;
    const level = Math.min(1, i / 64) * (1 - i / count) ** 2;
    view.setInt16(44 + i * 2, sample * level * 9000, true);
  }
  return encode(bytes);
}

function setupPixels(changed) {
  const canvas = get('pixel-canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const width = get('pixel-width'), height = get('pixel-height');
  const erase = get('pixel-erase'), undo = get('pixel-undo');
  const history = [];
  let previous;

  function resize(w, h) {
    canvas.width = width.value = w;
    canvas.height = height.value = h;
    canvas.style.width = Math.max(1, 320 * w / Math.max(w, h)) + 'px';
  }

  function remember() {
    changed();
    history.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (history.length > 8) history.shift();
    undo.disabled = false;
  }

  undo.onclick = () => {
    const old = history.pop();
    resize(old.width, old.height);
    ctx.putImageData(old, 0, 0);
    undo.disabled = !history.length;
  };
  get('pixel-resize').onclick = () => {
    if (!width.checkValidity() || !height.checkValidity() || !width.value || !height.value) {
      get('asset-status').textContent = '幅と高さは 1〜512 px の整数にしてください。';
      return;
    }
    remember();
    resize(width.valueAsNumber, height.valueAsNumber);
    ctx.putImageData(history.at(-1), 0, 0);
    get('asset-status').textContent = '';
  };
  erase.onclick = () => erase.setAttribute('aria-pressed', String(erase.getAttribute('aria-pressed') !== 'true'));
  get('pixel-color').oninput = () => erase.setAttribute('aria-pressed', 'false');

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) * canvas.width / rect.width);
    const y = Math.floor((event.clientY - rect.top) * canvas.height / rect.height);
    return [Math.max(0, Math.min(canvas.width - 1, x)), Math.max(0, Math.min(canvas.height - 1, y))];
  }
  function draw(event) {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    const [x, y] = point(event);
    const [u, v] = previous;
    const steps = Math.max(1, Math.abs(x - u), Math.abs(y - v));
    ctx.fillStyle = get('pixel-color').value;
    const remove = erase.getAttribute('aria-pressed') === 'true';
    for (let i = 1; i <= steps; i++) {
      const a = Math.round(u + (x - u) * i / steps);
      const b = Math.round(v + (y - v) * i / steps);
      if (remove) ctx.clearRect(a, b, 1, 1);
      else ctx.fillRect(a, b, 1, 1);
    }
    previous = [x, y];
  }
  canvas.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    remember();
    previous = point(event);
    draw(event);
  };
  canvas.onpointermove = draw;

  return image => {
    history.length = 0;
    undo.disabled = true;
    erase.setAttribute('aria-pressed', 'false');
    resize(image?.naturalWidth ?? 16, image?.naturalHeight ?? 16);
    if (image) ctx.drawImage(image, 0, 0);
  };
}

export function setupAssets(editor) {
  const dialog = get('assets-dialog');
  const status = get('asset-status');
  const list = get('asset-list');
  const files = get('asset-files');
  const audio = get('asset-audio');
  const pixels = get('pixel-editor');
  const sound = get('sound-editor');
  const canvas = get('pixel-canvas');
  let assets, editing, generation = 0, dirty = false;
  const reset = setupPixels(() => { dirty = true; });
  const discard = () => !dirty || confirm('登録していないドット絵の変更を破棄しますか？');
  dialog.oncancel = dialog.querySelector('form').onsubmit = event => {
    if (!discard()) event.preventDefault();
  };

  function stop() {
    audio.pause();
    audio.removeAttribute('src');
    audio.hidden = true;
  }
  function preview(asset) {
    audio.src = url(asset);
    audio.hidden = false;
    const id = generation;
    audio.play().catch(e => {
      if (id === generation && e.name !== 'AbortError') status.textContent = 'この音声を再生できません。';
    });
  }
  function cancel() {
    dirty = false;
    pixels.hidden = sound.hidden = true;
    editing = null;
    status.textContent = '';
    stop();
  }
  function render() {
    assets = editor.current().assets;
    const size = assets.reduce((sum, file) => sum + bytesOf(file), 0);
    get('asset-budget').textContent = assets.length + ' / 16 件 · ' + (size / 1024).toFixed(1) + ' KiB / 1 MiB';
    list.replaceChildren();
    for (const asset of assets) {
      const row = document.createElement('div');
      row.className = 'asset-row';
      function button(label, action) {
        const b = document.createElement('button');
        b.textContent = label;
        b.onclick = action;
        row.append(b);
      }
      const name = document.createElement('code');
      name.textContent = asset.name;
      const count = document.createElement('small');
      count.textContent = bytesOf(asset).toLocaleString() + ' B';
      const png = extension(asset.name) === 'png';
      const image = document.createElement('img');
      if (png) {
        image.alt = '';
        image.src = url(asset);
        row.append(image);
      }
      row.append(name, count);
      if (png) button('編集', () => {
        if (!image.naturalWidth) {
          status.textContent = 'PNG を表示できません。読み込み完了後にもう一度お試しください。';
          return;
        }
        openPixels(asset.name, image);
      });
      else button('試聴', () => preview(asset));
      button('保存', () => {
        const link = document.createElement('a');
        link.href = url(asset);
        link.download = asset.name;
        link.click();
      });
      button('削除', () => {
        if (confirm(asset.name + ' を削除しますか？')) {
          if (editing === asset.name) cancel();
          stop();
          editor.setAssets(assets.filter(file => file !== asset));
          render();
          status.textContent = asset.name + ' を削除しました。';
        }
      });
      list.append(row);
    }
  }

  function add(values, importing = false) {
    editor.setAssets(values);
    if (!importing) cancel();
    render();
    status.textContent = '素材を登録しました。';
  }
  function openPixels(name, image) {
    if (!discard()) return;
    cancel();
    editing = name;
    pixels.hidden = false;
    get('pixel-name').value = name ?? 'player.png';
    reset(image);
    dialog.scrollTop = 0;
  }
  get('pixel-new').onclick = () => openPixels();
  get('sound-new').onclick = () => {
    if (!discard()) return;
    cancel();
    sound.hidden = false;
    dialog.scrollTop = 0;
  };
  get('pixel-cancel').onclick = get('sound-cancel').onclick = cancel;
  get('pixel-save').onclick = () => {
    try {
      const name = get('pixel-name').value;
      if (!/\.png$/i.test(name)) throw new Error('ドット絵の名前には .png を付けてください。');
      if (get('pixel-width').valueAsNumber !== canvas.width || get('pixel-height').valueAsNumber !== canvas.height) {
        throw new Error('サイズを反映してから登録してください。');
      }
      const data = canvas.toDataURL('image/png').split(',')[1];
      const file = { name, data };
      add(name === editing ? assets.map(a => a.name === name ? file : a) : [...assets, file]);
    } catch (e) { status.textContent = e.message; }
  };
  get('sound-preview').onclick = () => {
    try {
      status.textContent = '';
      preview({ name: 'preview.wav', data: effect() });
    } catch (e) { status.textContent = e.message; }
  };
  get('sound-save').onclick = () => {
    try {
      const name = get('sound-name').value;
      if (!/\.wav$/i.test(name)) throw new Error('効果音の名前には .wav を付けてください。');
      add([...assets, { name, data: effect() }]);
    } catch (e) { status.textContent = e.message; }
  };
  get('asset-import').onclick = () => files.click();
  files.onchange = async () => {
    const selected = [...files.files];
    files.value = '';
    if (!selected.length) return;
    // Commit the entire batch or none. A closed dialog may belong to another workspace.
    const id = ++generation;
    status.textContent = '確認中…';
    try {
      if (assets.length + selected.length > maxAssets) throw new Error('素材は 16 件までです。');
      if (selected.reduce((n, file) => n + file.size, 0) > assetLimit) throw new Error('素材は合計 1 MiB までです。');
      const batch = await Promise.all(selected.map(async file =>
        ({ name: file.name, data: encode(new Uint8Array(await file.arrayBuffer())) })));
      validateAssets(batch);
      for (const asset of batch) {
        if (extension(asset.name) !== 'png') continue;
        const image = new Image();
        image.src = url(asset);
        try { await image.decode(); }
        catch { throw new Error('PNG を読み込めません。' + asset.name); }
      }
      if (id === generation && dialog.open) add([...assets, ...batch], true);
    } catch (e) { if (id === generation) status.textContent = e.message; }
  };
  get('assets-open').onclick = () => {
    generation++;
    cancel();
    render();
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  dialog.onclose = () => {
    if (dialog.open) return;
    generation++;
    assets = [];
    cancel();
    list.replaceChildren();
  };
}
