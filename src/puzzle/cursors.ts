// Player cursors. Since Dec 2026 the current set is uploaded pictures (Admin → Puzzles → Cursors, served by the
// puzzle server as /api/puzzle-cursors): kind 'image', a strip of frames drawn by their hotspot. The older drawn
// cursors below are "legacy": hidden from the picker, but still drawn for anyone using them, and accounts keep
// the ones they picked.
import { useSyncExternalStore } from 'react';
import { PUZZLE_API } from './api';

export type CursorAnim = 'none' | 'rainbow' | 'spin' | 'pulse' | 'bounce' | 'flicker' | 'float' | 'sparkle' | 'wobble' | 'comet' | 'wiggle' | 'glow' | 'orbit';

export interface CursorDef {
  id: string;
  name: string;
  kind: 'arrow' | 'emoji' | 'logo' | 'image';
  glyph?: string;
  anim: CursorAnim;
  animated: boolean;
  /** free = everyone; member = an old drawn cursor accounts unlocked; pick = spend a cursor pick;
   *  christmas = one free per signed-in account each Christmas (Dec 1 to Jan 6) */
  tier: 'free' | 'member' | 'pick' | 'christmas';
  /** old drawn cursors: not offered in the picker any more */
  legacy?: boolean;
  img?: ImageCursor;
}
/** An uploaded cursor: file = PNG strip of `frames` frames, each fw x fh; hot = hotspot in frame pixels; size = drawn height in CSS px at size 1. */
export interface ImageCursor { id: string; name: string; file: string; fw: number; fh: number; frames: number; delays: number[]; hot: [number, number]; size: number; tier: 'free' | 'pick' | 'christmas'; hidden: boolean }

/** Cursors everyone can use. A free account unlocks ONE other cursor of the player's choice (super admin: all). Keep in sync with FREE_CURSORS in discord-bot/puzzles.js. */
export const FREE_CURSOR_IDS = ['arrow', 'arrow-outline', 'watermelon', 'frog', 'fox', 'cat', 'dog', 'pizza', 'donut', 'puzzle', 'rainbow'];

type Raw = Omit<CursorDef, 'tier'>;
const E = (id: string, name: string, glyph: string, anim: CursorAnim = 'none'): Raw => ({ id, name, kind: 'emoji', glyph, anim, animated: anim !== 'none' });

const RAW: Raw[] = [
  { id: 'arrow', name: 'Classic', kind: 'arrow', anim: 'none', animated: false },
  { id: 'arrow-outline', name: 'Outline', kind: 'arrow', anim: 'none', animated: false },
  { id: 'tb', name: 'TrueBeast', kind: 'logo', anim: 'none', animated: false },
  E('watermelon', 'Watermelon', '🍉'), E('frog', 'Frog', '🐸'), E('fox', 'Fox', '🦊'), E('cat', 'Cat', '🐱'),
  E('dog', 'Dog', '🐶'), E('pizza', 'Pizza', '🍕'), E('donut', 'Donut', '🍩'), E('taco', 'Taco', '🌮'),
  E('gem', 'Gem', '💎'), E('controller', 'Controller', '🎮'), E('alien', 'Space invader', '👾'), E('unicorn', 'Unicorn', '🦄'),
  E('octopus', 'Octopus', '🐙'), E('cactus', 'Cactus', '🌵'), E('mushroom', 'Mushroom', '🍄'), E('puzzle', 'Puzzle piece', '🧩'),
  E('bolt', 'Lightning', '⚡'), E('moon', 'Moon', '🌙'), E('crown', 'Crown', '👑'), E('skull', 'Skull', '💀'),
  E('snowman', 'Snowman', '⛄'), E('tree', 'Christmas tree', '🎄'), E('penguin', 'Penguin', '🐧'), E('duck', 'Duck', '🦆'),
  // Animated
  { id: 'rainbow', name: 'Rainbow arrow', kind: 'arrow', anim: 'rainbow', animated: true },
  { id: 'sparkle', name: 'Sparkle arrow', kind: 'arrow', anim: 'sparkle', animated: true },
  { id: 'comet', name: 'Comet trail', kind: 'arrow', anim: 'comet', animated: true },
  { id: 'tb-glow', name: 'TrueBeast glow', kind: 'logo', anim: 'glow', animated: true },
  E('star-spin', 'Spinning star', '⭐', 'spin'),
  E('heart-beat', 'Heartbeat', '❤️', 'pulse'),
  E('frog-hop', 'Hopping frog', '🐸', 'bounce'),
  E('fire', 'Flame', '🔥', 'flicker'),
  E('ghost', 'Ghost', '👻', 'float'),
  E('ufo', 'UFO', '🛸', 'wobble'),
  E('party', 'Party', '🎉', 'wiggle'),
  E('planet', 'Orbiting moon', '🪐', 'orbit'),
  E('snowflake', 'Snowflake', '❄️', 'spin'),
  E('rocket', 'Rocket', '🚀', 'comet'),
  E('wave', 'Waving hand', '👋', 'wiggle'),
  E('bee', 'Buzzing bee', '🐝', 'wobble'),
];
/** The old drawn cursors. 'arrow' (Classic) stays in the picker as the plain default. */
export const LEGACY_CURSORS: CursorDef[] = RAW.map(c => ({ ...c, tier: FREE_CURSOR_IDS.includes(c.id) ? 'free' : 'member', legacy: c.id !== 'arrow' }));

