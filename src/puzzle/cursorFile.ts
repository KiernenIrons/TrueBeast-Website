// Reads a cursor file in the browser (Admin → Puzzles → Cursors) and turns it into one PNG strip of frames:
//   .cur / .ico  Windows cursor/icon (PNG or BMP inside; .cur carries the hotspot)
//   .ani         Windows animated cursor (RIFF 'ACON': icon frames + per-step timing and order)
//   .gif         animated GIF (frames composited with their disposal)
//   .png / .webp / .jpg  a still picture
// The result is uploaded as-is and drawn by drawCursor (cursors.ts) frame by frame.
import { parseGIF, decompressFrames } from 'gifuct-js';

export interface CursorFrames { frames: HTMLCanvasElement[]; delays: number[]; hot: [number, number] }
export interface CursorStrip { data: string; fw: number; fh: number; frames: number; delays: number[]; hot: [number, number] }

const MAX_SIDE = 128, MAX_FRAMES = 120;

function canvas(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

async function imageFromBlob(b: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(b);
  const c = canvas(bmp.width, bmp.height); c.getContext('2d')!.drawImage(bmp, 0, 0); bmp.close?.();
  return c;
}

/** One ICO/CUR file: picks the biggest image (up to MAX_SIDE) and returns it with the hotspot (CUR only). */
async function readIco(buf: ArrayBuffer): Promise<{ img: HTMLCanvasElement; hot: [number, number] }> {
  const v = new DataView(buf);
  const type = v.getUint16(2, true), count = v.getUint16(4, true);
  if (v.getUint16(0, true) !== 0 || (type !== 1 && type !== 2) || !count) throw new Error('Not a cursor/icon file.');
  let best = -1, bestSize = -1;
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 16, w = v.getUint8(o) || 256;
    const score = w <= MAX_SIDE ? w : -w;
    if (score > bestSize) { best = i; bestSize = score; }
  }
  const e = 6 + best * 16;
  const hot: [number, number] = type === 2 ? [v.getUint16(e + 4, true), v.getUint16(e + 6, true)] : [0, 0];
  const size = v.getUint32(e + 8, true), off = v.getUint32(e + 12, true);
  const bytes = new Uint8Array(buf, off, size);
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return { img: await imageFromBlob(new Blob([bytes], { type: 'image/png' })), hot };
  return { img: readDib(new DataView(buf, off, size)), hot };
}

/** A BMP "DIB" as stored in ICO/CUR files: height is doubled (colour image, then a 1-bit AND mask), rows bottom-up. */
function readDib(v: DataView): HTMLCanvasElement {
  const hs = v.getUint32(0, true), w = v.getInt32(4, true), h = Math.abs(v.getInt32(8, true)) / 2, bpp = v.getUint16(14, true);
  const colors = v.getUint32(32, true) || (bpp <= 8 ? 1 << bpp : 0);
  const pal = hs, data = pal + colors * 4;
  const stride = Math.floor((w * bpp + 31) / 32) * 4, maskStride = Math.floor((w + 31) / 32) * 4, maskOff = data + stride * h;
  const c = canvas(w, h), ctx = c.getContext('2d')!, im = ctx.createImageData(w, h), px = im.data;
  let anyAlpha = false;
  for (let y = 0; y < h; y++) {
    const row = data + (h - 1 - y) * stride;
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 255;
      if (bpp === 32) { const o = row + x * 4; b = v.getUint8(o); g = v.getUint8(o + 1); r = v.getUint8(o + 2); a = v.getUint8(o + 3); if (a) anyAlpha = true; }
      else if (bpp === 24) { const o = row + x * 3; b = v.getUint8(o); g = v.getUint8(o + 1); r = v.getUint8(o + 2); }
      else if (bpp === 16) { const p = v.getUint16(row + x * 2, true); r = ((p >> 10) & 31) * 8; g = ((p >> 5) & 31) * 8; b = (p & 31) * 8; }
      else {
        const bit = x * bpp, byte = v.getUint8(row + (bit >> 3));
        const idx = (byte >> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1), p = pal + idx * 4;
        b = v.getUint8(p); g = v.getUint8(p + 1); r = v.getUint8(p + 2);
      }
      const i = (y * w + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a;
    }
  }
  // AND mask: 1 = transparent. 32-bit images normally carry their own alpha; others need the mask.
  if (bpp !== 32 || !anyAlpha) {
    for (let y = 0; y < h; y++) {
      const row = maskOff + (h - 1 - y) * maskStride;
      for (let x = 0; x < w; x++) {
        if (row + (x >> 3) >= v.byteLength) continue;
        const m = (v.getUint8(row + (x >> 3)) >> (7 - (x & 7))) & 1;
        px[(y * w + x) * 4 + 3] = m ? 0 : 255;
      }
    }
  }
  ctx.putImageData(im, 0, 0);
  return c;
}

