import { CHAMPAGNE, COPPER, GOLD, ROSE, SILVER, clamp, glowSprite, palette, pick, rand, type World } from './world';

// Rockets, bursts and the light they throw on the page. Drawn on the canvas
// behind the content.

export const PATTERNS = ['sphere', 'willow', 'ring', 'multistage', 'sparkle', 'scatter'] as const;
export type Pattern = (typeof PATTERNS)[number];

interface Rocket {
  x: number; y: number; dx: number; dy: number; dist: number; time: number; age: number;
  color: number; pattern: Pattern; scale: number; wobble: number; emit: number; confetti: number;
}
/** next: what a spark does when it runs out. */
interface Spark {
  x: number; y: number; vx: number; vy: number; drag: number; grav: number; age: number; life: number;
  size: number; color: number; twinkle: number; next: 0 | 1; glow: boolean;
  hx: Float32Array; hy: Float32Array; hn: number; ht: number; every: number;
}
interface Light { x: number; y: number; r: number; color: number; peak: number; age: number; life: number }

const TRAIL = 5; // remembered positions per spark

export class Fireworks {
  private rockets: Rocket[] = [];
  private sparks: Spark[] = [];
  private pool: Spark[] = [];
  private lights: Light[] = [];
  private lastFlash = -9;
  /** Extra room for sparks during the midnight show. */
  boost = 1;

  constructor(
    private world: World,
    /** Called when a rocket bursts, so it can throw confetti. */
    private onBurst: (x: number, y: number, amount: number) => void,
  ) {}

  get count() { return this.sparks.length + this.rockets.length; }
  get idle() { return !this.sparks.length && !this.rockets.length && !this.lights.length; }

  private get limit() {
    const w = this.world;
    return (w.mobile ? 160 : 500) * w.quality * Math.min(1.3, w.p.intensity) * this.boost;
  }

  launch(o: { x?: number; y?: number; fromX?: number; fromY?: number; pattern?: Pattern; color?: number; scale?: number; confetti?: number } = {}) {
    const w = this.world;
    if (this.rockets.length > 14) return;
    const x = o.x ?? rand(0.1, 0.9) * w.w;
    const y = o.y ?? rand(0.12, 0.46) * w.h;
    const fromX = o.fromX ?? clamp(x + rand(-0.12, 0.12) * w.w, 10, w.w - 10);
    const fromY = o.fromY ?? w.h + 12;
    const dist = Math.max(40, Math.hypot(x - fromX, y - fromY));
    this.rockets.push({
      x: fromX, y: fromY, dx: (x - fromX) / dist, dy: (y - fromY) / dist, dist,
      time: clamp(dist / 620, 0.55, 1.5) * rand(0.92, 1.1), age: 0,
      color: o.color ?? pick([GOLD, GOLD, CHAMPAGNE, COPPER, ROSE, SILVER]),
      pattern: o.pattern ?? pick(PATTERNS), scale: (o.scale ?? rand(0.8, 1.2)) * w.p.fireworkSize,
      wobble: rand(0, 6.28), emit: 0, confetti: o.confetti ?? 1,
    });
  }

  private spark(x: number, y: number, vx: number, vy: number, life: number, size: number, color: number, o: Partial<Spark> = {}) {
    if (this.sparks.length >= this.limit) return;
    const s = this.pool.pop() ?? ({ hx: new Float32Array(TRAIL), hy: new Float32Array(TRAIL) } as Spark);
    s.x = x; s.y = y; s.vx = vx; s.vy = vy; s.life = life; s.size = size; s.color = color;
    s.age = 0; s.drag = 1.5; s.grav = 95; s.twinkle = 0; s.next = 0; s.glow = true; s.hn = 0; s.ht = 0; s.every = 0.035;
    Object.assign(s, o);
    this.sparks.push(s);
  }

  /** Evenly spread directions on a ball, flattened to the screen: reads as a real shell, not a ring. */
  private shell(n: number, x: number, y: number, speed: number, make: (vx: number, vy: number, i: number) => void) {
    const spin = rand(0, 6.28);
    for (let i = 0; i < n; i++) {
      const z = 1 - (2 * (i + 0.5)) / n;
      const r = Math.sqrt(1 - z * z);
      const a = i * 2.39996 + spin;
      const v = speed * rand(0.92, 1.06);
      make(Math.cos(a) * r * v, (z * 0.8 + Math.sin(a) * r * 0.6) * v, i);
    }
  }

