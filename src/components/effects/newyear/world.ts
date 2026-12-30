import type { NewYearEffectToggles, NewYearParams } from '@/lib/newYearSettings';

// Shared by every New Year effect: the state of the screen this frame, the
// palette and small helpers. Units are px and seconds throughout.

export interface World {
  w: number;
  h: number;
  /** Seconds since the engine started. */
  t: number;
  light: boolean;
  mobile: boolean;
  /** 0.2 to 1: drops when the page can't keep up. */
  quality: number;
  /** 1 on normal pages, lower on pages with forms. */
  calm: number;
  /** Air movement in px/s, changes slowly. */
  wind: number;
  p: NewYearParams;
  fx: NewYearEffectToggles;
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export const GOLD = 0, CHAMPAGNE = 1, COPPER = 2, ROSE = 3, SILVER = 4;
const DARK_THEME = ['#FFD700', '#F7E7CE', '#CD854D', '#DB7198', '#FFFFFF'];
// The same metals, deep enough to show on the light theme's warm white page.
const LIGHT_THEME = ['#DDA200', '#CFA468', '#B9692C', '#CC4F7E', '#A79DB4'];
export const palette = (light: boolean) => (light ? LIGHT_THEME : DARK_THEME);

type RGB = [number, number, number];
export const hexRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const mix = (a: RGB, b: RGB, k: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`;

/** Shades of one colour, dark side → full colour → glint. Made once, so no strings are built per frame. */
export const SHADES = 12;
export function shadeRamp(hex: string): string[] {
  const c = hexRgb(hex);
  return Array.from({ length: SHADES }, (_, i) => {
    const k = i / (SHADES - 1);
    // The dark side goes warm (bronze under the gold), not towards olive or grey.
    return k < 0.7 ? mix([c[0] * 0.62, c[1] * 0.43, c[2] * (hex === '#FFFFFF' ? 0.66 : 0.36)], c, k / 0.7) : mix(c, [255, 255, 255], ((k - 0.7) / 0.3) * 0.85);
  });
}
const ramps = { dark: DARK_THEME.map(shadeRamp), light: LIGHT_THEME.map(shadeRamp) };
export const shades = (light: boolean) => (light ? ramps.light : ramps.dark);

/** Soft round glow, drawn once per colour and stamped. */
const glows = new Map<string, HTMLCanvasElement>();
export function glowSprite(hex: string): HTMLCanvasElement {
  let c = glows.get(hex);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const [r, gr, b] = hexRgb(hex);
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let i = 0; i <= 8; i++) grad.addColorStop(i / 8, `rgba(${r},${gr},${b},${(1 - i / 8) ** 2.2})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  glows.set(hex, c);
  return c;
}
