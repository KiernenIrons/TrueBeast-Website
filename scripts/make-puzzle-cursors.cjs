// Draws TrueBeast's own pixel-art puzzle cursors (Dec 2026) into discord-bot/puzzle-cursors/:
// one PNG frame strip per cursor + cursors.json. The puzzle server seeds them on first start
// (when /data/puzzles/cursors.json doesn't exist yet); after that Admin → Puzzles → Cursors manages them.
// Run: node scripts/make-puzzle-cursors.cjs   (uses the bot's @napi-rs/canvas)
'use strict';
const path = require('path');
const fs = require('fs');
const { createCanvas } = require(path.join(__dirname, '../discord-bot/node_modules/@napi-rs/canvas'));

const N = 24; // art grid (pixels); stored 1:1, drawn crisp at any size
const OUT = path.join(__dirname, '../discord-bot/puzzle-cursors');
fs.mkdirSync(OUT, { recursive: true });

// ── shape helpers ───────────────────────────────────────────────────────────
const ARROW = [[2, 2], [2, 18.6], [6.2, 14.6], [9.2, 20.6], [11.9, 19.4], [8.9, 13.4], [14.6, 13.4]];
function inPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const grid = () => Array.from({ length: N }, () => new Array(N).fill(false));
function arrowMask() { const m = grid(); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) m[y][x] = inPoly(x + 0.5, y + 0.5, ARROW); return m; }
function circleMask(cx, cy, r) { const m = grid(); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) m[y][x] = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r; return m; }
function rectMask(x0, y0, x1, y1) { const m = grid(); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (x >= 0 && y >= 0 && x < N && y < N) m[y][x] = true; return m; }
const union = (...ms) => { const m = grid(); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) m[y][x] = ms.some(k => k[y][x]); return m; };
const at = (m, x, y) => x >= 0 && y >= 0 && x < N && y < N && m[y][x];
const n4 = (m, x, y) => at(m, x - 1, y) || at(m, x + 1, y) || at(m, x, y - 1) || at(m, x, y + 1);
const n8 = (m, x, y) => n4(m, x, y) || at(m, x - 1, y - 1) || at(m, x + 1, y - 1) || at(m, x - 1, y + 1) || at(m, x + 1, y + 1);
/** inner edge of a shape (its own pixels touching the outside) */
const edge = (m, x, y) => m[y][x] && (!at(m, x - 1, y) || !at(m, x + 1, y) || !at(m, x, y - 1) || !at(m, x, y + 1));

const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const mix = (a, b, k) => { const A = hex(a), B = hex(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
const hsl = (h, s, l) => { // -> #rrggbb
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const f = (n) => { const k = (n + h / 30) % 12; const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(c * 255).toString(16).padStart(2, '0'); };
  return '#' + f(0) + f(8) + f(4);
};
// a fixed pseudo-random number per pixel (so dithering/stars don't change between runs)
const rnd = (x, y, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/**
 * Renders a cursor: body = shape mask; paint(x, y, t, info) colours each body pixel (info.edge = on the inner edge).
 * Around the body: a dark outline. light = an optional second ring outside it (Neon's glow); Kiernen had the
 * white outer outline removed (Dec 2026). Files end in B (the second version) so browsers don't keep the old ones.
 */
function makeCursor({ file, frames, delay, body, paint, extra, dark = '#1c1020', light = null }) {
  file = file.replace(/\.png$/, 'B.png');
  const strip = createCanvas(N * frames, N), c = strip.getContext('2d');
  const outline = grid(), outer = grid();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!body[y][x] && n8(body, x, y)) outline[y][x] = true;
  const inner = union(body, outline);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!inner[y][x] && n4(inner, x, y)) outer[y][x] = true;
  for (let t = 0; t < frames; t++) {
    const ox = t * N;
    const put = (x, y, col) => { if (!col) return; c.fillStyle = col; c.fillRect(ox + x, y, 1, 1); };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (outer[y][x]) put(x, y, typeof light === 'function' ? light(x, y, t) : light);
      else if (outline[y][x]) put(x, y, typeof dark === 'function' ? dark(x, y, t) : dark);
      else if (body[y][x]) put(x, y, paint(x, y, t, { edge: edge(body, x, y) }));
    }
    if (extra) extra(put, t);
  }
  fs.writeFileSync(path.join(OUT, file), strip.toBuffer('image/png'));
  return { file, fw: N, fh: N, frames, delays: Array.isArray(delay) ? delay : new Array(frames).fill(delay), hot: [2, 2] };
}

const A = arrowMask();
const inArrow = (x, y) => at(A, x, y) && !edge(A, x, y);
const list = [];
const add = (id, name, tier, spec) => list.push({ id, name, tier, size: 28, hidden: false, ...makeCursor(spec) });

