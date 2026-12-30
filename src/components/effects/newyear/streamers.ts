import { BIN } from '@/components/effects/surfaces';
import { NAV_H, type Surf, type Tracker } from './tracker';
import { CHAMPAGNE, COPPER, GOLD, ROSE, SHADES, clamp, pick, rand, shades, type World } from './world';

// Curled metallic streamers: a chain of points that unrolls as it falls, can
// catch on a corner, and then hangs there swaying until it's knocked loose.

const N = 15;          // points
const STEP = 1 / 60;

interface Corner { s: Surf; side: 0 | 1; x: number; y: number }
interface Streamer {
  x: Float32Array; y: Float32Array; px: Float32Array; py: Float32Array;
  seg: number; color: number; phase: number; roll: number; age: number; life: number; fade: number;
  target: Corner | null;
  /** Caught: the corner (relative to its surface) and which point holds. */
  on: { s: Surf | null; side: 0 | 1; ox: number; oy: number; pin: number } | null;
}

export class Streamers {
  list: Streamer[] = [];
  private acc = 0;
  /** Header corners in use: left, right. */
  private navHung: [boolean, boolean] = [false, false];

  constructor(private world: World, private tracker: Tracker) {}

  get max() { const w = this.world; return Math.round((w.mobile ? 3 : 8) * Math.max(0.4, w.quality) * Math.min(1.3, w.p.intensity)); }

  /** Corners a streamer could catch on: photos, big buttons, cards, headings. */
  private corners(): Corner[] {
    const out: Corner[] = [];
    for (const s of this.tracker.near) {
      if (s.nav || s.y < NAV_H + 30 || s.y > this.world.h - 90 || !s.base) continue;
      const button = s.el.matches('.btn-primary, .btn-secondary');
      if (s.w < (button ? 130 : 150)) continue;
      const b = s.base;
      let l = 0, r = b.length - 1;
      while (l < r && !Number.isFinite(b[l])) l++;
      while (r > l && !Number.isFinite(b[r])) r--;
      if (l >= r) continue;
      if (!s.hung[0]) out.push({ s, side: 0, x: l * BIN - 2, y: b[l] });
      if (!s.hung[1]) out.push({ s, side: 1, x: r * BIN + 5, y: b[r] });
    }
    return out;
  }

  spawn() {
    const w = this.world;
    if (this.list.length >= this.max) return;
    const spots = this.corners();
    const target = spots.length && Math.random() < 0.8 ? pick(spots) : null;
    const x0 = clamp(target ? target.s.x + target.x + rand(-50, 50) : rand(0.05, 0.95) * w.w, 5, w.w - 5);
    const s: Streamer = {
      x: new Float32Array(N), y: new Float32Array(N), px: new Float32Array(N), py: new Float32Array(N),
      seg: rand(7.5, 11.5) * (w.mobile ? 0.75 : 1), color: pick([GOLD, GOLD, CHAMPAGNE, COPPER, ROSE]), phase: rand(0, 6.28), roll: rand(1.6, 3.2),
      age: 0, life: rand(40, 75) * w.p.lifetime, fade: 1, target, on: null,
    };
    for (let i = 0; i < N; i++) { s.x[i] = s.px[i] = x0 + Math.sin(i) * 5; s.y[i] = s.py[i] = -14 - i * 1.6; }
    this.list.push(s);
  }

  private free(s: Streamer) {
    if (!s.on) return;
    if (s.on.s) s.on.s.hung[s.on.side] = false; else this.navHung[s.on.side] = false;
    s.on = null; s.target = null;
    s.age = 0; s.life = 14;
  }

  gone = (surf: Surf) => { for (const s of this.list) if (s.on?.s === surf) this.free(s); };
  clear() { for (const s of this.list) { this.free(s); s.life = 0; } }

  sweep(x0: number, y0: number, x: number, y: number, vx: number, vy: number, force: number) {
    const speed = Math.hypot(vx, vy);
    if (speed < 30) return;
    for (const s of this.list) {
      let hit = false;
      for (let i = 0; i < N; i++) {
        const k = 1 - Math.min(Math.hypot(s.x[i] - x, s.y[i] - y), Math.hypot(s.x[i] - x0, s.y[i] - y0)) / 46;
        if (k <= 0) continue;
        hit = true;
        const push = STEP * 0.24 * k * force * Math.min(1, 1100 / speed);
        s.px[i] -= vx * push;
        s.py[i] -= vy * push;
      }
      if (hit && s.on && speed * force > 1100 && Math.random() < 0.12) this.free(s);
    }
  }

