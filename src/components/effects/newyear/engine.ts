import type { NewYearSettings } from '@/lib/newYearSettings';
import { hexRgb, CHAMPAGNE, COPPER, GOLD, ROSE, SILVER, clamp, glowSprite, pick, rand, type World } from './world';
import { Fireworks, PATTERNS, type Pattern } from './fireworks';
import { Confetti } from './confetti';
import { Streamers } from './streamers';
import { NAV_H, Tracker } from './tracker';

// ---------------------------------------------------------------------------
// Runs every New Year effect in one animation loop, over three canvases:
//   back  - behind the page's content: fireworks and their light
//   front - over the content, under the header: confetti, streamers, sparks
//   nav   - a strip over the header, so confetti can lie on the logo and links
// None of them take clicks. Everything is thrown away on destroy().
// ---------------------------------------------------------------------------

export interface EngineConfig { settings: NewYearSettings; light: boolean; calm: number }
interface Ember { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; color: string }
type Canvases = { back: HTMLCanvasElement; front: HTMLCanvasElement; nav: HTMLCanvasElement };

/** Buttons that spark: the site's call-to-action buttons, not form or admin controls. */
const SPARKLY = '.btn-primary, .btn-secondary, [data-sparkle]';
const NOT_SPARKLY = 'form, [role="dialog"], [disabled], [aria-disabled="true"]';
/** Clicks on any of these never launch a rocket. */
const BUSY = 'a, button, input, select, textarea, label, summary, img, video, canvas, iframe, svg, nav, form, table, pre, [role], [tabindex], [contenteditable], .glass, [data-no-fx]';

export const SHOW_SECONDS = 11;

export class Engine {
  readonly world: World;
  readonly fireworks: Fireworks;
  readonly confetti: Confetti;
  readonly streamers: Streamers;
  readonly tracker: Tracker;
  /** For the test panel. */
  readonly stats = { fps: 60, work: 0 };
  /** Test panel: stop effects from starting by themselves. */
  ambient = true;

  private embers: Ember[] = [];
  private raf = 0;
  private last = 0;
  private dpr = { back: 1, front: 1 };
  private ctx: { back: CanvasRenderingContext2D; front: CanvasRenderingContext2D; nav: CanvasRenderingContext2D };
  private off: (() => void)[] = [];
  private queue: { at: number; run: () => void }[] = [];
  private nextRocket = 1.1;
  private nextShower = rand(9, 16);
  private nextStreamer = rand(5, 9);
  private trickle = 0;
  private suspended = false;
  private nextCheck = 0;
  private darkFrom = -99;
  private mouse = { x: 0, y: 0, fx: 0, fy: 0, vx: 0, vy: 0, at: 0, moved: false, touch: false };
  private hover: { el: Element; since: number; owed: number } | null = null;
  private rockets = 3; // clicks saved up
  private lastClick = -9;
  private slow = 0;
  private good = 0;
  private upgrades = 0;
  private backDirty = false;
  private perfMode = false;
  private resetAt: number;

  constructor(private canvases: Canvases, private root: HTMLElement, private config: EngineConfig) {
    const get = (c: HTMLCanvasElement) => c.getContext('2d')!;
    this.ctx = { back: get(canvases.back), front: get(canvases.front), nav: get(canvases.nav) };
    this.resetAt = config.settings.resetAt;
    this.world = { w: 1, h: 1, t: 0, light: config.light, mobile: false, quality: 1, calm: config.calm, wind: 0, p: config.settings.params, fx: config.settings.effects };
    this.tracker = new Tracker(root, (s) => { this.confetti.gone(s); this.streamers.gone(s); });
    this.confetti = new Confetti(this.world, this.tracker);
    this.streamers = new Streamers(this.world, this.tracker);
    this.fireworks = new Fireworks(this.world, (x, y, amount) => {
      if (!this.world.fx.confetti) return;
      this.confetti.burst(x, y, Math.round(rand(20, 32) * amount * this.world.p.confettiRate * (this.world.mobile ? 0.5 : 1)), 520);
    });
    this.resize();

    const on = <K extends keyof WindowEventMap>(t: Window | Document, type: K | string, fn: (e: never) => void) => {
      t.addEventListener(type, fn as EventListener, { capture: true, passive: true });
      this.off.push(() => t.removeEventListener(type, fn as EventListener, { capture: true }));
    };
    on(window, 'resize', () => this.resize());
    on(document, 'visibilitychange', () => (document.hidden ? this.stop() : this.start()));
    on(document, 'pointermove', this.onMove);
    on(document, 'touchmove', this.onTouch);
    on(document, 'touchend', () => { this.mouse.at = 0; });
    on(document, 'pointerover', this.onOver);
    on(document, 'click', this.onClick);
    if (!document.hidden) this.start();
  }