// ── Christmas ───────────────────────────────────────────────────────────────
{ // tree with twinkling lights
  const lights = [[4, 6], [5, 10], [3, 13], [7, 13], [9, 11], [4, 16], [11, 12], [6, 8]].filter(([x, y]) => inArrow(x, y));
  const cols = ['#ff3b4e', '#ffd23f', '#3fd4ff', '#ff6fd8', '#ffffff'];
  add('cTreeLights01', 'Twinkly tree', 'christmas', {
    file: 'TreeLights01.png', frames: 6, delay: 260, body: A,
    paint: (x, y, t, { edge }) => {
      if (edge) return (x + y + t) % 6 === 0 ? '#fff6c8' : '#e7b53a';
      const li = lights.findIndex(([lx, ly]) => lx === x && ly === y);
      if (li >= 0) { const on = (li + t) % 3 !== 0; return on ? cols[(li + Math.floor(t / 2)) % cols.length] : mix(cols[li % cols.length], '#0b3d22', 0.6); }
      return (x + y) % 2 ? '#1f7a43' : '#17623a';
    },
  });
}
{ // wrapped present with a bow
  // a bow: two loops either side of a knot, with ribbon tails
  const pts = [[12, 3], [13, 3], [11, 4], [12, 4], [13, 4], [14, 4], [11, 5], [12, 5], [13, 5], [14, 5], [12, 6], [13, 6],
    [17, 3], [18, 3], [16, 4], [17, 4], [18, 4], [19, 4], [16, 5], [17, 5], [18, 5], [19, 5], [17, 6], [18, 6],
    [15, 4], [15, 5], [15, 6], [14, 7], [13, 8], [16, 7], [17, 8]];
  const bow = grid(); for (const [x, y] of pts) bow[y][x] = true;
  const loopHole = (x, y) => (x === 12 && y === 5) || (x === 18 && y === 5);
  add('cPresent0001', 'Present', 'christmas', {
    file: 'Present0001.png', frames: 4, delay: 300, body: union(A, bow),
    paint: (x, y, t) => {
      if (at(bow, x, y)) return x === 15 && y <= 6 ? '#c98a12' : loopHole(x, y) ? '#b97a0e' : (x + y + t) % 4 === 0 ? '#fff3b0' : '#ffc928';
      if (x === 5 || x === 6 || y === 10 || y === 11) return (x + y) % 6 === t % 6 || (x + y) % 6 === (t + 3) % 6 ? '#fff3b0' : '#ffc928';
      return (Math.floor(x / 2) + Math.floor(y / 2)) % 2 ? '#e2263a' : '#b5162b';
    },
  });
}
{ // snow globe with falling snow
  const globe = circleMask(17.5, 6.5, 4.6), base = rectMask(14, 11, 21, 12);
  const flakes = Array.from({ length: 9 }, (_, i) => [Math.floor(rnd(i, 7) * N), Math.floor(rnd(i, 3) * N)]);
  const snowAt = (x, y, t) => flakes.some(([fx, fy], i) => fx === x && (fy + t + i) % N === y);
  add('cSnowGlobe01', 'Snow globe', 'christmas', {
    file: 'SnowGlobe01.png', frames: 12, delay: 140, body: union(A, globe, base),
    paint: (x, y, t, { edge }) => {
      if (at(base, x, y) && !at(globe, x, y)) return y === 11 ? '#c81e3a' : '#ffd23f';
      if (at(globe, x, y)) {
        if (x >= 16 && x <= 18 && y >= 6 && y <= 8) return y === 6 ? '#ffffff' : x === 17 && y === 8 ? '#5a2a10' : '#c0303a'; // tiny house
        if (snowAt(x, y, t)) return '#ffffff';
        return edge ? '#bfeaff' : y > 8 ? '#e9f6ff' : '#3a7fd0';
      }
      if (edge) return '#8fd3ff';
      if (snowAt(x, y, t)) return '#ffffff';
      return mix('#1d3f8a', '#0c1a45', y / N);
    },
  });
}
add('cCandyCane01', 'Candy cane', 'christmas', {
  file: 'CandyCane01.png', frames: 6, delay: 110, body: A, dark: '#5a0b18',
  paint: (x, y, t) => ((x + y - t + 60) % 6) < 3 ? '#e8233d' : '#fff4f4',
});

