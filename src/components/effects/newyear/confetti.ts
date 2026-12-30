import { BIN } from '@/components/effects/surfaces';
import { NAV_H, topAt, type Surf, type Tracker } from './tracker';
import { CHAMPAGNE, COPPER, GOLD, ROSE, SHADES, SILVER, clamp, pick, rand, shades, type World } from './world';

// Confetti: falls, flutters, lands on the page (letter by letter), piles up,
// spills over, and gets swept off by the cursor.

type Shape = 'rect' | 'foil' | 'dot' | 'star' | 'ribbon';

export interface Piece {
  shape: Shape;
  x: number; y: number; vx: number; vy: number;
  rot: number; spin: number;      // flat on the screen
  tilt: number; flip: number;     // turning over in 3D: apparent width + shine
  len: number; wid: number;
  color: number;
  grav: number; drag: number; windy: number; flutter: number;
  age: number; life: number;
  /** 1 → 0 while it disappears. */
  fade: number; fading: boolean;
  /** Settled: which surface, and where on it. */
  on: Surf | null; ox: number; oy: number; ty: number; restRot: number;
  /** Just knocked off this one: don't land on it again straight away. */
  skip: Surf | null; skipFor: number;
}

const COLORS = [GOLD, GOLD, GOLD, CHAMPAGNE, CHAMPAGNE, COPPER, COPPER, ROSE, ROSE, SILVER, SILVER];
const SHAPES: Shape[] = ['rect', 'rect', 'rect', 'rect', 'foil', 'foil', 'dot', 'dot', 'star', 'ribbon'];

const STAR = new Path2D((() => {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.42 : 1, a = (i * Math.PI) / 5 - Math.PI / 2;
    d += `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(3)} ${(Math.sin(a) * r).toFixed(3)}`;
  }
  return `${d}Z`;
})());

/** Deepest pile: shallow on letters and header items so they stay readable. */
const pileMax = (s: Surf) => (s.small ? 2.5 : s.nav ? 4 : s.kind === 'text' ? Math.min(11, s.h * 0.16) : 15);
const fin = Number.isFinite;

export class Confetti {
  falling: Piece[] = [];
  settled = 0;
  /** Extra room during the midnight show. */
  boost = 1;
  private pool: Piece[] = [];
  private nextSpill = 3;

  constructor(private world: World, private tracker: Tracker) {}

  private scale() { const w = this.world; return (w.mobile ? 0.33 : 1) * w.quality * Math.min(1.2, w.p.intensity); }
  get maxFalling() { return this.world.p.maxConfetti * this.scale() * this.boost; }
  get maxSettled() { return this.world.fx.accumulation ? this.world.p.maxSettled * this.scale() : 0; }

  spawn(x: number, y: number, vx: number, vy: number, shape: Shape = pick(SHAPES)) {
    if (this.falling.length >= this.maxFalling) return;
    const w = this.world, k = w.p.confettiSize * (w.mobile ? 0.88 : 1);
    const p = this.pool.pop() ?? ({} as Piece);
    p.shape = shape; p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.rot = rand(0, 6.28); p.spin = rand(-3, 3);
    p.tilt = rand(0, 6.28); p.flip = rand(3, 9) * (Math.random() < 0.5 ? -1 : 1);
    [p.len, p.wid] = shape === 'rect' ? [rand(6, 10) * k, rand(4, 6.5) * k]
      : shape === 'foil' ? [rand(11, 17) * k, rand(1.8, 2.8) * k]
      : shape === 'dot' ? [rand(4.5, 6.5) * k, 0]
      : shape === 'star' ? [rand(4.2, 6) * k, 0]
      : [rand(16, 26) * k, rand(1.8, 2.6) * k];
    p.color = pick(COLORS);
    p.grav = rand(0.85, 1.15); p.drag = rand(2.6, 3.9) * (shape === 'ribbon' ? 1.25 : 1); p.windy = rand(0.6, 1.4); p.flutter = rand(40, 150);
    p.age = 0; p.life = rand(18, 26) * w.p.lifetime;
    p.fade = 1; p.fading = false; p.on = null; p.ox = p.oy = p.ty = p.restRot = 0; p.skip = null; p.skipFor = 0;
    this.falling.push(p);
  }

  burst(x: number, y: number, n: number, speed = 420, dir?: number, spread = Math.PI) {
    for (let i = 0; i < n; i++) {
      const a = dir === undefined ? rand(0, 6.28) : dir + rand(-spread, spread) / 2;
      const v = speed * Math.sqrt(rand(0.05, 1));
      this.spawn(x, y, Math.cos(a) * v, Math.sin(a) * v - speed * 0.12);
    }
  }