  destroy() {
    this.stop();
    this.off.forEach((f) => f());
    this.tracker.destroy();
    this.queue = [];
    // Hand the memory back straight away.
    for (const c of Object.values(this.canvases)) c.width = c.height = 0;
  }

  configure(c: EngineConfig) {
    this.config = c;
    const w = this.world;
    w.light = c.light; w.calm = c.calm; w.p = c.settings.params; w.fx = c.settings.effects;
    if (c.settings.resetAt !== this.resetAt) { this.resetAt = c.settings.resetAt; this.reset(); }
    if (!w.fx.accumulation) this.confetti.clearSettled();
    if (!w.fx.streamers) this.streamers.clear();
  }

  /** Clear everything that's lying around. */
  reset() { this.confetti.clearSettled(); this.streamers.clear(); }

  private start() {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }
  private stop() { cancelAnimationFrame(this.raf); this.raf = 0; }

  private resize() {
    const w = this.world;
    w.w = document.documentElement.clientWidth || window.innerWidth;
    w.h = window.innerHeight;
    w.mobile = w.w < 768 || window.matchMedia('(pointer: coarse)').matches;
    // Sharp enough, but never more than ~4 million pixels a canvas.
    const cap = Math.sqrt(4.2e6 / (w.w * w.h));
    const dpr = window.devicePixelRatio || 1;
    this.dpr.front = Math.max(0.75, Math.min(dpr, w.mobile ? 1.5 : 2, cap));
    this.dpr.back = Math.max(0.6, Math.min(dpr, w.mobile ? 1 : 1.25, cap));
    const size = (c: HTMLCanvasElement, h: number, d: number) => {
      c.width = Math.round(w.w * d); c.height = Math.round(h * d);
      c.style.width = `${w.w}px`; c.style.height = `${h}px`;
    };
    size(this.canvases.back, w.h, this.dpr.back);
    size(this.canvases.front, w.h, this.dpr.front);
    size(this.canvases.nav, NAV_H, this.dpr.front);
  }

  // ---- input ------------------------------------------------------------

