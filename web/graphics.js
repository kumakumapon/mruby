// Keep the backing store in the worker. Transfer a snapshot only at VM
// boundaries so the page never executes individual drawing commands.
export function createGraphics(publish) {
  const surface = new OffscreenCanvas(640, 480);
  const ctx = surface.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('OffscreenCanvas 2D を利用できません。');
  const cache = new Map();
  let dirty = false, painted = false, commands = 0, textBytes = 0, acknowledge;
  const point = n => Number.isFinite(n) && Math.abs(n) <= 32768;
  const dimension = n => Number.isInteger(n) && n > 0 && n <= 2048;

  function budget(paint = true) {
    if (++commands > 4096) throw new Error('描画命令の上限（4096 件）を超えました。');
    dirty = true;
    painted = paint;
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
    budget(op !== 0);
    switch (op) {
      case 0:
        if (!dimension(x) || !dimension(y)) return 0;
        surface.width = x;
        surface.height = y;
        break;
      case 1:
        ctx.clearRect(0, 0, surface.width, surface.height);
        ctx.fillRect(0, 0, surface.width, surface.height);
        break;
      case 2:
        ctx.fillRect(x, y, a, b);
        break;
      case 3:
        if (a < 0) return 0;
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
        if (a < 1 || a > 256) return 0;
        textBytes += new TextEncoder().encode(text).length;
        if (textBytes > 65536) throw new Error('描画テキストの上限（64 KiB）を超えました。');
        ctx.textBaseline = 'top';
        ctx.font = a + 'px sans-serif';
        ctx.fillText(text, x, y);
        break;
      default: return 0;
    }
    return 1;
  }

  async function image(x, y, encoded, scale) {
    if (!point(x) || !point(y) || !(scale > 0 && scale <= 64)) return 0;
    budget();
    let bitmap = cache.get(encoded);
    if (!bitmap) {
      try {
        // Only embedded PNG data. Check the IHDR before the decoder allocates.
        const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
        const header = new DataView(bytes.buffer);
        if (header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a ||
            header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452 ||
            !dimension(header.getUint32(16)) || !dimension(header.getUint32(20)) ||
            header.getUint32(16) > 512 || header.getUint32(20) > 512) return 0;
        bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      } catch { return 0; }
      if (cache.size >= 16) {
        const oldest = cache.keys().next().value;
        cache.get(oldest).close();
        cache.delete(oldest);
      }
      cache.set(encoded, bitmap);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bitmap, x, y, bitmap.width * scale, bitmap.height * scale);
    return 1;
  }

  function present() {
    if (!dirty) return;
    dirty = painted = false;
    commands = textBytes = 0;
    // Transfer owned pixels. A GPU-backed ImageBitmap can turn black when
    // WebKit tears down the worker that produced the final frame.
    publish(ctx.getImageData(0, 0, surface.width, surface.height));
    // Backpressure even when user code repeatedly polls with a zero timeout.
    return new Promise(resolve => { acknowledge = resolve; });
  }
  return { draw, image, present, painted: () => painted, displayed() { acknowledge?.(); acknowledge = null; } };
}
