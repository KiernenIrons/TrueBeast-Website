import { useEffect, useRef } from 'react';
import { useTheme } from '@/hooks/useTheme';

// ---------------------------------------------------------------------------
// Holiday effects (Admin → Site Settings), each one fixed canvas over the
// page with pointer-events off, under the nav (z 40, like the snow):
//  - Fireworks: rockets rise and burst every few seconds; `finale` fires a
//    lot of them (the New Year countdown uses it at midnight)
//  - Hearts: hearts drift up the page (Valentine's Day)
//  - Bats: bats flap across the page (Halloween)
// Fewer of everything with reduced motion / performance mode.
// ---------------------------------------------------------------------------

const BRAND = ['#fb7c37', '#ff9a5c', '#f0607a', '#e2508f', '#a77bff', '#8a5cf0', '#ffd166', '#ffffff'];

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
// Fireworks
// ---------------------------------------------------------------------------

interface Rocket { x: number; y: number; vy: number; ty: number; color: string }
interface Spark { x: number; y: number; px: number; py: number; vx: number; vy: number; life: number; max: number; color: string; size: number }

export function Fireworks({ finale = false }: { finale?: boolean }) {
  const { isLight } = useTheme();
  const st = useRef({ rockets: [] as Rocket[], sparks: [] as Spark[], next: 600 });
  const calm = reducedMotion();

  const ref = useCanvasLoop((ctx, w, h, dt) => {
    const s = st.current;
    s.next -= dt * 16.67;
    if (s.next <= 0) {
      const color = BRAND[Math.floor(Math.random() * (BRAND.length - 1))];
      s.rockets.push({ x: w * (0.1 + Math.random() * 0.8), y: h + 10, vy: -(8 + Math.random() * 4) * (h / 900) ** 0.5, ty: h * (0.08 + Math.random() * 0.35), color });
      s.next = finale ? 90 + Math.random() * 220 : (calm ? 4500 : 1600) + Math.random() * (calm ? 4000 : 2600);
    }

    ctx.globalCompositeOperation = isLight ? 'source-over' : 'lighter';

    // Rockets: a small bright head with a short tail.
    for (let i = s.rockets.length - 1; i >= 0; i--) {
      const r = s.rockets[i];
      r.y += r.vy * dt;
      r.vy *= 0.985 ** dt;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x, r.y - r.vy * 3); ctx.stroke();
      if (r.y <= r.ty || r.vy > -1.5) {
        // Burst: a ring of sparks, sometimes two colours.
        const n = calm ? 40 : (finale ? 90 : 70) + Math.floor(Math.random() * 50);
        const alt = Math.random() < 0.4 ? BRAND[Math.floor(Math.random() * BRAND.length)] : r.color;
        const speed = (finale ? 3.6 : 3) + Math.random() * 2.2;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + Math.random() * 0.1;
          const v = speed * (0.6 + Math.random() * 0.5);
          const max = 60 + Math.random() * 40;
          s.sparks.push({ x: r.x, y: r.y, px: r.x, py: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, color: k % 2 ? alt : r.color, size: 1.6 + Math.random() * 1.6 });
        }
        s.rockets.splice(i, 1);
      }
    }

    // Sparks: drag + gravity, drawn as short streaks that fade out.
    for (let i = s.sparks.length - 1; i >= 0; i--) {
      const p = s.sparks[i];
      p.px = p.x; p.py = p.y;
      p.vx *= 0.975 ** dt; p.vy = p.vy * 0.975 ** dt + 0.045 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) { s.sparks.splice(i, 1); continue; }
      const t = p.life / p.max;
      ctx.globalAlpha = Math.min(1, t * 1.6) * (isLight ? 0.9 : 0.85);
      ctx.strokeStyle = isLight && p.color === '#ffffff' ? '#f0607a' : p.color;
      ctx.lineWidth = p.size;
      ctx.beginPath(); ctx.moveTo(p.px - p.vx * 2, p.py - p.vy * 2); ctx.lineTo(p.x, p.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }, [finale, isLight]);

  return <canvas ref={ref} aria-hidden className="pointer-events-none" style={canvasStyle} />;
}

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