  // ---- settled pieces -------------------------------------------------

  private settle(p: Piece, s: Surf, bin: number) {
    p.on = s;
    p.ox = (bin + 0.5) * BIN + rand(-1, 1);
    p.oy = p.y - s.y;
    // Lies along the surface, give or take.
    const b = s.base!, l = b[Math.max(0, bin - 2)], r = b[Math.min(b.length - 1, bin + 2)];
    const slope = fin(l) && fin(r) ? clamp(Math.atan2(r - l, 4 * BIN), -0.7, 0.7) : 0;
    const lean = slope + rand(-0.5, 0.5) * (p.shape === 'foil' || p.shape === 'ribbon' ? 0.5 : 1);
    // The nearest way round, so it doesn't spin as it comes to rest.
    p.restRot = lean + Math.round((p.rot - lean) / Math.PI) * Math.PI;
    p.age = 0;
    p.life = rand(70, 130) * this.world.p.lifetime;
    p.skip = null;
    s.pieces.push(p);
    s.dirty = true;
    this.settled++;
  }

  /** Stack a surface's pieces again, in the order they landed. */
  private restack(s: Surf) {
    s.dirty = false;
    s.pile.fill(0);
    const b = s.base;
    if (!b) return;
    const keep: Piece[] = [];
    for (const p of s.pieces) {
      const i = Math.floor(p.ox / BIN);
      if (!(i >= 0 && i < b.length) || !fin(b[i])) { this.release(p, 0, 0); continue; } // the page changed under it
      const half = Math.max(1, Math.round((p.shape === 'dot' || p.shape === 'star' ? p.len : p.len * 0.42) / BIN));
      let under = 0, n = 0;
      for (let j = i - half; j <= i + half; j++) if (j >= 0 && j < b.length && Math.abs(b[j] - b[i]) < 5) { under += s.pile[j]; n++; }
      p.ty = b[i] - under / n - 0.8;
      for (let j = i - half; j <= i + half; j++) {
        if (j >= 0 && j < b.length && Math.abs(b[j] - b[i]) < 5) s.pile[j] += 1.5 * (1 - (Math.abs(j - i) / (half + 1)) * 0.6);
      }
      keep.push(p);
    }
    s.pieces = keep;
  }

  /** Settled → falling again. The caller takes it out of `pieces`. */
  private release(p: Piece, vx: number, vy: number) {
    const s = p.on!;
    p.x = s.x + p.ox; p.y = s.y + p.oy;
    p.vx = vx; p.vy = vy;
    p.on = null; p.skip = s; p.skipFor = 0.5; p.age = 0; p.life = rand(12, 20) * this.world.p.lifetime;
    p.spin = rand(-5, 5); p.flip = rand(4, 11) * (Math.random() < 0.5 ? -1 : 1);
    this.settled--;
    this.falling.push(p);
  }

  /** The element went away: whatever was on it falls. */
  gone = (s: Surf) => {
    for (const p of s.pieces) this.release(p, rand(-20, 20), 0);
    s.pieces = [];
  };

  clearSettled() {
    for (const s of this.tracker.surfaces) for (const p of s.pieces) p.fading = true;
  }

  /** The tallest pile near an edge gives way. */
  private spill() {
    let best: Surf | null = null, at = 0, top = 0;
    for (const s of this.tracker.near) {
      const cap = pileMax(s);
      for (let i = 0; i < s.pile.length; i++) {
        const k = s.pile[i] / cap;
        if (k > top && k > 0.62) { top = k; best = s; at = i; }
      }
    }
    if (!best) return;
    const b = best.base!;
    const edge = (dir: number) => { let i = at; while (fin(b[i]) && i >= 0 && i < b.length) i += dir; return Math.abs(i - at); };
    const l = edge(-1), r = edge(1), dir = l < r ? -1 : 1, reach = Math.min(l, r) * BIN;
    let n = Math.round(rand(3, 9));
    const s = best;
    for (let i = s.pieces.length - 1; i >= 0 && n > 0; i--) {
      const p = s.pieces[i];
      if (Math.abs(p.ox - at * BIN) > 26) continue;
      s.pieces.splice(i, 1);
      this.release(p, dir * (rand(40, 90) + Math.min(260, reach * 2.6)), rand(-70, -15));
      n--;
    }
    s.dirty = true;
  }

  // ---- cursor ---------------------------------------------------------