// ── Uploaded cursors (from the puzzle server) ───────────────────────────────
export interface XmasWindow { open: boolean; from: number; to: number }
let imageDefs: CursorDef[] = [];
let xmas: XmasWindow = { open: false, from: 0, to: 0 };
let CURSOR_MAP = new Map<string, CursorDef>(LEGACY_CURSORS.map(c => [c.id, c]));
const clisteners = new Set<() => void>();
let cursorsFetched = false;
export function cursorDef(id: string) { return CURSOR_MAP.get(id) || LEGACY_CURSORS[0]; }
/** Every cursor known (uploaded first, then the old drawn ones). */
export function allCursors() { return [...imageDefs, ...LEGACY_CURSORS]; }
export function imageCursors() { return imageDefs; }
export function xmasWindow() { return xmas; }
/** Christmas cursors can be claimed now and at least one is up. */
export function xmasOffered() { return xmas.open && imageDefs.some(c => c.tier === 'christmas' && !c.img!.hidden); }
export function onCursorsChange(l: () => void) { clisteners.add(l); return () => { clisteners.delete(l); }; }
let version = 0;
clisteners.add(() => { version++; });
/** Re-render when the uploaded cursor list (or one of its pictures) arrives; fetches it the first time. Returns a version number. */
export function useCursorList() {
  loadCursorList();
  return useSyncExternalStore(onCursorsChange, () => version, () => version);
}
let editing = false; // the admin page is showing its unsaved list: a late server reply mustn't replace it
/** Replace the uploaded cursor list (server reply, live push, or the admin editing: draft = true). */
export function setCursorList(list: ImageCursor[], win?: XmasWindow, draft = false) {
  if (draft) editing = true;
  imageDefs = list.map(c => ({ id: c.id, name: c.name, kind: 'image' as const, anim: 'none' as const, animated: c.frames > 1, tier: c.tier, img: c }));
  if (win) xmas = win;
  CURSOR_MAP = new Map([...LEGACY_CURSORS, ...imageDefs].map(c => [c.id, c]));
  for (const c of imageDefs) cursorImage(c.img!);
  clisteners.forEach(l => l());
}
/** Fetch the uploaded cursors once per page load. */
export function loadCursorList() {
  if (cursorsFetched) return; cursorsFetched = true;
  fetch(PUZZLE_API + '/api/puzzle-cursors').then(r => r.ok ? r.json() : null)
    .then(d => { if (d?.cursors && !editing) setCursorList(d.cursors, d.xmas); }).catch(() => { cursorsFetched = false; });
}
const imgCache = new Map<string, HTMLImageElement>();
export function cursorImageUrl(file: string) { return `${PUZZLE_API}/api/puzzles/cursors/${file}`; }
/** The cursor's frame strip, or null while it loads (listeners are told when it arrives). */
export function cursorImage(c: ImageCursor) {
  let im = imgCache.get(c.file);
  if (!im) {
    im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => clisteners.forEach(l => l());
    im.src = c.file.startsWith('data:') || c.file.startsWith('blob:') ? c.file : cursorImageUrl(c.file);
    imgCache.set(c.file, im);
  }
  return im.complete && im.naturalWidth ? im : null;
}
/** Which frame of an uploaded cursor shows at time t (ms). */
function frameAt(c: ImageCursor, t: number) {
  if (c.frames <= 1) return 0;
  const total = c.delays.reduce((a, b) => a + b, 0) || c.frames * 100;
  let k = t % total;
  for (let i = 0; i < c.frames; i++) { k -= c.delays[i] || 100; if (k < 0) return i; }
  return 0;
}
// scratch canvas for the darker "pressed" copy of an uploaded cursor's frame
let shadeCv: HTMLCanvasElement | null = null;
/** Draw an uploaded cursor with its hotspot at (0, 0) of an already-translated context; dark = the pressed look. */
function drawImageCursor(ctx: CanvasRenderingContext2D, c: ImageCursor, size: number, t: number, dark = false) {
  const im = cursorImage(c);
  const k = (c.size * size) / Math.max(c.fw, c.fh);
  if (!im) { arrowPath(ctx, size * 1.15); ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fill(); return; }
  const f = frameAt(c, t);
  let src: CanvasImageSource = im, sx = f * c.fw;
  if (dark) { // the frame with a dark wash over its own pixels only
    if (!shadeCv) shadeCv = document.createElement('canvas');
    if (shadeCv.width < c.fw || shadeCv.height < c.fh) { shadeCv.width = Math.max(shadeCv.width, c.fw); shadeCv.height = Math.max(shadeCv.height, c.fh); }
    const x = shadeCv.getContext('2d')!;
    x.clearRect(0, 0, c.fw, c.fh); x.globalCompositeOperation = 'source-over';
    x.drawImage(im, sx, 0, c.fw, c.fh, 0, 0, c.fw, c.fh);
    x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(0,0,0,0.28)'; x.fillRect(0, 0, c.fw, c.fh);
    x.globalCompositeOperation = 'source-over';
    src = shadeCv; sx = 0;
  }
  // Pixel-perfect: draw in real screen pixels at a whole-number scale (1x, 2x, 3x...) so every art pixel comes
  // out the same size and the outline stays sharp. (At 28px a 24px cursor is 1.17x: some pixels 1 wide, some 2.)
  const m = ctx.getTransform(), dev = Math.hypot(m.a, m.b) || 1, want = k * dev;
  // smaller than its art: small pixel art still snaps to 1x down to 0.75 (so a slightly smaller remote cursor stays sharp),
  // big detailed pictures are scaled down smoothly
  if (want < (Math.max(c.fw, c.fh) <= 48 ? 0.75 : 0.98)) {
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, sx, 0, c.fw, c.fh, -c.hot[0] * k, -c.hot[1] * k, c.fw * k, c.fh * k);
    return;
  }
  let n = Math.max(1, Math.round(want));
  if (dark && n >= 3) n -= 1; // pressed: one step smaller, still pixel-perfect (at 1x-2x only the darkening shows)
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, Math.round(m.e), Math.round(m.f));
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, sx, 0, c.fw, c.fh, -c.hot[0] * n, -c.hot[1] * n, c.fw * n, c.fh * n);
  ctx.restore();
}

