/**
 * Puzzles: multiplayer jigsaw rooms for truebeast.io/games/puzzles.
 *
 * Runs inside the bot process on the recorder's HTTP server (port 8080, truebeast-beast-bot.fly.dev):
 *   HTTP  /api/puzzles…         lobby list, room summaries, create a room (image upload), images
 *         /api/puzzle-groups…   groups/communities (registered users)
 *   WS    /api/puzzle-ws        live rooms: cursors, piece moves, snapping, chat, moderation
 *
 * The server is the source of truth for piece positions. A "group" is a set of connected pieces with
 * one origin (x, y) = where the puzzle's top-left corner would be for that group, plus a rotation r
 * (quarter turns clockwise). Two neighbouring groups connect when they share a rotation and their
 * origins are within a small tolerance, so snapping is just comparing origins. The frame sits at the
 * origin (0, 0); a group that snaps there is "placed" and can't be moved again.
 *
 * Storage: <DATA_DIR>/puzzles/{rooms/<id>.json, img/<id>.jpg, img/<id>_t.jpg, groups.json} on the
 * Fly volume, saved every 15s and on shutdown (flushPuzzles). Idle rooms expire after 30 days,
 * finished ones 7 days after completion.
 *
 * Accounts: the site sends the Firebase ID token; Firebase Auth's REST lookup checks it (same as the
 * recorder's admin API). Guests can play unless a room is "registered users only" or group-only.
 */
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

let loadImage = null;
try { ({ loadImage } = require('@napi-rs/canvas')); } catch { /* optional: only used to verify uploads */ }

const DATA_DIR = process.env.RECORDINGS_DIR || (fs.existsSync('/data') ? '/data' : path.join(__dirname, 'data'));
const ROOT = path.join(DATA_DIR, 'puzzles');
const ROOM_DIR = path.join(ROOT, 'rooms');
const IMG_DIR = path.join(ROOT, 'img');
const GROUPS_FILE = path.join(ROOT, 'groups.json');
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY;
const ADMIN_EMAIL = 'kiernenyt@gmail.com';

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;
const MIN_PIECES = 4;
const MAX_PIECES = 1500;
const MAX_PLAYERS = 30;
const MAX_ROOMS = 400;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_IMAGE_SIDE = 4096;
const MAX_GIF_BYTES = 12 * 1024 * 1024; // animated puzzles keep the original GIF next to the still JPEG
const TICK_MS = 50;
const SAVE_MS = 15 * SEC;
const IDLE_EXPIRE = 30 * DAY;
const DONE_EXPIRE = 7 * DAY;
const UNTOUCHED_EXPIRE = 1 * HOUR;  // made but nobody ever moved a piece
const BARELY_EXPIRE = 3 * DAY;      // started but under BARELY_PROGRESS done
const BARELY_PROGRESS = 0.1;
const CHAT_KEEP = 150;
// Pocket size: 5 pieces, more for subscribers. Subscriptions aren't built yet (see TODO.md), so only the super admin gets the bigger pocket for now.
const POCKET_FREE = 5, POCKET_SUB = 20;
function isSubscriber(user) { return !!user?.admin; }
function pocketMax(c) { return isSubscriber(c.user) ? POCKET_SUB : POCKET_FREE; }
const HOLD_TIMEOUT = 90 * SEC;
const CREATE_PER_HOUR = 8;
// Cursors. The old drawn ones (src/puzzle/cursors.ts) are "legacy" since Dec 2026: hidden from the picker, but the
// free ones still work for anyone already using them and accounts keep the ones they picked (u.kept). The current
// cursors are uploaded pictures (Admin → Puzzles → Cursors, cursors.json): tier 'free' (everyone), 'pick' (spend a
// cursor pick) or 'christmas' (each signed-in account claims one free during XMAS season; theirs to keep).
const FREE_CURSORS = new Set(['arrow', 'arrow-outline', 'watermelon', 'frog', 'fox', 'cat', 'dog', 'pizza', 'donut', 'puzzle', 'rainbow']);
const CURSORS_FILE = path.join(ROOT, 'cursors.json');
const CURSOR_DIR = path.join(ROOT, 'cursors');
const CURSOR_TIERS = ['free', 'pick', 'christmas'];
let cursorList = []; // [{ id, name, file, fw, fh, frames, delays, hot: [x, y], size, tier, hidden }]
function cursorInfo(id) { return cursorList.find(c => c.id === id) || null; }
/** Christmas cursors can be claimed from Dec 1 to Jan 6 (UTC). Returns the season's year (the December), or null. */
function xmasSeason(now = Date.now()) {
    const d = new Date(now), m = d.getUTCMonth(), day = d.getUTCDate(), y = d.getUTCFullYear();
    if (m === 11) return y;
    if (m === 0 && day <= 6) return y - 1;
    return null;
}
function xmasWindow(now = Date.now()) {
    const s = xmasSeason(now);
    if (s !== null) return { open: true, season: s, from: Date.UTC(s, 11, 1), to: Date.UTC(s + 1, 0, 7) };
    const y = new Date(now).getUTCFullYear(); // Jan 7 to Nov 30: the next one is this year's December
    return { open: false, season: null, from: Date.UTC(y, 11, 1), to: Date.UTC(y + 1, 0, 7) };
}
const UNLOCKS_FILE = path.join(ROOT, 'unlocks.json');
// uid -> { cursors: [ids picked with picks], points, kept: [legacy ids from before Dec 2026, picks refunded], xmas: { <season>: id } }
const unlocks = new Map();
/** Every cursor an account may use (besides the free ones). */
function ownedCursors(u) { return [...(u.kept || []), ...u.cursors, ...Object.values(u.xmas || {})]; }
let unlocksDirty = false;
// Puzzle points: 1 per connection you make (piece to piece, or into the frame), plus a bonus for helping finish a
// puzzle. Every account starts with 1 cursor pick; points earn more at these totals, then one every 2500.
const PICK_AT = [300, 800, 1500, 2500, 4000, 6000];
function picksFor(points) {
    let n = 1;
    for (const at of PICK_AT) if (points >= at) n++;
    const last = PICK_AT[PICK_AT.length - 1];
    if (points >= last) n += Math.floor((points - last) / 2500);
    return n;
}
function nextPickAt(points) {
    for (const at of PICK_AT) if (points < at) return at;
    const last = PICK_AT[PICK_AT.length - 1];
    return last + (Math.floor((points - last) / 2500) + 1) * 2500;
}
function prevPickAt(points) {
    let prev = 0;
    for (const at of PICK_AT) if (points >= at) prev = at;
    const last = PICK_AT[PICK_AT.length - 1];
    if (points >= last) prev = last + Math.floor((points - last) / 2500) * 2500;
    return prev;
}
function unlockOf(uid) { return unlocks.get(uid) || { cursors: [], points: 0 }; }
function unlockView(user) {
    const u = unlockOf(user.uid);
    const w = xmasWindow();
    return {
        cursors: ownedCursors(u), spent: u.cursors.length, kept: u.kept || [], cursor: u.cursors[0] || null, points: u.points,
        picks: picksFor(u.points), next: nextPickAt(u.points), prev: prevPickAt(u.points), all: user.admin || undefined,
        xmas: { open: w.open, from: w.from, to: w.to, claimed: w.open ? (u.xmas?.[w.season] || null) : null },
    };
}
/** Give a signed-in player points; tells them live when it earns a new cursor pick. */
function addPoints(c, n, why) {
    if (!c.user || n <= 0) return;
    const u = unlocks.get(c.user.uid) || { cursors: [], points: 0 };
    const before = picksFor(u.points);
    u.points += n;
    unlocks.set(c.user.uid, u); unlocksDirty = true;
    const newPick = picksFor(u.points) > before;
    if (newPick || why) send(c.ws, { t: 'pts', ...unlockView(c.user), gained: n, why: why || undefined, newPick: newPick || undefined });
}
function allowedCursor(c, id) {
    const v = clean(id, 24) || 'arrow';
    if (FREE_CURSORS.has(v) || cursorInfo(v)?.tier === 'free') return v;
    if (c.user && (c.user.admin || ownedCursors(unlockOf(c.user.uid)).includes(v))) return v;
    return 'arrow';
}
// Stream links: one OBS overlay link per account that follows whichever puzzle the account last joined as a player
const STREAMS_FILE = path.join(ROOT, 'streams.json');
const streams = new Map();      // uid -> { key, room, name }
const streamKeys = new Map();   // key -> uid
let streamsDirty = false;
async function saveStreams() {
    streamsDirty = false;
    await fsp.writeFile(STREAMS_FILE + '.tmp', JSON.stringify(Object.fromEntries(streams)));
    await fsp.rename(STREAMS_FILE + '.tmp', STREAMS_FILE);
}
async function saveUnlocks() {
    unlocksDirty = false;
    await fsp.writeFile(UNLOCKS_FILE + '.tmp', JSON.stringify(Object.fromEntries(unlocks)));
    await fsp.rename(UNLOCKS_FILE + '.tmp', UNLOCKS_FILE);
}
// Puzzle history per account (site: Account → Puzzles): every puzzle a signed-in player joined, kept after the room
// expires. Expired rooms keep a copy of their thumb in hist/ so the list still has pictures.
const HISTORY_FILE = path.join(ROOT, 'history.json');
const HIST_DIR = path.join(ROOT, 'hist');
const HISTORY_KEEP = 300;          // per account, oldest dropped first
const history = new Map();         // uid -> { [roomId]: entry }
const inHistory = new Set();       // room ids someone has in their history
let historyDirty = false;
function histEntry(room, uid) {
    let h = history.get(uid);
    if (!h) history.set(uid, h = {});
    let e = h[room.id];
    if (!e) {
        const now = Date.now();
        e = h[room.id] = { name: room.name, pieces: pieceCount(room), hard: !!room.hard, mystery: !!room.mystery, anim: !!room.img.anim, owner: room.ownerUid === uid, first: now, last: now, c: 0, ms: 0, pct: 0, done: null, solve: null };
        inHistory.add(room.id);
        const ids = Object.keys(h);
        if (ids.length > HISTORY_KEEP) for (const id of ids.sort((a, b) => h[a].last - h[b].last).slice(0, ids.length - HISTORY_KEEP)) delete h[id];
    }
    historyDirty = true;
    return e;
}
/** Close off a player's visit: time played and how far the puzzle got. */
function histLeave(c) {
    if (!c.hist || !c.room) return;
    const now = Date.now();
    c.hist.ms += Math.max(0, now - (c.histAt || now)); c.histAt = now;
    c.hist.last = now; c.hist.pct = progressOf(c.room); historyDirty = true;
}
async function saveHistory() {
    historyDirty = false;
    await fsp.writeFile(HISTORY_FILE + '.tmp', JSON.stringify(Object.fromEntries(history)));
    await fsp.rename(HISTORY_FILE + '.tmp', HISTORY_FILE);
}

const rooms = new Map();        // id → room
const groups = new Map();       // id → community group
let groupsDirty = false;
let started = false;
let nextPid = 1;
const tokenCache = new Map();   // idToken → { user, until }
const createHits = new Map();   // ip → [ms…]

// ── Small helpers ────────────────────────────────────────────────────────────
const ALPHA = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function rid(n = 10) {
    let s = '';
    for (const b of crypto.randomBytes(n)) s += ALPHA[b % ALPHA.length];
    return s;
}
function safeEq(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
    const x = Buffer.from(a), y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function clean(s, max) { return String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max); }
function hexColor(c, fb) { return /^#[0-9a-fA-F]{6}$/.test(c || '') ? c.toLowerCase() : fb; }
function num(v, fb = 0) { const n = Number(v); return Number.isFinite(n) ? n : fb; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function r1(v) { return Math.round(v * 10) / 10; }
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function rotV(x, y, r) {
    switch (r & 3) { case 0: return [x, y]; case 1: return [-y, x]; case 2: return [-x, -y]; default: return [y, -x]; }
}

function sendJson(res, status, body, headers = {}) {
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json', 'Cache-Control': 'no-store', ...headers });
    res.end(data);
}
function readBody(req, limit) {
    return new Promise((resolve, reject) => {
        let size = 0; const chunks = [];
        req.on('data', c => {
            size += c.length;
            if (size > limit) { reject(new Error('too big')); req.destroy(); return; }
            chunks.push(c);
        });
        req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
        req.on('error', reject);
    });
}

// ── Accounts ────────────────────────────────────────────────────────────────
async function verifyToken(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 4096) return null;
    const hit = tokenCache.get(token);
    if (hit && hit.until > Date.now()) return hit.user;
    if (!FIREBASE_API_KEY) return null;
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: token }),
    }).catch(() => null);
    if (!res?.ok) return null;
    const u = (await res.json().catch(() => ({}))).users?.[0];
    if (!u?.localId) return null;
    const email = (u.email || '').toLowerCase();
    const user = { uid: u.localId, email, name: clean(u.displayName || email.split('@')[0] || 'Player', 24), admin: email === ADMIN_EMAIL };
    if (tokenCache.size > 3000) for (const [k, v] of tokenCache) if (v.until < Date.now()) tokenCache.delete(k);
    tokenCache.set(token, { user, until: Date.now() + 10 * MIN });
    return user;
}
function bearer(req) { return /^Bearer (\S{20,4096})$/.exec(req.headers.authorization || '')?.[1] || null; }

// ── Geometry ────────────────────────────────────────────────────────────────
function pieceCount(room) { return room.cols * room.rows; }
function isEdge(room, p) {
    const c = p % room.cols, r = Math.floor(p / room.cols);
    return c === 0 || r === 0 || c === room.cols - 1 || r === room.rows - 1;
}
function groupLocalCenter(room, g) {
    let sx = 0, sy = 0;
    for (const p of g.pieces) { sx += (p % room.cols + 0.5) * room.pw; sy += (Math.floor(p / room.cols) + 0.5) * room.ph; }
    return [sx / g.pieces.length, sy / g.pieces.length];
}
function groupCenter(room, g) {
    const [lx, ly] = groupLocalCenter(room, g);
    const [rx, ry] = rotV(lx, ly, g.r);
    return [g.x + rx, g.y + ry];
}
function setGroupCenter(room, g, X, Y) {
    const [lx, ly] = groupLocalCenter(room, g);
    const [rx, ry] = rotV(lx, ly, g.r);
    g.x = r1(X - rx); g.y = r1(Y - ry);
}
function insideFrame(room, g) {
    const [x, y] = groupCenter(room, g);
    return x > 0 && y > 0 && x < room.img.w && y < room.img.h;
}

