import { CHAMPAGNE, GOLD, clamp, glowSprite, hexRgb, palette, pick, rand, type World } from './world';

// Hot sparks: the cursor's sparkler, click explosions, and the fuse that runs
// round a button. They leave white-hot, cool through gold and orange, and go
// out. Drawn over the page by the engine; one pool, no loop of its own.

interface Spark {
  x: number; y: number; vx: number; vy: number;
  drag: number; grav: number; age: number; life: number;
  size: number; heat: number; ramp: number;
  /** Seconds of flight its streak covers. */
  streak: number;
  /** Bursts into smaller ones at this age (0 = never). */
  split: number;
  /** Which explosion it came from. */
  burst: number;
}
interface Flash { x: number; y: number; r: number; age: number; life: number; color: string }

// ---- colours -------------------------------------------------------------

const STEPS = 14;
type Stops = [heat: number, hex: string][];
const DARK: Stops = [[0, '#5E1606'], [0.18, '#D8430E'], [0.38, '#FF8A1F'], [0.6, '#FFC83D'], [0.82, '#FFF0B8'], [1, '#FFFFFF']];
// White doesn't show on the light theme's page: the hot ones get a white core over gold instead.
const LIGHT: Stops = [[0, '#7E2A0C'], [0.18, '#B8420F'], [0.38, '#E06A10'], [0.6, '#EE9300'], [0.82, '#F7B200'], [1, '#FFCB3D']];