  /** Cursor went from (x0,y0) to (x1,y1) at (vx,vy) px/s. */
  sweep(x0: number, y0: number, x1: number, y1: number, vx: number, vy: number, force: number) {
    const speed = Math.hypot(vx, vy);
    if (speed < 45) return;
    const R = 20 + Math.min(34, speed * 0.028);
    const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy || 1;
    const cap = Math.min(1, 1300 / speed); // a flick shouldn't fling things off the screen
    /** 1 at the cursor's path, 0 at R. */
    const near = (x: number, y: number) => {
      const u = clamp(((x - x0) * dx + (y - y0) * dy) / len2, 0, 1);
      return 1 - Math.hypot(x - x0 - dx * u, y - y0 - dy * u) / R;
    };
    const lo = Math.min(x0, x1) - R, hi = Math.max(x0, x1) + R, t = Math.min(y0, y1) - R, b = Math.max(y0, y1) + R;
    for (const s of this.tracker.near) {
      if (!s.pieces.length || hi < s.x || lo > s.x + s.w || b < s.y - 20 || t > s.y + s.h) continue;
      for (let i = s.pieces.length - 1; i >= 0; i--) {
        const p = s.pieces[i], k = near(s.x + p.ox, s.y + p.oy);
        // Slow brushes only shift what's right under the cursor.
        if (k <= 0 || k * speed * force < 26) continue;
        s.pieces.splice(i, 1);
        s.dirty = true;
        const f = (0.3 + 0.5 * k) * force * cap;
        this.release(p, vx * f + rand(-45, 45), vy * f - rand(20, 110) * k);
        p.skipFor = 0.25;
      }
    }
    for (const p of this.falling) {
      const k = near(p.x, p.y);
      if (k <= 0) continue;
      p.vx += vx * cap * k * 0.22 * force;
      p.vy += vy * cap * k * 0.22 * force;
    }
  }

  // ---- frame ----------------------------------------------------------

  update(dt: number) {
    const w = this.world, f = this.falling;
    const near = this.tracker.near;
    const g = 340 * w.p.gravity;

    for (let i = f.length - 1; i >= 0; i--) {
      const p = f[i];
      const y0 = p.y;
      p.age += dt;
      if (p.age > p.life) p.fading = true;
      if (p.fading) p.fade -= dt * 1.3;
      p.tilt += p.flip * dt;
      p.rot += p.spin * dt;
      // Air holds a flat-on piece back more than an edge-on one, and slides it sideways as it turns.
      const flat = Math.abs(Math.cos(p.tilt));
      const k = Math.exp(-p.drag * (0.72 + 0.56 * flat) * dt);
      const wind = w.wind * p.windy;
      p.vx = wind + (p.vx - wind) * k + Math.sin(p.tilt * 0.5 + p.life) * p.flutter * dt;
      p.vy = p.vy * k + g * p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.skipFor > 0 && (p.skipFor -= dt) <= 0) p.skip = null;

      let done = p.fade <= 0 || p.y > w.h + 30 || p.x < -140 || p.x > w.w + 140;
      if (!done && p.vy > 0 && !p.fading && this.maxSettled > 0) {
        for (const s of near) {
          if (s === p.skip || p.x < s.x || p.x >= s.x + s.w) continue;
          const y = topAt(s, p.x);
          // Not landed, over a gap between letters, or hidden behind the header.
          if (!(y0 <= y && p.y > y) || (!s.nav && y < NAV_H)) continue;
          if (s.small && (p.len > 9 || s.pieces.length > s.w / 16)) continue;
          if (this.land(p, s)) { f[i] = f[f.length - 1]; f.pop(); done = false; }
          break;
        }
        if (p.on) continue;
      }
      if (done) { f[i] = f[f.length - 1]; f.pop(); this.pool.push(p); }
    }

    // Over the limit: the oldest go first.
    let extra = this.settled - this.maxSettled * 0.92;
    for (const s of this.tracker.surfaces) {
      let changed = false;
      for (let i = 0; i < s.pieces.length; i++) {
        const p = s.pieces[i];
        p.age += dt;
        if (!p.fading && (p.age > p.life || (extra > 0 && p.age > 6 && Math.random() < dt * (extra > 40 ? 3 : 0.8)))) { p.fading = true; }
        if (p.fading) {
          extra--;
          if ((p.fade -= dt * 0.8) <= 0) { this.pool.push(p); this.settled--; s.pieces.splice(i--, 1); changed = true; continue; }
        }
        const e = 1 - Math.exp(-14 * dt);
        p.oy += (p.ty - p.oy) * e;
        p.rot += (p.restRot - p.rot) * e;
      }
      if (changed) s.dirty = true;
      if (s.dirty && s.base) this.restack(s);
    }