// Cell centres in rings around the frame, clockwise from the top-left, inner ring first.
function ringCells(room, count, cell) {
    const W = room.img.w, H = room.img.h, m = cell * 0.7, out = [];
    for (let k = 0; out.length < count && k < 500; k++) {
        const L = -m - (k + 0.5) * cell, R = W + m + (k + 0.5) * cell;
        const T = -m - (k + 0.5) * cell, B = H + m + (k + 0.5) * cell;
        const nx = Math.max(1, Math.round((R - L) / cell)), ny = Math.max(1, Math.round((B - T) / cell));
        const sx = (R - L) / nx, sy = (B - T) / ny;
        for (let i = 0; i < nx; i++) out.push([L + i * sx, T, k]);
        for (let i = 0; i < ny; i++) out.push([R, T + i * sy, k]);
        for (let i = 0; i < nx; i++) out.push([R - i * sx, B, k]);
        for (let i = 0; i < ny; i++) out.push([L, B - i * sy, k]);
    }
    return out;
}
function cellSize(room, spacing = 1.55) { return Math.max(room.pw, room.ph) * spacing; }

// Movable loose groups (not placed, not held). which: 'outside' | 'all'
function looseGroups(room, which, singlesOnly) {
    const out = [];
    for (const g of room.groups.values()) {
        if (g.placed || g.held) continue;
        if (singlesOnly && g.pieces.length > 1) continue;
        if (which === 'outside' && insideFrame(room, g)) continue;
        out.push(g);
    }
    return out;
}

function scatter(room, list, randomRotate) {
    const cell = cellSize(room, 1.4);
    const cells = shuffle(ringCells(room, Math.ceil(list.length * 1.35) + 8, cell)).slice(0, list.length);
    // Random spots, then keep pieces away from the ones they really border (also used for the first deal)
    spreadNeighbours(room, list, cells, [[0, list.length]], cell);
    list.forEach((g, i) => {
        const [cx, cy] = cells[i];
        if (randomRotate && room.hard) g.r = Math.floor(Math.random() * 4);
        setGroupCenter(room, g, cx + (Math.random() - 0.5) * cell * 0.35, cy + (Math.random() - 0.5) * cell * 0.35);
    });
}

// Sorting must never give the answer away: within a bucket the order is random, then pieces that
// really belong together (including diagonals) are swapped apart so none ends up near its true neighbour.
// buckets: [[start, end), …] index ranges of `ordered` that may be swapped with each other.
function spreadNeighbours(room, ordered, cells, buckets, cell, strict = false) {
    const n = ordered.length;
    if (n < 3) return;
    const cols = room.cols, rows = room.rows;
    const at = new Map(ordered.map((g, i) => [g.pieces[0], i]));
    const bucketOf = new Int32Array(n);
    buckets.forEach(([s, e], b) => { for (let i = s; i < e; i++) bucketOf[i] = b; });
    const near = cell * 1.9;
    const clash = (i, slot) => { // would ordered[i] sitting in cells[slot] be close to one of its real neighbours?
        const p = ordered[i].pieces[0], c = p % cols, r = (p - c) / cols;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const x = c + dx, y = r + dy;
            if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
            const j = at.get(y * cols + x);
            if (j === undefined || j === i) continue;
            const a = cells[slot], b = cells[j];
            if (Math.hypot(a[0] - b[0], a[1] - b[1]) < near) return true;
        }
        return false;
    };
    const swap = (i, k) => {
        [ordered[i], ordered[k]] = [ordered[k], ordered[i]];
        at.set(ordered[i].pieces[0], i); at.set(ordered[k].pieces[0], k);
    };
    // Swap within the piece's own bucket first; if a bucket is too small to fix it, allow the next bucket over
    for (let pass = 0; pass < 16; pass++) {
        let bad = 0;
        const wide = pass >= 10 && !strict; // strict: never move a piece out of its bucket
        for (let i = 0; i < n; i++) {
            if (!clash(i, i)) continue;
            bad++;
            const b = bucketOf[i];
            const s = wide ? buckets[Math.max(0, b - 1)][0] : buckets[b][0];
            const e = wide ? buckets[Math.min(buckets.length - 1, b + 1)][1] : buckets[b][1];
            for (let t = 0; t < 40; t++) {
                const k = s + Math.floor(Math.random() * (e - s));
                if (k === i) continue;
                swap(i, k);
                if (!clash(i, i) && !clash(k, k)) break;
                swap(i, k);
            }
        }
        if (!bad) return;
    }
}

function organize(room, list) {
    // Neat rings round the frame, edge pieces mixed in with the rest, true neighbours kept apart
    const ordered = shuffle(list.slice());
    const cell = cellSize(room);
    const cells = ringCells(room, ordered.length, cell);
    spreadNeighbours(room, ordered, cells, [[0, ordered.length]], cell);
    ordered.forEach((g, i) => { const [cx, cy] = cells[i]; setGroupCenter(room, g, cx, cy); });
}

// Zones: edge pieces, then colour buckets (hue from the creator's browser), each in its own arc
function organizeZones(room, list) {
    const zoneOf = g => {
        const p = g.pieces[0];
        if (isEdge(room, p)) return 0;
        return 1 + (Array.isArray(room.zones) ? clamp(Math.round(num(room.zones[p], 0)), 0, 8) : 0);
    };
    const byZone = new Map();
    for (const g of list) { const z = zoneOf(g); (byZone.get(z) || byZone.set(z, []).get(z)).push(g); }
    const zoneKeys = [...byZone.keys()].sort((a, b) => a - b);
    const ordered = zoneKeys.flatMap(z => shuffle(byZone.get(z)));
    const buckets = []; let s = 0;
    for (const z of zoneKeys) { buckets.push([s, s + byZone.get(z).length]); s += byZone.get(z).length; }
    const cx = room.img.w / 2, cy = room.img.h / 2;
    const start = Math.atan2(-cy, -cx); // top-left corner direction
    const ang = ([x, y]) => { let a = Math.atan2(y - cy, x - cx) - start; while (a < 0) a += Math.PI * 2; return a; };
    const cell = cellSize(room);
    const cells = ringCells(room, ordered.length, cell).sort((a, b) => ang(a) - ang(b) || a[2] - b[2]);
    spreadNeighbours(room, ordered, cells, buckets, cell);
    ordered.forEach((g, i) => { const [x, y] = cells[i]; setGroupCenter(room, g, x, y); });
}

// Shapes: each piece's four sides (top, right, bottom, left) as 0 = flat, 1 = tab out (male), 2 = hole (female).
// Rebuilt from the room seed exactly the way src/puzzle/geometry.ts draws them (same RNG, same call order).
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0; a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function pieceSides(room) {
    if (room._sides) return room._sides;
    const { cols, rows } = room, rnd = mulberry32(room.seed);
    const H = new Int8Array(cols * rows), V = new Int8Array(cols * rows);
    for (let i = 0; i < cols * rows; i++) {
        H[i] = rnd() < 0.5 ? 1 : -1; for (let k = 0; k < 5; k++) rnd();
        V[i] = rnd() < 0.5 ? 1 : -1; for (let k = 0; k < 5; k++) rnd();
    }
    // H[r][c] flip +1 bulges down into row r; V[r][c] flip +1 bulges left into column c-1
    const out = new Uint8Array(cols * rows * 4);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const p = r * cols + c, o = p * 4;
        out[o] = r === 0 ? 0 : H[p] > 0 ? 2 : 1;
        out[o + 1] = c === cols - 1 ? 0 : V[p + 1] > 0 ? 2 : 1;
        out[o + 2] = r === rows - 1 ? 0 : H[p + cols] > 0 ? 1 : 2;
        out[o + 3] = c === 0 ? 0 : V[p] > 0 ? 1 : 2;
    }
    return (room._sides = out);
}
// The sides as the piece looks on the table right now (turned pieces in hard mode included)
function shapeKey(room, g) {
    const s = pieceSides(room), o = g.pieces[0] * 4, r = g.r & 3;
    let key = '';
    for (let d = 0; d < 4; d++) key += s[o + ((d - r + 4) & 3)];
    return key;
}

// Sort by shape: every loose piece with the same sides goes in its own block. Corners first, then edges,
// then the rest by how many tabs they have. Blocks go round the frame: along the top, right, bottom, left,
// then further out.
function organizeShapes(room, list) {
    const byShape = new Map();
    for (const g of list) { const k = shapeKey(room, g); (byShape.get(k) || byShape.set(k, []).get(k)).push(g); }
    const count = (k, ch) => k.split(ch).length - 1;
    const keys = [...byShape.keys()].sort((a, b) => count(b, '0') - count(a, '0') || count(b, '1') - count(a, '1') || a.localeCompare(b));
    const cell = cellSize(room, 1.3), gap = cell * 0.9;
    const W = room.img.w, Hh = room.img.h;
    let box = { L: -cell * 0.7, T: -cell * 0.7, R: W + cell * 0.7, B: Hh + cell * 0.7 };
    const ordered = [], cells = [], buckets = [];
    let side = 0, run = 0, thick = [0, 0, 0, 0], ki = 0;
    while (ki < keys.length) {
        const group = shuffle(byShape.get(keys[ki]));
        const n = group.length, across = Math.ceil(Math.sqrt(n)), deep = Math.ceil(n / across);
        const len = side % 2 === 0 ? box.R - box.L : box.B - box.T;
        const need = across * cell;
        if (run > 0 && run + need > len) { // this side is full: next side, or the next ring out
            side++; run = 0;
            if (side === 4) {
                box = { L: box.L - thick[3] - gap, T: box.T - thick[0] - gap, R: box.R + thick[1] + gap, B: box.B + thick[2] + gap };
                side = 0; thick = [0, 0, 0, 0];
            }
            continue;
        }
        const start = ordered.length;
        group.forEach((g, i) => {
            const a = (i % across + 0.5) * cell, d = (Math.floor(i / across) + 0.5) * cell; // along the side, away from the frame
            let x, y;
            if (side === 0) { x = box.L + run + a; y = box.T - d; }
            else if (side === 1) { x = box.R + d; y = box.T + run + a; }
            else if (side === 2) { x = box.R - run - a; y = box.B + d; }
            else { x = box.L - d; y = box.B - run - a; }
            ordered.push(g); cells.push([x, y]);
        });
        buckets.push([start, ordered.length]);
        thick[side] = Math.max(thick[side], deep * cell);
        run += need + gap;
        ki++;
    }
    spreadNeighbours(room, ordered, cells, buckets, cell, true);
    ordered.forEach((g, i) => { const [x, y] = cells[i]; setGroupCenter(room, g, x, y); });
}

// ── Rooms ───────────────────────────────────────────────────────────────────
function freshGroups(room) {
    room.groups = new Map();
    room.pieceGroup = new Int32Array(pieceCount(room));
    for (let i = 0; i < pieceCount(room); i++) {
        room.groups.set(i, { id: i, x: 0, y: 0, r: 0, placed: false, pieces: [i], held: 0, pocket: false, heldAt: 0 });
        room.pieceGroup[i] = i;
    }
    // Start tidied: rings round the frame in random order, true neighbours kept apart
    if (room.hard) for (const g of room.groups.values()) g.r = Math.floor(Math.random() * 4);
    organize(room, [...room.groups.values()]);
}

function progressOf(room) {
    const n = pieceCount(room);
    return n <= 1 ? 1 : (n - room.groups.size) / (n - 1);
}

function serializeGroups(room) {
    return [...room.groups.values()].map(g => [g.id, g.x, g.y, g.r, g.placed ? 1 : 0, g.pieces, g.held || 0, g.pocket ? 1 : 0]);
}

function roomToDisk(room) {
    return {
        v: 1, id: room.id, name: room.name, createdAt: room.createdAt, lastActive: room.lastActive,
        ownerUid: room.ownerUid, ownerName: room.ownerName, ownerKey: room.ownerKey, obsKey: room.obsKey,
        img: room.img, credit: room.credit, cols: room.cols, rows: room.rows, seed: room.seed,
        hard: room.hard, mystery: room.mystery, maxPlayers: room.maxPlayers, password: room.password,
        registeredOnly: room.registeredOnly, visibility: room.visibility, groupId: room.groupId,
        locked: room.locked, chatDisabled: room.chatDisabled, startedAt: room.startedAt, completedAt: room.completedAt,
        zones: room.zones, stats: room.stats, // chat is never saved (Kiernen, Dec 2026): it lasts while people are at the table rewarded: room.rewarded || [], members: [...room.members], banned: [...room.banned],
        groups: [...room.groups.values()].map(g => [g.id, g.x, g.y, g.r, g.placed ? 1 : 0, g.pieces]),
    };
}

function hydrate(d) {
    const room = {
        ...d, pw: d.img.w / d.cols, ph: d.img.h / d.rows,
        members: new Set(d.members || []), banned: new Set(d.banned || []),
        chat: [], stats: d.stats || {}, rewarded: d.rewarded || [], clients: new Map(),
        dirtyMoves: new Set(), dirtyCursors: new Set(), dirty: false, lastOrganize: 0,
    };
    room.groups = new Map();
    room.pieceGroup = new Int32Array(pieceCount(room));
    for (const [id, x, y, r, placed, pieces] of d.groups) {
        room.groups.set(id, { id, x, y, r, placed: !!placed, pieces, held: 0, pocket: false, heldAt: 0 });
        for (const p of pieces) room.pieceGroup[p] = id;
    }
    return room;
}

async function saveRoom(room) {
    room.dirty = false;
    const file = path.join(ROOM_DIR, `${room.id}.json`);
    await fsp.writeFile(file + '.tmp', JSON.stringify(roomToDisk(room)));
    await fsp.rename(file + '.tmp', file);
}

async function deleteRoom(room, reason) {
    for (const c of room.clients.values()) { histLeave(c); c.hist = null; send(c.ws, { t: 'gone', reason }); c.ws.close(4004, 'gone'); }
    // keep the thumb for people's puzzle history (a mystery picture only once it was solved)
    if (inHistory.has(room.id) && (!room.mystery || room.completedAt)) {
        await fsp.mkdir(HIST_DIR, { recursive: true }).catch(() => {});
        await fsp.copyFile(path.join(IMG_DIR, room.img.thumb), path.join(HIST_DIR, `${room.id}.jpg`)).catch(() => {});
    }
    const sub = subByRoom.get(room.id);
    if (sub) { subPieces(sub); subByRoom.delete(room.id); submitDirty = true; }
    rooms.delete(room.id);
    await fsp.rm(path.join(ROOM_DIR, `${room.id}.json`), { force: true }).catch(() => {});
    await fsp.rm(path.join(IMG_DIR, room.img.file), { force: true }).catch(() => {});
    await fsp.rm(path.join(IMG_DIR, room.img.thumb), { force: true }).catch(() => {});
    if (room.img.anim) await fsp.rm(path.join(IMG_DIR, room.img.anim.file), { force: true }).catch(() => {});
    await fsp.rm(path.join(IMG_DIR, `${room.id}_og.jpg`), { force: true }).catch(() => {});
}