// ── Pick (costs a cursor pick) ──────────────────────────────────────────────
add('cAurora00001', 'Aurora', 'pick', {
  file: 'Aurora00001.png', frames: 12, delay: 110, body: A,
  paint: (x, y, t) => {
    const v = Math.sin(x * 0.55 + y * 0.35 + t * (Math.PI * 2 / 12)) + Math.sin(y * 0.6 - t * (Math.PI * 2 / 12));
    return v > 1.1 ? '#7dffd8' : v > 0.4 ? '#36d6b0' : v > -0.3 ? '#7b4cf0' : v > -1 ? '#3b2a9a' : '#141238';
  },
});
{
  const stars = Array.from({ length: 40 }, (_, i) => [2 + Math.floor(rnd(i, 11) * 12), 3 + Math.floor(rnd(i, 5) * 17)]).filter(([x, y]) => inArrow(x, y)).slice(0, 9);
  add('cGalaxy00001', 'Galaxy', 'pick', {
    file: 'Galaxy00001.png', frames: 8, delay: 150, body: A,
    paint: (x, y, t) => {
      const si = stars.findIndex(([sx, sy]) => sx === x && sy === y);
      if (si >= 0) return (si + t) % 4 === 0 ? '#ffffff' : (si + t) % 4 === 2 ? '#8f7bff' : '#e8e0ff';
      const neb = Math.sin(x * 0.6 + y * 0.25 + 1) + Math.cos(y * 0.5 - x * 0.2) + rnd(x, y) * 0.6;
      return neb > 1.5 ? '#ff7ac8' : neb > 1 ? '#c2409a' : neb > 0.4 ? '#6b2fb0' : neb > -0.4 ? '#34186e' : '#170a33';
    },
  });
}
add('cLava0000001', 'Lava', 'pick', {
  file: 'Lava0000001.png', frames: 10, delay: 110, body: A, dark: '#2a0705',
  paint: (x, y, t) => {
    const v = Math.sin(x * 0.8 + t * 0.63) + Math.sin(y * 0.55 - t * 0.63 * 1.4) + rnd(x, y) * 0.4;
    return v > 1.3 ? '#fff07a' : v > 0.6 ? '#ffae2b' : v > -0.2 ? '#f0561d' : v > -1 ? '#b3200f' : '#6e0f08';
  },
});
add('cGoldShine01', 'Gold', 'pick', {
  file: 'GoldShine01.png', frames: 16, delay: [...new Array(12).fill(55), 400, 400, 400, 400], body: A, dark: '#4a2f05',
  paint: (x, y, t, { edge }) => {
    const d = x + y - t * 3 + 4;
    if (t < 12 && d >= 0 && d <= 1) return '#ffffff';
    if (t < 12 && (d === -1 || d === 2)) return '#fff2b8';
    return edge ? '#ffe27a' : mix('#ffd23f', '#b8760d', y / N);
  },
});
add('cRainbow0001', 'Rainbow', 'pick', {
  file: 'Rainbow0001.png', frames: 12, delay: 80, body: A,
  paint: (x, y, t) => hsl((x + y) * 16 - t * 30, 90, 58),
});
add('cNeon0000001', 'Neon', 'pick', {
  file: 'Neon0000001.png', frames: 12, delay: 90, body: A, dark: '#07040c',
  light: (x, y, t) => hsl(t * 30 + (x + y) * 6, 100, 72),
  paint: (x, y, t, { edge }) => edge ? hsl(t * 30 + (x + y) * 6, 100, 60) : '#120a1e',
});
{
  const sparkles = [[4, 7], [6, 12], [3, 15], [9, 14], [5, 5]];
  add('cFrost000001', 'Frost', 'pick', {
    file: 'Frost000001.png', frames: 8, delay: 170, body: A, dark: '#14365a',
    paint: (x, y, t, { edge }) => {
      const si = sparkles.findIndex(([sx, sy]) => sx === x && sy === y);
      if (si >= 0 && (si + t) % 4 === 0) return '#ffffff';
      if (edge) return '#e6f8ff';
      return rnd(x, y) > 0.82 ? '#d4f1ff' : mix('#9fe0ff', '#4a9fe0', y / N);
    },
  });
}
{
  const bubbles = [[4, 0], [6, 7], [3, 13], [8, 4], [5, 18]];
  add('cSlime000001', 'Slime', 'pick', {
    file: 'Slime000001.png', frames: 10, delay: 120, body: A, dark: '#0f3a10',
    paint: (x, y, t, { edge }) => {
      if (bubbles.some(([bx, by]) => bx === x && ((by - t * 2) % 22 + 22) % 22 === y)) return '#eaffc2';
      if (edge) return '#b6ff5c';
      return (x + y) % 2 ? '#62d62a' : '#4fbf1f';
    },
  });
}

// ── Free for everyone ───────────────────────────────────────────────────────
add('cTBOrange001', 'TrueBeast orange', 'free', {
  file: 'TBOrange001.png', frames: 1, delay: 100, body: A,
  paint: (x, y, t, { edge }) => edge && x <= 3 ? '#ffc199' : mix('#ff9a52', '#e0611d', y / N),
});
add('cSnowWhite01', 'Snow white', 'free', {
  file: 'SnowWhite01.png', frames: 1, delay: 100, body: A,
  paint: (x, y) => mix('#ffffff', '#c9c2d6', y / N),
});
add('cMidnight001', 'Midnight', 'free', {
  file: 'Midnight001.png', frames: 1, delay: 100, body: A, dark: '#000000',
  paint: (x, y, t, { edge }) => edge && x <= 3 ? '#4a3a5a' : mix('#2a2033', '#0d0912', y / N),
});
add('cBubblegum01', 'Bubblegum', 'free', {
  file: 'Bubblegum01.png', frames: 1, delay: 100, body: A, dark: '#5a1240',
  paint: (x, y, t, { edge }) => edge && x <= 3 ? '#ffd6ef' : mix('#ff8fd0', '#e0479f', y / N),
});

fs.writeFileSync(path.join(OUT, 'cursors.json'), JSON.stringify(list, null, 1));
console.log(`${list.length} cursors -> ${OUT}`);
