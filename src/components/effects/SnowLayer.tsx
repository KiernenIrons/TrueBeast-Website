import { useEffect, useRef } from 'react';
import { useTheme } from '@/hooks/useTheme';

// ---------------------------------------------------------------------------
// Snow (Admin → Site Settings). One fixed canvas over the page, under the
// nav, with pointer-events off. Flakes drift down; some land on the top edge
// of headings, images and cards and build up a little drift that scrolls
// with the element and slowly melts. Add data-snow to any element to let
// snow settle on it.
// ---------------------------------------------------------------------------

const TARGETS = 'main h1, main h2, main img, main .glass:not(input, textarea, select, button), main [data-snow], footer [data-snow]';
const BIN = 3;          // px per height-map column
const MAX_PILE = 9;     // px, tallest a drift gets
const MELT = 0.0006;    // px per frame
const LAND_CHANCE = 0.7;

interface Flake { x: number; y: number; r: number; vy: number; sway: number; phase: number; o: number }
interface Surface { el: Element; text: boolean; offset: number }
interface Live { left: number; top: number; width: number; pile: Float32Array; base: Float32Array | null }

// Images with transparency (logos, cut-outs): snow settles on the drawn shape,
// not the square box. Per column, the distance from the box top down to the
// first solid pixel; Infinity where the column is empty. null = flat top.
const profiles = new WeakMap<HTMLImageElement, { key: string; prof: Float32Array | null }>();
const scratch = document.createElement('canvas');
const sctx = scratch.getContext('2d', { willReadFrequently: true });