// 1200x630 crop of a room's picture for link previews (Discord etc.), made once and kept.
let canvasLib = null;
try { canvasLib = require('@napi-rs/canvas'); } catch { /* no previews without it */ }
async function ogImage(room) {
    const file = path.join(IMG_DIR, `${room.id}_og.jpg`);
    if (await fsp.stat(file).catch(() => null)) return file;
    if (!canvasLib) return null;
    const im = await canvasLib.loadImage(await fsp.readFile(path.join(IMG_DIR, room.img.file)));
    const W = 1200, H = 630;
    const c = canvasLib.createCanvas(W, H);
    const ctx = c.getContext('2d');
    const s = Math.max(W / im.width, H / im.height);
    ctx.drawImage(im, (W - im.width * s) / 2, (H - im.height * s) / 2, im.width * s, im.height * s);
    await fsp.writeFile(file, await c.encode('jpeg', 82));
    return file;
}

function imgUrl(file) { return `/api/puzzles/img/${file}`; }

function publicMeta(room) {
    return {
        id: room.id, name: room.name, w: room.img.w, h: room.img.h, cols: room.cols, rows: room.rows, seed: room.seed,
        img: imgUrl(room.img.file), thumb: imgUrl(room.img.thumb), credit: room.credit || null,
        anim: room.img.anim ? { url: imgUrl(room.img.anim.file), crop: room.img.anim.crop, vivid: !!room.img.anim.vivid } : null,
        hard: room.hard, mystery: room.mystery, maxPlayers: room.maxPlayers, hasPassword: !!room.password,
        registeredOnly: room.registeredOnly, visibility: room.visibility, groupId: room.groupId || null,
        groupName: room.groupId ? groups.get(room.groupId)?.name || null : null,
        locked: room.locked, chatDisabled: room.chatDisabled, createdAt: room.createdAt,
        startedAt: room.startedAt, completedAt: room.completedAt, ownerName: room.ownerName,
    };
}
function ownerMeta(room) { return { ...publicMeta(room), password: room.password || '', obsKey: room.obsKey }; }

function playerCount(room) { let n = 0; for (const c of room.clients.values()) if (!c.spectator) n++; return n; }

function summary(room) {
    return {
        id: room.id, name: room.name, thumb: room.mystery ? null : imgUrl(room.img.thumb),
        pieces: pieceCount(room), cols: room.cols, rows: room.rows, players: playerCount(room),
        maxPlayers: room.maxPlayers, progress: progressOf(room), hard: room.hard, mystery: room.mystery,
        hasPassword: !!room.password, registeredOnly: room.registeredOnly, visibility: room.visibility,
        groupId: room.groupId || null, groupName: room.groupId ? groups.get(room.groupId)?.name || null : null,
        createdAt: room.createdAt, lastActive: room.lastActive, startedAt: room.startedAt,
        completedAt: room.completedAt, ownerName: room.ownerName, locked: room.locked,
        credit: room.credit || null,
        playerList: [...room.clients.values()].filter(c => !c.spectator).slice(0, 8).map(c => ({ name: c.name, color: c.color })),
    };
}

// Players are matched to their row by this id, not by name: two rows can share a name (Christian's guest row
// from before he signed in hid his account's 270 pieces, Dec 2026). Hashed so uids aren't sent to everyone.
function statId(key) { return crypto.createHash('sha256').update('stat:' + key).digest('hex').slice(0, 12); }
function statKeyOf(c) { return c.user ? 'u:' + c.user.uid : c.cid; }
function statsList(room) {
    return Object.entries(room.stats).filter(([, s]) => s.c > 0).sort((a, b) => b[1].c - a[1].c).slice(0, 50)
        .map(([k, s]) => ({ k: statId(k), name: s.name, color: s.color, c: s.c }));
}

// ── Groups / communities ────────────────────────────────────────────────────
function groupView(g, uid) {
    const member = uid ? g.members[uid] : null;
    return {
        id: g.id, name: g.name, description: g.description, emoji: g.emoji, color: g.color,
        visibility: g.visibility, createdAt: g.createdAt, ownerName: g.ownerName,
        memberCount: Object.keys(g.members).length,
        role: member ? member.role : null,
        code: member && (member.role === 'owner' || member.role === 'mod') ? g.code : undefined,
        members: (g.visibility === 'public' || member)
            ? Object.entries(g.members).map(([id, m]) => ({ uid: id, name: m.name, role: m.role, joinedAt: m.joinedAt })).sort((a, b) => a.joinedAt - b.joinedAt).slice(0, 300)
            : undefined,
    };
}
function isGroupMod(groupId, user) {
    if (!groupId || !user) return false;
    const g = groups.get(groupId);
    const m = g?.members[user.uid];
    return !!m && (m.role === 'owner' || m.role === 'mod');
}
function isGroupMember(groupId, user) { return !!(user && groups.get(groupId)?.members[user.uid]); }

async function saveGroups() {
    groupsDirty = false;
    await fsp.writeFile(GROUPS_FILE + '.tmp', JSON.stringify([...groups.values()]));
    await fsp.rename(GROUPS_FILE + '.tmp', GROUPS_FILE);
}

// ── HTTP ────────────────────────────────────────────────────────────────────
function clientIp(req) { return req.headers['fly-client-ip'] || req.socket.remoteAddress || '?'; }

// ── Admin dashboard (Admin → Puzzles on the site; super admin only) ─────────
// Gallery: the themes and pictures shown on the create page. gallery.json holds the whole list (themes with
// their pictures, in order); uploaded pictures live in gallery/<id>.jpg|gif with 360x240 thumbs in gallery/t/.
// Sounds: one recipe per action, used by every player (sounds.json). Rooms: list and delete any puzzle.
const GALLERY_DIR = path.join(ROOT, 'gallery');
const GALLERY_FILE = path.join(ROOT, 'gallery.json');
const SOUNDS_FILE = path.join(ROOT, 'sounds.json');
// Uploaded sound files (Admin → Puzzles → Sounds): the originals Kiernen uploads, plus the short "baked" WAV the
// admin page renders from the part he kept (trim, pitch, fades) — players only ever download the baked one.
const SFX_DIR = path.join(ROOT, 'sfx');
const SFX_FILE = path.join(ROOT, 'sfx.json');
const SFX_EXT = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'm4a', 'audio/flac': 'flac', 'audio/x-flac': 'flac' };
const SFX_TYPE = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', webm: 'audio/webm', m4a: 'audio/mp4', flac: 'audio/flac' };
const MAX_SFX_BYTES = 15 * 1024 * 1024;
let gallery = null, puzzleSounds = null, sfxLibrary = [];
// Submitted pictures (Kiernen, Dec 2026): every uploaded or linked picture someone makes a puzzle from (unless they
// untick "Suggest it for the gallery") is kept here for Admin → Puzzles → Submitted, where he adds it to a theme or
// removes it. Files: submitted/<id>.jpg|gif + submitted/t/<id>.jpg; the list is submitted.json. Ids are long and
// random because the pictures are served without sign-in (an <img> can't send a token); nothing lists them publicly.
const SUBMIT_DIR = path.join(ROOT, 'submitted');
const SUBMIT_FILE = path.join(ROOT, 'submitted.json');
const SUBMIT_MAX = 500;
let submitted = { items: [], seen: [] }; // seen = hashes of pictures already kept or removed, so repeats aren't re-added
// Each submission also keeps who played its puzzle (s.players, by stat key, with email for accounts) and a chat
// log (submitted/log/<id>.jsonl, one JSON line per message incl. joined/left notices), so Kiernen can see who used
// the picture and what was said. Only for rooms with a submission; players' own chat still isn't kept for them.
const SUBMIT_LOG_DIR = path.join(SUBMIT_DIR, 'log');
const SUBMIT_LOG_MAX = 5000, SUBMIT_PLAYERS_MAX = 300;
const subByRoom = new Map(); // room id -> submission item
let submitDirty = false;
const logChains = new Map();
function subLogFile(s) { return path.join(SUBMIT_LOG_DIR, s.id + '.jsonl'); }
function noteSubPlayer(room, c) {
    const s = subByRoom.get(room.id);
    if (!s || c.spectator) return;
    const pl = s.players || (s.players = {});
    const key = statKeyOf(c);
    if (!pl[key] && Object.keys(pl).length >= SUBMIT_PLAYERS_MAX) return;
    const p = pl[key] || (pl[key] = { first: Date.now(), pcs: 0 });
    // a guest who signed in: fold the guest entry into the account
    if (c.user && c.cid && pl[c.cid] && c.cid !== key) { p.first = Math.min(p.first, pl[c.cid].first); delete pl[c.cid]; }
    p.name = c.name; p.color = c.color; p.last = Date.now();
    p.uid = c.user?.uid || null; p.email = c.user?.email || null;
    submitDirty = true;
}
function logSubChat(room, msg, c) {
    const s = subByRoom.get(room.id);
    if (!s || (s.lines || 0) >= SUBMIT_LOG_MAX) return;
    s.lines = (s.lines || 0) + 1; submitDirty = true;
    const line = msg.sys ? { ts: msg.ts, sys: 1, text: msg.text } : { ts: msg.ts, n: msg.n, col: msg.col, text: msg.text, k: c ? statKeyOf(c) : null, v: msg.v || 0 };
    const prev = logChains.get(s.id) || Promise.resolve();
    const next = prev.then(() => fsp.mkdir(SUBMIT_LOG_DIR, { recursive: true }))
        .then(() => fsp.appendFile(subLogFile(s), JSON.stringify(line) + '\n'))
        .catch(e => console.error('[Puzzles] submission log failed:', e.message));
    logChains.set(s.id, next);
    next.then(() => { if (logChains.get(s.id) === next) logChains.delete(s.id); });
}
// pieces each player did, copied from the live room
function subPieces(s) {
    const room = rooms.get(s.room.id);
    if (!room || !s.players) return;
    for (const [k, p] of Object.entries(s.players)) if (room.stats[k]) p.pcs = room.stats[k].c;
}
async function saveSubmitted() {
    submitDirty = false;
    for (const s of submitted.items) subPieces(s);
    await writeJson(SUBMIT_FILE, submitted);
}
async function saveSubmission({ data, gif, thumb, w, h, kind, url, user, ownerName, room }) {
    const hash = crypto.createHash('sha1').update(data).digest('hex').slice(0, 20);
    if (submitted.seen.includes(hash)) return;
    const id = rid(20);
    await fsp.mkdir(path.join(SUBMIT_DIR, 't'), { recursive: true });
    await fsp.writeFile(path.join(SUBMIT_DIR, id + (gif ? '.gif' : '.jpg')), data);
    await fsp.writeFile(path.join(SUBMIT_DIR, 't', id + '.jpg'), thumb);
    submitted.items.unshift({ id, hash, gif: !!gif, w, h, kind, url: url || null, at: Date.now(),
        by: { name: ownerName, uid: user?.uid || null, email: user?.email || null }, room: { id: room.id, name: room.name }, players: {}, lines: 0 });
    subByRoom.set(room.id, submitted.items[0]);
    for (const c of room.clients.values()) noteSubPlayer(room, c);
    submitted.seen.push(hash);
    // too many waiting: drop the oldest
    for (const old of submitted.items.splice(SUBMIT_MAX)) await dropSubmissionFiles(old);
    if (submitted.seen.length > 20000) submitted.seen.splice(0, submitted.seen.length - 20000);
    await writeJson(SUBMIT_FILE, submitted);
}
async function dropSubmissionFiles(s) {
    if (subByRoom.get(s.room.id) === s) subByRoom.delete(s.room.id);
    await (logChains.get(s.id) || Promise.resolve());
    await fsp.rm(subLogFile(s), { force: true }).catch(() => {});
    await fsp.rm(path.join(SUBMIT_DIR, s.id + (s.gif ? '.gif' : '.jpg')), { force: true }).catch(() => {});
    await fsp.rm(path.join(SUBMIT_DIR, 't', s.id + '.jpg'), { force: true }).catch(() => {});
}
async function loadAdminData() {
    try { submitted = JSON.parse(await fsp.readFile(SUBMIT_FILE, 'utf8')); } catch { submitted = { items: [], seen: [] }; }
    for (const s of submitted.items) subByRoom.set(s.room.id, s);
    await fsp.mkdir(path.join(GALLERY_DIR, 't'), { recursive: true });
    await fsp.mkdir(SFX_DIR, { recursive: true });
    await fsp.mkdir(CURSOR_DIR, { recursive: true });
    try { gallery = JSON.parse(await fsp.readFile(GALLERY_FILE, 'utf8')); } catch { gallery = null; }
    try { puzzleSounds = JSON.parse(await fsp.readFile(SOUNDS_FILE, 'utf8')); } catch { puzzleSounds = null; }
    try { sfxLibrary = JSON.parse(await fsp.readFile(SFX_FILE, 'utf8')); } catch { sfxLibrary = []; }
    try { cursorList = JSON.parse(await fsp.readFile(CURSORS_FILE, 'utf8')); }
    catch (e) {
        cursorList = [];
        if (e.code === 'ENOENT') { // first start: install TrueBeast's own cursor set (scripts/make-puzzle-cursors.cjs)
            try {
                const seedDir = path.join(__dirname, 'puzzle-cursors');
                const seed = cleanCursors(JSON.parse(await fsp.readFile(path.join(seedDir, 'cursors.json'), 'utf8'))) || [];
                for (const c of seed) await fsp.copyFile(path.join(seedDir, c.file), path.join(CURSOR_DIR, c.file));
                cursorList = seed; await writeJson(CURSORS_FILE, seed);
                console.log(`[Puzzles] Installed ${seed.length} built-in cursors`);
            } catch (err) { console.error('[Puzzles] cursor seed failed:', err.message); }
        }
    }
}
async function writeJson(file, data) { await fsp.writeFile(file + '.tmp', JSON.stringify(data)); await fsp.rename(file + '.tmp', file); }

