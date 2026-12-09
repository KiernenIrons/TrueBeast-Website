import { useEffect, useRef } from 'react';
import { useTheme } from '@/hooks/useTheme';

// ---------------------------------------------------------------------------
// Snow (Admin → Site Settings). One fixed canvas over the page, under the
// nav, with pointer-events off. Flakes drift down; some land on the top edge
// of headings, images and cards and build up a little drift that scrolls
// with the element and slowly melts. Add data-snow to any element to let
// snow settle on it.
// ---------------------------------------------------------------------------

const TARGETS = 'main h1, main h2, main img, main .glass, main [data-snow], footer [data-snow]';
const BIN = 3;          // px per height-map column
const MAX_PILE = 9;     // px, tallest a drift gets
const MELT = 0.0006;    // px per frame
const LAND_CHANCE = 0.7;

interface Flake { x: number; y: number; r: number; vy: number; sway: number; phase: number; o: number }
interface Surface { el: Element; text: boolean; offset: number }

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

    let t = 0;
    let raf = 0;
    const frame = () => {
      t += 1;
      ctx.clearRect(0, 0, w, h);
      const light = lightRef.current;

      // Visible surfaces this frame.
      const live: { s: Surface; left: number; top: number; width: number; pile: Float32Array }[] = [];
      for (const s of surfaces) {
        const r = rectOf(s);
        if (r.width < 40 || r.height < 8 || r.bottom < 0 || r.top > h) continue;
        const bins = Math.ceil(r.width / BIN);
        let pile = piles.get(s.el);
        if (!pile || pile.length !== bins) {
          pile = new Float32Array(bins);
          piles.set(s.el, pile);
        }
        live.push({ s, left: r.left, top: r.top + s.offset, width: r.width, pile });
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
            if (f.x < L.left || f.x > L.left + L.width) continue;
            if (prevY <= L.top && f.y > L.top) {
              if (Math.random() > LAND_CHANCE) break;
              const i = Math.floor((f.x - L.left) / BIN);
              const add = f.r * 1.1;
              for (let k = -3; k <= 3; k++) {
                const j = i + k;
                if (j < 0 || j >= L.pile.length) continue;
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
        // Top contour of the drift, smoothed and tapered towards both ends.
        const pts: number[] = [];
        for (let i = 0; i < n; i++) {
          const x = L.left + i * BIN + BIN / 2;
          const edge = Math.min(1, Math.min(x - L.left, L.left + L.width - x) / 12);
          const avg = (L.pile[Math.max(0, i - 1)] + L.pile[i] * 2 + L.pile[Math.min(n - 1, i + 1)]) / 4;
          pts.push(x, L.top - avg * edge);
        }
        ctx.beginPath();
        ctx.moveTo(L.left, L.top);
        for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
        ctx.lineTo(L.left + L.width, L.top);
        ctx.closePath();
        ctx.fill();
        if (light) {
          // Outline only where there is snow, so bare edges get no line.
          ctx.beginPath();
          let drawing = false;
          for (let i = 0; i < pts.length; i += 2) {
            const deep = L.top - pts[i + 1] > 0.6;
            if (deep && drawing) ctx.lineTo(pts[i], pts[i + 1]);
            else if (deep) { ctx.moveTo(pts[i], pts[i + 1]); drawing = true; }
            else drawing = false;
          }
          ctx.stroke();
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