/** Windows animated cursor: RIFF 'ACON' with 'anih' header, optional 'rate' + 'seq ', and LIST 'fram' of icons. */
async function readAni(buf: ArrayBuffer): Promise<CursorFrames> {
  const v = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'ACON') throw new Error('Not an animated cursor file.');
  let steps = 0, jif = 6, rate: number[] | null = null, seq: number[] | null = null;
  const icons: ArrayBuffer[] = [];
  const walk = (start: number, end: number) => {
    let o = start;
    while (o + 8 <= end) {
      const id = tag(o), len = v.getUint32(o + 4, true), body = o + 8;
      if (id === 'anih') { steps = v.getUint32(body + 8, true); jif = v.getUint32(body + 28, true) || 6; }
      else if (id === 'rate') { rate = []; for (let i = 0; i + 4 <= len; i += 4) rate.push(v.getUint32(body + i, true)); }
      else if (id === 'seq ') { seq = []; for (let i = 0; i + 4 <= len; i += 4) seq.push(v.getUint32(body + i, true)); }
      else if (id === 'LIST' && tag(body) === 'fram') walk(body + 4, body + len);
      else if (id === 'icon') icons.push(buf.slice(body, body + len));
      o = body + len + (len & 1);
    }
  };
  walk(12, Math.min(v.byteLength, 8 + v.getUint32(4, true)));
  if (!icons.length) throw new Error('No frames found in that animated cursor.');
  const read = await Promise.all(icons.map(readIco));
  const order = (seq as number[] | null) ?? Array.from({ length: steps || read.length }, (_, i) => i);
  const frames: HTMLCanvasElement[] = [], delays: number[] = [];
  order.slice(0, MAX_FRAMES).forEach((fi, i) => {
    const f = read[fi] ?? read[0];
    frames.push(f.img);
    delays.push(Math.max(16, Math.round((((rate as number[] | null)?.[i] ?? jif) * 1000) / 60)));
  });
  return { frames, delays, hot: read[0].hot };
}

async function readGif(buf: ArrayBuffer): Promise<CursorFrames> {
  const gif = parseGIF(buf);
  const parts = decompressFrames(gif, true);
  const W = gif.lsd.width, H = gif.lsd.height;
  const full = canvas(W, H), fx = full.getContext('2d')!;
  const frames: HTMLCanvasElement[] = [], delays: number[] = [];
  let saved: ImageData | null = null;
  for (const f of parts.slice(0, MAX_FRAMES)) {
    if (f.disposalType === 3) saved = fx.getImageData(0, 0, W, H);
    const patch = canvas(f.dims.width, f.dims.height);
    patch.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(f.patch), f.dims.width, f.dims.height), 0, 0);
    fx.drawImage(patch, f.dims.left, f.dims.top);
    const out = canvas(W, H); out.getContext('2d')!.drawImage(full, 0, 0);
    frames.push(out); delays.push(Math.max(20, f.delay || 100));
    if (f.disposalType === 2) fx.clearRect(f.dims.left, f.dims.top, f.dims.width, f.dims.height);
    else if (f.disposalType === 3 && saved) fx.putImageData(saved, 0, 0);
  }
  return { frames, delays, hot: [0, 0] };
}

/** Reads any supported cursor file into frames. */
export async function readCursorFile(f: File): Promise<CursorFrames> {
  const buf = await f.arrayBuffer();
  const head = new Uint8Array(buf, 0, Math.min(12, buf.byteLength));
  const ascii = String.fromCharCode(...head);
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'ACON') return readAni(buf);
  if (ascii.startsWith('GIF8')) {
    const r = await readGif(buf);
    return r.frames.length > 1 ? r : { frames: [await imageFromBlob(f)], delays: [100], hot: [0, 0] };
  }
  if (head[0] === 0 && head[1] === 0 && (head[2] === 1 || head[2] === 2)) { const r = await readIco(buf); return { frames: [r.img], delays: [100], hot: r.hot }; }
  try { return { frames: [await imageFromBlob(f)], delays: [100], hot: [0, 0] }; }
  catch { throw new Error(`${f.name} isn't a cursor or picture this page can read. Try .cur, .ani, .gif or .png.`); }
}

/** Packs frames into one PNG strip (frames side by side), shrinking anything over MAX_SIDE. */
export function toStrip(cf: CursorFrames): CursorStrip {
  const w0 = Math.max(...cf.frames.map(f => f.width)), h0 = Math.max(...cf.frames.map(f => f.height));
  const k = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const fw = Math.max(1, Math.round(w0 * k)), fh = Math.max(1, Math.round(h0 * k));
  const strip = canvas(fw * cf.frames.length, fh), sx = strip.getContext('2d')!;
  sx.imageSmoothingEnabled = k < 1;
  cf.frames.forEach((f, i) => sx.drawImage(f, i * fw, 0, f.width * k, f.height * k));
  return {
    data: strip.toDataURL('image/png'), fw, fh, frames: cf.frames.length, delays: cf.delays,
    hot: [Math.min(fw - 1, Math.round(cf.hot[0] * k)), Math.min(fh - 1, Math.round(cf.hot[1] * k))],
  };
}