const GROUPS_OK = ['seasonal', 'fun', 'photos'];
function cleanGallery(g) {
    if (!g || !Array.isArray(g.themes)) return null;
    const keys = new Set();
    const themes = g.themes.slice(0, 80).map(t => {
        let key = String(t.key || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
        if (!key || keys.has(key)) return null;
        keys.add(key);
        const ids = new Set();
        const pics = (Array.isArray(t.pics) ? t.pics : []).slice(0, 2000).map(p => {
            const kind = p.kind === 'picsum' ? 'picsum' : 'up';
            const id = String(p.id || '');
            if (kind === 'picsum' ? !/^\d{1,5}$/.test(id) : !/^[A-Za-z0-9]{10,20}$/.test(id)) return null;
            if (ids.has(kind + id)) return null; ids.add(kind + id);
            const credit = p.credit && p.credit.name ? { name: clean(p.credit.name, 80), url: /^https?:\/\//.test(p.credit.url || '') ? String(p.credit.url).slice(0, 400) : null } : null;
            return { id, kind, w: clamp(Math.round(num(p.w)), 1, 20000), h: clamp(Math.round(num(p.h)), 1, 20000), credit, ...(p.gif && kind === 'up' ? { gif: true } : {}) };
        }).filter(Boolean);
        const holiday = /^(christmas|newyear|valentine|stpatrick|easter|halloween|thanksgiving|\d{2}-\d{2})$/.test(t.holiday || '') ? t.holiday : null;
        return {
            key, label: clean(t.label, 40) || key, emoji: clean(t.emoji, 8) || '🧩', blurb: clean(t.blurb, 160),
            group: GROUPS_OK.includes(t.group) ? t.group : 'fun', accent: /^#[0-9a-f]{6}$/i.test(t.accent || '') ? t.accent : '#fb7c37',
            holiday, hidden: !!t.hidden, pics,
        };
    }).filter(Boolean);
    return { themes, updatedAt: Date.now() };
}
async function sweepGalleryFiles() {
    // delete uploads no theme uses any more (older than 10 minutes, so a picture mid-upload is never touched)
    const used = new Set();
    for (const t of gallery?.themes || []) for (const p of t.pics) if (p.kind === 'up') used.add(p.id);
    for (const f of await fsp.readdir(GALLERY_DIR).catch(() => [])) {
        const id = f.replace(/\.(jpg|gif)$/, '');
        if (f === 't' || used.has(id)) continue;
        const st = await fsp.stat(path.join(GALLERY_DIR, f)).catch(() => null);
        if (!st || Date.now() - st.mtimeMs < 10 * 60_000) continue;
        await fsp.rm(path.join(GALLERY_DIR, f), { force: true }).catch(() => {});
        await fsp.rm(path.join(GALLERY_DIR, 't', id + '.jpg'), { force: true }).catch(() => {});
    }
}
const SOUND_TYPES = ['wood', 'pop', 'click', 'bubble', 'chime', 'horn'];
const SOUND_KINDS = ['pick', 'drop', 'snap', 'frame', 'border', 'sort', 'chat', 'party', 'join'];
const SFX_NAME = /^[A-Za-z0-9]{10,20}\.(?:mp3|wav|ogg|webm|m4a|flac)$/;
// random pitch (± semitones per play) and the EQ (5 bands of [Hz, dB, Q]), shared by both kinds of sound
function soundExtras(r) {
    const eq = Array.isArray(r.eq) ? r.eq : [];
    const flat = [[90, 0.7], [300, 1], [1200, 1], [4000, 1], [11000, 0.7]];
    return { vary: clamp(num(r.vary, 0.35), 0, 6), eq: flat.map(([f, q], i) => { const b = Array.isArray(eq[i]) ? eq[i] : []; return [clamp(num(b[0], f), 20, 20000), clamp(num(b[1]), -18, 18), clamp(num(b[2], q), 0.3, 12)]; }) };
}
function cleanSounds(s) {
    if (!s || typeof s !== 'object') return null;
    const out = {};
    for (const k of SOUND_KINDS) {
        const r = s[k]; if (!r) continue;
        if (r.type === 'sample') { // part of an uploaded file
            if (!SFX_NAME.test(r.src || '') || !/^[A-Za-z0-9]{10,20}\.wav$/.test(r.bake || '')) continue;
            out[k] = { type: 'sample', src: r.src, bake: r.bake, start: clamp(num(r.start), 0, 3600), length: clamp(num(r.length, 500), 20, 5000), semis: clamp(num(r.semis), -24, 24), vol: clamp(num(r.vol, 0.8), 0, 3), fadeIn: clamp(num(r.fadeIn), 0, 2000), fadeOut: clamp(num(r.fadeOut, 30), 0, 2000), ...soundExtras(r), tape: r.tape === true, boost: clamp(num(r.boost, 1), 1, 64) };
            continue;
        }
        if (!SOUND_TYPES.includes(r.type)) continue;
        out[k] = { type: r.type, pitch: clamp(num(r.pitch, 600), 80, 5000), length: clamp(num(r.length, 60), 5, 2000), bright: clamp(num(r.bright, 0.5), 0, 1), body: clamp(num(r.body, 0.5), 0, 1), vol: clamp(num(r.vol, 0.7), 0, 3), ...soundExtras(r) };
    }
    return out;
}
function cleanSfxLibrary(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    return list.slice(0, 200).map(e => {
        if (!SFX_NAME.test(e?.file || '') || seen.has(e.file)) return null; seen.add(e.file);
        return { file: e.file, name: clean(e.name, 80) || 'Sound', dur: clamp(num(e.dur), 0, 3600) };
    }).filter(Boolean);
}
function cleanCursors(list) {
    if (!Array.isArray(list)) return null;
    const seen = new Set();
    return list.slice(0, 300).map(c => {
        const id = String(c?.id || '');
        if (!/^c[A-Za-z0-9]{8,20}$/.test(id) || seen.has(id) || !/^[A-Za-z0-9]{10,20}\.png$/.test(c.file || '')) return null; seen.add(id);
        const frames = clamp(Math.round(num(c.frames, 1)), 1, 120);
        const fw = clamp(Math.round(num(c.fw, 32)), 1, 256), fh = clamp(Math.round(num(c.fh, 32)), 1, 256);
        const delays = (Array.isArray(c.delays) ? c.delays : []).slice(0, frames).map(d => clamp(Math.round(num(d, 100)), 16, 10000));
        while (delays.length < frames) delays.push(100);
        return {
            id, name: clean(c.name, 40) || 'Cursor', file: c.file, fw, fh, frames, delays,
            hot: [clamp(Math.round(num(c.hot?.[0])), 0, fw - 1), clamp(Math.round(num(c.hot?.[1])), 0, fh - 1)],
            size: clamp(Math.round(num(c.size, 32)), 12, 96), tier: CURSOR_TIERS.includes(c.tier) ? c.tier : 'pick', hidden: !!c.hidden,
        };
    }).filter(Boolean);
}
async function sweepDir(dir, used) {
    // delete files nothing uses any more (older than 10 minutes, so a file mid-upload is never touched)
    for (const f of await fsp.readdir(dir).catch(() => [])) {
        if (used.has(f)) continue;
        const st = await fsp.stat(path.join(dir, f)).catch(() => null);
        if (!st || !st.isFile() || Date.now() - st.mtimeMs < 10 * 60_000) continue;
        await fsp.rm(path.join(dir, f), { force: true }).catch(() => {});
    }
}
function sweepSfx() {
    const used = new Set(sfxLibrary.map(e => e.file));
    for (const r of Object.values(puzzleSounds || {})) if (r.type === 'sample') { used.add(r.src); used.add(r.bake); }
    return sweepDir(SFX_DIR, used);
}
function soundsReply() { return { sounds: puzzleSounds, library: sfxLibrary }; }
function cursorsReply() { return { cursors: cursorList, xmas: xmasWindow() }; }
function sendFile(res, file, type) {
    return fsp.stat(file).then(st => {
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' });
        fs.createReadStream(file).pipe(res);
    }, () => sendJson(res, 404, { error: 'Not found' }));
}

async function handleAdminHttp(req, res, p) {
    // public reads
    if (p === '/api/puzzle-gallery' && req.method === 'GET') return sendJson(res, 200, { gallery });
    if (p === '/api/puzzle-sounds' && req.method === 'GET') return sendJson(res, 200, soundsReply());
    if (p === '/api/puzzle-cursors' && req.method === 'GET') return sendJson(res, 200, cursorsReply());
    const sf = /^\/api\/puzzles\/sfx\/([A-Za-z0-9]{10,20}\.(mp3|wav|ogg|webm|m4a|flac))$/.exec(p);
    if (sf && req.method === 'GET') return sendFile(res, path.join(SFX_DIR, sf[1]), SFX_TYPE[sf[2]]);
    const cf = /^\/api\/puzzles\/cursors\/([A-Za-z0-9]{10,20}\.png)$/.exec(p);
    if (cf && req.method === 'GET') return sendFile(res, path.join(CURSOR_DIR, cf[1]), 'image/png');
    const sm = /^\/api\/puzzles\/submitted\/((?:t\/)?[A-Za-z0-9]{20}\.(jpg|gif))$/.exec(p);
    if (sm && req.method === 'GET') return sendFile(res, path.join(SUBMIT_DIR, sm[1]), sm[2] === 'gif' ? 'image/gif' : 'image/jpeg');
    const gf = /^\/api\/puzzles\/gallery\/((?:t\/)?[A-Za-z0-9]{10,20}\.(?:jpg|gif))$/.exec(p);
    if (gf && req.method === 'GET') {
        const file = path.join(GALLERY_DIR, gf[1]);
        const st = await fsp.stat(file).catch(() => null);
        if (!st) return sendJson(res, 404, { error: 'Not found' });
        res.writeHead(200, { 'Content-Type': gf[1].endsWith('.gif') ? 'image/gif' : 'image/jpeg', 'Content-Length': st.size, 'Cache-Control': 'public, max-age=31536000, immutable' });
        fs.createReadStream(file).pipe(res);
        return;
    }
    if (gf) return sendJson(res, 405, { error: 'Method not allowed' });

    const user = await verifyToken(bearer(req));
    if (!user?.admin) return sendJson(res, 403, { error: 'Only the site owner can change this.' });

    if (p === '/api/puzzle-gallery' && req.method === 'PUT') {
        let body; try { body = await readBody(req, 4 * 1024 * 1024); } catch { return sendJson(res, 413, { error: 'Too big' }); }
        const g = cleanGallery(body.gallery);
        if (!g) return sendJson(res, 400, { error: 'That gallery couldn\'t be read.' });
        gallery = g; await writeJson(GALLERY_FILE, g);
        sweepGalleryFiles().catch(() => {});
        return sendJson(res, 200, { gallery });
    }
    if (p === '/api/puzzle-gallery/upload' && req.method === 'POST') {
        let body; try { body = await readBody(req, (MAX_GIF_BYTES + MAX_IMAGE_BYTES) * 1.4); } catch { return sendJson(res, 413, { error: 'That picture is too big.' }); }
        const m = /^data:image\/(jpeg|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
        const t = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.thumb || ''));
        if (!m || !t) return sendJson(res, 400, { error: 'Couldn\'t read that picture.' });
        const data = Buffer.from(m[2], 'base64'), thumb = Buffer.from(t[1], 'base64');
        const gif = m[1] === 'gif';
        if (gif ? data.toString('latin1', 0, 4) !== 'GIF8' || data.length > MAX_GIF_BYTES : data[0] !== 0xff || data.length > MAX_IMAGE_BYTES)
            return sendJson(res, 400, { error: gif ? 'GIFs can be up to 12 MB.' : 'Pictures can be up to 6 MB.' });
        const id = rid(14);
        await fsp.writeFile(path.join(GALLERY_DIR, id + (gif ? '.gif' : '.jpg')), data);
        await fsp.writeFile(path.join(GALLERY_DIR, 't', id + '.jpg'), thumb);
        return sendJson(res, 200, { id, gif });
    }
    if (p === '/api/puzzle-sounds' && req.method === 'PUT') {
        let body; try { body = await readBody(req, 60000); } catch { return sendJson(res, 400, { error: 'Bad request' }); }
        puzzleSounds = body.sounds === null ? null : cleanSounds(body.sounds);
        if (puzzleSounds) await writeJson(SOUNDS_FILE, puzzleSounds); else await fsp.rm(SOUNDS_FILE, { force: true });
        if (Array.isArray(body.library)) { sfxLibrary = cleanSfxLibrary(body.library); await writeJson(SFX_FILE, sfxLibrary); }
        for (const room of rooms.values()) for (const c of room.clients.values()) send(c.ws, { t: 'sounds', sounds: puzzleSounds });
        sweepSfx().catch(() => {});
        return sendJson(res, 200, soundsReply());
    }
    if (p === '/api/puzzle-sounds/upload' && req.method === 'POST') {
        // raw file body; the type comes from Content-Type
        const ext = SFX_EXT[String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()];
        if (!ext) return sendJson(res, 400, { error: 'Upload an MP3, WAV, OGG, M4A or FLAC file.' });
        const chunks = []; let size = 0;
        try {
            await new Promise((ok, fail) => {
                req.on('data', d => { size += d.length; if (size > MAX_SFX_BYTES) { fail(new Error('big')); req.destroy(); } else chunks.push(d); });
                req.on('end', ok); req.on('error', fail);
            });
        } catch { return sendJson(res, 413, { error: 'Sound files can be up to 15 MB.' }); }
        if (size < 64) return sendJson(res, 400, { error: 'That file is empty.' });
        const file = rid(14) + '.' + ext;
        await fsp.writeFile(path.join(SFX_DIR, file), Buffer.concat(chunks));
        return sendJson(res, 200, { file });
    }
    if (p === '/api/puzzle-cursors' && req.method === 'PUT') {
        let body; try { body = await readBody(req, 300000); } catch { return sendJson(res, 400, { error: 'Bad request' }); }
        const list = cleanCursors(body.cursors);
        if (!list) return sendJson(res, 400, { error: 'That cursor list couldn\'t be read.' });
        cursorList = list; await writeJson(CURSORS_FILE, list);
        for (const room of rooms.values()) for (const c of room.clients.values()) send(c.ws, { t: 'cursors', ...cursorsReply() });
        sweepDir(CURSOR_DIR, new Set(list.map(c => c.file))).catch(() => {});
        return sendJson(res, 200, cursorsReply());
    }
    if (p === '/api/puzzle-cursors/upload' && req.method === 'POST') {
        let body; try { body = await readBody(req, 4 * 1024 * 1024); } catch { return sendJson(res, 413, { error: 'That cursor is too big.' }); }
        const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
        if (!m) return sendJson(res, 400, { error: 'Couldn\'t read that cursor.' });
        const data = Buffer.from(m[1], 'base64');
        if (data.readUInt32BE(0) !== 0x89504e47 || data.length > 3 * 1024 * 1024) return sendJson(res, 400, { error: 'Couldn\'t read that cursor.' });
        const file = rid(14) + '.png';
        await fsp.writeFile(path.join(CURSOR_DIR, file), data);
        return sendJson(res, 200, { file });
    }
    if (p === '/api/puzzle-admin/submitted' && req.method === 'GET') {
        const base = '/api/puzzles/submitted/';
        for (const s of submitted.items) subPieces(s);
        return sendJson(res, 200, { items: submitted.items.map(s => ({ ...s, hash: undefined, players: undefined, playerCount: Object.keys(s.players || {}).length, file: base + s.id + (s.gif ? '.gif' : '.jpg'), thumb: base + 't/' + s.id + '.jpg', live: rooms.has(s.room.id) })) });
    }
    const sb = /^\/api\/puzzle-admin\/submitted\/([A-Za-z0-9]{20})(\/approve|\/log)?$/.exec(p);
    if (sb) {
        const s = submitted.items.find(x => x.id === sb[1]);
        if (!s) return sendJson(res, 404, { error: 'That picture is already gone.' });
        if (sb[2] === '/log' && req.method === 'GET') {
            // everyone who played the puzzle (most pieces first) and its chat log
            subPieces(s);
            const room = rooms.get(s.room.id);
            const online = new Set(room ? [...room.clients.values()].filter(c => !c.spectator).map(statKeyOf) : []);
            const players = Object.entries(s.players || {}).map(([k, v]) => ({ k, ...v, online: online.has(k) }))
                .sort((a, b) => b.pcs - a.pcs || a.first - b.first);
            await (logChains.get(s.id) || Promise.resolve());
            let chat = [];
            try { chat = (await fsp.readFile(subLogFile(s), 'utf8')).split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch {}
            return sendJson(res, 200, { players, chat, pieces: room ? pieceCount(room) : null });
        }
        if (sb[2] === '/approve' && req.method === 'POST') {
            // copy it into the gallery's own files; the admin page then adds it to a theme and saves the gallery
            const gid = rid(14), ext = s.gif ? '.gif' : '.jpg';
            await fsp.copyFile(path.join(SUBMIT_DIR, s.id + ext), path.join(GALLERY_DIR, gid + ext));
            await fsp.copyFile(path.join(SUBMIT_DIR, 't', s.id + '.jpg'), path.join(GALLERY_DIR, 't', gid + '.jpg'));
            return sendJson(res, 200, { id: gid, gif: s.gif, w: s.w, h: s.h });
        }
        if (!sb[2] && req.method === 'DELETE') {
            submitted.items = submitted.items.filter(x => x !== s);
            await dropSubmissionFiles(s);
            await writeJson(SUBMIT_FILE, submitted);
            return sendJson(res, 200, { ok: true });
        }
        return sendJson(res, 405, { error: 'Method not allowed' });
    }
    if (p === '/api/puzzle-admin/rooms' && req.method === 'GET') {
        const list = [...rooms.values()].sort((a, b) => playerCount(b) - playerCount(a) || b.lastActive - a.lastActive)
            .map(r => ({ ...summary(r), thumb: imgUrl(r.img.thumb), animated: !!r.img.anim, spectators: r.clients.size - playerCount(r) }));
        return sendJson(res, 200, { rooms: list });
    }
    const dr = /^\/api\/puzzle-admin\/rooms\/([A-Za-z0-9]{6,16})$/.exec(p);
    if (dr && req.method === 'DELETE') {
        const room = rooms.get(dr[1]);
        if (!room) return sendJson(res, 404, { error: 'That puzzle is already gone.' });
        await deleteRoom(room, 'deleted');
        console.log(`[Puzzles] Admin deleted ${room.id}`);
        return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { error: 'Not found' });
}

async function handleHttp(req, res, url) {
    const p = url.pathname;
    if (!started) return sendJson(res, 503, { error: 'Puzzles are starting up, try again in a moment.' });

    if (p === '/api/puzzle-unlock') return handleUnlock(req, res);
    if (p === '/api/puzzle-me') return handleMe(req, res, url);
    const hm = /^\/api\/puzzles\/hist\/([A-Za-z0-9]{6,16})\.jpg$/.exec(p);
    if (hm && req.method === 'GET') {
        const file = path.join(HIST_DIR, hm[1] + '.jpg');
        const st = await fsp.stat(file).catch(() => null);
        if (!st) return sendJson(res, 404, { error: 'Not found' });
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': st.size, 'Cache-Control': 'public, max-age=31536000, immutable' });
        fs.createReadStream(file).pipe(res);
        return;
    }
    if (p === '/api/puzzle-stream') return handleStream(req, res, url);
    if (p.startsWith('/api/puzzles/submitted/') || p.startsWith('/api/puzzle-gallery') || p.startsWith('/api/puzzle-sounds') || p.startsWith('/api/puzzle-cursors') || p.startsWith('/api/puzzle-admin') || p.startsWith('/api/puzzles/gallery/') || p.startsWith('/api/puzzles/sfx/') || p.startsWith('/api/puzzles/cursors/')) return handleAdminHttp(req, res, p);

    const im = /^\/api\/puzzles\/img\/([A-Za-z0-9]{6,20}(?:_t)?\.(?:jpg|gif))$/.exec(p);
    if (im && req.method === 'GET') {
        const file = path.join(IMG_DIR, im[1]);
        const st = await fsp.stat(file).catch(() => null);
        if (!st) return sendJson(res, 404, { error: 'Not found' });
        res.writeHead(200, { 'Content-Type': im[1].endsWith('.gif') ? 'image/gif' : 'image/jpeg', 'Content-Length': st.size, 'Cache-Control': 'public, max-age=31536000, immutable' });
        fs.createReadStream(file).pipe(res);
        return;
    }

    const og = /^\/api\/puzzles\/og\/([A-Za-z0-9]{6,16})\.jpg$/.exec(p);
    if (og && req.method === 'GET') {
        const room = rooms.get(og[1]);
        if (!room || room.mystery) return sendJson(res, 404, { error: 'Not found' });
        const file = await ogImage(room).catch((e) => { console.error('[Puzzles] og image failed:', e.message); return null; });
        if (!file) return sendJson(res, 404, { error: 'Not found' });
        const st = await fsp.stat(file);
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': st.size, 'Cache-Control': 'public, max-age=86400' });
        fs.createReadStream(file).pipe(res);
        return;
    }

    if (p === '/api/puzzles' && req.method === 'GET') {
        const group = url.searchParams.get('group');
        if (group) {
            const g = groups.get(group);
            if (!g) return sendJson(res, 404, { error: 'That group doesn\'t exist.' });
            const user = await verifyToken(bearer(req));
            if (g.visibility === 'private' && !isGroupMember(group, user) && !user?.admin) return sendJson(res, 403, { error: 'Join this group to see its puzzles.' });
            const list = [...rooms.values()].filter(r => r.groupId === group).sort((a, b) => b.lastActive - a.lastActive).map(summary);
            return sendJson(res, 200, { rooms: list });
        }
        const ids = (url.searchParams.get('ids') || '').split(',').filter(x => /^[A-Za-z0-9]{6,16}$/.test(x)).slice(0, 60);
        if (ids.length) return sendJson(res, 200, { rooms: ids.map(id => rooms.get(id)).filter(Boolean).map(summary) });
        const list = [...rooms.values()].filter(r => r.visibility === 'public')
            .sort((a, b) => (playerCount(b) - playerCount(a)) || (!!a.completedAt - !!b.completedAt) || (b.lastActive - a.lastActive))
            .slice(0, 120).map(summary);
        let online = 0;
        for (const r of rooms.values()) online += playerCount(r);
        return sendJson(res, 200, { rooms: list, online, total: rooms.size });
    }

    if (p === '/api/puzzles' && req.method === 'POST') return createRoom(req, res);

    const rm = /^\/api\/puzzles\/([A-Za-z0-9]{6,16})$/.exec(p);
    if (rm && req.method === 'GET') {
        const room = rooms.get(rm[1]);
        if (!room) return sendJson(res, 404, { error: 'This puzzle doesn\'t exist or has expired.' });
        return sendJson(res, 200, { room: summary(room) });
    }
    // DELETE /api/puzzles/<id> { ownerKey? } -> the maker (owner key or signed in as the owner), a group mod or the super admin
    if (rm && req.method === 'DELETE') {
        const room = rooms.get(rm[1]);
        if (!room) return sendJson(res, 404, { error: 'This puzzle is already gone.' });
        let body = {}; try { body = await readBody(req, 2000); } catch { /* no body */ }
        const user = await verifyToken(bearer(req));
        const ok = safeEq(String(body.ownerKey || ''), room.ownerKey) || (!!user && (user.uid === room.ownerUid || user.admin || isGroupMod(room.groupId, user)));
        if (!ok) return sendJson(res, 403, { error: 'Only the person who made this puzzle can delete it.' });
        await deleteRoom(room, 'deleted');
        if (user) { const h = history.get(user.uid); if (h?.[room.id]) { delete h[room.id]; historyDirty = true; } }
        console.log(`[Puzzles] ${room.id} deleted by its ${user?.uid === room.ownerUid ? 'owner' : user ? user.name : 'owner key'}`);
        return sendJson(res, 200, { ok: true });
    }

    if (p.startsWith('/api/puzzle-groups')) return handleGroups(req, res, url);
    return sendJson(res, 404, { error: 'Not found' });
}

async function createRoom(req, res) {
    const ip = clientIp(req);
    let body;
    try { body = await readBody(req, (MAX_IMAGE_BYTES + MAX_GIF_BYTES) * 1.4); } catch { return sendJson(res, 413, { error: 'That image is too big. Try a smaller one.' }); }
    const user = await verifyToken(bearer(req));
    if (!user?.admin) {
        const hits = (createHits.get(ip) || []).filter(t => t > Date.now() - HOUR);
        if (hits.length >= CREATE_PER_HOUR) return sendJson(res, 429, { error: 'You\'ve made a lot of puzzles this hour. Try again a bit later.' });
        hits.push(Date.now()); createHits.set(ip, hits);
    }
    if (rooms.size >= MAX_ROOMS) {
        // Make space by dropping the oldest finished/empty room
        const old = [...rooms.values()].filter(r => !r.clients.size).sort((a, b) => (!!b.completedAt - !!a.completedAt) || a.lastActive - b.lastActive)[0];
        if (!old) return sendJson(res, 503, { error: 'Too many puzzles are running right now. Try again later.' });
        await deleteRoom(old, 'expired');
    }

    const cols = Math.round(num(body.cols)), rows = Math.round(num(body.rows));
    const w = Math.round(num(body.w)), h = Math.round(num(body.h));
    if (cols < 2 || rows < 2 || cols > 80 || rows > 80 || cols * rows < MIN_PIECES || cols * rows > MAX_PIECES)
        return sendJson(res, 400, { error: `Pick between ${MIN_PIECES} and ${MAX_PIECES} pieces.` });
    if (w < 100 || h < 100 || w > MAX_IMAGE_SIDE || h > MAX_IMAGE_SIDE) return sendJson(res, 400, { error: 'That image is too small or too large.' });
    const pieceAspect = (w / cols) / (h / rows);
    if (pieceAspect < 0.5 || pieceAspect > 2) return sendJson(res, 400, { error: 'Those piece counts don\'t fit the picture.' });

    const decode = (s) => {
        const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(s || ''));
        if (!m) return null;
        const b = Buffer.from(m[1], 'base64');
        return b.length > 0 && b.length <= MAX_IMAGE_BYTES && b[0] === 0xff && b[1] === 0xd8 ? b : null;
    };
    const img = decode(body.image), thumb = decode(body.thumb);
    if (!img || !thumb) return sendJson(res, 400, { error: 'Couldn\'t read that image. Try another one.' });
    // Animated GIF: kept as uploaded; the crop (fractions of the GIF) is applied by every client while it plays
    let gif = null, gifCrop = null;
    if (body.anim) {
        const m = /^data:image\/gif;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.anim.data || ''));
        const b = m && Buffer.from(m[1], 'base64');
        const c = Array.isArray(body.anim.crop) && body.anim.crop.length === 4 ? body.anim.crop.map(v => num(v, -1)) : null;
        if (!b || b.length > MAX_GIF_BYTES || b.toString('latin1', 0, 4) !== 'GIF8') return sendJson(res, 400, { error: 'That GIF is too big (12 MB max) or couldn\'t be read.' });
        if (!c || c.some(v => v < 0 || v > 1) || c[2] <= 0 || c[3] <= 0 || c[0] + c[2] > 1.001 || c[1] + c[3] > 1.001) return sendJson(res, 400, { error: 'Couldn\'t read that GIF. Try again.' });
        gif = b; gifCrop = c.map(v => Math.round(v * 1e5) / 1e5);
    }
    if (loadImage) {
        try {
            const im = await loadImage(img);
            if (Math.abs(im.width - w) > 2 || Math.abs(im.height - h) > 2) return sendJson(res, 400, { error: 'The image size doesn\'t match. Try again.' });
        } catch { return sendJson(res, 400, { error: 'Couldn\'t read that image. Try another one.' }); }
    }

    const visibility = ['public', 'unlisted', 'group'].includes(body.visibility) ? body.visibility : 'public';
    let groupId = null;
    if (body.groupId) {
        if (!groups.has(body.groupId)) return sendJson(res, 400, { error: 'That group doesn\'t exist.' });
        if (!isGroupMember(body.groupId, user)) return sendJson(res, 403, { error: 'Join the group before making puzzles in it.' });
        groupId = body.groupId;
    }
    if (visibility === 'group' && !groupId) return sendJson(res, 400, { error: 'Pick a group for a group-only puzzle.' });

    let id; do { id = rid(8); } while (rooms.has(id));
    const now = Date.now();
    const zones = Array.isArray(body.zones) && body.zones.length === cols * rows ? body.zones.map(z => clamp(Math.round(num(z)), 0, 8)) : null;
    const room = {
        id, name: clean(body.name, 60) || 'Untitled puzzle', createdAt: now, lastActive: now,
        ownerUid: user?.uid || null, ownerName: clean(body.ownerName, 24) || user?.name || 'Guest',
        ownerKey: rid(24), obsKey: rid(16),
        img: { file: `${id}.jpg`, thumb: `${id}_t.jpg`, w, h, ...(gif ? { anim: { file: `${id}.gif`, crop: gifCrop, vivid: !!body.anim.vivid } } : {}) },
        credit: body.credit && body.credit.name ? { name: clean(body.credit.name, 60), url: /^https:\/\//.test(body.credit.url || '') ? String(body.credit.url).slice(0, 300) : null } : null,
        cols, rows, pw: w / cols, ph: h / rows, seed: crypto.randomInt(1, 2 ** 31 - 1),
        hard: !!body.hard, mystery: !!body.mystery,
        maxPlayers: clamp(Math.round(num(body.maxPlayers, 10)), 1, MAX_PLAYERS),
        password: clean(body.password, 40), registeredOnly: !!body.registeredOnly,
        visibility, groupId, locked: false, chatDisabled: false, startedAt: null, completedAt: null,
        zones, chat: [], stats: {}, members: new Set(), banned: new Set(), clients: new Map(),
        dirtyMoves: new Set(), dirtyCursors: new Set(), dirty: true, lastOrganize: 0,
    };
    if (typeof body.clientId === 'string' && /^[A-Za-z0-9_-]{8,40}$/.test(body.clientId)) room.members.add(body.clientId);
    if (user) room.members.add('u:' + user.uid);
    freshGroups(room);
    await fsp.writeFile(path.join(IMG_DIR, room.img.file), img);
    await fsp.writeFile(path.join(IMG_DIR, room.img.thumb), thumb);
    if (gif) await fsp.writeFile(path.join(IMG_DIR, room.img.anim.file), gif);
    rooms.set(id, room);
    await saveRoom(room);
    // uploaded or linked pictures go to Admin → Puzzles → Submitted (never gallery picks); a failure here never stops the puzzle
    if (body.suggest && (body.suggest.kind === 'upload' || body.suggest.kind === 'link')) {
        const sg = body.suggest;
        const orig = gif ? null : decode(sg.image);
        const sthumb = decode(sg.thumb);
        const sw = Math.round(num(sg.w)), sh = Math.round(num(sg.h));
        if ((gif || orig) && sthumb && sw > 0 && sh > 0 && sw <= 20000 && sh <= 20000)
            saveSubmission({ data: gif || orig, gif: !!gif, thumb: sthumb, w: sw, h: sh, kind: sg.kind,
                url: sg.kind === 'link' && /^https?:\/\//.test(sg.url || '') ? String(sg.url).slice(0, 500) : null,
                user, ownerName: room.ownerName, room }).catch(e => console.error('[Puzzles] submission save failed:', e.message));
    }
    console.log(`[Puzzles] Created ${id} (${cols}x${rows}${gif ? ', animated' : ''}${room.hard ? ', hard' : ''}${room.mystery ? ', mystery' : ''}) by ${room.ownerName}`);
    return sendJson(res, 200, { id, ownerKey: room.ownerKey, obsKey: room.obsKey });
}

