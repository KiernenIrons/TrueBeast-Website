import type { NewYearSettings } from '@/lib/newYearSettings';
import { hexRgb, CHAMPAGNE, COPPER, GOLD, ROSE, SILVER, clamp, pick, rand, type World } from './world';
import { Fireworks, PATTERNS, type Pattern } from './fireworks';
import { Confetti } from './confetti';
import { Streamers } from './streamers';
import { Sparks, outlineOf, type Outline } from './sparks';
import { NAV_H, Tracker } from './tracker';

// ---------------------------------------------------------------------------
// Runs every New Year effect in one animation loop, over three canvases:
//   back  - behind the page's content: fireworks and their light
//   front - over the content, under the header: confetti, streamers, sparks
//   nav   - a strip over the header, so confetti can lie on the logo and links
// None of them take clicks. Everything is thrown away on destroy().
// ---------------------------------------------------------------------------

export interface EngineConfig { settings: NewYearSettings; light: boolean; calm: number }
type Canvases = { back: HTMLCanvasElement; front: HTMLCanvasElement; nav: HTMLCanvasElement };

/** Buttons that spark: the site's call-to-action buttons, not form or admin controls. */
const SPARKLY = '.btn-primary, .btn-secondary, [data-sparkle]';
const NOT_SPARKLY = 'form, [role="dialog"], [disabled], [aria-disabled="true"]';
/** Any button: a click on it sparks its outline too. */
const BUTTON = `button, [role="button"], input[type="submit"], input[type="button"], ${SPARKLY}`;
/** Things people use or select: holding the mouse down here never lights a sparkler. */
const IN_USE = 'a, button, input, select, textarea, label, summary, img, video, canvas, iframe, svg, nav, form, table, pre, [role], [tabindex], [contenteditable], [draggable="true"]';
/** Clicks here are left alone. */
const NO_FX = '[role="dialog"], [data-no-fx]';
/** Hold the button this long for a sparkler; anything shorter is a click. */
const HOLD_MS = 220;
const DOUBLE_MS = 450;

/** Every page has its own engine. What's in the air when you follow a link carries on in the next one. */
let handover: { at: number; sparks: Sparks; falling: Confetti['falling'] } | null = null;

export const SHOW_SECONDS = 11;

