// Piece grid + jigsaw shapes. Shapes are only visual (the server snaps by grid position), so each
// browser rebuilds them from the room's seed.

export function rotV(x: number, y: number, r: number): [number, number] {
  switch (r & 3) {
    case 0: return [x, y];
    case 1: return [-y, x];
    case 2: return [-x, -y];
    default: return [y, -x];
  }
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Every piece count the slider can offer for a picture of this aspect ratio (w / h). */
export function gridOptions(aspect: number, max = 1500, min = 4) {
  const seen = new Map<number, { cols: number; rows: number; count: number }>();
  for (let cols = 2; cols <= 80; cols++) {
    const rows = Math.max(2, Math.round(cols / aspect));
    if (rows > 80) continue;
    const count = cols * rows;
    const pieceAspect = aspect * rows / cols;
    if (count < min || count > max || pieceAspect < 0.6 || pieceAspect > 1.66) continue;
    if (!seen.has(count)) seen.set(count, { cols, rows, count });
  }
  return [...seen.values()].sort((a, b) => a.count - b.count);
}

interface Edge { flip: number; a: number; b: number; c: number; d: number; e: number }

type Seg = [number, number, number, number, number, number]; // cubic: c1x c1y c2x c2y x y

/**
 * Builds a Path2D per piece in piece-local world units: (0,0) is the top-left of the piece's cell.
 * Tabs reach out about 0.32 × the edge length, so sprites need a pad of `padFor()`.
 */
export function buildPiecePaths(cols: number, rows: number, pw: number, ph: number, seed: number, distinct: boolean) {
  const rnd = mulberry32(seed);
  const t = 0.1, j = distinct ? 0.05 : 0;
  const mk = (): Edge => ({
    flip: rnd() < 0.5 ? 1 : -1,
    a: (rnd() * 2 - 1) * j, b: (rnd() * 2 - 1) * j, c: (rnd() * 2 - 1) * j, d: (rnd() * 2 - 1) * j, e: (rnd() * 2 - 1) * j,
  });
  // H[r][c]: edge between row r-1 and r (r = 1..rows-1), left→right. V[r][c]: between col c-1 and c, top→bottom.
  const H: Edge[][] = [], V: Edge[][] = [];
  for (let r = 0; r < rows; r++) { H.push([]); V.push([]); for (let c = 0; c < cols; c++) { H[r].push(mk()); V[r].push(mk()); } }

  // Segments of one edge from P along unit u (length L), perpendicular n = (-u.y, u.x)
  const edgeSegs = (px: number, py: number, ux: number, uy: number, L: number, e: Edge): Seg[] => {
    const nx = -uy, ny = ux;
    const P = (l: number, w: number): [number, number] => [px + ux * l * L + nx * w * e.flip * L, py + uy * l * L + ny * w * e.flip * L];
    const pts = [
      P(0.2, e.a), P(0.5 + e.b + e.d, -t + e.c), P(0.5 - t + e.b, t + e.c),
      P(0.5 - 2 * t + e.b - e.d, 3 * t + e.c), P(0.5 + 2 * t + e.b - e.d, 3 * t + e.c), P(0.5 + t + e.b, t + e.c),
      P(0.5 + e.b + e.d, -t + e.c), P(0.8, e.e), P(1, 0),
    ];
    return [
      [...pts[0], ...pts[1], ...pts[2]] as Seg,
      [...pts[3], ...pts[4], ...pts[5]] as Seg,
      [...pts[6], ...pts[7], ...pts[8]] as Seg,
    ];
  };
  // Reverse a run of segments that started at `start`
  const reverse = (segs: Seg[], start: [number, number]): Seg[] => {
    const out: Seg[] = [];
    for (let i = segs.length - 1; i >= 0; i--) {
      const s = segs[i];
      const prevEnd: [number, number] = i > 0 ? [segs[i - 1][4], segs[i - 1][5]] : start;
      out.push([s[2], s[3], s[0], s[1], prevEnd[0], prevEnd[1]]);
    }
    return out;
  };

  const paths: Path2D[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ox = c * pw, oy = r * ph;
      const p = new Path2D();
      const add = (segs: Seg[]) => { for (const s of segs) p.bezierCurveTo(s[0] - ox, s[1] - oy, s[2] - ox, s[3] - oy, s[4] - ox, s[5] - oy); };
      p.moveTo(0, 0);
      // top
      if (r === 0) p.lineTo(pw, 0); else add(edgeSegs(ox, oy, 1, 0, pw, H[r][c]));
      // right
      if (c === cols - 1) p.lineTo(pw, ph); else add(edgeSegs(ox + pw, oy, 0, 1, ph, V[r][c + 1]));
      // bottom (reverse of the edge below, which runs left→right)
      if (r === rows - 1) p.lineTo(0, ph); else add(reverse(edgeSegs(ox, oy + ph, 1, 0, pw, H[r + 1][c]), [ox, oy + ph]));
      // left (reverse of the edge on the left, which runs top→bottom)
      if (c === 0) p.lineTo(0, 0); else add(reverse(edgeSegs(ox, oy, 0, 1, ph, V[r][c]), [ox, oy]));
      p.closePath();
      paths.push(p);
    }
  }
  return paths;
}

export function padFor(pw: number, ph: number) { return Math.max(pw, ph) * 0.42; }

export function isEdgePiece(p: number, cols: number, rows: number) {
  const c = p % cols, r = Math.floor(p / cols);
  return c === 0 || r === 0 || c === cols - 1 || r === rows - 1;
}