// GET /api/puzzle-stream?k=<key> -> { room, name } (public; room is null until the account joins a puzzle)
// GET /api/puzzle-stream (signed in) -> { key }, made on first use; POST { reset: true } -> a new key, old links stop working
async function handleStream(req, res, url) {
    const k = url.searchParams.get('k');
    if (k !== null && req.method === 'GET') {
        const uid = streamKeys.get(k);
        if (!uid) return sendJson(res, 404, { error: 'This stream link is wrong or was reset. Copy a new one from a puzzle\'s Invite & stream menu.' });
        const s = streams.get(uid);
        return sendJson(res, 200, { room: s.room && rooms.has(s.room) ? s.room : null, name: s.name || '' });
    }
    const user = await verifyToken(bearer(req));
    if (!user) return sendJson(res, 401, { error: 'Sign in to get a stream link.' });
    let s = streams.get(user.uid);
    const newKey = () => { if (s.key) streamKeys.delete(s.key); s.key = rid(20); streamKeys.set(s.key, user.uid); streamsDirty = true; };
    if (!s) {
        // Start on the puzzle they're in right now, if any
        let room = null, name = user.name || '';
        for (const r of rooms.values()) for (const o of r.clients.values()) if (!o.spectator && o.user?.uid === user.uid) { room = r.id; name = o.name; }
        s = { key: '', room, name }; streams.set(user.uid, s); newKey();
    }
    if (req.method === 'POST') {
        let body; try { body = await readBody(req, 500); } catch { return sendJson(res, 400, { error: 'Bad request' }); }
        if (body.reset) newKey();
    } else if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });
    if (streamsDirty) await saveStreams().catch(e => console.error('[Puzzles] streams save failed:', e.message));
    return sendJson(res, 200, { key: s.key });
}

