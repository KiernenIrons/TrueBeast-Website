import { useEffect, useRef } from 'react';
import { useTheme } from '@/hooks/useTheme';

// ---------------------------------------------------------------------------
// Snow (Admin → Site Settings). One fixed canvas over the page, under the
// nav, with pointer-events off. Flakes drift down; some land on things and
// build up little drifts that scroll with the element and slowly melt.
//
// Every surface has a height profile: per 3px column, how far below the
// element's top the surface is, or Infinity where there's nothing to land on.
//  - headings: the top of each letter's ink, so snow sits on letter tops and
//    falls through the gaps between letters and words
//  - transparent images (logos): the top of the drawn shape
//  - boxes and photos: the rounded corners, with snow sliding off where the
//    curve gets steep
// Add data-snow to any element to let snow settle on it.
// ---------------------------------------------------------------------------

const TARGETS = 'main h1, main h2, main img, main .glass:not(input, textarea, select, button), main [data-snow], footer [data-snow]';
const BIN = 3;          // px per height-map column
const MAX_PILE = 9;     // px, tallest a drift gets
const MELT = 0.0006;    // px per frame
const LAND_CHANCE = 0.7;
const LEDGE = 5;        // px; a bigger step between columns splits a drift
const MAX_SLOPE = 0.9;  // steeper than this: snow slides off

// How deep snow can get on column j: full on flat ground, thinning to
// nothing as the surface underneath gets steeper (rounded corners, curves).
function pileCap(base: Float32Array, j: number): number {
  const here = base[j];
  const l = j > 0 && Number.isFinite(base[j - 1]) ? base[j - 1] : here;
  const r = j < base.length - 1 && Number.isFinite(base[j + 1]) ? base[j + 1] : here;
  const slope = Math.abs(r - l) / (2 * BIN);
  return MAX_PILE * Math.max(0, 1 - slope / MAX_SLOPE) ** 1.5;
}

type Kind = 'text' | 'img' | 'box';
interface Flake { x: number; y: number; r: number; vy: number; sway: number; phase: number; o: number }
// clip: for a picture inside a rounded frame that clips it (overflow hidden),
// the frame: its edges and corners are what you see, not the picture's box
// (which may also be zoomed past the frame on hover).
interface Surface { el: Element; kind: Kind; clip: Element | null }

function clippingFrame(el: Element): Element | null {
  let p = el.parentElement;
  for (let i = 0; p && i < 3; i++, p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') return p;
  }
  return null;
}
interface Live { left: number; top: number; width: number; pile: Float32Array; base: Float32Array }

const profiles = new WeakMap<Element, { key: string; prof: Float32Array }>();
// Pictures with see-through areas (logos): snow follows the drawn shape.
const shapedImages = new WeakSet<Element>();
const imageShaped = (el: Element) => shapedImages.has(el);
const scratch = document.createElement('canvas');
const sctx = scratch.getContext('2d', { willReadFrequently: true });
const range = document.createRange();
// Web fonts can arrive after the first scan: re-read headings when they do.
let fontEpoch = 0;
document.fonts?.addEventListener?.('loadingdone', () => { fontEpoch++; });

// Rows of alpha → per-column distance to the first solid pixel.
function scanAlpha(bins: number, rows: number, rowPx: number): Float32Array | null {
  if (!sctx) return null;
  const data = sctx.getImageData(0, 0, bins, rows).data;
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
  if (!sctx || !img.complete || !img.naturalWidth) return null;
  if (/\.jpe?g(\?|$)|ytimg\.com|googleusercontent/i.test(src)) return null;
  try {
    const bins = Math.ceil(width / BIN);
    const rows = Math.min(240, Math.ceil(height / 2));
    scratch.width = bins;
    scratch.height = rows;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, bins, rows);
    const nw = img.naturalWidth, nh = img.naturalHeight;
    const fit = getComputedStyle(img).objectFit;
    let dw = width, dh = height;
    if (fit === 'contain' || fit === 'scale-down' || fit === 'cover') {
      const s = fit === 'cover' ? Math.max(width / nw, height / nh) : Math.min(width / nw, height / nh);
      dw = nw * s; dh = nh * s;
    }
    const kx = bins / width, ky = rows / height;
    sctx.drawImage(img, ((width - dw) / 2) * kx, ((height - dh) / 2) * ky, dw * kx, dh * ky);
    const out = scanAlpha(bins, rows, height / rows);
    return out && out.some((v) => v > 0) ? out : null;
  } catch {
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
  return scanAlpha(bins, rows, 1) ?? empty;
}