/** Click state for a cursor: down = held right now; at = when the last press started (performance.now ms). */
export interface PressState { down: boolean; at: number }
/** How long the little ring at the tip lasts after a press (ms). */
export const PRESS_RING_MS = 320;
/** Size a cursor shrinks to while pressed, towards its tip. */
const PRESS_SCALE = 0.84;

// Emoji and logo images are rendered once into small canvases
const glyphCache = new Map<string, HTMLCanvasElement>();
function glyphCanvas(glyph: string) {
  let c = glyphCache.get(glyph);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 72;
    const x = c.getContext('2d')!;
    x.font = '56px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(glyph, 36, 40);
    glyphCache.set(glyph, c);
  }
  return c;
}
let logo: HTMLImageElement | null = null;
function logoImg() {
  if (!logo) { logo = new Image(); logo.src = '/assets/logos/tb.png'; }
  return logo.complete && logo.naturalWidth ? logo : null;
}

function arrowPath(ctx: CanvasRenderingContext2D, s: number) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 17 * s);
  ctx.lineTo(4.4 * s, 13 * s);
  ctx.lineTo(7.6 * s, 20 * s);
  ctx.lineTo(10.4 * s, 18.8 * s);
  ctx.lineTo(7.3 * s, 12 * s);
  ctx.lineTo(13 * s, 12 * s);
  ctx.closePath();
}

