import { useEffect, useRef } from 'react';
import { useTheme } from '@/hooks/useTheme';
import { BIN, MAX_SLOPE, clippingFrame, imageShaped, surfaceProfile, type Kind, type Surface } from '@/components/effects/surfaces';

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
const MAX_PILE = 9;     // px, tallest a drift gets
const MELT = 0.0006;    // px per frame
const LAND_CHANCE = 0.7;
const LEDGE = 5;        // px; a bigger step between columns splits a drift

// How deep snow can get on column j: full on flat ground, thinning to
// nothing as the surface underneath gets steeper (rounded corners, curves).
function pileCap(base: Float32Array, j: number): number {
  const here = base[j];
  const l = j > 0 && Number.isFinite(base[j - 1]) ? base[j - 1] : here;
  const r = j < base.length - 1 && Number.isFinite(base[j + 1]) ? base[j + 1] : here;
  const slope = Math.abs(r - l) / (2 * BIN);
  return MAX_PILE * Math.max(0, 1 - slope / MAX_SLOPE) ** 1.5;
}

interface Flake { x: number; y: number; r: number; vy: number; sway: number; phase: number; o: number }
interface Live { left: number; top: number; width: number; pile: Float32Array; base: Float32Array }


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
