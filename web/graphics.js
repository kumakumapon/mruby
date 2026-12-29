// Keep the backing store in the worker. Transfer a snapshot only at VM
// boundaries so the page never executes individual drawing commands.
export function createGraphics(publish, assets = [], decodeFile) {
  const surface = new OffscreenCanvas(640, 480);
  const ctx = surface.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('OffscreenCanvas 2D を利用できません。');
  const cache = new Map();
  const sheets = [];
  const batch = [];
  const boxes = [];
  let debug = false, fps = 0, frames = 0, since;
  let dirty = false, painted = false, commands = 0, textBytes = 0, acknowledge;
  const point = n => Number.isFinite(n) && Math.abs(n) <= 32768;
  const dimension = n => Number.isInteger(n) && n > 0 && n <= 2048;

  function budget(paint = true) {
    if (++commands > 4096) throw new Error('描画命令の上限（4096 件）を超えました。');
    dirty = true;
    painted = paint;
  }

  // Stable sorting preserves submission order within each layer. Capture the
  // arguments at draw time so subsequent Ruby mutations cannot move a sprite.
  function flush() {
    batch.sort((a, b) => a.layer - b.layer);
    for (const command of batch) command.paint();
    batch.length = 0;
  }

  function draw(op, x, y, a, b, color, text) {
    if (![x, y, a, b].every(point) || !/^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|[a-z]+)$/i.test(color)) return 0;
    // Invalid CSS colors leave fillStyle unchanged.
    ctx.fillStyle = '#010203';
    ctx.fillStyle = color;
    if (ctx.fillStyle === '#010203') {
      ctx.fillStyle = '#040506';
      ctx.fillStyle = color;
      if (ctx.fillStyle !== '#010203') return 0;
    }
    if (op === 0 && (!dimension(x) || !dimension(y))) return 0;
    if (op === 3 && a < 0) return 0;
    if (op === 5) {
      if (a < 1 || a > 256) return 0;
      textBytes += new TextEncoder().encode(text).length;
      if (textBytes > 65536) throw new Error('描画テキストの上限（64 KiB）を超えました。');
    }
    budget(op !== 0);
    if (op === 0 || op === 1) {
      batch.length = boxes.length = 0;
      if (op === 0) {
        surface.width = x;
        surface.height = y;
      } else {
        ctx.clearRect(0, 0, surface.width, surface.height);
        ctx.fillRect(0, 0, surface.width, surface.height);
      }
      return 1;
    }
    batch.push({ layer: 0, paint() {
      ctx.fillStyle = color;
      switch (op) {
        case 2:
          ctx.fillRect(x, y, a, b);
          break;
        case 3:
          ctx.beginPath();
          ctx.arc(x, y, a, 0, Math.PI * 2);
          ctx.fill();
          break;
        case 4:
          ctx.strokeStyle = ctx.fillStyle;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(a, b);
          ctx.stroke();
          break;
        case 5:
          ctx.textBaseline = 'top';
          ctx.font = a + 'px sans-serif';
          ctx.fillText(text, x, y);
          break;
      }
    } });
    return 1;
  }

  async function decode(encoded) {
    try {
      // Check the IHDR before the decoder allocates. Never fetch a URL.
      const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
      const header = new DataView(bytes.buffer);
      if (header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a ||
          header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452 ||
          !dimension(header.getUint32(16)) || !dimension(header.getUint32(20)) ||
          header.getUint32(16) > 512 || header.getUint32(20) > 512) return;
      if (decodeFile) {
        const pixels = await decodeFile(encoded);
        return pixels && await createImageBitmap(pixels);
      }
      return await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    } catch { return; }
  }

  async function image(x, y, encoded, scale) {
    if (!point(x) || !point(y) || !(scale > 0 && scale <= 64)) return 0;
    budget();
    let bitmap = cache.get(encoded);
    if (!bitmap) {
      bitmap = await decode(encoded);
      if (!bitmap) return 0;
      if (cache.size >= 16) {
        const oldest = cache.keys().next().value;
        cache.get(oldest).close();
        cache.delete(oldest);
      }
      cache.set(encoded, bitmap);
    }
    // The legacy image call is immediate. Never queue an evictable bitmap.
    flush();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bitmap, x, y, bitmap.width * scale, bitmap.height * scale);
    return 1;
  }

  async function load(name) {
    let index = sheets.findIndex(sheet => sheet.name === name);
    if (index < 0) {
      if (sheets.length >= 32) return -1;
      const encoded = assets.find(a => a.name === name && /\.png$/i.test(name))?.data ?? name;
      const bitmap = await decode(encoded);
      if (!bitmap) return 0;
      index = sheets.push({ name, bitmap }) - 1;
    }
    const { width, height } = sheets[index].bitmap;
    // One return value across JSPI. Each dimension fits in ten bits.
    return (index << 20) | (width << 10) | height;
  }

  function sprite(index, w, h, frame, x, y, vx, vy, scale, angle, alpha, layer, cx, cy, tile) {
    const bitmap = sheets[index]?.bitmap;
    if (!bitmap || !dimension(w) || !dimension(h) || bitmap.width % w || bitmap.height % h ||
        !Number.isInteger(frame) || frame < 0 || frame >= bitmap.width * bitmap.height / (w * h) ||
        ![x, y, vx, vy, layer, cx, cy].every(point) || !Number.isFinite(angle) ||
        !(scale > 0 && scale <= 64 && alpha >= 0 && alpha <= 1)) return 0;
    budget();
    const columns = bitmap.width / w;
    const left = x - cx, top = y - cy;
    const width = w * scale, height = h * scale;
    batch.push({ layer, paint() {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = alpha;
      ctx.translate(left + width / 2, top + height / 2);
      ctx.rotate((angle % 360) * Math.PI / 180);
      ctx.drawImage(bitmap, frame % columns * w, Math.floor(frame / columns) * h,
        w, h, -width / 2, -height / 2, width, height);
      ctx.restore();
    } });
    if (debug && !tile && boxes.length < 64) boxes.push({ left, top, width, height, x, y, vx, vy });
    return 1;
  }

  function overlay() {
    ctx.save();
    ctx.font = '12px monospace';
    ctx.textBaseline = 'top';
    ctx.strokeStyle = '#ffd369';
    const label = (x, y, text) => {
      const width = 6 + ctx.measureText(text).width;
      x = Math.max(0, Math.min(x, surface.width - width));
      y = Math.max(0, Math.min(y, surface.height - 16));
      ctx.fillStyle = '#081121df';
      ctx.fillRect(x, y, width, 16);
      ctx.fillStyle = '#a6ffda';
      ctx.fillText(text, x + 3, y + 2);
    };
    const n = value => Math.round(value * 10) / 10;
    for (const { left, top, width, height, x, y, vx, vy } of boxes) {
      if (left >= surface.width || left + width <= 0 || top >= surface.height || top + height <= 0) continue;
      ctx.strokeRect(left + .5, top + .5, width, height);
      label(left, top >= 16 ? top - 16 : top + height,
        'x ' + n(x) + ' y ' + n(y) + ' vx ' + n(vx) + ' vy ' + n(vy));
    }
    label(0, 0, 'FPS ' + fps);
    ctx.restore();
  }

  function present() {
    if (!dirty) return;
    dirty = painted = false;
    commands = textBytes = 0;
    const now = performance.now();
    since ??= now;
    if (now - since >= 500) {
      fps = Math.round(1000 * frames / (now - since));
      since = now;
      frames = 0;
    }
    frames++;
    flush();
    // Avoid burning the debug labels into the next frame of a persistent scene.
    const clean = debug && ctx.getImageData(0, 0, surface.width, surface.height);
    if (debug) overlay();
    boxes.length = 0;
    // Transfer owned pixels. A GPU-backed ImageBitmap can turn black when
    // WebKit tears down the worker that produced the final frame.
    publish(ctx.getImageData(0, 0, surface.width, surface.height));
    if (clean) ctx.putImageData(clean, 0, 0);
    // Backpressure even when user code repeatedly polls with a zero timeout.
    return new Promise(resolve => { acknowledge = resolve; });
  }
  return {
    draw, image, load, sprite, present, debug(value) { debug = value; }, fps: () => fps,
    painted: () => painted, displayed() { acknowledge?.(); acknowledge = null; }
  };
}