function imageProfile(img: HTMLImageElement, width: number, height: number): Float32Array | null {
  const src = img.currentSrc || img.src;
  const bins = Math.ceil(width / BIN);
  const key = `${src}|${bins}|${Math.round(height)}`;
  const cached = profiles.get(img);
  if (cached && cached.key === key) return cached.prof;
  if (!img.complete || !img.naturalWidth) return null;

  let prof: Float32Array | null = null;
  if (sctx && !/\.jpe?g(\?|$)|ytimg\.com|googleusercontent/i.test(src)) {
    try {
      const rows = Math.min(240, Math.ceil(height / 2));
      scratch.width = bins;
      scratch.height = rows;
      sctx.clearRect(0, 0, bins, rows);
      // Where the picture actually sits inside the box (object-fit).
      const nw = img.naturalWidth, nh = img.naturalHeight;
      const fit = getComputedStyle(img).objectFit;
      let dw = width, dh = height;
      if (fit === 'contain' || fit === 'scale-down' || fit === 'cover') {
        const s = fit === 'cover' ? Math.max(width / nw, height / nh) : Math.min(width / nw, height / nh);
        dw = nw * s; dh = nh * s;
      }
      const kx = bins / width, ky = rows / height;
      sctx.drawImage(img, ((width - dw) / 2) * kx, ((height - dh) / 2) * ky, dw * kx, dh * ky);
      const data = sctx.getImageData(0, 0, bins, rows).data;
      const out = new Float32Array(bins);
      let shaped = false;
      for (let c = 0; c < bins; c++) {
        let r = 0;
        while (r < rows && data[(r * bins + c) * 4 + 3] < 110) r++;
        out[c] = r >= rows ? Infinity : (r * height) / rows;
        if (r > 0) shaped = true;
      }
      prof = shaped ? out : null;
    } catch {
      prof = null; // cross-origin picture: treat as a flat box
    }
  }
  profiles.set(img, { key, prof });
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
    const range = document.createRange();
    const refreshSurfaces = () => {
      surfaces = [...document.querySelectorAll(TARGETS)].map((el) => {
        const text = /^H[1-3]$/.test(el.tagName);
        // Text boxes start above the capitals: drop the surface to the cap line.
        const offset = text ? parseFloat(getComputedStyle(el).fontSize) * 0.28 : 0;
        return { el, text, offset };
      });
    };
    refreshSurfaces();
    const refreshTimer = window.setInterval(refreshSurfaces, 1500);

    const rectOf = (s: Surface): DOMRect => {
      if (!s.text) return s.el.getBoundingClientRect();
      range.selectNodeContents(s.el);
      return range.getBoundingClientRect();
    };

    // A soft mound over columns a..b of a surface, tapered at both ends.
    const drawDrift = (L: Live, a: number, b: number, light: boolean) => {
      const { pile, base } = L;
      const x0 = L.left + a * BIN, x1 = L.left + (b + 1) * BIN;
      const top: number[] = [];
      const bottom: number[] = [];
      let deepest = 0;
      for (let i = a; i <= b; i++) {
        const x = L.left + i * BIN + BIN / 2;
        const y = L.top + (base ? base[i] : 0);
        const edge = Math.min(1, Math.min(x - x0, x1 - x) / (base ? 6 : 12));
        const avg = (pile[Math.max(a, i - 1)] + pile[i] * 2 + pile[Math.min(b, i + 1)]) / 4;
        const d = avg * edge;
        if (d > deepest) deepest = d;
        top.push(x, y - d);
        bottom.push(x, y);
      }
      if (deepest < 0.3) return;
      ctx.beginPath();
      ctx.moveTo(x0, bottom[1]);
      for (let i = 0; i < top.length; i += 2) ctx.lineTo(top[i], top[i + 1]);
      ctx.lineTo(x1, bottom[bottom.length - 1]);
      for (let i = bottom.length - 2; i >= 0; i -= 2) ctx.lineTo(bottom[i], bottom[i + 1] + 0.5);
      ctx.closePath();
      ctx.fill();
      if (light) {
        // Outline only where there is snow, so bare edges get no line.
        ctx.beginPath();
        let drawing = false;
        for (let i = 0; i < top.length; i += 2) {
          const deep = bottom[i + 1] - top[i + 1] > 0.6;
          if (deep && drawing) ctx.lineTo(top[i], top[i + 1]);
          else if (deep) { ctx.moveTo(top[i], top[i + 1]); drawing = true; }
          else drawing = false;
        }
        ctx.stroke();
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
        const r = rectOf(s);
        if (r.width < 40 || r.height < 8 || r.bottom < 0 || r.top > h) continue;
        const bins = Math.ceil(r.width / BIN);
        let pile = piles.get(s.el);
        if (!pile || pile.length !== bins) {
          pile = new Float32Array(bins);
          piles.set(s.el, pile);
        }
        const base = s.el instanceof HTMLImageElement ? imageProfile(s.el, r.width, r.height) : null;
        live.push({ left: r.left, top: r.top + s.offset, width: r.width, pile, base });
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
            const surfY = L.top + (L.base ? L.base[i] : 0);
            if (!Number.isFinite(surfY)) continue; // empty column of a cut-out image
            if (prevY <= surfY && f.y > surfY) {
              if (Math.random() > LAND_CHANCE) break;
              const add = f.r * 1.1;
              for (let k = -3; k <= 3; k++) {
                const j = i + k;
                if (j < 0 || j >= L.pile.length) continue;
                // On a shaped image, don't spill over a ledge or off the edge.
                if (L.base && !(Math.abs(L.base[j] - L.base[i]) < 5)) continue;
                L.pile[j] = Math.min(MAX_PILE, L.pile[j] + add * (1 - Math.abs(k) / 4));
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

      // Drifts: a soft mound along each surface's top edge, tapered at the ends.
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
        // Runs of columns that share a surface: the whole width for a flat
        // top, each stretch of solid shape for a cut-out image.
        const B = L.base;
        let a = 0;
        while (a < n) {
          if (B && !Number.isFinite(B[a])) { a++; continue; }
          let b = a;
          while (b + 1 < n && (!B || (Number.isFinite(B[b + 1]) && Math.abs(B[b + 1] - B[b]) < 5))) b++;
          drawDrift(L, a, b, light);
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