  private burst(r: Rocket) {
    const w = this.world;
    const { x, y, color } = r;
    // Fit what's left of the budget, so a busy sky gets smaller bursts, not broken ones.
    const room = Math.max(0, this.limit - this.sparks.length);
    const n = (want: number) => Math.round(Math.min(want * (w.mobile ? 0.5 : 1) * (0.5 + 0.5 * w.quality), room));
    const size = Math.min(1, w.w / 900 + 0.35) * r.scale;
    const second = Math.random() < 0.45 ? pick([GOLD, CHAMPAGNE, ROSE, SILVER]) : color;

    switch (r.pattern) {
      case 'sphere':
        this.shell(n(95), x, y, 330 * size, (vx, vy, i) => this.spark(x, y, vx, vy, rand(1.3, 2), rand(1.5, 2.3), i % 3 ? color : second));
        break;
      case 'willow':
        this.shell(n(75), x, y, 270 * size, (vx, vy) => this.spark(x, y, vx, vy - 40, rand(2.3, 3.3), rand(1.4, 2), Math.random() < 0.8 ? GOLD : CHAMPAGNE, { drag: 1.25, grav: 105, every: 0.075, twinkle: 0.35, glow: false }));
        break;
      case 'ring': {
        const count = n(54), tilt = rand(0.3, 0.85), rot = rand(-0.7, 0.7), c = Math.cos(rot), s = Math.sin(rot);
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2, u = Math.cos(a) * 330 * size, v = Math.sin(a) * 330 * size * tilt;
          this.spark(x, y, u * c - v * s, u * s + v * c, rand(1.3, 1.7), 2.1, color, { drag: 1.6 });
        }
        this.shell(n(26), x, y, 120 * size, (vx, vy) => this.spark(x, y, vx, vy, rand(0.9, 1.4), 1.7, second, { twinkle: 0.4 }));
        break;
      }
      case 'multistage':
        this.shell(n(46), x, y, 240 * size, (vx, vy) => this.spark(x, y, vx, vy, rand(1, 1.4), 1.8, color));
        this.shell(n(9), x, y, 300 * size, (vx, vy) => this.spark(x, y, vx, vy, rand(0.55, 0.95), 2.6, second, { next: 1, drag: 1.2 }));
        break;
      case 'sparkle':
        this.shell(n(100), x, y, 250 * size, (vx, vy) => {
          const k = rand(0.35, 1.1);
          this.spark(x, y, vx * k, vy * k, rand(1.2, 2.5), rand(1.1, 1.9), Math.random() < 0.7 ? GOLD : SILVER, { twinkle: 1, drag: 1.9, grav: 60, every: 0.02 });
        });
        break;
      case 'scatter':
        for (let i = n(7); i > 0; i--) {
          const a = rand(-Math.PI, 0.25), v = rand(170, 340) * size;
          this.spark(x, y, Math.cos(a) * v, Math.sin(a) * v, rand(0.35, 1.05), 2.6, i % 2 ? color : second, { next: 1, drag: 1, every: 0.045 });
        }
        this.shell(n(28), x, y, 130 * size, (vx, vy) => this.spark(x, y, vx, vy, rand(0.7, 1.1), 1.6, color));
        break;
    }
    this.flash(x, y, color, size);
    if (r.confetti > 0) this.onBurst(x, y, r.confetti);
  }

  /** A soft glow on the page. Never more than about 3 bright ones a second; the rest are faint. */
  private flash(x: number, y: number, color: number, size: number, strength = 1) {
    const w = this.world;
    if (!w.fx.lighting) return;
    const soon = w.t - this.lastFlash < 0.38;
    if (!soon) this.lastFlash = w.t;
    if (this.lights.length > 8) this.lights.shift();
    this.lights.push({
      x, y, color, age: 0, life: rand(0.9, 1.3), r: clamp(480 * size, 220, 760),
      peak: (w.light ? 0.2 : 0.26) * w.p.fireworkBrightness * strength * (soon ? 0.3 : 1),
    });
  }

  update(dt: number) {
    const w = this.world;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      const u = Math.min(1, r.age / r.time);
      // Speeds up on thrust for 60% of the flight, then coasts and slows.
      const v = (u < 0.6 ? 0.25 + (0.75 * u) / 0.6 : 1 - 0.7 * ((u - 0.6) / 0.4)) / 0.635;
      const step = (v * r.dist * dt) / r.time;
      const side = Math.cos(r.age * 9 + r.wobble) * 7 * dt;
      r.x += r.dx * step - r.dy * side;
      r.y += r.dy * step + r.dx * side;
      r.emit += dt * (w.mobile ? 22 : 45) * w.quality;
      while (r.emit > 1) {
        r.emit--;
        this.spark(r.x, r.y, -r.dx * 60 + rand(-22, 22), -r.dy * 60 + rand(-10, 30), rand(0.25, 0.65), rand(0.8, 1.6), Math.random() < 0.7 ? GOLD : r.color, { drag: 2.5, grav: 70, twinkle: 0.6, glow: false });
      }
      if (u >= 1) { this.rockets.splice(i, 1); this.burst(r); }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age >= s.life) {
        this.sparks[i] = this.sparks[this.sparks.length - 1];
        this.sparks.pop();
        this.pool.push(s);
        if (s.next) {
          const { x, y, color } = s;
          this.shell(Math.min(w.mobile ? 8 : 17, Math.max(0, this.limit - this.sparks.length)), x, y, 125, (vx, vy) =>
            this.spark(x, y, vx, vy, rand(0.6, 1.05), 1.5, color, { twinkle: 0.5, drag: 2 }));
          this.flash(x, y, color, 0.4, 0.4);
        }
        continue;
      }
      s.ht -= dt;
      if (s.ht <= 0) {
        s.ht = s.every;
        s.hx.copyWithin(1, 0); s.hy.copyWithin(1, 0);
        s.hx[0] = s.x; s.hy[0] = s.y;
        if (s.hn < TRAIL) s.hn++;
      }
      const k = Math.exp(-s.drag * dt);
      s.vx = s.vx * k + w.wind * 0.25 * dt;
      s.vy = s.vy * k + s.grav * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }

    for (let i = this.lights.length - 1; i >= 0; i--) {
      if ((this.lights[i].age += dt) > this.lights[i].life) this.lights.splice(i, 1);
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    const w = this.world;
    const colors = palette(w.light);
    ctx.globalCompositeOperation = w.light ? 'source-over' : 'lighter';

    for (const l of this.lights) {
      // Eases in over a tenth of a second, so it's a swell and not a flash.
      const a = l.peak * Math.min(1, l.age / 0.12) * (1 - l.age / l.life) ** 1.7;
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite(colors[l.color]), l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
    }

    const bright = Math.min(1, w.p.fireworkBrightness);
    ctx.lineCap = 'round';
    for (const s of this.sparks) {
      const left = 1 - s.age / s.life;
      let a = Math.min(1, left * 1.7) * bright;
      if (s.twinkle) a *= 1 - s.twinkle * (0.5 + 0.5 * Math.sin(s.age * 34 + s.life * 90)) * (1 - left * 0.5);
      if (a < 0.02) continue;
      ctx.strokeStyle = colors[s.color];
      let px = s.x, py = s.y;
      for (let k = 0; k < s.hn; k++) {
        ctx.globalAlpha = a * (1 - (k + 0.4) / (TRAIL + 0.4)) * 0.8;
        ctx.lineWidth = s.size * (1 - k / (TRAIL + 1));
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px = s.hx[k], py = s.hy[k]); ctx.stroke();
      }
      const g = s.size * (s.glow ? 4.2 : 2.6) * (0.6 + 0.4 * left);
      ctx.globalAlpha = a * (w.light ? 0.55 : 0.8);
      ctx.drawImage(glowSprite(colors[s.color]), s.x - g, s.y - g, g * 2, g * 2);
      if (!w.light && left > 0.55) { // white-hot at first
        ctx.globalAlpha = a * (left - 0.55) * 2;
        ctx.fillStyle = '#fff';
        ctx.fillRect(s.x - s.size / 2, s.y - s.size / 2, s.size, s.size);
      }
    }
    for (const r of this.rockets) {
      ctx.globalAlpha = 0.95 * bright;
      ctx.drawImage(glowSprite(colors[GOLD]), r.x - 11, r.y - 11, 22, 22);
      ctx.drawImage(glowSprite(w.light ? colors[COPPER] : '#FFFFFF'), r.x - 4, r.y - 4, 8, 8);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}