function surfaceProfile(s: Surface, r: DOMRect): Float32Array {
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

export default function SnowLayer() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { isLight } = useTheme();
  const lightRef = useRef(isLight);
  lightRef.current = isLight;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      || document.documentElement.classList.contains('perf-mode');
    let w = 0, h = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const makeFlake = (anywhere: boolean): Flake => {
      const r = 0.8 + Math.random() ** 2 * 2.6;
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : -10 - Math.random() * 60,
        r,
        vy: 0.25 + r * 0.2 + Math.random() * 0.2,
        sway: 0.25 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
        o: 0.55 + Math.random() * 0.4,
      };
    };
    const targetCount = () => Math.round(Math.min(220, (w * h) / 7000) * (reduced ? 0.35 : 1));
    const flakes: Flake[] = Array.from({ length: targetCount() }, () => makeFlake(true));

    // Surfaces snow can settle on, refreshed as the page changes.
    let surfaces: Surface[] = [];
    const piles = new WeakMap<Element, Float32Array>();
    const refreshSurfaces = () => {
      const els = [...document.querySelectorAll(TARGETS)];
      const targeted = new Set(els);
      surfaces = els.map((el) => {
        const kind: Kind = /^H[1-3]$/.test(el.tagName) ? 'text' : el instanceof HTMLImageElement ? 'img' : 'box';
        const frame = kind === 'img' ? clippingFrame(el) : null;
        // A frame that is itself a snow surface (a card) already gets snow.
        return { el, kind, clip: frame && !targeted.has(frame) ? frame : null };
      });
    };
    refreshSurfaces();
    const refreshTimer = window.setInterval(refreshSurfaces, 1500);

    // A soft mound over each run of snowy columns in a..b (one surface run).
    const drawDrifts = (L: Live, a: number, b: number, light: boolean) => {
      const { pile, base } = L;
      const x0 = L.left + a * BIN, x1 = L.left + (b + 1) * BIN;
      const depth = new Float32Array(b - a + 1);
      for (let i = a; i <= b; i++) {
        const x = L.left + i * BIN + BIN / 2;
        const edge = Math.min(1, Math.min(x - x0, x1 - x) / 6);
        const avg = (pile[Math.max(a, i - 1)] + pile[i] * 2 + pile[Math.min(b, i + 1)]) / 4;
        depth[i - a] = avg * edge;
      }
      let s = 0;
      while (s < depth.length) {
        if (depth[s] < 0.35) { s++; continue; }
        let e = s;
        while (e + 1 < depth.length && depth[e + 1] >= 0.35) e++;
        // Columns s..e (offsets from a) have visible snow.
        const xs = (k: number) => L.left + (a + k) * BIN + BIN / 2;
        const ys = (k: number) => L.top + base[a + k];
        ctx.beginPath();
        ctx.moveTo(xs(s) - BIN / 2, ys(s));
        for (let k = s; k <= e; k++) ctx.lineTo(xs(k), ys(k) - depth[k]);
        ctx.lineTo(xs(e) + BIN / 2, ys(e));
        for (let k = e; k >= s; k--) ctx.lineTo(xs(k), ys(k));
        ctx.closePath();
        ctx.fill();
        if (light) {
          ctx.beginPath();
          ctx.moveTo(xs(s) - BIN / 2, ys(s));
          for (let k = s; k <= e; k++) ctx.lineTo(xs(k), ys(k) - depth[k]);
          ctx.lineTo(xs(e) + BIN / 2, ys(e));
          ctx.stroke();
        }
        s = e + 1;
      }
    };

    let t = 0;
    let raf = 0;
    const frame = () => {
      t += 1;
      ctx.clearRect(0, 0, w, h);
      const light = lightRef.current;

      // Visible surfaces this frame.
      const live: Live[] = [];
      for (const s of surfaces) {
        let r = s.el.getBoundingClientRect();
        if (r.width < 24 || r.height < 8 || r.bottom < 0 || r.top > h) continue;
        let base = surfaceProfile(s, r);
        if (s.clip && !imageShaped(s.el)) {
          // Opaque picture in a clipping frame: settle on the frame instead.
          r = s.clip.getBoundingClientRect();
          if (r.width < 24 || r.height < 8) continue;
          base = surfaceProfile({ el: s.clip, kind: 'box', clip: null }, r);
        }
        let pile = piles.get(s.el);
        if (!pile || pile.length !== base.length) {
          pile = new Float32Array(base.length);
          piles.set(s.el, pile);
        }
        live.push({ left: r.left, top: r.top, width: r.width, pile, base });
      }

      // Flakes.
      ctx.fillStyle = light ? '#b9c3da' : '#ffffff';
      for (const f of flakes) {
        const prevY = f.y;
        f.y += f.vy;
        f.x += Math.sin(t * 0.012 + f.phase) * f.sway * 0.5 + 0.08;
        if (f.x > w + 10) f.x = -10;
        if (f.x < -10) f.x = w + 10;

        let landed = false;
        if (f.r > 1.1) {
          for (const L of live) {
            if (f.x < L.left || f.x >= L.left + L.width) continue;
            const i = Math.min(L.pile.length - 1, Math.floor((f.x - L.left) / BIN));
            const surfY = L.top + L.base[i] - L.pile[i];
            if (!Number.isFinite(surfY)) continue; // a gap: keep falling
            if (prevY <= surfY && f.y > surfY) {
              if (Math.random() > LAND_CHANCE) break;
              const add = f.r * 1.1;
              for (let k = -3; k <= 3; k++) {
                const j = i + k;
                if (j < 0 || j >= L.pile.length) continue;
                // Stay on this surface: no spilling over a ledge or into a gap.
                if (!(Math.abs(L.base[j] - L.base[i]) < LEDGE)) continue;
                L.pile[j] = Math.min(pileCap(L.base, j), L.pile[j] + add * (1 - Math.abs(k) / 4));
              }
              landed = true;
              break;
            }
          }
        }
        if (landed || f.y > h + 10) Object.assign(f, makeFlake(false));

        ctx.globalAlpha = f.o;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Drifts, run by run: a run is a stretch of columns on one continuous
      // surface (a letter top, the flat top of a card between its corners).
      ctx.fillStyle = light ? '#ffffff' : 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = light ? 'rgba(120, 110, 150, 0.35)' : 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 1;
      for (const L of live) {
        const n = L.pile.length;
        let any = false;
        for (let i = 0; i < n; i++) {
          if (L.pile[i] > 0) { L.pile[i] = Math.max(0, L.pile[i] - MELT); any = true; }
        }
        if (!any) continue;
        const B = L.base;
        let a = 0;
        while (a < n) {
          if (!Number.isFinite(B[a])) { a++; continue; }
          let b = a;
          while (b + 1 < n && Number.isFinite(B[b + 1]) && Math.abs(B[b + 1] - B[b]) < LEDGE) b++;
          drawDrifts(L, a, b, light);
          a = b + 1;
        }
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const onResize = () => {
      resize();
      const want = targetCount();
      while (flakes.length < want) flakes.push(makeFlake(true));
      flakes.length = Math.min(flakes.length, want);
      refreshSurfaces();
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(refreshTimer);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none"
      style={{ position: 'fixed', inset: 0, zIndex: 40 }}
    />
  );
}
