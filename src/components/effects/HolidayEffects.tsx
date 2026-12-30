import { useEffect, useRef } from 'react';
import { useTheme } from '@/hooks/useTheme';

// ---------------------------------------------------------------------------
// Holiday effects (Admin → Site Settings), each one fixed canvas over the
// page with pointer-events off, under the nav (z 40, like the snow):
//  - Hearts: hearts drift up the page (Valentine's Day)
//  - Bats: bats flap across the page (Halloween)
// The New Year effects live in ./newyear.
// Fewer of everything with reduced motion / performance mode.
// ---------------------------------------------------------------------------

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    || document.documentElement.classList.contains('perf-mode');
}

/** Sizes a fixed full-screen canvas for the device pixel ratio; returns a cleanup. */
function useCanvasLoop(draw: (ctx: CanvasRenderingContext2D, w: number, h: number, dt: number) => void, deps: unknown[]) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let w = 0, h = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    let raf = 0, last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(50, now - last) / 16.67; // ~1 per 60fps frame
      last = now;
      ctx.clearRect(0, 0, w, h);
      drawRef.current(ctx, w, h, dt);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return ref;
}

const canvasStyle = { position: 'fixed', inset: 0, zIndex: 40 } as const;

// ---------------------------------------------------------------------------
// Hearts
// ---------------------------------------------------------------------------

interface Floater { x: number; y: number; s: number; vy: number; sway: number; phase: number; rot: number; color: string; o: number }

function heartPath(ctx: CanvasRenderingContext2D, s: number) {
  ctx.beginPath();
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(-s * 1.1, -s * 0.35, -s * 0.45, -s * 1.05, 0, -s * 0.45);
  ctx.bezierCurveTo(s * 0.45, -s * 1.05, s * 1.1, -s * 0.35, 0, s * 0.35);
  ctx.closePath();
}

export function Hearts() {
  const colors = ['#f0607a', '#e2508f', '#ff8fa8', '#fb7c37', '#c86bff'];
  const st = useRef<Floater[]>([]);
  const calm = reducedMotion();

  const ref = useCanvasLoop((ctx, w, h, dt) => {
    const list = st.current;
    const want = Math.round(Math.min(26, (w * h) / 60000) * (calm ? 0.4 : 1));
    while (list.length < want) {
      list.push({ x: Math.random() * w, y: list.length < want / 2 ? Math.random() * h : h + 20, s: 6 + Math.random() * 9, vy: 0.35 + Math.random() * 0.5, sway: 0.4 + Math.random() * 0.8, phase: Math.random() * 6.28, rot: (Math.random() - 0.5) * 0.5, color: colors[Math.floor(Math.random() * colors.length)], o: 0.35 + Math.random() * 0.35 });
    }
    for (const f of list) {
      f.y -= f.vy * dt;
      f.phase += 0.02 * dt;
      const x = f.x + Math.sin(f.phase) * 18 * f.sway;
      if (f.y < -30) { f.y = h + 20; f.x = Math.random() * w; }
      const fade = Math.min(1, f.y / (h * 0.25)); // fade out near the top
      ctx.save();
      ctx.translate(x, f.y);
      ctx.rotate(f.rot + Math.sin(f.phase) * 0.15);
      ctx.globalAlpha = f.o * Math.max(0, fade);
      ctx.fillStyle = f.color;
      heartPath(ctx, f.s);
      ctx.fill();
      ctx.restore();
    }
  }, []);

  return <canvas ref={ref} aria-hidden className="pointer-events-none" style={canvasStyle} />;
}

// ---------------------------------------------------------------------------
// Bats
// ---------------------------------------------------------------------------

interface Bat { x: number; y: number; vx: number; s: number; phase: number; flap: number; bob: number; wait: number }

function drawBat(ctx: CanvasRenderingContext2D, s: number, flap: number) {
  // flap 0..1: wings up → down
  const lift = (flap - 0.5) * s * 1.4;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-s * 0.9, -s * 0.2 - lift, -s * 2, -lift * 1.2);
  ctx.quadraticCurveTo(-s * 1.55, s * 0.15 - lift * 0.4, -s * 1.3, s * 0.35 - lift * 0.3);
  ctx.quadraticCurveTo(-s * 0.95, s * 0.05, -s * 0.7, s * 0.4);
  ctx.quadraticCurveTo(-s * 0.4, s * 0.15, 0, s * 0.45);
  ctx.quadraticCurveTo(s * 0.4, s * 0.15, s * 0.7, s * 0.4);
  ctx.quadraticCurveTo(s * 0.95, s * 0.05, s * 1.3, s * 0.35 - lift * 0.3);
  ctx.quadraticCurveTo(s * 1.55, s * 0.15 - lift * 0.4, s * 2, -lift * 1.2);
  ctx.quadraticCurveTo(s * 0.9, -s * 0.2 - lift, 0, 0);
  ctx.closePath();
  ctx.fill();
  // head + ears
  ctx.beginPath();
  ctx.moveTo(-s * 0.22, -s * 0.05);
  ctx.lineTo(-s * 0.2, -s * 0.42);
  ctx.lineTo(-s * 0.06, -s * 0.2);
  ctx.lineTo(s * 0.06, -s * 0.2);
  ctx.lineTo(s * 0.2, -s * 0.42);
  ctx.lineTo(s * 0.22, -s * 0.05);
  ctx.quadraticCurveTo(0, s * 0.25, -s * 0.22, -s * 0.05);
  ctx.fill();
}

export function Bats() {
  const { isLight } = useTheme();
  const st = useRef<Bat[]>([]);
  const calm = reducedMotion();

  const ref = useCanvasLoop((ctx, w, h, dt) => {
    const list = st.current;
    const want = calm ? 3 : 7;
    while (list.length < want) {
      list.push({ x: -60, y: 0, vx: 0, s: 0, phase: 0, flap: 0, bob: 0, wait: Math.random() * 400 });
    }
    ctx.fillStyle = isLight ? 'rgba(40, 20, 50, 0.75)' : 'rgba(10, 4, 12, 0.85)';
    for (const b of list) {
      if (b.wait > 0) {
        b.wait -= dt;
        if (b.wait <= 0) {
          const ltr = Math.random() < 0.5;
          b.s = 11 + Math.random() * 11;
          b.vx = (ltr ? 1 : -1) * (1.6 + Math.random() * 1.8);
          b.x = ltr ? -40 : w + 40;
          b.y = h * (0.12 + Math.random() * 0.6);
          b.phase = Math.random() * 6.28;
          b.bob = 0.5 + Math.random();
        }
        continue;
      }
      b.x += b.vx * dt;
      b.phase += 0.25 * dt;
      b.y += Math.sin(b.phase * 0.18) * b.bob * dt;
      if (b.x < -60 || b.x > w + 60) { b.wait = 120 + Math.random() * 600; continue; }
      ctx.save();
      ctx.translate(b.x, b.y);
      if (!isLight) {
        ctx.shadowColor = 'rgba(251, 124, 55, 0.75)';
        ctx.shadowBlur = 14;
      }
      drawBat(ctx, b.s, (Math.sin(b.phase) + 1) / 2);
      ctx.restore();
    }
  }, [isLight]);

  return <canvas ref={ref} aria-hidden className="pointer-events-none" style={canvasStyle} />;
}