function makeRamp(stops: Stops): string[] {
  return Array.from({ length: STEPS }, (_, i) => {
    const t = (i + 0.5) / STEPS;
    let k = 1;
    while (k < stops.length - 1 && stops[k][0] < t) k++;
    const [a, ca] = stops[k - 1], [b, cb] = stops[k], u = clamp((t - a) / (b - a), 0, 1);
    const from = hexRgb(ca), to = hexRgb(cb);
    return `rgba(${from.map((v, j) => Math.round(v + (to[j] - v) * u)).join(',')},${Math.min(1, t / 0.22).toFixed(2)})`;
  });
}
const toHex = (c: number[]) => `#${c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
const blend = (hex: string, to: number, k: number) => toHex(hexRgb(hex).map((v) => v + (to - v) * k));

const EMBER = 0; // the plain hot-metal one
const ramps = [{ dark: makeRamp(DARK), light: makeRamp(LIGHT) }];
const rampIds = new Map<string, number>();
/** Sparks that cool through a button's own colour. */
function rampOf(hex: string): number {
  const known = rampIds.get(hex);
  if (known !== undefined) return known;
  if (ramps.length > 24) return EMBER;
  ramps.push({
    dark: makeRamp([[0, blend(hex, 0, 0.6)], [0.45, hex], [0.75, blend(hex, 255, 0.45)], [1, '#FFFFFF']]),
    light: makeRamp([[0, blend(hex, 0, 0.45)], [0.45, blend(hex, 0, 0.12)], [1, hex]]),
  });
  rampIds.set(hex, ramps.length - 1);
  return ramps.length - 1;
}

const PINK = '#E2508F';
const vivid = (css: string): string | null => {
  const c = css.match(/[\d.]+/g)?.map(Number) ?? [];
  if (c.length < 3 || (c[3] ?? 1) < 0.5) return null;
  const hi = Math.max(c[0], c[1], c[2]), lo = Math.min(c[0], c[1], c[2]);
  // Rounded, so a hover fade doesn't count as dozens of colours.
  return hi > 120 && hi - lo > 50 ? toHex(c.slice(0, 3).map((v) => Math.round(v / 24) * 24)) : null;
};

// ---- a button's outline ----------------------------------------------------

export interface Outline { el: Element; radii: number[]; color: string }

export function outlineOf(el: Element): Outline {
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const px = (v: string) => { const n = parseFloat(v) || 0; return v.split(' ')[0].endsWith('%') ? (n / 100) * Math.min(r.width, r.height) : n; };
  return {
    el,
    radii: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map(px),
    color: vivid(cs.backgroundColor) ?? (parseFloat(cs.borderTopWidth) ? vivid(cs.borderTopColor) : null) ?? PINK,
  };
}

/** Where the outline is right now. `at(d)` = the point d px along it, clockwise from the top left, and which way is out. */
export function trace(o: Outline) {
  const b = o.el.getBoundingClientRect(), { width: w, height: h } = b;
  let [tl, tr, br, bl] = o.radii;
  // Browsers shrink corners that don't fit (that's how "fully rounded" works).
  const k = Math.min(1, w / (tl + tr || 1), w / (bl + br || 1), h / (tl + bl || 1), h / (tr + br || 1));
  tl *= k; tr *= k; br *= k; bl *= k;
  const Q = Math.PI / 2;
  // Each side, then the corner after it: start x, y, direction, length, corner radius.
  const sides = [
    [b.left + tl, b.top, 0, w - tl - tr, tr],
    [b.right, b.top + tr, Q, h - tr - br, br],
    [b.right - br, b.bottom, 2 * Q, w - br - bl, bl],
    [b.left, b.bottom - bl, 3 * Q, h - bl - tl, tl],
  ];
  const length = sides.reduce((n, s) => n + Math.max(0, s[3]) + s[4] * Q, 0);
  return {
    box: b,
    length,
    at(d: number) {
      d = ((d % length) + length) % length;
      for (const [x, y, dir, len, r] of sides) {
        const c = Math.cos(dir), s = Math.sin(dir), run = Math.max(0, len);
        if (d <= run) return { x: x + c * d, y: y + s * d, nx: s, ny: -c };
        d -= run;
        if (d <= r * Q) {
          const a = dir - Q + d / r; // round the corner's centre
          return { x: x + c * run - s * r + Math.cos(a) * r, y: y + s * run + c * r + Math.sin(a) * r, nx: Math.cos(a), ny: Math.sin(a) };
        }
        d -= r * Q;
      }
      return { x: b.left + tl, y: b.top, nx: 0, ny: -1 };
    },
  };
}

// ---- sparks ------------------------------------------------------------------

const SHAPES = ['ball', 'ring', 'spokes', 'palm', 'crackle'] as const;

export class Sparks {
  list: Spark[] = [];
  private flashes: Flash[] = [];
  private spots: { x: number; y: number; r: number; a: number }[] = [];
  private pool: Spark[] = [];
  private bins: Spark[][] = [];
  private bursts = 0;
  private lastShape = '';

  constructor(private world: World) {}

  private get limit() { const w = this.world; return (w.mobile ? 130 : 460) * w.quality * Math.min(1.2, w.p.intensity); }

  /** `share`: how much of the budget this kind of spark may fill, so a trail never crowds out a click. */
  private add(x: number, y: number, vx: number, vy: number, life: number, size: number, share: number, o: Partial<Spark> = {}) {
    if (this.list.length >= this.limit * share) return;
    const s = this.pool.pop() ?? ({} as Spark);
    s.x = x; s.y = y; s.vx = vx; s.vy = vy; s.size = size;
    s.life = life * this.world.p.sparkLife;
    s.age = 0; s.drag = 2.6; s.grav = 240; s.heat = rand(0.75, 1); s.ramp = EMBER; s.streak = 0.045; s.split = 0; s.burst = 0;
    Object.assign(s, o);
    this.list.push(s);
  }

  /** The cursor went from (x0,y0) to (x1,y1) at (vx,vy) px/s. `amount` = sparks per px. */
  trail(x0: number, y0: number, x1: number, y1: number, vx: number, vy: number, amount: number) {
    const w = this.world, long = w.p.trailLength;
    const want = Math.min(7, Math.hypot(x1 - x0, y1 - y0) * amount * w.quality);
    for (let n = Math.floor(want + Math.random()); n > 0; n--) {
      const u = Math.random(), a = rand(0, 6.28), v = 110 * Math.random() ** 1.6 + 12;
      const life = rand(0.25, 0.75) * long, bright = Math.random() < 0.07;
      this.add(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, Math.cos(a) * v + clamp(vx * 0.09, -130, 130), Math.sin(a) * v + clamp(vy * 0.09, -130, 130) - 15,
        life, bright ? 1.9 : rand(0.7, 1.4), 0.35, { heat: bright ? 1 : rand(0.55, 1), streak: 0.04 * long, split: bright ? life * rand(0.35, 0.6) : 0 });
    }
  }

  /** A lit sparkler held at (x1,y1), for dt seconds. */
  hold(x0: number, y0: number, x1: number, y1: number, dt: number) {
    const w = this.world, long = w.p.trailLength;
    for (let n = Math.floor(dt * 190 * w.quality * Math.min(1.2, w.p.intensity) + Math.random()); n > 0; n--) {
      const u = Math.random(), x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u, a = rand(0, 6.28);
      if (Math.random() < 0.72) {
        const life = rand(0.14, 0.5), v = rand(130, 430), forks = Math.random() < 0.14;
        this.add(x, y, Math.cos(a) * v, Math.sin(a) * v, life, forks ? 1.8 : rand(0.8, 1.5), 0.6, { drag: 4.2, streak: 0.055, split: forks ? life * rand(0.5, 0.8) : 0 });
      } else {
        // What it leaves behind it: slow embers that hang, then sink.
        this.add(x, y, Math.cos(a) * rand(4, 26), Math.sin(a) * rand(4, 26), rand(0.6, 1.3) * long, rand(0.9, 1.7), 0.6, { drag: 1.8, grav: 55, streak: 0.06 });
      }
    }
    this.spot(x1, y1, rand(17, 25), 0.75);
    this.spot(x1, y1, rand(5, 7), 1);
  }

  /** A glow for this frame only. */
  private spot(x: number, y: number, r: number, a: number) { this.spots.push({ x, y, r, a }); }

  /** An explosion right here. Returns its number, for `hush`. */
  explode(x: number, y: number, size = 1, amount = 1, color?: string): number {
    const w = this.world, id = ++this.bursts;
    size *= w.p.clickSize * (w.mobile ? 0.8 : 1);
    // Quick clicking makes smaller bursts, but never none.
    const load = this.list.length / this.limit;
    const n = Math.max(9, Math.round(50 * amount * w.p.clickCount * (w.mobile ? 0.45 : 1) * (0.4 + 0.6 * w.quality) * clamp(1.15 - load, 0.25, 1)));
    let shape: (typeof SHAPES)[number] = pick(SHAPES);
    if (shape === this.lastShape) shape = pick(SHAPES);
    this.lastShape = shape;
    const own = color ? rampOf(color) : EMBER;
    const spin = rand(0, 6.28), arms = Math.round(rand(6, 10)), squash = rand(0.75, 1), tilt = rand(0, 3.14);
    const speed = rand(370, 450) * size;
    for (let i = 0; i < n; i++) {
      let a = spin + i * 2.39996 + rand(-0.12, 0.12), v = Math.sqrt(rand(0.06, 1)), life = rand(0.45, 0.95), thick = rand(0.9, 1.9);
      if (shape === 'ring' && i % 4) { v = rand(0.86, 0.98); a = spin + (i / n) * 6.28; }
      if (shape === 'spokes') { a = spin + ((i % arms) / arms) * 6.28 + rand(-0.05, 0.05); v = rand(0.25, 1); }
      if (shape === 'palm') { a = spin + ((i % arms) / arms) * 6.28 + rand(-0.03, 0.03); v = 0.45 + (0.55 * Math.floor(i / arms)) / Math.max(1, n / arms); life *= 1.25; thick = rand(1.2, 2.2); }
      const forks = Math.random() < (shape === 'crackle' ? 0.24 : 0.07);
      if (forks) thick = 2;
      // The ring's a little flattened and turned, so it looks like it's in the air and not on the screen.
      let dx = Math.cos(a) * v * speed, dy = Math.sin(a) * v * speed;
      if (shape === 'ring') { const c = Math.cos(tilt), s = Math.sin(tilt), q = dy * squash; [dx, dy] = [dx * c - q * s, dx * s + q * c]; }
      this.add(x, y, dx, dy - 35 * size, life * (0.75 + 0.25 * size), thick, 1.5, {
        drag: 3.4, grav: 260, streak: 0.06, burst: id, ramp: own && Math.random() < 0.6 ? own : EMBER, split: forks ? life * rand(0.35, 0.65) : 0,
      });
    }
    this.flashes.push({ x, y, r: 46 * Math.sqrt(size), age: 0, life: 0.26, color: color ?? palette(w.light)[GOLD] });
    return id;
  }

  /** The rest of an explosion goes out quickly (a bigger one is taking its place). */
  hush(id: number) {
    for (const s of this.list) if (s.burst === id) { s.life = Math.min(s.life, s.age + 0.12); s.split = 0; }
  }

  /** Sparks off a button's whole outline. */
  rim(o: Outline) {
    const t = trace(o), w = this.world;
    const n = Math.round(clamp(t.length / 15, 8, 40) * w.p.clickCount * (w.mobile ? 0.5 : 1) * (0.4 + 0.6 * w.quality));
    const ramp = rampOf(o.color), from = rand(0, t.length);
    for (let i = 0; i < n; i++) {
      const p = t.at(from + ((i + rand(-0.4, 0.4)) / n) * t.length), v = rand(60, 210), lean = rand(-60, 60);
      this.add(p.x, p.y, p.nx * v - p.ny * lean, p.ny * v + p.nx * lean - 20, rand(0.35, 0.75), rand(0.9, 1.8), 1.5, { drag: 3, ramp: i % 5 < 3 ? ramp : EMBER });
    }
  }

  /** The fuse burning past `d` px along a button's outline. `step` = how far it got this frame. */
  fuse(o: Outline, d: number, step: number, dt: number) {
    const w = this.world, t = trace(o), ramp = rampOf(o.color);
    const head = t.at(d);
    for (let n = Math.floor(dt * 70 * w.quality + Math.random()); n > 0; n--) {
      const p = t.at(d - Math.random() * step), v = rand(25, 150), back = rand(10, 110);
      // Thrown outwards and back along the way it came.
      this.add(p.x, p.y, p.nx * v + p.ny * back, p.ny * v - p.nx * back, rand(0.18, 0.5), rand(0.7, 1.5), 0.7, { drag: 3.4, grav: 170, streak: 0.035, ramp: Math.random() < 0.4 ? ramp : EMBER });
    }
    // The glowing bit of line behind it.
    for (let n = Math.ceil(step / 3); n > 0; n--) {
      const p = t.at(d - Math.random() * step);
      this.add(p.x, p.y, p.ny * 14, -p.nx * 14, rand(0.18, 0.34), 1.6, 0.7, { drag: 0, grav: 0, streak: 0.2, heat: 0.8 });
    }
    this.spot(head.x, head.y, 11, 0.8);
    this.spot(head.x, head.y, 3.5, 1);
    return t.length;
  }

  update(dt: number) {
    const w = this.world, l = this.list;
    for (let i = l.length - 1; i >= 0; i--) {
      const s = l[i];
      s.age += dt;
      const forks = s.split > 0 && s.age >= s.split * w.p.sparkLife;
      if (forks || s.age >= s.life) {
        l[i] = l[l.length - 1]; l.pop(); this.pool.push(s);
        if (forks) {
          const { x, y, vx, vy, ramp, burst, life } = s;
          for (let k = w.mobile ? 3 : Math.round(rand(4, 7)); k > 0; k--) {
            const a = rand(0, 6.28), v = rand(50, 150);
            this.add(x, y, vx * 0.3 + Math.cos(a) * v, vy * 0.3 + Math.sin(a) * v, clamp(life / w.p.sparkLife, 0.2, 0.7) * rand(0.35, 0.7), rand(0.6, 1), 1.5, { drag: 4, streak: 0.035, ramp, burst });
          }
        }
        continue;
      }
      const k = Math.exp(-s.drag * dt);
      s.vx = s.vx * k + (s.grav ? w.wind * 0.4 * dt : 0);
      s.vy = s.vy * k + s.grav * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) if ((this.flashes[i].age += dt) >= this.flashes[i].life) this.flashes.splice(i, 1);
  }

  /** Call before anything adds this frame's glows. */
  begin() { this.spots.length = 0; }

  /** `bottom`: skip what's below this (the header's canvas is only a strip). */
  draw(ctx: CanvasRenderingContext2D, bottom = Infinity) {
    if (!this.list.length && !this.flashes.length && !this.spots.length) return;
    const w = this.world, light = w.light, bright = w.p.sparkBrightness, dim = Math.min(1, bright);
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
    const stamp = (color: string, x: number, y: number, r: number, a: number) => {
      if (y - r > bottom) return;
      ctx.globalAlpha = Math.min(1, a * bright);
      ctx.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2);
    };
    const gold = palette(light)[GOLD], hot = light ? '#FFFFFF' : palette(false)[CHAMPAGNE];
    for (const f of this.flashes) {
      const u = f.age / f.life, r = f.r * (0.55 + 0.45 * Math.sqrt(u));
      stamp(f.color, f.x, f.y, r, (1 - u) * 0.6);
      stamp(hot, f.x, f.y, r * 0.42, (1 - u) ** 2);
    }

    // Same colour and thickness → one path, so hundreds of sparks are a few dozen strokes.
    const bins = this.bins;
    for (const b of bins) if (b) b.length = 0;
    for (const s of this.list) {
      if (s.y > bottom) continue;
      const u = s.age / s.life;
      const heat = s.heat * (1 - u ** 1.5) * rand(0.86, 1); // flickers a bit
      const i = (s.ramp * STEPS + clamp(Math.floor(heat * STEPS), 0, STEPS - 1)) * 2 + (s.size > 1.45 ? 1 : 0);
      (bins[i] ??= []).push(s);
      if (s.size > 1.45 && heat > 0.4) stamp(gold, s.x, s.y, s.size * 3.6, heat * 0.4);
    }
    ctx.lineCap = 'round';
    ctx.globalAlpha = dim;
    const line = (b: Spark[]) => {
      ctx.beginPath();
      for (const s of b) {
        const t = Math.min(s.streak, s.age); // no longer than it has actually flown
        ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * t, s.y - s.vy * t - 0.01);
      }
      ctx.stroke();
    };
    for (let i = 0; i < bins.length; i++) {
      const b = bins[i];
      if (!b?.length) continue;
      const step = (i >> 1) % STEPS;
      ctx.strokeStyle = ramps[Math.floor((i >> 1) / STEPS)][light ? 'light' : 'dark'][step];
      ctx.lineWidth = i % 2 ? 1.9 : 1.1;
      line(b);
      if (light && i % 2 && step >= STEPS - 5) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.8; line(b); }
    }

    for (const s of this.spots) stamp(s.r < 9 ? hot : gold, s.x, s.y, s.r, s.a);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Moving to the next page's engine. */
  adopt(from: Sparks) { this.list = from.list; this.flashes = from.flashes; this.bursts = from.bursts; }
}
