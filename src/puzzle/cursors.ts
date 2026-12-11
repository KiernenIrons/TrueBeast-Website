// Player cursors: plain arrows, emoji cursors and animated ones, all drawn on a canvas.

export type CursorAnim = 'none' | 'rainbow' | 'spin' | 'pulse' | 'bounce' | 'flicker' | 'float' | 'sparkle' | 'wobble' | 'comet' | 'wiggle' | 'glow' | 'orbit';

export interface CursorDef {
  id: string;
  name: string;
  kind: 'arrow' | 'emoji' | 'logo';
  glyph?: string;
  anim: CursorAnim;
  animated: boolean;
  /** free = everyone, member = signed-in TrueBeast accounts only */
  tier: 'free' | 'member';
}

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
export const CURSORS: CursorDef[] = RAW.map(c => ({ ...c, tier: FREE_CURSOR_IDS.includes(c.id) ? 'free' : 'member' }));
export const MEMBER_CURSOR_COUNT = CURSORS.filter(c => c.tier === 'member').length;

export const CURSOR_MAP = new Map(CURSORS.map(c => [c.id, c]));
export function cursorDef(id: string) { return CURSOR_MAP.get(id) || CURSORS[0]; }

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
export function drawCursor(ctx: CanvasRenderingContext2D, def: CursorDef, x: number, y: number, size: number, t: number, color: string, trail?: TrailPoint[], still = false) {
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
  ctx.translate(x, y);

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