// GET /api/puzzle-me -> { points, stats, puzzles } for the signed-in account (Account → Puzzles on the site)
// DELETE /api/puzzle-me?id=<room> -> takes one puzzle off the list
async function handleMe(req, res, url) {
    const user = await verifyToken(bearer(req));
    if (!user) return sendJson(res, 401, { error: 'Sign in to see your puzzles.' });
    const h = history.get(user.uid) || {};
    if (req.method === 'DELETE') {
        const id = String(url.searchParams.get('id') || '');
        if (h[id]) { delete h[id]; historyDirty = true; }
        return sendJson(res, 200, { ok: true });
    }
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });
    const now = Date.now();
    const puzzles = await Promise.all(Object.entries(h).map(async ([id, e]) => {
        const room = rooms.get(id);
        let thumb = null;
        if (room) thumb = room.mystery && !room.completedAt ? null : imgUrl(room.img.thumb);
        else if (await fsp.stat(path.join(HIST_DIR, id + '.jpg')).catch(() => null)) thumb = `/api/puzzles/hist/${id}.jpg`;
        // time still running for a visit that's happening right now
        let ms = e.ms;
        if (room) for (const o of room.clients.values()) if (o.hist === e && o.histAt) ms += now - o.histAt;
        return {
            id, name: room?.name || e.name, pieces: e.pieces, hard: e.hard, mystery: e.mystery, anim: e.anim, owner: e.owner,
            canDelete: !!room && (room.ownerUid === user.uid || user.admin || isGroupMod(room.groupId, user)),
            first: e.first, last: e.last, c: e.c, ms, done: room?.completedAt || e.done, solve: e.solve,
            progress: room ? progressOf(room) : e.pct, live: !!room, players: room ? playerCount(room) : 0,
            groupName: room?.groupId ? groups.get(room.groupId)?.name || null : null, thumb,
        };
    }));
    puzzles.sort((a, b) => b.last - a.last);
    const done = puzzles.filter(p => p.done);
    const solved = done.filter(p => p.solve > 0);
    const fastest = solved.length ? solved.reduce((a, b) => (b.solve / b.pieces < a.solve / a.pieces ? b : a)) : null;
    const biggest = done.length ? done.reduce((a, b) => (b.pieces > a.pieces ? b : a)) : null;
    const stats = {
        played: puzzles.length, finished: done.length, created: puzzles.filter(p => p.owner).length,
        connections: puzzles.reduce((n, p) => n + p.c, 0), timeMs: puzzles.reduce((n, p) => n + p.ms, 0),
        hard: done.filter(p => p.hard).length,
        biggest: biggest && { id: biggest.id, name: biggest.name, pieces: biggest.pieces },
        fastest: fastest && { id: fastest.id, name: fastest.name, pieces: fastest.pieces, solve: fastest.solve },
    };
    return sendJson(res, 200, { points: unlockView(user), stats, puzzles });
}

// GET /api/puzzle-unlock -> unlockView (cursors, points, picks, next, prev, all?); POST { cursor } spends a cursor pick
async function handleUnlock(req, res) {
    const user = await verifyToken(bearer(req));
    if (!user) return sendJson(res, 401, { error: 'Sign in to unlock a cursor.' });
    if (req.method === 'GET') return sendJson(res, 200, unlockView(user));
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
    let body; try { body = await readBody(req, 2000); } catch { return sendJson(res, 400, { error: 'Bad request' }); }
    const id = clean(body.cursor, 24);
    const info = cursorInfo(id);
    if (!info || info.hidden || info.tier === 'free') return sendJson(res, 400, { error: 'That cursor can\'t be unlocked.' });
    const u = unlocks.get(user.uid) || { cursors: [], points: 0 };
    if (ownedCursors(u).includes(id)) return sendJson(res, 200, unlockView(user));
    const season = xmasSeason();
    if (info.tier === 'christmas') {
        if (season === null) return sendJson(res, 409, { error: 'Christmas cursors can only be claimed from December 1 to January 6.', ...unlockView(user) });
        if (!u.xmas?.[season]) { // the free Christmas cursor (one per account each Christmas)
            u.xmas = { ...(u.xmas || {}), [season]: id };
            unlocks.set(user.uid, u);
            await saveUnlocks().catch(e => console.error('[Puzzles] unlocks save failed:', e.message));
            console.log(`[Puzzles] ${user.name} claimed Christmas cursor ${id}`);
            return sendJson(res, 200, unlockView(user));
        }
    }
    if (u.cursors.length >= picksFor(u.points)) return sendJson(res, 409, { error: `No cursor picks left. Your next one comes at ${nextPickAt(u.points)} puzzle points.`, ...unlockView(user) });
    u.cursors.push(id);
    unlocks.set(user.uid, u);
    await saveUnlocks().catch(e => console.error('[Puzzles] unlocks save failed:', e.message));
    console.log(`[Puzzles] ${user.name} unlocked cursor ${id}`);
    return sendJson(res, 200, unlockView(user));
}

async function handleGroups(req, res, url) {
    const p = url.pathname;
    const user = await verifyToken(bearer(req));
    const needUser = () => { sendJson(res, 401, { error: 'Sign in to use groups.' }); return null; };

    if (p === '/api/puzzle-groups' && req.method === 'GET') {
        const mine = url.searchParams.get('mine') === '1';
        let list = [...groups.values()];
        if (mine) { if (!user) return needUser(); list = list.filter(g => g.members[user.uid]); }
        else list = list.filter(g => g.visibility === 'public' || (user && g.members[user.uid]));
        const roomCounts = new Map();
        for (const r of rooms.values()) if (r.groupId) roomCounts.set(r.groupId, (roomCounts.get(r.groupId) || 0) + 1);
        return sendJson(res, 200, {
            groups: list.sort((a, b) => Object.keys(b.members).length - Object.keys(a.members).length).slice(0, 200)
                .map(g => ({ ...groupView(g, user?.uid), members: undefined, rooms: roomCounts.get(g.id) || 0 })),
        });
    }
    if (p === '/api/puzzle-groups' && req.method === 'POST') {
        if (!user) return needUser();
        let body; try { body = await readBody(req, 20_000); } catch { return sendJson(res, 400, { error: 'Bad request' }); }
        const owned = [...groups.values()].filter(g => g.members[user.uid]?.role === 'owner').length;
        if (owned >= 10 && !user.admin) return sendJson(res, 400, { error: 'You can own up to 10 groups.' });
        const name = clean(body.name, 40);
        if (name.length < 2) return sendJson(res, 400, { error: 'Give your group a name.' });
        let id; do { id = rid(8); } while (groups.has(id));
        const g = {
            id, name, description: clean(body.description, 300), emoji: clean(body.emoji, 8) || '🧩',
            color: hexColor(body.color, '#fb7c37'), visibility: body.visibility === 'private' ? 'private' : 'public',
            code: rid(8), ownerUid: user.uid, ownerName: clean(body.ownerName, 24) || user.name, createdAt: Date.now(),
            members: { [user.uid]: { name: clean(body.ownerName, 24) || user.name, role: 'owner', joinedAt: Date.now() } },
        };
        groups.set(id, g); groupsDirty = true;
        return sendJson(res, 200, { group: groupView(g, user.uid) });
    }
    const m = /^\/api\/puzzle-groups\/([A-Za-z0-9]{6,16})(\/join|\/leave|\/kick|\/role|\/code)?$/.exec(p);
    if (!m) return sendJson(res, 404, { error: 'Not found' });
    const g = groups.get(m[1]);
    if (!g) return sendJson(res, 404, { error: 'That group doesn\'t exist.' });
    const action = m[2];
    const me = user ? g.members[user.uid] : null;
    const canMod = !!user && ((me && (me.role === 'owner' || me.role === 'mod')) || user.admin);

    if (!action && req.method === 'GET') {
        const code = url.searchParams.get('code');
        if (g.visibility === 'private' && !me && !user?.admin && !safeEq(code, g.code))
            return sendJson(res, 200, { group: { id: g.id, name: g.name, emoji: g.emoji, color: g.color, visibility: g.visibility, locked: true, memberCount: Object.keys(g.members).length } });
        return sendJson(res, 200, { group: groupView(g, user?.uid) });
    }
    if (!action && req.method === 'PATCH') {
        if (!canMod) return sendJson(res, 403, { error: 'Only group mods can change this.' });
        let body; try { body = await readBody(req, 20_000); } catch { return sendJson(res, 400, { error: 'Bad request' }); }
        if (body.name !== undefined) { const n = clean(body.name, 40); if (n.length >= 2) g.name = n; }
        if (body.description !== undefined) g.description = clean(body.description, 300);
        if (body.emoji !== undefined) g.emoji = clean(body.emoji, 8) || g.emoji;
        if (body.color !== undefined) g.color = hexColor(body.color, g.color);
        if (body.visibility !== undefined) g.visibility = body.visibility === 'private' ? 'private' : 'public';
        groupsDirty = true;
        return sendJson(res, 200, { group: groupView(g, user.uid) });
    }
    if (!action && req.method === 'DELETE') {
        if (!user || (g.ownerUid !== user.uid && !user.admin)) return sendJson(res, 403, { error: 'Only the owner can delete the group.' });
        groups.delete(g.id); groupsDirty = true;
        for (const r of rooms.values()) if (r.groupId === g.id) { r.groupId = null; if (r.visibility === 'group') r.visibility = 'unlisted'; r.dirty = true; }
        return sendJson(res, 200, { ok: true });
    }
    if (!user) return needUser();
    let body = {};
    if (req.method === 'POST') { try { body = await readBody(req, 20_000); } catch { return sendJson(res, 400, { error: 'Bad request' }); } }
    if (action === '/join' && req.method === 'POST') {
        if (me) return sendJson(res, 200, { group: groupView(g, user.uid) });
        if (g.visibility === 'private' && !safeEq(body.code, g.code) && !user.admin) return sendJson(res, 403, { error: 'This group is private. You need an invite link.' });
        if (Object.keys(g.members).length >= 2000) return sendJson(res, 400, { error: 'This group is full.' });
        g.members[user.uid] = { name: clean(body.name, 24) || user.name, role: 'member', joinedAt: Date.now() };
        groupsDirty = true;
        return sendJson(res, 200, { group: groupView(g, user.uid) });
    }
    if (action === '/leave' && req.method === 'POST') {
        if (!me) return sendJson(res, 200, { ok: true });
        if (me.role === 'owner') return sendJson(res, 400, { error: 'Owners can\'t leave. Delete the group instead.' });
        delete g.members[user.uid]; groupsDirty = true;
        return sendJson(res, 200, { ok: true });
    }
    if (action === '/kick' && req.method === 'POST') {
        const target = g.members[body.uid];
        if (!canMod || !target || target.role === 'owner') return sendJson(res, 403, { error: 'You can\'t remove that member.' });
        if (target.role === 'mod' && me?.role !== 'owner' && !user.admin) return sendJson(res, 403, { error: 'Only the owner can remove mods.' });
        delete g.members[body.uid]; groupsDirty = true;
        return sendJson(res, 200, { group: groupView(g, user.uid) });
    }
    if (action === '/role' && req.method === 'POST') {
        const target = g.members[body.uid];
        if ((me?.role !== 'owner' && !user.admin) || !target || target.role === 'owner') return sendJson(res, 403, { error: 'Only the owner can change roles.' });
        target.role = body.role === 'mod' ? 'mod' : 'member'; groupsDirty = true;
        return sendJson(res, 200, { group: groupView(g, user.uid) });
    }
    if (action === '/code' && req.method === 'POST') {
        if (!canMod) return sendJson(res, 403, { error: 'Only group mods can do that.' });
        g.code = rid(8); groupsDirty = true;
        return sendJson(res, 200, { group: groupView(g, user.uid) });
    }
    return sendJson(res, 404, { error: 'Not found' });
}