    if ((this.nextSpill -= dt) <= 0) { this.nextSpill = rand(1.2, 4); this.spill(); }
  }

  private land(p: Piece, s: Surf): boolean {
    const b = s.base!, cap = pileMax(s);
    let i = Math.floor((p.x - s.x) / BIN);
    // Roll down to a lower spot next to it, as far as this surface goes.
    for (let n = 0; n < 5; n++) {
      const h = s.pile[i] - b[i];
      const l = i > 1 && fin(b[i - 2]) ? s.pile[i - 2] - b[i - 2] : Infinity;
      const r = i < b.length - 2 && fin(b[i + 2]) ? s.pile[i + 2] - b[i + 2] : Infinity;
      if (Math.min(l, r) > h - 2) break;
      i += l < r ? -2 : 2;
    }
    const overEdge = (d: number) => !fin(b[i + d] ?? Infinity);
    const steep = fin(b[i - 1]) && fin(b[i + 1]) ? (b[i + 1] - b[i - 1]) / (2 * BIN) : 0;
    // Too tall, too steep, or teetering on the edge of a pile: it slides off and keeps falling.
    const slides = s.pile[i] > cap || Math.abs(steep) > 0.85 || (s.pile[i] > cap * 0.5 && (overEdge(1) || overEdge(-1)));
    if (slides || this.settled > this.maxSettled * 1.05) {
      const dir = steep ? Math.sign(steep) : overEdge(-1) ? -1 : overEdge(1) ? 1 : Math.sign(p.vx || 1);
      p.vx = dir * rand(50, 130);
      p.vy *= 0.3;
      p.skip = s; p.skipFor = 1.2;
      return false;
    }
    this.settle(p, s, i);
    return true;
  }

  private drawPiece(ctx: CanvasRenderingContext2D, p: Piece, x: number, y: number, dpr: number, ramp: string[][], oy: number) {
    const c = Math.cos(p.tilt);
    // Settled pieces lie nearly flat, seen from a low angle.
    const flat = p.on ? 0.42 + 0.3 * Math.abs(c) : Math.max(0.1, Math.abs(c));
    // Light from the upper left; brightest when a face turns towards it.
    const lit = 0.5 + 0.5 * Math.cos(p.tilt - 0.7 + p.rot * 0.35);
    const tone = p.on ? 0.42 + lit * 0.45 : lit;
    const shade = ramp[p.color];
    const fill = shade[clamp(Math.round(tone * (SHADES - 1)), 0, SHADES - 1)];
    const cr = Math.cos(p.rot) * dpr, sr = Math.sin(p.rot) * dpr;
    ctx.globalAlpha = p.fade;
    if (p.shape === 'ribbon') {
      ctx.setTransform(cr, sr, -sr, cr, x * dpr, (y - oy) * dpr);
      const n = 7, amp = p.on ? 1.6 : 2.6;
      ctx.lineWidth = p.wid;
      const at = (i: number): [number, number] => [(i / n - 0.5) * p.len, Math.sin(i * 1.5 + p.tilt * (p.on ? 1 : 0.7)) * amp];
      for (let side = 0; side < 2; side++) { // front and back of the curl
        ctx.strokeStyle = side ? shade[3] : fill;
        ctx.beginPath();
        for (let i = side; i < n; i += 2) { ctx.moveTo(...at(i)); ctx.lineTo(...at(i + 1)); }
        ctx.stroke();
      }
      return;
    }
    ctx.setTransform(cr, sr, -sr * flat, cr * flat, x * dpr, (y - oy) * dpr);
    ctx.fillStyle = fill;
    if (p.shape === 'dot') { ctx.beginPath(); ctx.arc(0, 0, p.len / 2, 0, 6.284); ctx.fill(); }
    else if (p.shape === 'star') { ctx.scale(p.len, p.len); ctx.fill(STAR); }
    else ctx.fillRect(-p.len / 2, -p.wid / 2, p.len, p.wid);
  }

  /** `nav`: the small canvas over the header, which only shows what's up there. */
  draw(ctx: CanvasRenderingContext2D, dpr: number, nav: boolean) {
    const ramp = shades(this.world.light);
    ctx.lineCap = 'round';
    for (const s of this.tracker.near) {
      if (s.nav !== nav) continue;
      for (const p of s.pieces) this.drawPiece(ctx, p, s.x + p.ox, s.y + p.oy, dpr, ramp, 0);
    }
    for (const p of this.falling) if (!nav || p.y < NAV_H + 14) this.drawPiece(ctx, p, p.x, p.y, dpr, ramp, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
  }
}
