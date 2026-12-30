import { BIN, clippingFrame, imageShaped, surfaceProfile, type Kind } from '@/components/effects/surfaces';
import type { Piece } from './confetti';

// Which things on the page confetti can land on, and where they are. The page
// is only measured when something could have moved (scroll, resize, a hover
// animation, new content), not every frame.

const TARGETS = [
  'main h1', 'main h2', 'main h3', 'main img', 'main .glass:not(input, textarea, select, button)',
  'main .btn-primary', 'main .btn-secondary', 'main .tb-media', 'main .tb-thumb', 'main .tb-row', 'main .tb-discord',
  'main [data-snow]', 'footer [data-snow]',
].join(',');
/** The header bar: logo, links and buttons, but not its menus. */
const NAV_TARGETS = '[data-fx-nav] img, [data-fx-nav] a, [data-fx-nav] button';

export const NAV_H = 64;

export interface Surf {
  el: Element;
  /** What to measure: the element, or the rounded frame that clips a photo. */
  box: Element;
  kind: Kind;
  nav: boolean;
  /** Small lettering: only a few little pieces, so it stays readable. */
  small: boolean;
  x: number; y: number; w: number; h: number;
  base: Float32Array | null;
  pile: Float32Array;
  pieces: Piece[];
  /** Pieces came or went: stack them again. */
  dirty: boolean;
  /** Corners in use by a streamer: left, right. */
  hung: [boolean, boolean];
}

const EMPTY = new Float32Array(0);

const HAS_CHECK = 'checkVisibility' in Element.prototype;
function visible(el: Element) {
  // Older browsers don't have it.
  return !HAS_CHECK || el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
}

export class Tracker {
  private all = new Map<Element, Surf>();
  /** On screen, or nearly. */
  near: Surf[] = [];
  private scrollY = window.scrollY;
  private needRefresh = true;
  private lastRefresh = 0;
  private measureUntil = 0;
  private off: (() => void)[] = [];

  constructor(private root: HTMLElement, private onGone: (s: Surf) => void) {
    const refresh = () => { this.needRefresh = true; };
    const on = (t: EventTarget, type: string, fn: (e: Event) => void) => {
      t.addEventListener(type, fn, { capture: true, passive: true });
      this.off.push(() => t.removeEventListener(type, fn, { capture: true }));
    };
    on(window, 'resize', refresh);
    on(document, 'load', refresh); // pictures
    on(document, 'transitionrun', () => { this.measureUntil = performance.now() + 600; });
    on(document, 'scroll', () => { this.measureUntil = Math.max(this.measureUntil, performance.now() + 60); });
    if ('fonts' in document) on(document.fonts, 'loadingdone', refresh);
    const mo = new MutationObserver((list) => {
      if (list.some((m) => !(m.target instanceof Element ? m.target : m.target.parentElement)?.closest('[data-fx-ignore]'))) refresh();
    });
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    const ro = new ResizeObserver(refresh);
    ro.observe(root);
    this.off.push(() => mo.disconnect(), () => ro.disconnect());
  }

  destroy() { this.off.forEach((f) => f()); this.all.clear(); this.near = []; }
  get surfaces() { return this.all.values(); }

  private refresh() {
    const found = new Map<Element, Surf>();
    const add = (el: Element, nav: boolean) => {
      if (!visible(el)) return;
      const old = this.all.get(el);
      if (old) { found.set(el, old); return; }
      const img = el instanceof HTMLImageElement;
      // In the header, links and plain buttons are just their words: there's no box to see.
      const isText = /^H[1-3]$/.test(el.tagName) || (nav && !img && !el.matches('.btn-primary, .btn-secondary'));
      if (nav && isText && !el.textContent?.trim()) return;
      const kind: Kind = isText ? 'text' : img ? 'img' : 'box';
      found.set(el, { el, box: el, kind, nav, small: isText && parseFloat(getComputedStyle(el).fontSize) < 28, x: 0, y: 0, w: 0, h: 0, base: null, pile: EMPTY, pieces: [], dirty: false, hung: [false, false] });
    };
    this.root.querySelectorAll(TARGETS).forEach((el) => add(el, false));
    this.root.querySelectorAll(NAV_TARGETS).forEach((el) => {
      // The logo's link and icon-only links are just wrappers; the logo itself is what you see.
      if (el.tagName === 'A' && el.querySelector('img')) return;
      add(el, true);
    });
    for (const [el, s] of this.all) if (!found.has(el)) this.onGone(s);
    this.all = found;
    for (const s of found.values()) this.place(s);
  }

  private place(s: Surf) {
    const r = s.box.getBoundingClientRect();
    s.x = r.left; s.y = r.top; s.w = r.width; s.h = r.height;
  }

  /** The shape of its top edge. Cheap when nothing changed (surfaceProfile caches). */
  private shape(s: Surf) {
    let prof: Float32Array;
    if (s.w < 24 || s.h < 8) prof = EMPTY;
    else {
      prof = surfaceProfile({ el: s.box, kind: s.box === s.el ? s.kind : 'box', clip: null }, s.box.getBoundingClientRect());
      if (s.kind === 'img' && s.box === s.el && !imageShaped(s.el)) {
        const frame = clippingFrame(s.el);
        if (frame) {
          // A photo in a rounded frame: the frame's edge is what you see.
          if (this.all.has(frame)) prof = EMPTY;
          else { s.box = frame; this.place(s); this.shape(s); return; }
        }
      }
    }
    if (prof !== s.base) {
      s.base = prof;
      s.pile = new Float32Array(prof.length);
      s.dirty = true;
    }
  }

  update(now: number, h: number) {
    const dy = window.scrollY - this.scrollY;
    let measure = now < this.measureUntil;
    if (dy) {
      this.scrollY += dy;
      for (const s of this.all.values()) if (!s.nav) s.y -= dy;
      measure = true;
    }
    const since = now - this.lastRefresh;
    if ((this.needRefresh && since > 300) || since > 2500) {
      this.needRefresh = false;
      this.lastRefresh = now;
      this.refresh();
      measure = true;
    }
    if (!measure) return;
    this.near = [];
    let fresh = 0;
    for (const s of this.all.values()) {
      if (s.y > h + 260 || s.y + s.h < -120 || !s.w) continue;
      if (!s.el.isConnected) { this.needRefresh = true; continue; }
      this.place(s);
      // Reading letter shapes costs a millisecond or so: a few per frame.
      if (!s.base && ++fresh > 5) { this.measureUntil = now + 60; continue; }
      this.shape(s);
      if (s.base?.length) this.near.push(s);
    }
  }
}

/** Top-of-surface height at screen x, or Infinity over a gap. */
export function topAt(s: Surf, x: number): number {
  const i = Math.floor((x - s.x) / BIN);
  return s.base && i >= 0 && i < s.base.length ? s.y + s.base[i] - s.pile[i] : Infinity;
}
