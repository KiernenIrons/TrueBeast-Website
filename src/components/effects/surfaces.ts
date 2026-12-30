// ---------------------------------------------------------------------------
// Collision geometry shared by the seasonal effects (snow, confetti,
// streamers): where the top of a thing on the page is, per 3px column, as the
// distance below the element's top, or Infinity where there's nothing to land on.
//  - headings: the top of each letter's ink, read back pixel by pixel
//  - transparent images (logos): the top of the drawn shape
//  - boxes and photos: the rounded corners, empty where the curve gets steep
// ---------------------------------------------------------------------------

export const BIN = 3;          // px per height-map column
export const MAX_SLOPE = 0.9;  // steeper than this: things slide off

export type Kind = 'text' | 'img' | 'box';
// clip: for a picture inside a rounded frame that clips it (overflow hidden),
// the frame: its edges and corners are what you see, not the picture's box
// (which may also be zoomed past the frame on hover).
export interface Surface { el: Element; kind: Kind; clip: Element | null }

export function clippingFrame(el: Element): Element | null {
  let p = el.parentElement;
  for (let i = 0; p && i < 3; i++, p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') return p;
  }
  return null;
}

const profiles = new WeakMap<Element, { key: string; prof: Float32Array }>();
// Pictures with see-through areas (logos): snow follows the drawn shape.
const shapedImages = new WeakSet<Element>();
export const imageShaped = (el: Element) => shapedImages.has(el);
const scratch = document.createElement('canvas');
const sctx = scratch.getContext('2d', { willReadFrequently: true });
// Pictures get their own canvas: a cross-origin one makes the canvas unreadable
// for good, so it's thrown away when that happens (headings must stay readable).
let imgScratch: HTMLCanvasElement | null = null;
const range = document.createRange();
// Web fonts can arrive after the first scan: re-read headings when they do.
let fontEpoch = 0;
document.fonts?.addEventListener?.('loadingdone', () => { fontEpoch++; });

// Rows of alpha → per-column distance to the first solid pixel.
function scanAlpha(ctx: CanvasRenderingContext2D, bins: number, rows: number, rowPx: number): Float32Array {
  const data = ctx.getImageData(0, 0, bins, rows).data;
  const out = new Float32Array(bins);
  for (let c = 0; c < bins; c++) {
    let r = 0;
    while (r < rows && data[(r * bins + c) * 4 + 3] < 110) r++;
    out[c] = r >= rows ? Infinity : r * rowPx;
  }
  return out;
}

// Rounded top corners (border-radius), steep parts of the curve left empty.
function boxProfile(el: Element, width: number, height: number): Float32Array {
  const bins = Math.ceil(width / BIN);
  const out = new Float32Array(bins);
  const cs = getComputedStyle(el);
  const cap = Math.min(width / 2, height);
  const rad = (v: string) => Math.min(cap, v.endsWith('%') ? (parseFloat(v) / 100) * width : parseFloat(v) || 0);
  const rl = rad(cs.borderTopLeftRadius);
  const rr = rad(cs.borderTopRightRadius);
  for (let c = 0; c < bins; c++) {
    const x = Math.min(width, c * BIN + BIN / 2);
    let r = 0, d = 0;
    if (x < rl) { r = rl; d = rl - x; }
    else if (width - x < rr) { r = rr; d = rr - (width - x); }
    if (!r) continue;
    const h = Math.sqrt(Math.max(0, r * r - d * d));
    out[c] = h < 0.01 || d / h > MAX_SLOPE ? Infinity : r - h;
  }
  return out;
}

// Transparent images: the top of what's drawn. null if the picture is a
// solid rectangle (or cross-origin, which can't be read).
function imageProfile(img: HTMLImageElement, width: number, height: number): Float32Array | null {
  const src = img.currentSrc || img.src;
  if (!img.complete || !img.naturalWidth) return null;
  if (/\.jpe?g(\?|$)|ytimg\.com|googleusercontent/i.test(src)) return null;
  try {
    const bins = Math.ceil(width / BIN);
    const rows = Math.min(240, Math.ceil(height / 2));
    imgScratch ??= document.createElement('canvas');
    const ictx = imgScratch.getContext('2d', { willReadFrequently: true });
    if (!ictx) return null;
    imgScratch.width = bins;
    imgScratch.height = rows;
    const nw = img.naturalWidth, nh = img.naturalHeight;
    const fit = getComputedStyle(img).objectFit;
    let dw = width, dh = height;
    if (fit === 'contain' || fit === 'scale-down' || fit === 'cover') {
      const s = fit === 'cover' ? Math.max(width / nw, height / nh) : Math.min(width / nw, height / nh);
      dw = nw * s; dh = nh * s;
    }
    const kx = bins / width, ky = rows / height;
    ictx.drawImage(img, ((width - dw) / 2) * kx, ((height - dh) / 2) * ky, dw * kx, dh * ky);
    const out = scanAlpha(ictx, bins, rows, height / rows);
    return out.some((v) => v > 0) ? out : null;
  } catch {
    imgScratch = null;
    return null;
  }
}

// Headings: redraw every character where the browser put it and read back
// the top of the ink.
function textProfile(el: Element, box: DOMRect): Float32Array {
  const bins = Math.ceil(box.width / BIN);
  const rows = Math.min(400, Math.ceil(box.height));
  const empty = new Float32Array(bins).fill(Infinity);
  if (!sctx || rows <= 0) return empty;
  scratch.width = bins;
  scratch.height = rows;
  sctx.setTransform(1 / BIN, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, box.width, rows);
  sctx.fillStyle = '#000';
  sctx.textBaseline = 'alphabetic';

  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let drew = false;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement;
    if (!parent || !node.data.trim()) continue;
    const cs = getComputedStyle(parent);
    if (cs.visibility === 'hidden' || cs.opacity === '0') continue;
    sctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const upper = cs.textTransform === 'uppercase';
    const text = node.data;
    for (let i = 0; i < text.length; i++) {
      const raw = text[i];
      if (/\s/.test(raw)) continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const r = range.getClientRects()[0];
      if (!r || !r.width) continue;
      const ch = upper ? raw.toUpperCase() : raw;
      const m = sctx.measureText(ch);
      const ascent = m.fontBoundingBoxAscent || r.height * 0.8;
      sctx.fillText(ch, r.left - box.left, r.top - box.top + ascent);
      drew = true;
    }
  }
  if (!drew) return empty;
  return scanAlpha(sctx, bins, rows, 1);
}

export function surfaceProfile(s: Surface, r: DOMRect): Float32Array {
  const el = s.el;
  const src = el instanceof HTMLImageElement ? (el.currentSrc || el.src) + (el.complete ? '1' : '0') : '';
  const key = `${Math.round(r.width)}|${Math.round(r.height)}|${s.kind === 'text' ? `${fontEpoch}|${el.textContent}` : src}`;
  const cached = profiles.get(el);
  if (cached && cached.key === key) return cached.prof;
  let prof: Float32Array;
  if (s.kind === 'text') prof = textProfile(el, r);
  else {
    const shape = s.kind === 'img' ? imageProfile(el as HTMLImageElement, r.width, r.height) : null;
    if (shape) shapedImages.add(el); else shapedImages.delete(el);
    prof = shape || boxProfile(el, r.width, r.height);
  }
  profiles.set(el, { key, prof });
  return prof;
}