export interface TrailPoint { x: number; y: number; t: number }

/**
 * Draws a cursor with its hotspot at (x, y), in CSS pixels on an already-scaled context.
 * size 1 ≈ a normal 20px system cursor. t = ms timestamp for animations.
 */
export function drawCursor(ctx: CanvasRenderingContext2D, def: CursorDef, x: number, y: number, size: number, t: number, color: string, trail?: TrailPoint[], still = false, press?: PressState) {
  const time = still ? 0 : t;
  ctx.save();
  if ((def.anim === 'comet') && trail && trail.length > 1) {
    for (let i = 0; i < trail.length; i++) {
      const p = trail[i];
      const k = i / trail.length;
      ctx.globalAlpha = k * 0.5;
      ctx.fillStyle = def.kind === 'arrow' ? color : '#ffb347';
      ctx.beginPath(); ctx.arc(p.x + 3 * size, p.y + 6 * size, (1 + k * 4) * size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  { // the tip on a whole screen pixel, so edges don't land between pixels and blur
    const m = ctx.getTransform(), s = Math.hypot(m.a, m.b) || 1;
    x = Math.round(x * s) / s; y = Math.round(y * s) / s;
  }
  ctx.translate(x, y);
  // pressed: a ring pops out of the tip, and the cursor squeezes in towards its tip (and darkens) while held
  if (press?.at) {
    const k = (t - press.at) / PRESS_RING_MS;
    if (k >= 0 && k < 1) {
      const a = ctx.globalAlpha;
      ctx.globalAlpha = a * (1 - k) * 0.9; ctx.lineWidth = 2 * size * (1 - k * 0.5); ctx.strokeStyle = color;
      ctx.beginPath(); ctx.arc(0, 0, (3 + 11 * Math.sqrt(k)) * size, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = a;
    }
  }
  const down = !!press?.down;
  if (down && def.kind !== 'image') ctx.scale(PRESS_SCALE, PRESS_SCALE); // pictures handle it themselves (pixel-perfect)

  if (def.kind === 'image' && def.img) {
    drawImageCursor(ctx, def.img, size, time, down);
    ctx.restore();
    return;
  }
  if (def.kind === 'arrow') {
    const s = size * 1.15;
    let fill = color;
    if (def.anim === 'rainbow') fill = `hsl(${(time / 8) % 360} 95% 60%)`;
    if (def.id === 'arrow-outline') {
      arrowPath(ctx, s);
      ctx.lineWidth = 2.2 * size; ctx.strokeStyle = '#000'; ctx.stroke();
      ctx.lineWidth = 1.2 * size; ctx.strokeStyle = color; ctx.stroke();
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 3 * size; ctx.shadowOffsetY = 1 * size;
      arrowPath(ctx, s);
      ctx.fillStyle = fill; ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 1.4 * size; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.stroke();
    }
    if (def.anim === 'sparkle') {
      for (let i = 0; i < 4; i++) {
        const a = time / 500 + i * Math.PI / 2;
        const r = (11 + Math.sin(time / 300 + i) * 3) * size;
        const sx = 6 * size + Math.cos(a) * r, sy = 9 * size + Math.sin(a) * r;
        const sz = (1.8 + Math.sin(time / 150 + i * 2) * 1.2) * size;
        ctx.fillStyle = i % 2 ? '#fff6a8' : '#ffffff';
        ctx.beginPath();
        ctx.moveTo(sx, sy - sz * 2); ctx.lineTo(sx + sz * 0.5, sy - sz * 0.5); ctx.lineTo(sx + sz * 2, sy);
        ctx.lineTo(sx + sz * 0.5, sy + sz * 0.5); ctx.lineTo(sx, sy + sz * 2); ctx.lineTo(sx - sz * 0.5, sy + sz * 0.5);
        ctx.lineTo(sx - sz * 2, sy); ctx.lineTo(sx - sz * 0.5, sy - sz * 0.5); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  // Emoji / logo: centred a bit below-right of the hotspot so the pointer tip stays visible
  const base = 26 * size;
  let sc = 1, rot = 0, dx = 0, dy = 0, alpha = 1;
  switch (def.anim) {
    case 'spin': rot = time / 400; break;
    case 'pulse': { const k = (time % 900) / 900; sc = 1 + (k < 0.15 ? Math.sin(k / 0.15 * Math.PI) * 0.25 : k < 0.35 ? Math.sin((k - 0.15) / 0.2 * Math.PI) * 0.15 : 0); break; }
    case 'bounce': dy = -Math.abs(Math.sin(time / 220)) * 9 * size; sc = 1 + (Math.abs(Math.sin(time / 220)) < 0.12 ? -0.08 : 0); break;
    case 'flicker': sc = 1 + Math.sin(time / 60) * 0.05 + Math.sin(time / 37) * 0.04; rot = Math.sin(time / 90) * 0.06; break;
    case 'float': dy = Math.sin(time / 400) * 4 * size; alpha = 0.75 + Math.sin(time / 600) * 0.2; break;
    case 'wobble': rot = Math.sin(time / 180) * 0.25; dx = Math.sin(time / 260) * 2 * size; break;
    case 'wiggle': rot = Math.sin(time / 110) * 0.3; break;
    case 'glow': sc = 1 + Math.sin(time / 300) * 0.06; break;
    case 'comet': rot = -0.6; break;
  }
  const cx = 12 * size + dx, cy = 14 * size + dy;
  ctx.globalAlpha = alpha;
  // small pointer dot at the hotspot so others see exactly where you are
  ctx.fillStyle = color; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(0, 0, 2.6 * size, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(sc, sc);
  if (def.kind === 'logo') {
    const img = logoImg();
    if (def.anim === 'glow') { ctx.shadowColor = color; ctx.shadowBlur = (10 + Math.sin(time / 300) * 6) * size; }
    if (img) {
      const h = base * 1.05, w = h * (img.naturalWidth / img.naturalHeight);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
    } else {
      ctx.fillStyle = color; ctx.fillRect(-base / 2, -base / 2, base, base);
    }
  } else if (def.glyph) {
    ctx.drawImage(glyphCanvas(def.glyph), -base / 2, -base / 2, base, base);
    if (def.anim === 'orbit') {
      const a = time / 350;
      ctx.drawImage(glyphCanvas('🌕'), Math.cos(a) * base * 0.62 - base * 0.14, Math.sin(a) * base * 0.32 - base * 0.14, base * 0.28, base * 0.28);
    }
  }
  ctx.restore();
}