  update(dt: number) {
    this.acc = Math.min(0.05, this.acc + dt);
    while (this.acc >= STEP) { this.acc -= STEP; for (const s of this.list) this.step(s); }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      s.age += dt;
      if (s.age > s.life) s.fade -= dt * 0.9;
      if (s.fade <= 0 || Math.min(s.y[0], s.y[N - 1]) > this.world.h + 40) { this.free(s); this.list.splice(i, 1); }
    }
  }

  private step(s: Streamer) {
    const w = this.world;
    const open = clamp(s.age / 1.8, 0.2, 1); // unrolls
    const seg = s.on ? s.seg : s.seg * open;
    const g = (s.on ? 520 : 260) * w.p.gravity * STEP * STEP;
    const y0 = s.y[2];
    for (let i = 0; i < N; i++) {
      const sway = (w.wind * (s.on ? 0.9 : 2.2) + Math.sin(w.t * 1.7 + i * 0.35 + s.phase) * (s.on ? 16 : 60)) * STEP * STEP;
      // The tail catches more air than the leading end, which pulls it out straight.
      const keep = s.on ? 0.988 : 0.974 - (i / N) * 0.026;
      const nx = s.x[i] + (s.x[i] - s.px[i]) * keep + sway;
      const ny = s.y[i] + (s.y[i] - s.py[i]) * keep + g;
      s.px[i] = s.x[i]; s.py[i] = s.y[i];
      s.x[i] = nx; s.y[i] = ny;
    }

    if (s.target && !s.on) {
      const { s: surf, x, y, side } = s.target;
      const cx = surf.x + x, cy = surf.y + y;
      // A gentle drift towards the corner, then it catches as it passes.
      if (s.y[2] < cy) for (let i = 0; i < 5; i++) s.x[i] += clamp(cx - s.x[i], -40, 40) * 0.013;
      if (surf.hung[side] || !surf.el.isConnected || cy < NAV_H || s.y[2] > cy + 12) s.target = null;
      else if (y0 <= cy && s.y[2] >= cy && Math.abs(s.x[2] - cx) < 24) {
        surf.hung[side] = true;
        const small = surf.el.matches('.btn-primary, .btn-secondary');
        s.on = { s: surf, side, ox: x, oy: y, pin: small ? 5 : 2 };
        s.age = 2.4; s.life = rand(40, 75) * w.p.lifetime;
      }
    } else if (!s.target && !s.on && s.age > 0.6 && y0 < NAV_H && s.y[2] >= NAV_H) {
      // The bottom edge of the header, at either end.
      const pad = Math.max(12, (w.w - 1280) / 2);
      const side = Math.abs(s.x[2] - pad) < 60 ? 0 : Math.abs(s.x[2] - (w.w - pad)) < 60 ? 1 : -1;
      if (side >= 0 && !this.navHung[side as 0 | 1]) {
        this.navHung[side as 0 | 1] = true;
        s.on = { s: null, side: side as 0 | 1, ox: s.x[2], oy: NAV_H - 1, pin: 1 };
        s.age = 2.4;
      }
    }

    for (let pass = 0; pass < 5; pass++) {
      if (s.on) { const o = s.on; s.x[o.pin] = (o.s?.x ?? 0) + o.ox; s.y[o.pin] = (o.s?.y ?? 0) + o.oy; }
      for (let i = 1; i < N; i++) {
        const dx = s.x[i] - s.x[i - 1], dy = s.y[i] - s.y[i - 1];
        const d = Math.hypot(dx, dy) || 0.01, k = ((d - seg) / d) * 0.5;
        const a = s.on?.pin === i - 1 ? 0 : s.on?.pin === i ? 2 : 1;
        s.x[i - 1] += dx * k * a; s.y[i - 1] += dy * k * a;
        s.x[i] -= dx * k * (2 - a); s.y[i] -= dy * k * (2 - a);
      }
    }
  }

  /** The page scrolled or something moved: keep the hanging ones glued to their corner. */
  follow() {
    for (const s of this.list) {
      const o = s.on;
      if (!o?.s) continue;
      const dx = o.s.x + o.ox - s.x[o.pin], dy = o.s.y + o.oy - s.y[o.pin];
      if (Math.abs(dx) + Math.abs(dy) < 0.5) continue;
      for (let i = 0; i < N; i++) { s.x[i] += dx; s.px[i] += dx; s.y[i] += dy; s.py[i] += dy; }
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    const ramp = shades(this.world.light);
    ctx.lineCap = 'round';
    const sub = 3, total = (N - 1) * sub;
    for (const s of this.list) {
      const shade = ramp[s.color];
      const turn = s.phase + (s.on ? Math.sin(this.world.t * 0.9 + s.phase) * 0.5 : this.world.t * s.roll);
      const at = (k: number): [number, number, number] => {
        const i = Math.min(N - 2, Math.floor(k / sub)), f = k / sub - i;
        const dx = s.x[i + 1] - s.x[i], dy = s.y[i + 1] - s.y[i], d = Math.hypot(dx, dy) || 1;
        const a = turn + k * 0.62, amp = (this.world.mobile ? 3.4 : 4.6) * Math.min(1, k / 4) * (s.on ? 1 : clamp(s.age / 1.8, 0.35, 1));
        return [s.x[i] + dx * f - (dy / d) * Math.sin(a) * amp, s.y[i] + dy * f + (dx / d) * Math.sin(a) * amp, Math.cos(a)];
      };
      ctx.globalAlpha = Math.max(0, s.fade) * 0.95;
      let [px, py] = at(0);
      for (let k = 1; k <= total; k++) {
        const [x, y, c] = at(k);
        // Seen edge-on it's thin; the inside of the curl is darker.
        ctx.lineWidth = 1 + 2.6 * Math.abs(c);
        ctx.strokeStyle = shade[clamp(Math.round((c > 0 ? 0.55 + c * 0.42 : 0.12 - c * 0.25) * (SHADES - 1)), 0, SHADES - 1)];
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
        px = x; py = y;
      }
    }
    ctx.globalAlpha = 1;
  }
}