export class Engine {
  readonly world: World;
  readonly fireworks: Fireworks;
  readonly confetti: Confetti;
  readonly streamers: Streamers;
  readonly tracker: Tracker;
  readonly sparks: Sparks;
  /** For the test panel. */
  readonly stats = { fps: 60, work: 0 };
  /** Test panel: stop effects from starting by themselves. */
  ambient = true;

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
  /** The button under the cursor, and how far round it the fuse has burnt. */
  private hover: { o: Outline; d: number } | null = null;
  /** The left button is down. */
  private press: { x: number; y: number; at: number; free: boolean } | null = null;
  /** The held sparkler is burning. */
  private lit = false;
  /** That press was a sparkler, so its click isn't also an explosion. */
  private wasLit = false;
  /** Where the mouse went down, to tell a click from a drag. */
  private from = { x: 0, y: 0, mouse: false };
  private tap = { x: 0, y: 0, at: -9999, burst: 0, pair: false };
  /** The cart, sign-in or another dialog is open. */
  private covered = false;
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
    this.sparks = new Sparks(this.world);
    if (handover && performance.now() - handover.at < 1500) {
      this.sparks.adopt(handover.sparks);
      this.confetti.falling = handover.falling;
    }
    handover = null;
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
    on(document, 'pointerdown', this.onDown);
    // Letting go, or the browser taking over (dragging a picture, a menu, another window).
    for (const t of ['pointerup', 'pointercancel', 'dragstart', 'contextmenu']) on(document, t, this.release);
    on(window, 'blur', this.release);
    if (!document.hidden) this.start();
  }

  destroy() {
    this.stop();
    handover = { at: performance.now(), sparks: this.sparks, falling: this.confetti.falling.filter((p) => p.age < 3).map((p) => ({ ...p, skip: null })) };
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
  private stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.release(); }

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
    if (this.press && !(e.buttons & 1)) this.release(); // let go outside the window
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
    if (t === (this.hover?.o.el ?? null)) return;
    this.hover = t && !t.closest(NOT_SPARKLY) ? { o: outlineOf(t), d: rand(0, 400) } : null;
  };

  // Everything below only watches: clicks, drags and selections carry on as if this wasn't here.

  /** Bare page: nothing to use, and no words right here to select. */
  private bare(el: Element) {
    return this.root.contains(el) && !el.closest(IN_USE) && !el.closest(NO_FX) && getComputedStyle(el).cursor !== 'pointer'
      && ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
  }

  private onDown = (e: PointerEvent) => {
    this.wasLit = false;
    this.release();
    this.from = { x: e.clientX, y: e.clientY, mouse: e.pointerType !== 'touch' };
    if (e.button !== 0 || !e.isPrimary || e.pointerType === 'touch') return;
    this.press = { x: e.clientX, y: e.clientY, at: performance.now(), free: e.target instanceof Element && this.bare(e.target) };
    this.pointer(e.clientX, e.clientY, false);
  };

  private release = () => { this.press = null; this.burn(false); };

  /** While a sparkler burns, waving it about doesn't select the page it passes over. Dragging over text never lights one, so that still selects. */
  private burn(on: boolean) {
    if (on === this.lit) return;
    this.lit = on;
    const s = document.documentElement.style;
    for (const k of ['user-select', '-webkit-user-select']) { if (on) s.setProperty(k, 'none'); else s.removeProperty(k); }
  }

  /** The sparkler in a held-down cursor. */
  private sparkler(now: number, dt: number, x0: number, y0: number) {
    const p = this.press, m = this.mouse;
    if (!p?.free || !this.world.fx.holdSparkle || this.covered) { this.burn(false); return; }
    if (!this.lit) {
      if (now - p.at < HOLD_MS) return;
      // They're selecting text instead.
      if (window.getSelection()?.isCollapsed === false) { p.free = false; return; }
      this.wasLit = true;
      this.burn(true);
    }
    this.sparks.hold(x0, y0, m.x, m.y, dt);
  }

  /** The fuse running round the button under the cursor. */
  private fuse(dt: number) {
    const h = this.hover;
    if (!h) return;
    if (!h.o.el.isConnected) { this.hover = null; return; }
    if (!this.world.fx.sparklers || this.covered) return;
    const step = 260 * dt;
    h.d += step;
    this.sparks.fuse(h.o, h.d, step, dt);
  }

  private onClick = (e: MouseEvent) => {
    const el = e.target instanceof Element ? e.target : null;
    if (!el || e.button !== 0 || this.covered || el.closest(NO_FX)) return;
    const { fx } = this.world;
    const button = el.closest(BUTTON);
    // Pressed with the keyboard, or by a script: there's no "where".
    if (!e.detail) { if (button && fx.interactive && el === document.activeElement) this.sparks.rim(outlineOf(button)); return; }
    if (this.wasLit) { this.wasLit = false; return; }
    const x = e.clientX, y = e.clientY, now = performance.now(), last = this.tap;
    if (this.from.mouse && Math.hypot(x - this.from.x, y - this.from.y) > 8) return; // dragged, or selected some text
    const near = Math.hypot(x - last.x, y - last.y) < 24;
    if (near && now - last.at < 30) return; // a label passing its click on to its box

    // The second click of a pair turns into the big one, and the first one's makes way.
    const pair = near && !last.pair && now - last.at < DOUBLE_MS && fx.doubleClick && !el.closest('.glass') && this.bare(el);
    this.tap = { x, y, at: now, burst: 0, pair };
    if (pair) { this.sparks.hush(last.burst); this.bigBang(x, y); return; }
    if (!fx.interactive) return;
    const o = button ? outlineOf(button) : null;
    this.tap.burst = this.pop(x, y, o?.color);
    if (o) this.sparks.rim(o);
  };

  /** A click's explosion. */
  pop(x: number, y: number, color?: string) {
    const calm = this.world.calm < 1 ? 0.7 : 1;
    this.scatter(x, y, rand(7, 12) * calm, 340);
    return this.sparks.explode(x, y, calm, calm, color);
  }

  /** A double click's: a bigger one, then two small ones off to the sides. */
  bigBang(x: number, y: number) {
    this.sparks.explode(x, y, 1.65, 2.1);
    this.scatter(x, y, rand(26, 34), 560);
    const side = Math.random() < 0.5 ? 1 : -1;
    [side, -side].forEach((s, i) => this.later(0.2 + i * 0.13, () => {
      const x2 = x + s * rand(55, 105), y2 = y - rand(15, 85);
      this.sparks.explode(x2, y2, 0.85, 0.7);
      this.scatter(x2, y2, rand(5, 8), 320);
    }));
  }

  private scatter(x: number, y: number, n: number, speed: number) {
    const { fx, p, mobile, quality } = this.world;
    if (fx.clickConfetti) this.confetti.burst(x, y, Math.max(2, Math.round(n * Math.min(1.5, p.clickCount) * (mobile ? 0.5 : 1) * quality)), speed);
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
    this.covered = dialog;
    if (dialog) this.release();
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

    // A light breeze that wanders, with a gust now and then.
    w.wind = w.p.wind * (Math.sin(w.t * 0.23) * 14 + Math.sin(w.t * 0.61 + 2) * 9 + Math.max(0, Math.sin(w.t * 0.11) - 0.8) * 260 * Math.sin(w.t * 0.05));

    if (this.queue.length) {
      const due = this.queue.filter((q) => q.at <= w.t);
      if (due.length) { this.queue = this.queue.filter((q) => q.at > w.t); due.forEach((q) => q.run()); }
    }
    this.spawnAmbient(dt);
    this.tracker.update(now, w.h);
    this.streamers.follow();

    this.sparks.begin();
    const m = this.mouse, x0 = m.fx, y0 = m.fy;
    if (m.moved) {
      m.moved = false;
      const k = 0.55;
      m.vx += ((m.x - m.fx) / dt - m.vx) * k; m.vy += ((m.y - m.fy) / dt - m.vy) * k;
      if (w.fx.cursor) {
        const force = w.p.cursorForce * (m.touch ? 0.6 : 1);
        this.confetti.sweep(m.fx, m.fy, m.x, m.y, m.vx, m.vy, force);
        this.streamers.sweep(m.fx, m.fy, m.x, m.y, m.vx, m.vy, force);
      }
      // Not while something's being dragged or selected.
      const speed = Math.hypot(m.vx, m.vy);
      if (w.fx.cursorTrail && !m.touch && !this.press && !this.suspended && speed > 40) {
        this.sparks.trail(m.fx, m.fy, m.x, m.y, m.vx, m.vy, (0.035 + Math.min(0.075, speed / 22000)) * w.calm);
      }
      m.fx = m.x; m.fy = m.y;
    }
    this.sparkler(now, dt, x0, y0);
    this.fuse(dt);

    this.fireworks.update(dt);
    this.confetti.update(dt);
    this.streamers.update(dt);
    this.sparks.update(dt);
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
    this.sparks.draw(front);
    nav.setTransform(d, 0, 0, d, 0, 0);
    nav.clearRect(0, 0, w.w, NAV_H);
    this.confetti.draw(nav, d, true);
    this.sparks.draw(nav, NAV_H + 20);
  }
}