// ── WebSocket ───────────────────────────────────────────────────────────────
function send(ws, obj) {
    if (ws.readyState === 1) ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
}
function broadcast(room, obj, except) {
    const data = JSON.stringify(obj);
    for (const c of room.clients.values()) if (c !== except) send(c.ws, data);
}
function playerView(c) {
    return { pid: c.pid, sk: c.cid ? statId(statKeyOf(c)) : undefined, name: c.name, color: c.color, cursor: c.cursor, owner: c.mod, verified: !!c.user, ghost: c.ghost ? 1 : 0, x: c.x, y: c.y };
}
function pushChat(room, msg, c) {
    logSubChat(room, msg, c);
    room.chat.push(msg);
    if (room.chat.length > CHAT_KEEP) room.chat.splice(0, room.chat.length - CHAT_KEEP);
    room.dirty = true;
    broadcast(room, { t: 'chat', m: msg });
}
function sysChat(room, text) { pushChat(room, { id: rid(6), sys: true, text, ts: Date.now() }); }

function release(room, c) {
    const freed = [];
    for (const g of room.groups.values()) if (g.held === c.pid) { g.held = 0; g.pocket = false; freed.push(g.id); }
    if (freed.length) broadcast(room, { t: 'rel', g: freed });
}

function tryMerge(room, g) {
    const tol = Math.min(room.pw, room.ph) * 0.3;
    const absorbed = [];
    // gained = how many loose groups this drop got rid of, the frame counting as one more group: so a finished
    // puzzle's counts add up to exactly its piece count (counting frame drops on top of joins counted islands twice)
    let gained = 0;
    let cur = g;
    if (!cur.placed && cur.r === 0 && Math.hypot(cur.x, cur.y) < tol) { cur.x = 0; cur.y = 0; cur.placed = true; gained++; }
    const { cols, rows } = room;
    let changed = true;
    while (changed) {
        changed = false;
        outer: for (const p of cur.pieces) {
            const c = p % cols, rw = Math.floor(p / cols);
            const ns = [];
            if (c > 0) ns.push(p - 1);
            if (c < cols - 1) ns.push(p + 1);
            if (rw > 0) ns.push(p - cols);
            if (rw < rows - 1) ns.push(p + cols);
            for (const q of ns) {
                const og = room.groups.get(room.pieceGroup[q]);
                if (!og || og === cur || og.held || og.r !== cur.r) continue;
                if (Math.hypot(og.x - cur.x, og.y - cur.y) >= tol) continue;
                let keep = og, gone = cur;
                if (cur.placed && !og.placed) { keep = cur; gone = og; }
                else if (og.placed === cur.placed && cur.pieces.length > og.pieces.length) { keep = cur; gone = og; }
                const pos = cur.placed && !og.placed ? [cur.x, cur.y] : [og.x, og.y];
                if (!(keep.placed && gone.placed)) gained++; // two pieces already in the frame joining isn't a new piece
                for (const pp of gone.pieces) { keep.pieces.push(pp); room.pieceGroup[pp] = keep.id; }
                keep.placed = keep.placed || gone.placed;
                keep.x = pos[0]; keep.y = pos[1];
                keep.held = 0; keep.pocket = false;
                room.groups.delete(gone.id);
                room.dirtyMoves.delete(gone.id);
                absorbed.push(gone.id);
                cur = keep; changed = true;
                break outer;
            }
        }
    }
    return { final: cur, absorbed, gained };
}

function canAct(room, c) { return !c.spectator && (!room.locked || c.mod); }

function touch(room) { room.lastActive = Date.now(); room.dirty = true; if (!room.startedAt) room.startedAt = Date.now(); }

function statFor(room, c) {
    const key = statKeyOf(c);
    const s = room.stats[key] || (room.stats[key] = { name: c.name, color: c.color, c: 0 });
    s.name = c.name; s.color = c.color;
    return s;
}

function handleMessage(c, msg) {
    const room = c.room;
    if (!room || !rooms.has(room.id)) return;
    switch (msg.t) {
        case 'c': { // cursor
            if (c.spectator) return;
            c.x = r1(num(msg.x)); c.y = r1(num(msg.y));
            room.dirtyCursors.add(c.pid);
            return;
        }
        case 'g': case 'pk': { // grab / pocket
            const g = room.groups.get(msg.g);
            const deny = () => send(c.ws, { t: 'deny', g: msg.g, s: g ? [g.id, g.x, g.y, g.r, g.held || 0] : null });
            if (!g || !canAct(room, c) || g.placed) return deny();
            if (g.held && g.held !== c.pid && Date.now() - g.heldAt < HOLD_TIMEOUT && [...room.clients.values()].some(o => o.pid === g.held)) return deny();
            if (msg.t === 'pk') {
                let n = 0; for (const o of room.groups.values()) if (o.held === c.pid && o.pocket) n++;
                if (n >= pocketMax(c)) return deny();
            }
            g.held = c.pid; g.heldAt = Date.now(); g.pocket = msg.t === 'pk';
            broadcast(room, { t: 'h', g: g.id, p: c.pid, pk: g.pocket ? 1 : 0 });
            return;
        }
        case 'm': { // move while held
            const g = room.groups.get(msg.g);
            if (!g || g.held !== c.pid) return;
            g.x = r1(num(msg.x, g.x)); g.y = r1(num(msg.y, g.y));
            if (room.hard) g.r = clamp(Math.round(num(msg.r, g.r)), 0, 3);
            g.heldAt = Date.now();
            room.dirtyMoves.add(g.id);
            return;
        }
        case 'd': { // drop
            const g = room.groups.get(msg.g);
            if (!g) return;
            if (g.held !== c.pid) return send(c.ws, { t: 'deny', g: msg.g, s: [g.id, g.x, g.y, g.r, g.held || 0] });
            g.x = r1(num(msg.x, g.x)); g.y = r1(num(msg.y, g.y));
            if (room.hard) g.r = clamp(Math.round(num(msg.r, g.r)), 0, 3);
            g.held = 0; g.pocket = false;
            room.dirtyMoves.delete(g.id);
            touch(room);
            const { final, absorbed, gained } = tryMerge(room, g);
            if (gained) { statFor(room, c).c += gained; if (c.hist) { c.hist.c += gained; historyDirty = true; } }
            addPoints(c, gained);
            broadcast(room, { t: 'd', p: c.pid, g: final.id, x: final.x, y: final.y, r: final.r, pl: final.placed ? 1 : 0, ab: absorbed, src: g.id, st: gained ? statsList(room) : undefined });
            if (room.groups.size === 1 && !room.completedAt) {
                room.completedAt = Date.now();
                broadcast(room, { t: 'done', at: room.completedAt, startedAt: room.startedAt, stats: statsList(room) });
                sysChat(room, `🎉 Puzzle complete! ${pieceCount(room)} pieces.`);
                // everyone who ever joined gets it marked finished in their history
                for (const m of room.members) {
                    const e = m.startsWith('u:') && history.get(m.slice(2))?.[room.id];
                    if (e) { e.done = room.completedAt; e.solve = room.startedAt ? room.completedAt - room.startedAt : null; e.pct = 1; historyDirty = true; }
                }
                // finishing bonus for every signed-in player here who connected pieces (once per account per puzzle)
                room.rewarded = room.rewarded || [];
                const bonus = Math.min(100, Math.max(10, Math.round(pieceCount(room) / 4)));
                for (const o of room.clients.values()) {
                    if (o.spectator || !o.user || room.rewarded.includes(o.user.uid)) continue;
                    if (!(room.stats['u:' + o.user.uid]?.c > 0)) continue;
                    room.rewarded.push(o.user.uid);
                    addPoints(o, bonus, 'finish');
                }
                console.log(`[Puzzles] ${room.id} completed`);
            }
            return;
        }
        case 'act': { // organize / shuffle
            if (!canAct(room, c)) return;
            if (Date.now() - room.lastOrganize < 2000) return send(c.ws, { t: 'toast', text: 'Slow down a little, someone just did that.' });
            room.lastOrganize = Date.now();
            const a = msg.a;
            let list;
            if (a === 'organize') organize(room, list = looseGroups(room, 'outside', true));
            else if (a === 'organizeAll') organize(room, list = looseGroups(room, 'all', true));
            else if (a === 'zones') organizeZones(room, list = looseGroups(room, 'all', true));
            else if (a === 'shapes') organizeShapes(room, list = looseGroups(room, 'all', true));
            else if (a === 'shuffle') scatter(room, list = looseGroups(room, 'outside', false), false);
            else if (a === 'shuffleAll') scatter(room, list = looseGroups(room, 'all', false), false);
            else return;
            touch(room);
            broadcast(room, { t: 'pos', by: c.pid, a, l: list.map(g => [g.id, g.x, g.y, g.r]) });
            const label = { organize: 'organized the pieces outside the frame', organizeAll: 'organized all pieces', zones: 'organized the pieces by zones', shapes: 'sorted the pieces by shape', shuffle: 'shuffled the pieces outside the frame', shuffleAll: 'shuffled all pieces' }[a];
            sysChat(room, `${c.name} ${label}`);
            return;
        }
        case 'chat': {
            if (c.spectator) return;
            if (room.chatDisabled && !c.mod) return send(c.ws, { t: 'toast', text: 'Chat is turned off in this room.' });
            const text = clean(msg.text, 300);
            if (!text) return;
            if (Date.now() - c.lastChat < 600) return;
            c.lastChat = Date.now();
            pushChat(room, { id: rid(6), p: c.pid, n: c.name, col: c.color, text, ts: Date.now(), v: c.user ? 1 : 0 }, c);
            return;
        }
        case 'prof': {
            c.name = clean(msg.name, 24) || c.name;
            c.color = hexColor(msg.color, c.color);
            c.cursor = allowedCursor(c, msg.cursor);
            if (!c.spectator) broadcast(room, { t: 'pu', p: playerView(c) });
            return;
        }
        case 'ghost': { // using the faint picture in the frame: shown to everyone as an eye on the players list
            const v = !!msg.v;
            if (c.spectator || v === !!c.ghost) return;
            c.ghost = v;
            broadcast(room, { t: 'pu', p: playerView(c) });
            return;
        }
        case 'ping': return send(c.ws, { t: 'pong', n: msg.n });
        case 'mod': return handleMod(c, msg);
    }
}

function handleMod(c, msg) {
    const room = c.room;
    if (!c.mod) return send(c.ws, { t: 'toast', text: 'Only the puzzle owner can do that.' });
    const metaChanged = () => {
        room.dirty = true;
        for (const o of room.clients.values()) send(o.ws, { t: 'meta', meta: o.mod ? ownerMeta(room) : publicMeta(room) });
    };
    switch (msg.a) {
        case 'lock': room.locked = !!msg.v; metaChanged(); sysChat(room, room.locked ? `🔒 ${c.name} locked the puzzle` : `🔓 ${c.name} unlocked the puzzle`); return;
        case 'chat': room.chatDisabled = !msg.v; metaChanged(); sysChat(room, room.chatDisabled ? `${c.name} turned chat off` : `${c.name} turned chat on`); return;
        case 'settings': {
            const s = msg.s || {};
            if (s.name !== undefined) room.name = clean(s.name, 60) || room.name;
            if (s.maxPlayers !== undefined) room.maxPlayers = clamp(Math.round(num(s.maxPlayers, room.maxPlayers)), 1, MAX_PLAYERS);
            if (s.password !== undefined) room.password = clean(s.password, 40);
            if (s.registeredOnly !== undefined) room.registeredOnly = !!s.registeredOnly;
            if (s.mystery !== undefined) room.mystery = !!s.mystery;
            if (s.visibility !== undefined && ['public', 'unlisted', 'group'].includes(s.visibility) && (s.visibility !== 'group' || room.groupId)) room.visibility = s.visibility;
            metaChanged();
            return;
        }
        case 'kick': {
            const target = [...room.clients.values()].find(o => o.pid === msg.p);
            if (!target || target === c || target.mod) return;
            room.banned.add(target.cid);
            if (target.user) room.banned.add('u:' + target.user.uid);
            room.dirty = true;
            send(target.ws, { t: 'kicked' });
            target.ws.close(4003, 'kicked');
            sysChat(room, `${target.name} was removed by ${c.name}`);
            return;
        }
        case 'restart': {
            for (const o of room.clients.values()) release(room, o);
            freshGroups(room);
            room.startedAt = null; room.completedAt = null; room.stats = {}; room.dirty = true;
            room.chat = [];
            broadcast(room, { t: 'reset', groups: serializeGroups(room) });
            sysChat(room, `${c.name} restarted the puzzle`);
            return;
        }
        case 'obsKey': room.obsKey = rid(16); metaChanged(); return;
        case 'delete': {
            const h = c.user && history.get(c.user.uid);
            deleteRoom(room, 'deleted').then(() => { if (h?.[room.id]) { delete h[room.id]; historyDirty = true; } })
                .catch(e => console.error('[Puzzles] delete failed:', e.message));
            return;
        }
    }
}