  private onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    this.pointer(e.clientX, e.clientY, false);
  };
  private onTouch = (e: TouchEvent) => {
    const t = e.touches[0];
    if (t && e.touches.length === 1) this.pointer(t.clientX, t.clientY, true);
  };
  private pointer(x: number, y: number, touch: boolean) {
    const m = this.mouse, now = performance.now();
    if (now - m.at > 120) { m.fx = x; m.fy = y; m.vx = m.vy = 0; } // came back after a pause: no fling
    m.x = x; m.y = y; m.at = now; m.touch = touch; m.moved = true;
  }

  private onOver = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const t = e.target instanceof Element ? e.target.closest(SPARKLY) : null;
    if (t === (this.hover?.el ?? null)) return;
    this.hover = t && this.world.fx.sparklers && !t.closest(NOT_SPARKLY) ? { el: t, since: this.world.t, owed: 9 } : null;
  };

  /** Only watches: the click itself carries on as if this wasn't here. */
  private onClick = (e: MouseEvent) => {
    const el = e.target instanceof Element ? e.target : null;
    if (!el || e.button !== 0) return;
    const w = this.world;
    const button = el.closest(SPARKLY);
    if (button) {
      if (!w.fx.sparklers || button.closest(NOT_SPARKLY)) return;
      const r = button.getBoundingClientRect();
      if (e.detail) this.confetti.burst(e.clientX, e.clientY, w.mobile ? 8 : 16, 330, -Math.PI / 2, 2.4);
      for (let i = 0; i < 12; i++) this.ember(button, r);
      return;
    }
    if (!w.fx.interactive || w.calm < 1 || !e.detail || this.suspended) return;
    if (!this.root.contains(el) || el.closest(BUSY) || getComputedStyle(el).cursor === 'pointer') return;
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) return; // a bit of text
    if (window.getSelection()?.isCollapsed === false) return;
    if (w.t - this.lastClick < 0.45 || this.rockets < 1) return;
    this.lastClick = w.t;
    this.rockets--;
    this.fireworks.launch({ x: e.clientX, y: clamp(e.clientY, 40, w.h - 40), scale: 0.8, confetti: 0.55 });
  };

  // ---- sparks off buttons -------------------------------------------------

  private ember(el: Element, r: DOMRect) {
    const w = this.world;
    if (this.embers.length >= (w.mobile ? 30 : 80) * w.quality) return;
    const cs = getComputedStyle(el);
    const bg = cs.backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
    // The button's own colour; see-through buttons spark in the site's pink and gold.
    const solid = bg.length >= 3 && (bg[3] ?? 1) > 0.5 && Math.min(bg[0], bg[1], bg[2]) < 225;
    const own = solid ? `#${bg.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}` : '#E2508F';
    // A random point on the button's edge, thrown away from its middle.
    let d = rand(0, 2 * (r.width + r.height)), x = r.left, y = r.top;
    if (d < r.width) x += d;
    else if ((d -= r.width) < r.height) { x += r.width; y += d; }
    else if ((d -= r.height) < r.width) { x += d; y += r.height; }
    else y += d - r.width;
    const nx = (x - r.left - r.width / 2) / (r.width / 2), ny = (y - r.top - r.height / 2) / (r.height / 2);
    const a = Math.atan2(ny, nx) + rand(-0.6, 0.6), v = rand(35, 130);
    this.embers.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 25, age: 0, life: rand(0.35, 0.85), size: rand(1.1, 2.1), color: Math.random() < 0.6 ? own : w.light ? '#DDA200' : '#FFD700' });
  }

  private updateEmbers(dt: number) {
    const h = this.hover;
    if (h) {
      if (!h.el.isConnected) this.hover = null;
      else {
        // A little puff at first, then just a few a second.
        h.owed += dt * (this.world.t - h.since < 0.5 ? 16 : 4);
        if (h.owed >= 1) {
          const r = h.el.getBoundingClientRect();
          while (h.owed >= 1) { h.owed--; this.ember(h.el, r); }
        }
      }
    }
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const p = this.embers[i];
      if ((p.age += dt) >= p.life) { this.embers[i] = this.embers[this.embers.length - 1]; this.embers.pop(); continue; }
      const k = Math.exp(-2.4 * dt);
      p.vx *= k; p.vy = p.vy * k + 130 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
  }

  private drawEmbers(ctx: CanvasRenderingContext2D) {
    if (!this.embers.length) return;
    ctx.globalCompositeOperation = this.world.light ? 'source-over' : 'lighter';
    ctx.lineCap = 'round';
    for (const p of this.embers) {
      const a = 1 - p.age / p.life, g = p.size * 4;
      ctx.globalAlpha = a * 0.7;
      ctx.drawImage(glowSprite(p.color), p.x - g, p.y - g, g * 2, g * 2);
      ctx.globalAlpha = a;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.size;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---- shows --------------------------------------------------------------

  private later(s: number, run: () => void) { this.queue.push({ at: this.world.t + s, run }); }

  firework(pattern?: Pattern) { this.fireworks.launch({ pattern }); }

  /** Two or three rockets that burst together. */
  volley(n = Math.round(rand(2, 3.4))) {
    const { w, h } = this.world;
    const y = rand(0.15, 0.32) * h, color = pick([GOLD, CHAMPAGNE, ROSE, COPPER]), pattern = pick(PATTERNS);
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * w * 0.8 + w * 0.1 + rand(-30, 30);
      this.later(i * 0.05, () => this.fireworks.launch({ x, y: y + rand(-25, 25), color, pattern, scale: 0.85, confetti: 0.7 }));
    }
  }

  /** Confetti drifting down from above for a few seconds. */
  shower(n = 38, seconds = 3.2) {
    if (!this.world.fx.confetti) return;
    const { w, mobile, p } = this.world;
    const count = Math.round(n * (mobile ? 0.45 : 1) * p.confettiRate);
    const mid = rand(0.2, 0.8) * w, half = w * rand(0.22, 0.5);
    for (let i = 0; i < count; i++) this.later(rand(0, seconds), () => this.confetti.spawn(clamp(mid + rand(-half, half), 0, w), rand(-30, -8), rand(-30, 30), rand(20, 90)));
  }

  /** Midnight. `from` = seconds already gone (the visitor changed page in the middle). */
  show(from = 0) {
    const { w, h, mobile } = this.world;
    const at = (s: number, run: () => void) => { if (s >= from) this.later(s - from, run); };
    this.darkFrom = this.world.t - from;
    this.fireworks.boost = 1.5; this.confetti.boost = 1.6;
    // Gold rockets from both sides and below.
    for (let i = 0; i < 6; i++) {
      const side = i % 3, x = [0.24, 0.76, 0.5][side] * w + rand(-50, 50);
      at(0.5 + i * 0.28, () => this.fireworks.launch({ x, y: rand(0.16, 0.36) * h, fromX: [-10, w + 10, x][side], fromY: side === 2 ? h + 10 : h * rand(0.6, 0.85), color: GOLD, pattern: i % 2 ? 'sparkle' : 'willow', confetti: 0.4 }));
    }
    // Then the display, in step.
    for (let i = 0; i < 7; i++) {
      at(2.4 + i * 0.78, () => {
        const n = mobile ? 2 : 3, pattern = PATTERNS[i % PATTERNS.length], color = [GOLD, ROSE, CHAMPAGNE, SILVER, COPPER][i % 5];
        for (let k = 0; k < n; k++) this.fireworks.launch({ x: ((k + 0.5) / n) * w + rand(-60, 60), y: rand(0.1, 0.4) * h, color, pattern, scale: 0.95, confetti: 0.25 });
      });
    }
    // The big one: confetti from both sides and above.
    const amount = mobile ? 26 : 75;
    at(3.4, () => {
      if (!this.world.fx.confetti) return;
      this.confetti.burst(-10, h * 0.7, amount, 1900, -Math.PI / 3.4, 0.9);
      this.confetti.burst(w + 10, h * 0.7, amount, 1900, -Math.PI + Math.PI / 3.4, 0.9);
    });
    at(4, () => this.shower(110, 4));
    at(SHOW_SECONDS, () => { this.fireworks.boost = 1; this.confetti.boost = 1; this.nextRocket = 3; });
  }

  /** For people who arrive after midnight. */
  welcome() {
    const { w, h } = this.world;
    [0.3, 0.7, 0.5].forEach((x, i) => this.later(0.8 + i * 0.45, () => this.fireworks.launch({ x: x * w, y: h * (i === 2 ? 0.2 : 0.3), color: i === 2 ? ROSE : GOLD, pattern: i === 2 ? 'sphere' : 'sparkle' })));
    this.later(1.6, () => this.shower(50, 3));
    this.nextRocket = 7;
  }

  // ---- frame ----------------------------------------------------------------

  /** Slows down and draws less when frames keep coming late; tries again later. */
  private adapt(ms: number, dt: number) {
    this.stats.fps += (1000 / Math.max(1, ms) - this.stats.fps) * 0.05;
    const w = this.world;
    if (ms > 26) { this.slow += dt; this.good = 0; } else { this.slow = Math.max(0, this.slow - dt * 0.7); this.good += dt; }
    if (this.slow > 1.6 && w.quality > 0.25) { w.quality = Math.max(0.25, w.quality * 0.7); this.slow = 0; }
    else if (this.good > 18 && w.quality < 1 && this.upgrades < 3) { w.quality = Math.min(this.perfMode ? 0.4 : 1, w.quality / 0.7); this.good = 0; this.upgrades++; }
  }

  /** Twice a second: is someone typing, or is the cart / sign-in open? Then nothing new starts. */
  private check() {
    const a = document.activeElement;
    const typing = !!a && a.matches('input:not([type=checkbox], [type=radio], [type=range], [type=button]), textarea, select, [contenteditable="true"]');
    const dialog = [...document.querySelectorAll('[role="dialog"]')].some((d) => {
      const r = d.getBoundingClientRect();
      return r.height > 240 && r.right > 0 && r.left < this.world.w && getComputedStyle(d).visibility !== 'hidden';
    });
    this.suspended = typing || dialog;
    this.canvases.nav.style.display = dialog ? 'none' : '';
    const perf = document.documentElement.classList.contains('perf-mode');
    if (perf && !this.perfMode) this.world.quality = Math.min(this.world.quality, 0.4);
    this.perfMode = perf;
  }

  private spawnAmbient(dt: number) {
    if (!this.ambient || this.suspended) return;
    const w = this.world, p = w.p;
    const pace = w.calm * Math.min(1.2, p.intensity);
    if (w.fx.fireworks && (this.nextRocket -= dt * p.fireworkRate * pace) <= 0) {
      if (Math.random() < 0.16) this.volley(); else this.fireworks.launch();
      this.nextRocket = w.mobile ? rand(8, 15) : rand(4, 9);
    }
    if (w.fx.confetti && p.confettiRate) {
      if ((this.nextShower -= dt * pace) <= 0) { this.shower(); this.nextShower = rand(24, 42); }
      this.trickle += dt * pace * p.confettiRate * (w.mobile ? 0.35 : 1.1);
      while (this.trickle > 1) { this.trickle--; this.confetti.spawn(rand(0, w.w), -12, rand(-20, 20), rand(20, 80)); }
    }
    if (w.fx.streamers && w.calm === 1 && (this.nextStreamer -= dt * p.streamerRate) <= 0) {
      this.streamers.spawn();
      this.nextStreamer = rand(11, 22) * (w.mobile ? 1.8 : 1);
    }
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const ms = now - this.last;
    if (ms <= 0) return;
    this.last = now;
    const began = performance.now();
    const w = this.world;
    const dt = Math.min(0.05, ms / 1000);
    w.t += dt;
    if (ms < 250) this.adapt(ms, dt);
    if (w.t > this.nextCheck) { this.nextCheck = w.t + 0.5; this.check(); }
    this.rockets = Math.min(3, this.rockets + dt / 1.6);

    // A light breeze that wanders, with a gust now and then.
    w.wind = w.p.wind * (Math.sin(w.t * 0.23) * 14 + Math.sin(w.t * 0.61 + 2) * 9 + Math.max(0, Math.sin(w.t * 0.11) - 0.8) * 260 * Math.sin(w.t * 0.05));

    if (this.queue.length) {
      const due = this.queue.filter((q) => q.at <= w.t);
      if (due.length) { this.queue = this.queue.filter((q) => q.at > w.t); due.forEach((q) => q.run()); }
    }
    this.spawnAmbient(dt);
    this.tracker.update(now, w.h);
    this.streamers.follow();

    const m = this.mouse;
    if (m.moved) {
      m.moved = false;
      const k = 0.55;
      m.vx += ((m.x - m.fx) / dt - m.vx) * k; m.vy += ((m.y - m.fy) / dt - m.vy) * k;
      if (w.fx.cursor) {
        const force = w.p.cursorForce * (m.touch ? 0.6 : 1);
        this.confetti.sweep(m.fx, m.fy, m.x, m.y, m.vx, m.vy, force);
        this.streamers.sweep(m.fx, m.fy, m.x, m.y, m.vx, m.vy, force);
      }
      m.fx = m.x; m.fy = m.y;
    }

    this.fireworks.update(dt);
    this.confetti.update(dt);
    this.streamers.update(dt);
    this.updateEmbers(dt);
    this.draw();
    this.stats.work += (performance.now() - began - this.stats.work) * 0.05;
  };

  private draw() {
    const { back, front, nav } = this.ctx, w = this.world;
    // Behind the page. Left alone while the sky is empty.
    const s = w.t - this.darkFrom;
    const dark = s < SHOW_SECONDS ? clamp(s / 0.9, 0, 1) * clamp((SHOW_SECONDS - s) / 3, 0, 1) : 0;
    const busy = !this.fireworks.idle || dark > 0;
    if (busy || this.backDirty) {
      const d = this.dpr.back;
      back.setTransform(d, 0, 0, d, 0, 0);
      back.clearRect(0, 0, w.w, w.h);
      if (dark) {
        const [r, g, b] = hexRgb(w.light ? '#5a1f5c' : '#0b0510');
        back.fillStyle = `rgba(${r},${g},${b},${dark * (w.light ? 0.13 : 0.42)})`;
        back.fillRect(0, 0, w.w, w.h);
      }
      this.fireworks.draw(back);
      this.backDirty = busy;
    }
    const d = this.dpr.front;
    front.setTransform(d, 0, 0, d, 0, 0);
    front.clearRect(0, 0, w.w, w.h);
    this.confetti.draw(front, d, false);
    this.streamers.draw(front);
    this.drawEmbers(front);
    nav.setTransform(d, 0, 0, d, 0, 0);
    nav.clearRect(0, 0, w.w, NAV_H);
    this.confetti.draw(nav, d, true);
    this.drawEmbers(nav);
  }
}