async function handleJoin(c, msg) {
    const room = rooms.get(String(msg.room || ''));
    const fail = (code, text, extra) => { send(c.ws, { t: 'error', code, text, ...extra }); c.ws.close(4000, code); };
    if (!room) return fail('missing', 'This puzzle doesn\'t exist or has expired.');
    c.cid = /^[A-Za-z0-9_-]{8,40}$/.test(msg.cid || '') ? msg.cid : 'anon-' + rid(10);
    c.user = msg.token ? await verifyToken(msg.token) : null;
    if (c.ws.readyState !== 1) return;
    c.name = clean(msg.name, 24) || c.user?.name || 'Guest';
    c.color = hexColor(msg.color, '#fb7c37');
    c.cursor = allowedCursor(c, msg.cursor);
    const isOwner = safeEq(msg.ownerKey, room.ownerKey) || (!!c.user && c.user.uid === room.ownerUid);
    c.mod = isOwner || !!c.user?.admin || isGroupMod(room.groupId, c.user);
    c.spectator = !!msg.obs;
    const streamUid = typeof msg.stream === 'string' ? streamKeys.get(msg.stream) : null;
    const streamOk = !!streamUid && streams.get(streamUid)?.room === room.id;
    if (c.spectator && !safeEq(msg.obs, room.obsKey) && !c.mod && !streamOk) return fail('obs', 'This overlay link is wrong or was reset. Copy a new one from the puzzle\'s Share menu.');
    const memberKey = c.user ? 'u:' + c.user.uid : null;
    if (!c.mod && !c.spectator) {
        if (room.banned.has(c.cid) || (memberKey && room.banned.has(memberKey))) return fail('kicked', 'You were removed from this puzzle.');
        if (room.visibility === 'group' && !isGroupMember(room.groupId, c.user)) {
            const g = groups.get(room.groupId);
            return fail('group', `Only members of ${g?.name || 'this group'} can join.`, g ? { group: { id: g.id, name: g.name, emoji: g.emoji, private: g.visibility === 'private' } } : undefined);
        }
        if (room.registeredOnly && !c.user) return fail('registered', 'Only signed-in players can join this puzzle.');
        const known = room.members.has(c.cid) || (memberKey && room.members.has(memberKey));
        if (room.password && !known && !safeEq(String(msg.pw || ''), room.password)) return fail('password', msg.pw ? 'Wrong password.' : 'This puzzle needs a password.');
        if (playerCount(room) >= room.maxPlayers) return fail('full', `This puzzle is full (${room.maxPlayers} players).`);
    }
    c.pid = nextPid++;
    c.room = room;
    // Played here as a guest on this browser, now signed in: the guest pieces become the account's
    const guest = c.user && !c.spectator && room.stats[c.cid];
    if (guest) {
        const acc = room.stats['u:' + c.user.uid] || (room.stats['u:' + c.user.uid] = { name: guest.name, color: guest.color, c: 0 });
        acc.c += guest.c;
        delete room.stats[c.cid];
        room.dirty = true;
    }
    c.x = room.img.w / 2; c.y = room.img.h / 2;
    // Reconnect (phones drop sockets a lot): the old socket may not have timed out yet. Hand its pocket to the new
    // connection and retire it, instead of leaving the pieces held by a dead player until the ping sweep notices.
    c.sid = /^[A-Za-z0-9]{8,24}$/.test(msg.sid || '') ? msg.sid : null;
    let resumed = false;
    if (c.sid) for (const o of room.clients.values()) {
        if (o === c || o.sid !== c.sid || o.cid !== c.cid) continue;
        histLeave(o); o.hist = null;
        resumed = !o.spectator && !c.spectator;
        room.clients.delete(o.pid);
        const freed = [];
        for (const g of room.groups.values()) if (g.held === o.pid) {
            if (g.pocket && resumed) { g.held = c.pid; broadcast(room, { t: 'h', g: g.id, p: c.pid, pk: 1 }); }
            else { g.held = 0; g.pocket = false; freed.push(g.id); }
        }
        if (freed.length) broadcast(room, { t: 'rel', g: freed });
        broadcast(room, o.spectator ? { t: 'spec', n: room.clients.size - playerCount(room) } : { t: 'pl', p: o.pid });
        try { o.ws.terminate(); } catch { /* already gone */ }
    }
    room.clients.set(c.pid, c);
    if (!c.spectator) {
        room.members.add(c.cid);
        if (memberKey) room.members.add(memberKey);
        const s = c.user && streams.get(c.user.uid);
        if (s && (s.room !== room.id || s.name !== c.name)) { s.room = room.id; s.name = c.name; streamsDirty = true; }
        if (c.user) { c.hist = histEntry(room, c.user.uid); c.hist.name = room.name; c.hist.last = c.histAt = Date.now(); }
        room.lastActive = Date.now(); room.dirty = true;
    }
    send(c.ws, {
        t: 'welcome',
        you: { pid: c.pid, mod: c.mod, owner: isOwner, spectator: c.spectator, pocketMax: pocketMax(c) },
        meta: c.mod ? ownerMeta(room) : publicMeta(room),
        groups: serializeGroups(room),
        players: [...room.clients.values()].filter(o => !o.spectator).map(playerView),
        spectators: room.clients.size - playerCount(room),
        chat: room.chat.slice(-80),
        stats: statsList(room),
    });
    if (!c.spectator) {
        broadcast(room, { t: 'pj', p: playerView(c) }, c);
        noteSubPlayer(room, c);
        if (!resumed) sysChat(room, `${c.name} joined`);
    } else broadcast(room, { t: 'spec', n: room.clients.size - playerCount(room) }, c);
}

function onConnection(ws, req) {
    const c = { ws, pid: 0, room: null, ip: clientIp(req), lastChat: 0, bucket: 120, bucketAt: Date.now(), alive: true };
    ws._tb = c;
    ws.on('pong', () => { c.alive = true; });
    ws.on('message', (data) => {
        // Token bucket: 120 burst, 80/s sustained
        const now = Date.now();
        c.bucket = Math.min(120, c.bucket + (now - c.bucketAt) * 0.08); c.bucketAt = now;
        if (--c.bucket < 0) return;
        let msg;
        try { msg = JSON.parse(data); } catch { return; }
        if (!msg || typeof msg !== 'object') return;
        if (!c.room) {
            if (msg.t === 'join' && !c.joining) {
                c.joining = true;
                handleJoin(c, msg).catch(e => { console.error('[Puzzles] join error:', e.message); ws.close(1011); });
            }
            return;
        }
        try { handleMessage(c, msg); } catch (e) { console.error('[Puzzles] message error:', e.message); }
    });
    ws.on('close', () => {
        const room = c.room;
        if (!room || !room.clients.has(c.pid)) return;
        room.clients.delete(c.pid);
        histLeave(c);
        release(room, c);
        if (!c.spectator) {
            room.lastActive = Date.now(); room.dirty = true; // empty-room timers count from when the last player left
            broadcast(room, { t: 'pl', p: c.pid });
            const sub = subByRoom.get(room.id);
            if (sub?.players?.[statKeyOf(c)]) { sub.players[statKeyOf(c)].last = Date.now(); submitDirty = true; }
            // last player gone = the session is over: forget the chat (OBS overlays still watching are told to clear it)
            if (!playerCount(room)) { room.chat = []; broadcast(room, { t: 'chatclear' }); }
            else if (rooms.has(room.id)) sysChat(room, `${c.name} left`);
        } else broadcast(room, { t: 'spec', n: room.clients.size - playerCount(room) });
    });
    ws.on('error', () => {});
}

function tick() {
    const now = Date.now();
    for (const room of rooms.values()) {
        if (!room.clients.size) continue;
        // Release holds whose holder went quiet
        for (const g of room.groups.values()) {
            if (g.held && now - g.heldAt > HOLD_TIMEOUT && !g.pocket) { g.held = 0; broadcast(room, { t: 'rel', g: [g.id] }); }
        }
        if (!room.dirtyMoves.size && !room.dirtyCursors.size) continue;
        const msg = { t: 'tk' };
        if (room.dirtyCursors.size) {
            msg.c = [];
            for (const pid of room.dirtyCursors) { const o = room.clients.get(pid); if (o) msg.c.push([pid, o.x, o.y]); }
            room.dirtyCursors.clear();
        }
        if (room.dirtyMoves.size) {
            msg.m = [];
            for (const id of room.dirtyMoves) { const g = room.groups.get(id); if (g) msg.m.push([id, g.x, g.y, g.r]); }
            room.dirtyMoves.clear();
            room.dirty = true;
        }
        const data = JSON.stringify(msg);
        for (const o of room.clients.values()) {
            if (o.ws.bufferedAmount > 4 * 1024 * 1024) continue; // slow connection: skip a frame
            send(o.ws, data);
        }
    }
}

async function saveAll() {
    for (const room of rooms.values()) if (room.dirty) await saveRoom(room).catch(e => console.error(`[Puzzles] save ${room.id} failed:`, e.message));
    if (groupsDirty) await saveGroups().catch(e => console.error('[Puzzles] groups save failed:', e.message));
    if (streamsDirty) await saveStreams().catch(e => console.error('[Puzzles] streams save failed:', e.message));
    if (unlocksDirty) await saveUnlocks().catch(e => console.error('[Puzzles] unlocks save failed:', e.message));
    if (historyDirty) await saveHistory().catch(e => console.error('[Puzzles] history save failed:', e.message));
    if (submitDirty) await saveSubmitted().catch(e => console.error('[Puzzles] submitted save failed:', e.message));
}

async function expire() {
    const now = Date.now();
    for (const room of [...rooms.values()]) {
        if (room.clients.size) continue;
        const idle = now - room.lastActive;
        const why = room.completedAt ? (now - Math.max(room.completedAt, room.lastActive) > DONE_EXPIRE && 'finished')
            : !room.startedAt ? (idle > UNTOUCHED_EXPIRE && 'abandoned, never started')
            : progressOf(room) < BARELY_PROGRESS ? (idle > BARELY_EXPIRE && 'abandoned, barely started')
            : (idle > IDLE_EXPIRE && 'idle');
        if (why) {
            console.log(`[Puzzles] Expired ${room.id} (${why})`);
            await deleteRoom(room, 'expired');
        }
    }
    for (const [ip, hits] of createHits) if (!hits.some(t => t > now - HOUR)) createHits.delete(ip);
}

async function load() {
    await fsp.mkdir(ROOM_DIR, { recursive: true });
    await fsp.mkdir(IMG_DIR, { recursive: true });
    await loadAdminData();
    for (const f of await fsp.readdir(ROOM_DIR)) {
        if (!f.endsWith('.json')) continue;
        try { const room = hydrate(JSON.parse(await fsp.readFile(path.join(ROOM_DIR, f), 'utf8'))); rooms.set(room.id, room); }
        catch (e) { console.error(`[Puzzles] skipping unreadable room ${f}:`, e.message); }
    }
    try { for (const g of JSON.parse(await fsp.readFile(GROUPS_FILE, 'utf8'))) groups.set(g.id, g); }
    catch (e) { if (e.code !== 'ENOENT') console.error('[Puzzles] groups load failed:', e.message); }
    // older files stored one cursor id per account
    try {
        for (const [uid, v] of Object.entries(JSON.parse(await fsp.readFile(UNLOCKS_FILE, 'utf8')))) {
            if (typeof v === 'string') { unlocks.set(uid, { cursors: [v], points: 0 }); continue; }
            const u = { cursors: Array.isArray(v.cursors) ? v.cursors : [], points: Number(v.points) || 0 };
            if (Array.isArray(v.kept) && v.kept.length) u.kept = v.kept;
            if (v.xmas && typeof v.xmas === 'object') u.xmas = v.xmas;
            unlocks.set(uid, u);
        }
    }
    catch (e) { if (e.code !== 'ENOENT') console.error('[Puzzles] unlocks load failed:', e.message); }
    // Dec 2026 cursor makeover, once: accounts keep the drawn cursors they picked and get those picks back
    const REFUND_MARK = path.join(ROOT, 'cursor-refund-2026.done');
    if (!fs.existsSync(REFUND_MARK)) {
        let n = 0;
        for (const u of unlocks.values()) {
            const old = u.cursors.filter(id => !cursorInfo(id));
            if (!old.length) continue;
            u.kept = [...new Set([...(u.kept || []), ...old])];
            u.cursors = u.cursors.filter(id => cursorInfo(id));
            n++;
        }
        await saveUnlocks();
        await fsp.writeFile(REFUND_MARK, new Date().toISOString());
        console.log(`[Puzzles] Cursor makeover: refunded picks for ${n} accounts`);
    }
    try { for (const [uid, s] of Object.entries(JSON.parse(await fsp.readFile(STREAMS_FILE, 'utf8')))) { streams.set(uid, s); streamKeys.set(s.key, uid); } }
    catch (e) { if (e.code !== 'ENOENT') console.error('[Puzzles] streams load failed:', e.message); }
    try { for (const [uid, h] of Object.entries(JSON.parse(await fsp.readFile(HISTORY_FILE, 'utf8')))) { history.set(uid, h); for (const id of Object.keys(h)) inHistory.add(id); } }
    catch (e) {
        if (e.code !== 'ENOENT') console.error('[Puzzles] history load failed:', e.message);
        else { // first run: fill history from the rooms that still exist
            for (const room of rooms.values()) for (const m of room.members) {
                if (!m.startsWith('u:')) continue;
                const uid = m.slice(2);
                const en = histEntry(room, uid);
                Object.assign(en, { first: room.createdAt, last: room.lastActive, c: room.stats[m]?.c || 0, pct: progressOf(room), done: room.completedAt || null, solve: room.completedAt && room.startedAt ? room.completedAt - room.startedAt : null });
            }
            console.log(`[Puzzles] Built history for ${history.size} accounts`);
        }
    }
    console.log(`[Puzzles] Loaded ${rooms.size} rooms, ${groups.size} groups`);
}

/** Hook the puzzle API into an existing http.Server (the recorder's). */
function attachPuzzles(server) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
    wss.on('connection', onConnection);
    server.on('upgrade', (req, socket, head) => {
        const url = new URL(req.url, 'http://x');
        if (url.pathname !== '/api/puzzle-ws' || !started) { socket.destroy(); return; }
        wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
    });
    setInterval(() => {
        for (const ws of wss.clients) { const c = ws._tb; if (c && !c.alive) { ws.terminate(); continue; } if (c) c.alive = false; ws.ping(); }
    }, 25 * SEC).unref();
    load().then(() => {
        started = true;
        setInterval(tick, TICK_MS).unref();
        setInterval(() => saveAll(), SAVE_MS).unref();
        setInterval(() => expire().catch(e => console.error('[Puzzles] expire failed:', e.message)), 10 * MIN).unref();
    }).catch(e => console.error('[Puzzles] startup failed:', e.message));
}

async function flushPuzzles() {
    for (const room of rooms.values()) { room.dirty = true; for (const c of room.clients.values()) histLeave(c); }
    await saveAll();
}

function isPuzzlePath(p) { return p.startsWith('/api/puzzles') || p.startsWith('/api/puzzle-groups') || p === '/api/puzzle-unlock' || p === '/api/puzzle-me' || p === '/api/puzzle-stream' || p.startsWith('/api/puzzle-gallery') || p.startsWith('/api/puzzle-sounds') || p.startsWith('/api/puzzle-cursors') || p.startsWith('/api/puzzle-admin'); }

module.exports = { attachPuzzles, handlePuzzleHttp: handleHttp, flushPuzzles, isPuzzlePath };
