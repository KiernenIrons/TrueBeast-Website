// Client side of a multiplayer puzzle room: keeps a copy of the server's pieces, draws them on a
// canvas, handles mouse / touch / keyboard, and talks to discord-bot/puzzles.js over a WebSocket.
import { PUZZLE_WS, apiUrl, clientId } from './api';
import { buildPiecePaths, padFor, rotV, isEdgePiece } from './geometry';
import { getSettings, getProfile, setAccountUnlock, toAccountUnlock, type MouseButton, type Modifier, type KeyAction, type PuzzleSettings } from './settings';
import { cursorDef, drawCursor, loadCursorList, onCursorsChange, setCursorList, type PressState, type TrailPoint } from './cursors';
import { playSound, setSharedSounds } from './sound';
import { GifPlayer, type AnimInfo } from './gifPlayer';

export interface Meta {
  id: string; name: string; w: number; h: number; cols: number; rows: number; seed: number;
  img: string; thumb: string; credit: { name: string; url: string | null } | null;
  /** animated puzzle: the original GIF, the crop the still picture was made with, and whether Vivid was on */
  anim?: AnimInfo | null;
  hard: boolean; mystery: boolean; maxPlayers: number; hasPassword: boolean; registeredOnly: boolean;
  visibility: 'public' | 'unlisted' | 'group'; groupId: string | null; groupName: string | null;
  locked: boolean; chatDisabled: boolean; createdAt: number; startedAt: number | null; completedAt: number | null;
  ownerName: string; password?: string; obsKey?: string;
}
export interface Player {
  pid: number; sk?: string; ghost?: number; name: string; color: string; cursor: string; owner: boolean; verified: boolean;
  x: number; y: number; dx: number; dy: number; last: number; trail: TrailPoint[];
  bubble?: { text: string; until: number };
  /** pressed look while they hold a piece (set by the renderer) */
  press?: PressState;
}
export interface ChatMsg { id: string; p?: number; n?: string; col?: string; text: string; ts: number; sys?: boolean; v?: number }
export interface StatRow { k?: string; name: string; color: string; c: number }
interface Group {
  id: number; x: number; y: number; r: number; dx: number; dy: number;
  placed: boolean; pieces: number[]; held: number; pocket: boolean;
  bb: [number, number, number, number]; // local bbox incl. tabs
}
export type Status = 'connecting' | 'loading' | 'ready' | 'error';
export type OrgAct = 'shapes' | 'organizeAll' | 'shuffleAll' | 'zones';
export interface OverlayOpts {
  pieces: boolean; frame: boolean; cursors: boolean; names: boolean;
  cam: 'table' | 'frame' | 'follow'; follow: string; zoom: number; bg: string | null;
}
export interface JoinOpts {
  roomId: string; mode: 'play' | 'overlay';
  token?: string | null; password?: string; ownerKey?: string; obsKey?: string; streamKey?: string; overlay?: OverlayOpts;
}
export type EngineEvent =
  | { type: 'toast'; text: string }
  | { type: 'chat'; msg: ChatMsg }
  | { type: 'done' }
  | { type: 'action'; a: OrgAct; force: boolean }
  | { type: 'preview' } | { type: 'focusChat' };

const BORDER_MS = 2600; // the "border done" light show
let glowSprite: HTMLCanvasElement | null = null;
/** A soft round light (white middle, orange edge), drawn once and stamped for the border comets. */
function borderGlowSprite() {
  if (!glowSprite) {
    glowSprite = document.createElement('canvas'); glowSprite.width = glowSprite.height = 64;
    const x = glowSprite.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,235,200,0.9)'); g.addColorStop(0.45, 'rgba(255,170,90,0.35)'); g.addColorStop(1, 'rgba(255,120,40,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  }
  return glowSprite;
}
const ROT: [number, number, number, number][] = [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]];
const BTN: MouseButton[] = ['left', 'middle', 'right'];
/** touch edge panning: dead oval in the middle (fraction of the way from centre to edge), full speed from TOUCH_PAN_FULL out */
const TOUCH_PAN_DEAD = 0.35, TOUCH_PAN_FULL = 0.85;

function modHeld(m: Modifier, e: { shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey?: boolean }) {
  return m === 'shift' ? e.shiftKey : m === 'ctrl' ? (e.ctrlKey || !!e.metaKey) : m === 'alt' ? e.altKey : false;
}

interface Confetto { x: number; y: number; vx: number; vy: number; r: number; vr: number; c: string; w: number; h: number; life: number }

export class PuzzleEngine {
  status: Status = 'connecting';
  error: { code: string; text: string; group?: { id: string; name: string; emoji: string; private: boolean } } | null = null;
  meta: Meta | null = null;
  you: { pid: number; mod: boolean; owner: boolean; spectator: boolean; pocketMax?: number } | null = null;
  /** How many pieces fit in your pocket (5, more for subscribers; the server decides). */
  get pocketMax() { return this.you?.pocketMax || 5; }
  players = new Map<number, Player>();
  spectators = 0;
  chat: ChatMsg[] = [];
  stats: StatRow[] = [];
  done: { at: number; startedAt: number | null; stats: StatRow[] } | null = null;
  loadProgress = 0;
  ping = 0;
  fps = 0;
  highlightOn = false;
  pocket: number[] = [];
  connected = false;

  groups = new Map<number, Group>();
  private pieceGroup = new Int32Array(0);
  private order: number[] = [];
  private paths: Path2D[] = [];
  private sprites: HTMLCanvasElement[] = [];
  private shadows: HTMLCanvasElement[] = [];
  private spriteKey = '';
  private img: HTMLImageElement | null = null;
  // Animated (GIF) puzzles: the player's current frame replaces the still picture, and pieces are repainted
  // from it a few at a time (animTodo = pieces still showing an older frame, animAt = round-robin position)
  private anim: GifPlayer | null = null;
  private spriteGeom: { scale: number; k: number } | null = null;
  // Animated puzzles draw pieces from ONE atlas canvas instead of per-piece sprites: each GIF frame is copied into
  // every piece's cell (plain rect copies), then the piece shapes are cut with one 'destination-in' pass of
  // atlasMask and the bevels laid on with one pass of atlasBevel. One texture, a few cheap GPU ops per frame.
  private atlas: { cv: HTMLCanvasElement; x: CanvasRenderingContext2D; mask: HTMLCanvasElement; bevel: HTMLCanvasElement; perRow: number; cw: number; ch: number; stride: number; scale: number } | null = null;
  private pw = 1; private ph = 1; private pad = 1; private n = 0;

  private ws: WebSocket | null = null;
  private opts: JoinOpts;
  private listeners = new Set<() => void>();
  private emitQueued = false;
  onEvent: ((e: EngineEvent) => void) | null = null;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  // Instant drawing: frames are drawn into this hidden canvas, then copied to the desynchronized screen canvas in one
  // step, so the screen never shows a half-drawn frame (that showed up as pieces flickering)
  private screenCtx: CanvasRenderingContext2D | null = null;
  private back: HTMLCanvasElement | null = null;
  // the kept picture of the table (see draw): redrawn only when pieces or the camera change
  private layer: HTMLCanvasElement | null = null;
  private layerCtx: CanvasRenderingContext2D | null = null;
  private layerKey = '';
  private layerLive = ''; // ids of the moving groups left out of it
  private layerCam = { x: 0, y: 0 }; // where the camera was when it was drawn
  // the highlight shine of the pieces in it, faded in and out on top (see draw)
  private shineLayer: HTMLCanvasElement | null = null;
  private shineCtx: CanvasRenderingContext2D | null = null;
  private shineReady = false;
  // something on top of the table changed (a cursor list, a picture loading): redraw without redrawing the table
  private overlayDirty = false;
  private hitCtx = document.createElement('canvas').getContext('2d')!;
  private cssW = 0; private cssH = 0; private dpr = 1;
  cam = { x: 0, y: 0, zoom: 0.3 };
  private camAnim: { x: number; y: number; zoom: number } | null = null;
  /** smooth wheel zoom: glide towards z, keeping the screen point (sx, sy) fixed */
  private wheelZoom: { z: number; sx: number; sy: number } | null = null;
  private raf = 0;
  private dirty = true;
  private lastFrame = 0;
  private frames = 0; private fpsAt = 0;
  private ro: ResizeObserver | null = null;
  private cleanups: (() => void)[] = [];
  private retry = 0;
  private closedByUs = false;
  private pingTimer = 0;
  private reconnectTimer = 0;
  /** This tab's session: lets the server hand our pocket back after a dropped connection. */
  private sid = Math.random().toString(36).slice(2, 12).padEnd(10, '0');

  // input state
  private pointer = { x: -1, y: -1, inside: false };
  private drag: { g: number; offx: number; offy: number; sx: number; sy: number; moved: boolean; toggle: boolean; btn: MouseButton; pointerId: number } | null = null;
  private pan: { x: number; y: number; pointerId: number } | null = null;
  private pocketSweep = false;
  private doneShownAt = 0;
  private keys = new Set<KeyAction>();
  private fast = false;
  private lastMoveSent = 0;
  private moveQueued = false;
  private lastCursorSent = 0;
  private cursorQueued = false;
  private touches = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; mx: number; my: number } | null = null;
  private longPress = 0;
  /** Touch: a tap on open table with pieces in the pocket puts one down when the finger lifts (a drag still pans). */
  private pocketTap: { x: number; y: number; wx: number; wy: number; pointerId: number } | null = null;
  private lastTap = { t: 0, g: -1 };
  private confetti: Confetto[] = [];
  // "Border done": when the last edge piece joins the border, a light runs round it (borderGlow = start time)
  private borderDone = false;
  private borderGlow = 0;
  private overlayBoxAt = 0;
  private overlayBox: [number, number, number, number] | null = null;

  constructor(opts: JoinOpts) {
    loadCursorList();
    this.offCursors = onCursorsChange(() => { this.overlayDirty = true; }); // a cursor picture finished loading
    this.opts = opts;
    this.connect();
  }

  // ── Store plumbing for React ─────────────────────────────────────────────
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  private emit() {
    if (this.emitQueued) return;
    this.emitQueued = true;
    queueMicrotask(() => { this.emitQueued = false; this.version++; this.listeners.forEach(l => l()); });
  }
  version = 0;
  getVersion = () => this.version;
  get progress() { return this.n <= 1 ? 1 : (this.n - this.groups.size) / (this.n - 1); }
  get placedCount() { let c = 0; for (const g of this.groups.values()) if (g.pieces.length > 1 || g.placed) c += g.pieces.length; return c; }
  get pieceTotal() { return this.n; }
  get isMod() { return !!this.you?.mod; }
  get canAct() { return !!this.you && !this.you.spectator && (!this.meta?.locked || this.you.mod); }

  // ── Networking ───────────────────────────────────────────────────────────
  private connect() {
    this.closedByUs = false;
    const ws = new WebSocket(PUZZLE_WS);
    this.ws = ws;
    ws.onopen = () => {
      const p = getProfile();
      ws.send(JSON.stringify({
        t: 'join', room: this.opts.roomId, cid: clientId(), sid: this.sid, name: p.name, color: p.color, cursor: p.cursor,
        token: this.opts.token || undefined, pw: this.opts.password || undefined,
        ownerKey: this.opts.ownerKey || undefined, obs: this.opts.mode === 'overlay' ? (this.opts.obsKey || 'none') : undefined,
        stream: this.opts.streamKey || undefined,
      }));
    };
    ws.onmessage = (ev) => {
      let m: any;
      try { m = JSON.parse(ev.data); } catch { return; }
      this.handle(m);
    };
    ws.onclose = (ev) => {
      this.connected = false;
      if (this.ws !== ws) return;
      clearInterval(this.pingTimer);
      if (this.closedByUs || this.error) { this.emit(); return; }
      if (ev.code >= 4000) { if (!this.error) this.error = { code: 'closed', text: 'Disconnected from the puzzle.' }; this.status = 'error'; this.emit(); return; }
      // Network blip or server restart: try again with backoff
      this.retry++;
      if (this.retry > 12) { this.error = { code: 'offline', text: 'Lost connection to the puzzle server.' }; this.status = 'error'; this.emit(); return; }
      this.emit();
      this.reconnectTimer = window.setTimeout(() => this.connect(), Math.min(8000, 500 * 2 ** Math.min(this.retry, 4)));
    };
  }

  private send(obj: unknown) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj));
  }

  setToken(token: string | null) { this.opts.token = token; }

  private handle(m: any) {
    switch (m.t) {
      case 'welcome': {
        this.retry = 0; this.connected = true;
        this.meta = m.meta; this.you = m.you;
        this.players.clear();
        for (const p of m.players) this.addPlayer(p);
        this.spectators = m.spectators || 0;
        this.chat = m.chat || [];
        this.stats = m.stats || [];
        this.done = m.meta.completedAt ? { at: m.meta.completedAt, startedAt: m.meta.startedAt, stats: this.stats } : null;
        this.drag = null; this.pocket = [];
        if (this.ghostOn) this.send({ t: 'ghost', v: true }); // a new connection starts with it off on the server
        this.setGroups(m.groups);
        // after a reconnect the server hands our pocketed pieces to the new connection
        for (const g of this.groups.values()) if (g.pocket && g.held === m.you.pid) this.pocket.push(g.id);
        clearInterval(this.pingTimer);
        this.pingTimer = window.setInterval(() => this.send({ t: 'ping', n: performance.now() }), 5000);
        this.send({ t: 'ping', n: performance.now() });
        if (!this.img) this.loadImage(); else { this.status = 'ready'; this.dirty = true; }
        this.emit();
        return;
      }
      case 'error': this.error = { code: m.code, text: m.text, group: m.group }; this.status = 'error'; this.emit(); return;
      case 'kicked': this.error = { code: 'kicked', text: 'You were removed from this puzzle.' }; this.status = 'error'; this.emit(); return;
      case 'sounds': setSharedSounds(m.sounds); return;
      case 'cursors': setCursorList(m.cursors, m.xmas); this.overlayDirty = true; return;
      case 'gone': this.error = { code: 'gone', text: m.reason === 'deleted' ? 'The owner deleted this puzzle.' : 'This puzzle has expired.' }; this.status = 'error'; this.emit(); return;
      case 'pong': this.ping = Math.round(performance.now() - m.n); return;
      case 'tk': {
        const now = performance.now();
        if (m.c) for (const [pid, x, y] of m.c) {
          if (pid === this.you?.pid) continue;
          const p = this.players.get(pid); if (!p) continue;
          p.x = x; p.y = y; p.last = now;
          p.trail.push({ x, y, t: now }); if (p.trail.length > 14) p.trail.shift();
        }

        if (m.m) for (const [id, x, y, r] of m.m) {
          const g = this.groups.get(id);
          if (!g || g.held === this.you?.pid) continue;
          g.x = x; g.y = y; g.r = r;
          this.toFront(g);
        }
        this.overlayDirty = true; // cursors and carried pieces are drawn on top of the kept table picture
        return;
      }
      case 'h': {
        const g = this.groups.get(m.g); if (!g) return;
        g.held = m.p; g.pocket = !!m.pk;
        if (m.p !== this.you?.pid) {
          this.toFront(g);
          if (this.drag?.g === g.id) this.drag = null;
          this.pocket = this.pocket.filter(x => x !== g.id);
        }
        this.dirty = true;
        return;
      }
      case 'deny': {
        const g = this.groups.get(m.g);
        if (g && m.s) { g.x = m.s[1]; g.y = m.s[2]; g.r = m.s[3]; g.held = m.s[4]; g.pocket = false; }
        if (this.drag?.g === m.g) this.drag = null;
        this.pocket = this.pocket.filter(x => x !== m.g);
        this.dirty = true; this.emit();
        return;
      }
      case 'rel': {
        for (const id of m.g) {
          const g = this.groups.get(id); if (!g) continue;
          g.held = 0; g.pocket = false;
          if (this.drag?.g === id) this.drag = null;
        }
        this.pocket = this.pocket.filter(x => !m.g.includes(x));
        this.dirty = true; this.emit();
        return;
      }
      case 'd': return this.onDrop(m);
      case 'pos': {
        const reduced = getSettings().a11y.reducedMotion;
        if (m.a) playSound('sort', m.by === this.you?.pid);
        for (const [id, x, y, r] of m.l) {
          const g = this.groups.get(id); if (!g) continue;
          g.x = x; g.y = y; g.r = r;
          if (reduced) { g.dx = x; g.dy = y; }
        }
        this.dirty = true;
        return;
      }
      case 'reset':
        this.drag = null; this.pocket = []; this.done = null; this.stats = []; this.chat = [];
        if (this.meta) { this.meta.completedAt = null; this.meta.startedAt = null; }
        this.setGroups(m.groups); this.emit();
        return;
      case 'meta': this.meta = m.meta; this.dirty = true; this.emit(); return;
      case 'pts': { // puzzle points (signed-in players): a finishing bonus or a new cursor pick
        setAccountUnlock(toAccountUnlock(m));
        if (m.newPick) this.onEvent?.({ type: 'toast', text: `🎁 New cursor pick! ${m.points} puzzle points. Open Your cursor to choose one.` });
        else if (m.why === 'finish') this.onEvent?.({ type: 'toast', text: `+${m.gained} puzzle points for finishing. ${m.next - m.points} to your next cursor pick.` });
        return;
      }
      case 'pj': this.addPlayer(m.p); playSound('join'); this.emit(); return;
      case 'pl': this.players.delete(m.p); this.dirty = true; this.emit(); return;
      case 'pu': { const p = this.players.get(m.p.pid); if (p) Object.assign(p, { name: m.p.name, color: m.p.color, cursor: m.p.cursor, ghost: m.p.ghost }); this.dirty = true; this.emit(); return; }
      case 'spec': this.spectators = m.n; this.emit(); return;
      case 'chatclear': this.chat = []; this.emit(); return;
      case 'chat': {
        const msg: ChatMsg = m.m;
        this.chat.push(msg); if (this.chat.length > 200) this.chat.splice(0, this.chat.length - 200);
        if (!msg.sys && msg.p) {
          const p = this.players.get(msg.p);
          if (p) p.bubble = { text: msg.text.length > 60 ? msg.text.slice(0, 58) + '…' : msg.text, until: performance.now() + 6000 };
          if (msg.p !== this.you?.pid) playSound('chat');
        }
        this.onEvent?.({ type: 'chat', msg });
        this.emit();
        return;
      }
      case 'done':
        this.done = { at: m.at, startedAt: m.startedAt, stats: m.stats };
        this.stats = m.stats;
        if (this.meta) this.meta.completedAt = m.at;
        playSound('party');
        if (getSettings().a11y.confetti && !getSettings().a11y.reducedMotion) this.burstConfetti();
        this.onEvent?.({ type: 'done' });
        this.emit();
        return;
      case 'toast': this.onEvent?.({ type: 'toast', text: m.text }); return;
    }
  }

  private addPlayer(p: any) {
    this.players.set(p.pid, { ...p, dx: p.x, dy: p.y, last: 0, trail: [] });
  }

  private setGroups(list: any[]) {
    if (!this.meta) return;
    const { cols, rows, w, h } = this.meta;
    this.n = cols * rows;
    this.pw = w / cols; this.ph = h / rows; this.pad = padFor(this.pw, this.ph);
    this.groups.clear();
    this.pieceGroup = new Int32Array(this.n);
    for (const [id, x, y, r, placed, pieces, held, pocket] of list) {
      const g: Group = { id, x, y, r, dx: x, dy: y, placed: !!placed, pieces, held: held || 0, pocket: !!pocket, bb: [0, 0, 0, 0] };
      this.computeBB(g);
      this.groups.set(id, g);
      for (const p of pieces) this.pieceGroup[p] = id;
    }
    this.order = [...this.groups.values()].sort((a, b) => (+b.placed - +a.placed) || (a.pieces.length - b.pieces.length)).map(g => g.id);
    this.borderDone = !!this.borderComplete(); this.borderGlow = 0; // already done when we arrived: no show
    this.dirty = true;
  }

  /** The border is finished: every edge piece is in the frame, or they're all joined in one group.
   *  Only counts when there's a middle too (a 2-row puzzle is all border). Returns the group holding it, or true. */
  private borderComplete(): boolean | Group {
    const m = this.meta; if (!m || m.cols < 3 || m.rows < 3) return false;
    let one: number | null = null, allPlaced = true, same = true;
    for (let p = 0; p < this.n; p++) {
      if (!isEdgePiece(p, m.cols, m.rows)) continue;
      const g = this.groups.get(this.pieceGroup[p]);
      if (!g) return false;
      if (!g.placed) allPlaced = false;
      if (one === null) one = g.id; else if (one !== g.id) same = false;
      if (!allPlaced && !same) return false;
    }
    if (same && one !== null) return this.groups.get(one)!;
    return allPlaced;
  }
  /** Starts the "border done" show the moment the border is finished; true if it did. */
  private checkBorder() {
    if (this.borderDone) return false;
    const r = this.borderComplete(); if (!r) return false;
    this.borderDone = true;
    if (this.meta?.completedAt || this.groups.size <= 1) return false; // the whole puzzle just finished: the finish show takes over
    this.borderGlow = performance.now();
    playSound('border');
    this.onEvent?.({ type: 'toast', text: '✨ The border is done!' });
    return true;
  }

  private computeBB(g: Group) {
    const { cols } = this.meta!;
    let c0 = 1e9, r0 = 1e9, c1 = -1, r1 = -1;
    for (const p of g.pieces) { const c = p % cols, r = Math.floor(p / cols); if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r; }
    g.bb = [c0 * this.pw - this.pad, r0 * this.ph - this.pad, (c1 + 1) * this.pw + this.pad, (r1 + 1) * this.ph + this.pad];
  }

  private worldBB(g: Group, useDisplay = true): [number, number, number, number] {
    const ox = useDisplay ? g.dx : g.x, oy = useDisplay ? g.dy : g.y;
    const [x0, y0, x1, y1] = g.bb;
    let a = 1e12, b = 1e12, c = -1e12, d = -1e12;
    for (const [px, py] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      const [rx, ry] = rotV(px, py, g.r);
      if (rx < a) a = rx; if (rx > c) c = rx; if (ry < b) b = ry; if (ry > d) d = ry;
    }
    return [a + ox, b + oy, c + ox, d + oy];
  }

  private toFront(g: Group) {
    if (g.placed) return;
    const i = this.order.lastIndexOf(g.id);
    if (i === this.order.length - 1) return;
    if (i >= 0) this.order.splice(i, 1);
    this.order.push(g.id);
  }

  private onDrop(m: any) {
    const g = this.groups.get(m.g); if (!g) return;
    const mine = m.p === this.you?.pid;
    if (m.st) this.stats = m.st;
    for (const id of m.ab as number[]) {
      const o = this.groups.get(id); if (!o) continue;
      for (const p of o.pieces) { g.pieces.push(p); this.pieceGroup[p] = g.id; }
      this.groups.delete(id);
      const i = this.order.indexOf(id); if (i >= 0) this.order.splice(i, 1);
      if (this.drag?.g === id) this.drag = null;
    }
    // We dropped it and already picked it up (or pocketed it) again before this confirmation came back. The server
    // has our new grab queued after this drop, so keep holding: cancelling here left everyone else seeing it "held"
    // by us while it sat still, because we had stopped sending moves.
    const regrabbed = mine && !m.pl && (this.drag?.g === g.id || this.pocket.includes(g.id));
    if (!regrabbed) this.pocket = this.pocket.filter(x => this.groups.has(x) && x !== g.id);
    const wasPlaced = g.placed;
    if (regrabbed) {
      if (this.drag?.g !== g.id) { g.x = g.dx = m.x; g.y = g.dy = m.y; g.r = m.r; } // pocketed: keep the server's spot for when it comes out
      g.placed = false;
    } else {
      g.x = m.x; g.y = m.y; g.r = m.r; g.placed = !!m.pl; g.held = 0; g.pocket = false;
      if (mine && !m.ab.length && !(g.placed && !wasPlaced)) { g.dx = g.x; g.dy = g.y; }
      if (getSettings().a11y.reducedMotion) { g.dx = g.x; g.dy = g.y; }
      if (this.drag?.g === g.id) this.drag = null;
    }
    this.computeBB(g);
    if (g.placed) {
      const i = this.order.indexOf(g.id); if (i >= 0) this.order.splice(i, 1);
      let k = 0; while (k < this.order.length && this.groups.get(this.order[k])?.placed) k++;
      this.order.splice(k, 0, g.id);
    } else this.toFront(g);
    const border = this.checkBorder(); // plays its own sound instead (one sound per action)
    if (m.ab.length || (g.placed && !wasPlaced)) {
      if (!border) playSound(g.placed && !wasPlaced && !m.ab.length ? 'frame' : 'snap', mine);
      this.emit();
    } else if (mine && !border) playSound('drop');
    this.dirty = true;
  }

  // ── Image + sprites ──────────────────────────────────────────────────────
  private loadImage() {
    if (!this.meta) return;
    this.status = 'loading'; this.loadProgress = 0; this.emit();
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => { this.img = img; this.loadAnim(); this.buildSprites().catch(e => { this.error = { code: 'image', text: 'Couldn\'t draw the puzzle: ' + e.message }; this.status = 'error'; this.emit(); }); };
    img.onerror = () => { this.error = { code: 'image', text: 'Couldn\'t load the puzzle picture. Refresh to try again.' }; this.status = 'error'; this.emit(); };
    img.src = apiUrl(this.meta.img);
  }

  private loadAnim() {
    const a = this.meta?.anim;
    if (!a || this.anim) return;
    GifPlayer.load({ ...a, url: apiUrl(a.url) }).then(p => {
      if (!p || this.meta?.anim?.url !== a.url) return;
      this.anim = p;
      if (this.status === 'ready') this.buildAtlas();
      this.dirty = true;
    }).catch(() => { /* the still picture keeps working */ });
  }

  /** What pieces and the finished picture are cut from: the GIF's current frame, or the still picture. */
  private get pic(): HTMLImageElement | HTMLCanvasElement | null { return this.anim?.out ?? this.img; }
  /** The live picture (the playing GIF's current frame), for previews; null for still puzzles. */
  animFrame(): HTMLCanvasElement | null { return this.anim?.out ?? null; }

  private spriteSettingsKey(s: PuzzleSettings) {
    return `${s.perf.distinct}|${s.perf.quality}|${s.a11y.shadows}`;
  }

  /** Called when settings change; rebuilds sprites if shape/quality settings changed. */
  settingsChanged() {
    const s = getSettings();
    if (this.img && this.spriteKey && this.spriteKey !== this.spriteSettingsKey(s)) this.buildSprites();
    if (this.ctx && this.canvas) this.applyCanvasCursor();
    this.dirty = true;
  }

  private async buildSprites() {
    const meta = this.meta!;
    const s = getSettings();
    const key = this.spriteSettingsKey(s);
    this.spriteKey = key;
    const n = meta.cols * meta.rows;
    const distinct = s.perf.distinct === 'always' || (s.perf.distinct === 'auto' && n <= 1000);
    const low = s.perf.quality === 'low' || (s.perf.quality === 'auto' && n > 700);
    const { pw, ph, pad } = this;
    this.paths = buildPiecePaths(meta.cols, meta.rows, pw, ph, meta.seed, distinct);
    const sw = pw + 2 * pad, sh = ph + 2 * pad;
    const maxSide = low ? 220 : 560;
    const scale = Math.min(low ? 0.6 : 1.25, maxSide / Math.max(sw, sh));
    const k = Math.min(pw, ph) * 0.014; // bevel width: kept thin so finished pictures don't show a heavy grid
    this.spriteGeom = { scale, k };
    const sprites: HTMLCanvasElement[] = [], shadows: HTMLCanvasElement[] = [];
    let t0 = performance.now();
    for (let i = 0; i < n; i++) {
      if (this.spriteKey !== key) return; // superseded
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.ceil(sw * scale)); cv.height = Math.max(1, Math.ceil(sh * scale));
      this.paintPiece(i, cv);
      const path = this.paths[i];
      sprites.push(cv);
      if (s.a11y.shadows) {
        const ss = scale * 0.5;
        const sc = document.createElement('canvas');
        sc.width = Math.max(1, Math.ceil(sw * ss)); sc.height = Math.max(1, Math.ceil(sh * ss));
        const y = sc.getContext('2d')!;
        y.setTransform(ss, 0, 0, ss, pad * ss, pad * ss);
        y.filter = `blur(${Math.max(1, k * 1.6 * ss)}px)`;
        y.fillStyle = 'rgba(0,0,0,0.55)';
        y.fill(path);
        shadows.push(sc);
      }
      if (performance.now() - t0 > 30) {
        this.loadProgress = i / n; this.emit();
        await new Promise(res => setTimeout(res, 0));
        t0 = performance.now();
      }
    }
    this.sprites = sprites; this.shadows = shadows;
    if (this.anim) this.buildAtlas();
    this.loadProgress = 1;
    const first = this.status !== 'ready';
    this.status = 'ready';
    if (first) this.fitAll(true);
    this.dirty = true;
    this.emit();
  }

  /** Draws piece i's part of the picture (the GIF's current frame when animated) into its sprite. */
  private paintPiece(i: number, cv: HTMLCanvasElement) {
    const meta = this.meta!, src = this.pic!, g = this.spriteGeom!;
    const { pw, ph, pad } = this, { scale, k } = g;
    const sw0 = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
    const sh0 = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
    const iw = sw0 / meta.w, ih = sh0 / meta.h, W = meta.w, H = meta.h;
    const c = i % meta.cols, r = Math.floor(i / meta.cols);
    const x = cv.getContext('2d')!;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, cv.width, cv.height);
    x.setTransform(scale, 0, 0, scale, pad * scale, pad * scale);
    const path = this.paths[i];
    x.save();
    x.clip(path);
    const sx0 = Math.max(0, c * pw - pad), sy0 = Math.max(0, r * ph - pad);
    const sx1 = Math.min(W, (c + 1) * pw + pad), sy1 = Math.min(H, (r + 1) * ph + pad);
    x.drawImage(src, sx0 * iw, sy0 * ih, (sx1 - sx0) * iw, (sy1 - sy0) * ih, sx0 - c * pw, sy0 - r * ph, sx1 - sx0, sy1 - sy0);
    // bevel: light along the top-left inside edge, dark along the bottom-right
    x.lineJoin = 'round';
    x.save(); x.translate(k, k); x.lineWidth = k * 2; x.strokeStyle = 'rgba(255,255,255,0.24)'; x.stroke(path); x.restore();
    x.save(); x.translate(-k, -k); x.lineWidth = k * 2; x.strokeStyle = 'rgba(0,0,0,0.26)'; x.stroke(path); x.restore();
    x.restore();
    x.lineWidth = Math.max(0.5, k * 0.5); x.strokeStyle = 'rgba(0,0,0,0.2)'; x.stroke(path);
  }

  /** Lays out the atlas for an animated puzzle and draws its fixed layers (shape masks + bevels). Cells follow
   *  the GIF's own resolution (with a floor for crisp edges) and the atlas is kept under 4000px a side. */
  private buildAtlas() {
    const a = this.anim, meta = this.meta, g = this.spriteGeom;
    if (!a || !meta || !g || !this.paths.length) { this.atlas = null; return; }
    const { pw, ph, pad } = this, n = this.paths.length, k = g.k;
    const sw = pw + 2 * pad, sh = ph + 2 * pad;
    const density = a.out.width / meta.w;                // GIF pixels per puzzle unit
    // at least ~150px a cell so piece edges stay crisp when zoomed in, even for small GIFs
    let scale = Math.min(g.scale, Math.max(density * 2, 150 / Math.max(sw, sh)));
    scale = Math.min(scale, Math.sqrt((4000 * 4000 * 0.85) / (n * sw * sh)));
    const cw = Math.max(1, Math.ceil(sw * scale)), ch = Math.max(1, Math.ceil(sh * scale)), stride = 2; // gap so cells never bleed
    const perRow = Math.max(1, Math.min(Math.floor(4000 / (cw + stride)), Math.ceil(Math.sqrt(n * (ch + stride) / (cw + stride)))));
    const W = perRow * (cw + stride), H = Math.ceil(n / perRow) * (ch + stride);
    const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
    const mask = mk(), bevel = mk(), cv = mk();
    const mx = mask.getContext('2d')!, bx = bevel.getContext('2d')!;
    mx.fillStyle = '#fff';
    bx.lineJoin = 'round';
    for (let i = 0; i < n; i++) {
      const ox = (i % perRow) * (cw + stride), oy = Math.floor(i / perRow) * (ch + stride);
      const path = this.paths[i];
      mx.setTransform(scale, 0, 0, scale, ox + pad * scale, oy + pad * scale);
      mx.fill(path);
      bx.setTransform(scale, 0, 0, scale, ox + pad * scale, oy + pad * scale);
      bx.save(); bx.clip(path);
      bx.save(); bx.translate(k, k); bx.lineWidth = k * 2; bx.strokeStyle = 'rgba(255,255,255,0.24)'; bx.stroke(path); bx.restore();
      bx.save(); bx.translate(-k, -k); bx.lineWidth = k * 2; bx.strokeStyle = 'rgba(0,0,0,0.26)'; bx.stroke(path); bx.restore();
      bx.restore();
      bx.lineWidth = Math.max(0.5, k * 0.5); bx.strokeStyle = 'rgba(0,0,0,0.2)'; bx.stroke(path);
    }
    this.atlas = { cv, x: cv.getContext('2d')!, mask, bevel, perRow, cw, ch, stride, scale };
    this.paintAtlas();
  }

  /** Copies the GIF's current frame into every piece's cell, then cuts the shapes and adds the bevels. */
  private paintAtlas() {
    const A = this.atlas, a = this.anim, meta = this.meta;
    if (!A || !a || !meta) return;
    const src = a.out, x = A.x, { pw, ph, pad } = this, { scale, perRow, cw, ch, stride } = A;
    const iw = src.width / meta.w, ih = src.height / meta.h, Wd = meta.w, Hd = meta.h, cols = meta.cols;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalCompositeOperation = 'source-over';
    x.clearRect(0, 0, A.cv.width, A.cv.height);
    x.imageSmoothingEnabled = true;
    for (let i = 0, n = this.paths.length; i < n; i++) {
      const c = i % cols, r = (i / cols) | 0;
      const ox = (i % perRow) * (cw + stride), oy = ((i / perRow) | 0) * (ch + stride);
      const sx0 = Math.max(0, c * pw - pad), sy0 = Math.max(0, r * ph - pad);
      const sx1 = Math.min(Wd, (c + 1) * pw + pad), sy1 = Math.min(Hd, (r + 1) * ph + pad);
      x.drawImage(src, sx0 * iw, sy0 * ih, (sx1 - sx0) * iw, (sy1 - sy0) * ih,
        ox + (sx0 - c * pw + pad) * scale, oy + (sy0 - r * ph + pad) * scale, (sx1 - sx0) * scale, (sy1 - sy0) * scale);
    }
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(A.mask, 0, 0);
    x.globalCompositeOperation = 'source-over';
    x.drawImage(A.bevel, 0, 0);
  }

  /** Draws piece p: from the atlas for animated puzzles, otherwise from its own sprite. */
  private blit(ctx: CanvasRenderingContext2D, p: number, dx: number, dy: number, dw: number, dh: number) {
    const A = this.atlas;
    if (A) ctx.drawImage(A.cv, (p % A.perRow) * (A.cw + A.stride), ((p / A.perRow) | 0) * (A.ch + A.stride), A.cw, A.ch, dx, dy, dw, dh);
    else ctx.drawImage(this.sprites[p], dx, dy, dw, dh);
  }

  /** Animated puzzles: move the GIF on; when its frame changes, repaint the atlas. True = redraw the table. */
  private stepAnim(t: number): boolean {
    const a = this.anim;
    if (!a || this.status !== 'ready' || !this.atlas) return false;
    if (!a.tick(t)) return false;
    this.paintAtlas();
    return true;
  }

  // ── Canvas setup ─────────────────────────────────────────────────────────
  attach(canvas: HTMLCanvasElement) {
    if (this.canvas === canvas) return;
    this.detachCanvas();
    this.canvas = canvas;
    const s = getSettings();
    if (s.perf.lowLatency) {
      this.screenCtx = canvas.getContext('2d', { alpha: true, desynchronized: true }) as CanvasRenderingContext2D;
      this.back = document.createElement('canvas');
      this.ctx = this.back.getContext('2d', { alpha: true }) as CanvasRenderingContext2D;
    } else {
      this.screenCtx = null; this.back = null;
      this.ctx = canvas.getContext('2d', { alpha: true }) as CanvasRenderingContext2D;
    }
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      this.cssW = r.width; this.cssH = r.height;
      canvas.width = Math.max(1, Math.round(r.width * this.dpr));
      canvas.height = Math.max(1, Math.round(r.height * this.dpr));
      if (this.back) { this.back.width = canvas.width; this.back.height = canvas.height; }
      this.dirty = true;
    };
    this.ro = new ResizeObserver(resize);
    this.ro.observe(canvas);
    resize();
    if (this.opts.mode === 'play') this.bindInput(canvas);
    this.applyCanvasCursor();
    this.raf = requestAnimationFrame(this.frame);
  }

  private detachCanvas() {
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect(); this.ro = null;
    this.cleanups.forEach(f => f()); this.cleanups = [];
    this.canvas = null; this.ctx = null; this.screenCtx = null; this.back = null;
  }

  private offCursors: () => void;
  destroy() {
    this.offCursors();
    this.closedByUs = true;
    clearInterval(this.pingTimer);
    clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.detachCanvas();
    this.listeners.clear();
  }

  private applyCanvasCursor() {
    if (!this.canvas) return;
    const s = getSettings();
    if (this.opts.mode === 'overlay') { this.canvas.style.cursor = 'none'; return; }
    if (s.players.showOwnCursor || (this.drag && s.a11y.hideCursorDrag)) { this.canvas.style.cursor = 'none'; return; }
    if (this.drag) { this.canvas.style.cursor = 'grabbing'; return; }
    if (this.pan) { this.canvas.style.cursor = 'grabbing'; return; }
    const hit = this.pointer.inside ? this.hitTest(...this.screenToWorld(this.pointer.x, this.pointer.y)) : null;
    this.canvas.style.cursor = hit && !hit.placed && this.canAct ? 'grab' : 'default';
  }

  // ── Camera ───────────────────────────────────────────────────────────────
  screenToWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.cssW / 2) / this.cam.zoom + this.cam.x, (sy - this.cssH / 2) / this.cam.zoom + this.cam.y];
  }
  worldToScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.cam.x) * this.cam.zoom + this.cssW / 2, (wy - this.cam.y) * this.cam.zoom + this.cssH / 2];
  }
  private zoomLimits() {
    const m = this.meta;
    const size = m ? Math.max(m.w, m.h) : 2000;
    return [Math.min(0.05, 300 / (size * 6)), Math.max(3, 600 / Math.max(10, Math.min(this.pw, this.ph)))];
  }
  private setZoom(z: number, sx = this.cssW / 2, sy = this.cssH / 2) {
    const [lo, hi] = this.zoomLimits();
    z = Math.max(lo, Math.min(hi, z));
    const [bx, by] = this.screenToWorld(sx, sy);
    this.cam.zoom = z;
    const [ax, ay] = this.screenToWorld(sx, sy);
    this.cam.x += bx - ax; this.cam.y += by - ay;
    this.camAnim = null;
    this.dirty = true;
  }
  /** true while this player is carrying a piece */
  get dragging() { return !!this.drag; }
  zoomBy(f: number) { this.wheelZoom = null; this.setZoom(this.cam.zoom * f); }

  private tableBox(): [number, number, number, number] {
    let a = 0, b = 0, c = this.meta?.w || 1, d = this.meta?.h || 1;
    for (const g of this.groups.values()) {
      if (g.pocket) continue;
      const [x0, y0, x1, y1] = this.worldBB(g, false);
      if (x0 < a) a = x0; if (y0 < b) b = y0; if (x1 > c) c = x1; if (y1 > d) d = y1;
    }
    return [a, b, c, d];
  }
  private fitBox([a, b, c, d]: [number, number, number, number], margin = 1.08) {
    const z = Math.min(this.cssW / ((c - a) * margin || 1), this.cssH / ((d - b) * margin || 1));
    const [lo, hi] = this.zoomLimits();
    return { x: (a + c) / 2, y: (b + d) / 2, zoom: Math.max(lo, Math.min(hi, z)) };
  }
  private moveCam(target: { x: number; y: number; zoom: number }, instant: boolean) {
    this.wheelZoom = null;
    if (instant || getSettings().a11y.reducedMotion) { this.cam = { ...target }; this.camAnim = null; }
    else this.camAnim = target;
    this.dirty = true;
  }
  fitAll(instant = false) { if (this.cssW) this.moveCam(this.fitBox(this.tableBox()), instant); }
  center() {
    if (!this.meta) return;
    this.moveCam(this.fitBox([0, 0, this.meta.w, this.meta.h], 1.25), false);
  }

  // ── Actions used by the UI ───────────────────────────────────────────────
  act(a: OrgAct) { if (this.canAct) this.send({ t: 'act', a }); }
  mod(a: string, extra: Record<string, unknown> = {}) { this.send({ t: 'mod', a, ...extra }); }
  private ghostOn = false;
  /** Tell the table whether we're using the faint picture in the frame (eye on the players list). */
  setGhost(v: boolean) {
    if (v === this.ghostOn) return;
    this.ghostOn = v;
    if (this.connected) this.send({ t: 'ghost', v });
  }
  sendChat(text: string) { this.send({ t: 'chat', text }); }
  updateProfile() {
    const p = getProfile();
    this.send({ t: 'prof', name: p.name, color: p.color, cursor: p.cursor });
    const me = this.you && this.players.get(this.you.pid);
    if (me) { me.name = p.name; me.color = p.color; me.cursor = p.cursor; }
    this.emit();
  }
  toggleHighlight() { this.highlightOn = !this.highlightOn; this.dirty = true; this.emit(); }
  /** Auto spotlight only for the last 5 pieces (5 joins left to finish). */
  get autoHighlightActive() { const left = this.groups.size - 1; return getSettings().a11y.autoHighlight && left > 0 && left <= 5; }

  // ── Hit testing ──────────────────────────────────────────────────────────
  /** Exact hit first; if that misses, accept a piece whose edge is within a few screen pixels,
   *  so grabbing near an outline (between tabs, just past an edge) picks the piece instead of panning. */
  private hitTest(wx: number, wy: number): Group | null {
    if (!this.meta || !this.paths.length) return null;
    const exact = this.hitScan(wx, wy, 0);
    if (exact) return exact;
    const tol = Math.min(16 / this.cam.zoom, 0.3 * Math.min(this.pw, this.ph));
    return this.hitScan(wx, wy, tol);
  }

  private hitScan(wx: number, wy: number, tol: number): Group | null {
    const { cols, rows } = this.meta!;
    if (tol > 0) { this.hitCtx.lineWidth = tol * 2; this.hitCtx.lineJoin = 'round'; }
    for (let i = this.order.length - 1; i >= 0; i--) {
      const g = this.groups.get(this.order[i]);
      if (!g || g.pocket) continue;
      const [a, b, c, d] = this.worldBB(g);
      if (wx < a - tol || wx > c + tol || wy < b - tol || wy > d + tol) continue;
      const [lx, ly] = rotV(wx - g.dx, wy - g.dy, (4 - g.r) & 3);
      const col = Math.floor(lx / this.pw), row = Math.floor(ly / this.ph);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const cc = col + dc, rr = row + dr;
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue;
        const p = rr * cols + cc;
        if (this.pieceGroup[p] !== g.id) continue;
        const px = lx - cc * this.pw, py = ly - rr * this.ph;
        if (tol > 0 ? this.hitCtx.isPointInStroke(this.paths[p], px, py) : this.hitCtx.isPointInPath(this.paths[p], px, py)) return g;
      }
    }
    return null;
  }

  // ── Piece handling ───────────────────────────────────────────────────────
  private startDrag(g: Group, wx: number, wy: number, btn: MouseButton, pointerId: number) {
    if (!this.canAct || g.placed) return false;
    if (g.held && g.held !== this.you!.pid) { this.onEvent?.({ type: 'toast', text: 'Someone else is holding that piece.' }); return false; }
    this.send({ t: 'g', g: g.id });
    g.held = this.you!.pid;
    g.dx = g.x; g.dy = g.y;
    this.toFront(g);
    this.drag = { g: g.id, offx: g.x - wx, offy: g.y - wy, sx: this.pointer.x, sy: this.pointer.y, moved: false, toggle: false, btn, pointerId };
    playSound('pick');
    this.applyCanvasCursor();
    this.dirty = true;
    return true;
  }

  private dragTo(wx: number, wy: number) {
    const d = this.drag; if (!d) return;
    const g = this.groups.get(d.g); if (!g) { this.drag = null; return; }
    g.x = g.dx = wx + d.offx; g.y = g.dy = wy + d.offy;
    this.queueMove();
    this.overlayDirty = true; // a carried group is drawn on top of the kept table picture
  }

  private queueMove() {
    if (this.moveQueued) return;
    const wait = Math.max(0, 40 - (performance.now() - this.lastMoveSent));
    this.moveQueued = true;
    setTimeout(() => {
      this.moveQueued = false;
      const d = this.drag; if (!d) return;
      const g = this.groups.get(d.g); if (!g) return;
      this.lastMoveSent = performance.now();
      this.send({ t: 'm', g: g.id, x: g.x, y: g.y, r: g.r });
    }, wait);
  }

  private endDrag() {
    const d = this.drag; if (!d) return;
    this.drag = null;
    const g = this.groups.get(d.g);
    if (g) this.send({ t: 'd', g: g.id, x: g.x, y: g.y, r: g.r });
    this.applyCanvasCursor();
    this.dirty = true;
  }

  /** Rotate a group by dir quarter turns around a world point. */
  private rotateGroup(g: Group, dir: number, px: number, py: number) {
    const [rx, ry] = rotV(g.x - px, g.y - py, (dir + 4) & 3);
    g.x = g.dx = px + rx; g.y = g.dy = py + ry;
    g.r = (g.r + dir + 4) & 3;
    this.dirty = true;
  }

  rotate(dir: number) {
    if (!this.meta?.hard || !this.canAct) return;
    const [wx, wy] = this.screenToWorld(this.pointer.x, this.pointer.y);
    if (this.drag) {
      const g = this.groups.get(this.drag.g); if (!g) return;
      this.rotateGroup(g, dir, wx, wy);
      this.drag.offx = g.x - wx; this.drag.offy = g.y - wy;
      this.queueMove();
      return;
    }
    const g = this.hitTest(wx, wy);
    if (g && !g.placed) this.clickRotate(g, dir);
  }

  private clickRotate(g: Group, dir = 1) {
    if (!this.meta?.hard || !this.canAct || g.placed || (g.held && g.held !== this.you!.pid)) return;
    const [cx, cy] = this.groupCenter(g);
    if (!g.held) this.send({ t: 'g', g: g.id });
    this.rotateGroup(g, dir, cx, cy);
    this.send({ t: 'd', g: g.id, x: g.x, y: g.y, r: g.r });
    playSound('pick');
  }

  private groupCenter(g: Group): [number, number] {
    const { cols } = this.meta!;
    let sx = 0, sy = 0;
    for (const p of g.pieces) { sx += (p % cols + 0.5) * this.pw; sy += (Math.floor(p / cols) + 0.5) * this.ph; }
    const [rx, ry] = rotV(sx / g.pieces.length, sy / g.pieces.length, g.r);
    return [g.x + rx, g.y + ry];
  }

  private pocketGroup(g: Group) {
    if (!this.canAct || g.placed || g.held || g.pieces.length > 1 || this.pocket.length >= this.pocketMax || this.pocket.includes(g.id)) {
      if (this.pocket.length >= this.pocketMax) this.onEvent?.({ type: 'toast', text: `Your pocket is full (${this.pocketMax} pieces). Put some down first.` });
      return;
    }
    this.send({ t: 'pk', g: g.id });
    g.held = this.you!.pid; g.pocket = true;
    this.pocket.push(g.id);
    playSound('pick');
    this.dirty = true; this.emit();
  }

  /** Put down the top piece of the pocket stack (the one shown by the cursor), one per click. */
  private placePocket(wx: number, wy: number) {
    const id = this.pocket.pop();
    if (id === undefined) return;
    const g = this.groups.get(id);
    if (g) {
      const [gx, gy] = this.groupCenter(g);
      g.x = g.dx = g.x + wx - gx; g.y = g.dy = g.y + wy - gy;
      g.pocket = false;
      this.toFront(g);
      this.send({ t: 'd', g: id, x: g.x, y: g.y, r: g.r });
    }
    playSound('drop');
    this.dirty = true; this.emit();
  }

  /** Put pocket pieces down on clear table near the middle of the view (the pocket bar's buttons; handy on phones).
   *  Never on the frame or other pieces: a piece dropped onto the half-built picture blends in and looks lost. */
  dropPocket(all = false) {
    const n = all ? this.pocket.length : Math.min(1, this.pocket.length);
    const L = Math.min(this.pw, this.ph), meta = this.meta!;
    const [vl, vt] = this.screenToWorld(this.cssW * 0.08, this.cssH * 0.18);
    const [vr, vb] = this.screenToWorld(this.cssW * 0.82, this.cssH * 0.66); // clear of the header, dock and chat on phones
    const taken: [number, number][] = [];
    const free = (x: number, y: number) => {
      if (x > -L * 0.8 && x < meta.w + L * 0.8 && y > -L * 0.8 && y < meta.h + L * 0.8) return false;
      if (taken.some(([a, b]) => Math.hypot(a - x, b - y) < L * 1.4)) return false;
      for (const [ox, oy] of [[0, 0], [-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) if (this.hitTest(x + ox * L, y + oy * L)) return false;
      return true;
    };
    const cx = (vl + vr) / 2, cy = (vt + vb) / 2;
    for (let i = 0; i < n; i++) {
      let spot: [number, number] | null = null;
      // spiral out from the middle of the view, preferring spots on screen
      for (let k = 0; k < 900 && !spot; k++) {
        const a = k * 2.39996, d = L * 0.7 * Math.sqrt(k);
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        const onScreen = x > vl && x < vr && y > vt && y < vb;
        if ((onScreen || k > 400) && free(x, y)) spot = [x, y];
      }
      const [x, y] = spot || [cx, cy];
      taken.push([x, y]);
      this.placePocket(x, y);
    }
  }

  // ── Input ────────────────────────────────────────────────────────────────
  private bindInput(canvas: HTMLCanvasElement) {
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement | Window, ev: K | string, fn: (e: any) => void, o?: AddEventListenerOptions) => {
      el.addEventListener(ev, fn, o); this.cleanups.push(() => el.removeEventListener(ev, fn, o));
    };
    on(canvas, 'pointerdown', e => this.onPointerDown(e));
    on(window, 'pointermove', e => this.onPointerMove(e));
    on(window, 'pointerup', e => this.onPointerUp(e));
    on(window, 'pointercancel', e => this.onPointerUp(e));
    // a lifted finger "leaves" the canvas: keep showing the pocket stack where it last touched
    on(canvas, 'pointerleave', (e: PointerEvent) => { if (e.pointerType === 'touch') return; this.pointer.inside = false; this.overlayDirty = true; });
    on(canvas, 'pointerenter', () => { this.pointer.inside = true; });
    on(canvas, 'wheel', e => this.onWheel(e), { passive: false });
    on(canvas, 'contextmenu', e => e.preventDefault());
    on(canvas, 'auxclick', e => e.preventDefault());
    on(window, 'keydown', e => this.onKey(e, true));
    on(window, 'keyup', e => this.onKey(e, false));
    on(window, 'blur', () => { this.keys.clear(); if (this.drag && !this.drag.toggle) this.endDrag(); this.pan = null; });
  }

  private localXY(e: PointerEvent | WheelEvent) {
    const r = this.canvas!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private onPointerDown(e: PointerEvent) {
    if (!this.canvas || this.status !== 'ready') return;
    const [x, y] = this.localXY(e);
    this.pointer = { x, y, inside: true };
    const [wx, wy] = this.screenToWorld(x, y);
    const s = getSettings();
    if (e.pointerType === 'touch') return this.onTouchDown(e, x, y, wx, wy);
    const btn = BTN[e.button] || 'none';
    e.preventDefault();
    this.canvas.setPointerCapture?.(e.pointerId);

    // Toggle mode: a click while carrying drops the piece
    if (this.drag?.toggle) { this.endDrag(); return; }

    const hit = this.hitTest(wx, wy);
    const loose = hit && !hit.placed ? hit : null;
    const c = s.controls;

    if (btn === c.pocketButton) {
      const dropAnyway = modHeld(c.pocketDropMod, e);
      if (loose && !dropAnyway && (!loose.held || loose.held === this.you?.pid) && loose.pieces.length === 1) { this.pocketGroup(loose); this.pocketSweep = true; return; }
      if (this.pocket.length) { this.placePocket(wx, wy); return; }
    }
    if (loose && btn === c.rotateButton && btn !== c.pickButton && this.meta?.hard) { this.clickRotate(loose); return; }
    if (loose && btn === c.pickButton) { this.startDrag(loose, wx, wy, btn, e.pointerId); return; }
    if (btn === c.panButton || btn === 'middle' || (btn === c.pickButton && !loose)) {
      this.pan = { x, y, pointerId: e.pointerId };
      this.applyCanvasCursor();
    }
  }

  private onPointerMove(e: PointerEvent) {
    if (!this.canvas) return;
    const [x, y] = this.localXY(e);
    if (e.pointerType === 'touch') return this.onTouchMove(e, x, y);
    const inside = x >= 0 && y >= 0 && x <= this.cssW && y <= this.cssH;
    this.pointer = { x, y, inside: inside || !!this.drag || !!this.pan };
    const [wx, wy] = this.screenToWorld(x, y);
    if (this.pan) {
      this.cam.x -= (x - this.pan.x) / this.cam.zoom; this.cam.y -= (y - this.pan.y) / this.cam.zoom;
      this.pan.x = x; this.pan.y = y; this.camAnim = null;
    }
    if (this.drag) {
      if (!this.drag.moved && Math.hypot(x - this.drag.sx, y - this.drag.sy) > 4) this.drag.moved = true;
      this.dragTo(wx, wy);
    }
    if (this.pocketSweep && (e.buttons & 2 || e.buttons & 1 || e.buttons & 4)) {
      const g = this.hitTest(wx, wy);
      if (g && !g.placed && !g.held && g.pieces.length === 1) this.pocketGroup(g);
    }
    this.queueCursor();
    if (!this.drag && !this.pan) this.applyCanvasCursor();
    this.overlayDirty = true; // a pan moves the camera, which draw() notices; nothing else here changes the table
  }

  private onPointerUp(e: PointerEvent) {
    if (e.pointerType === 'touch') return this.onTouchUp(e);
    this.pocketSweep = false;
    if (this.pan && this.pan.pointerId === e.pointerId) { this.pan = null; this.applyCanvasCursor(); }
    const d = this.drag;
    if (!d || d.pointerId !== e.pointerId) return;
    const s = getSettings();
    if (!d.moved) {
      const g = this.groups.get(d.g);
      if (g && this.meta?.hard && s.controls.rotateButton === d.btn && !s.controls.toggleMode) {
        // A click without moving rotates in hard mode
        const [cx, cy] = this.groupCenter(g);
        this.rotateGroup(g, 1, cx, cy);
        this.endDrag();
        return;
      }
      if (s.controls.toggleMode) { d.toggle = true; return; }
    }
    this.endDrag();
  }

  private onWheel(e: WheelEvent) {
    e.preventDefault();
    if (this.status !== 'ready') return;
    const [x, y] = this.localXY(e);
    const s = getSettings();
    const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    const f = Math.exp(-dy * 0.0016 * s.controls.zoomSpeed);
    if (s.a11y.reducedMotion) {
      this.setZoom(this.cam.zoom * f, x, y);
      if (this.drag) this.dragTo(...this.screenToWorld(x, y));
      return;
    }
    const [lo, hi] = this.zoomLimits();
    const base = this.wheelZoom ? this.wheelZoom.z : this.cam.zoom;
    this.wheelZoom = { z: Math.max(lo, Math.min(hi, base * f)), sx: x, sy: y };
    this.dirty = true;
  }

  // Touch: one finger drags pieces / pans, two fingers pinch-zoom
  private onTouchDown(e: PointerEvent, x: number, y: number, wx: number, wy: number) {
    this.canvas!.setPointerCapture?.(e.pointerId);
    this.touches.set(e.pointerId, { x, y });
    const s = getSettings();
    if (this.touches.size === 2) {
      if (this.drag) this.endDrag();
      this.pan = null; this.pocketTap = null; clearTimeout(this.longPress);
      const [a, b] = [...this.touches.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      return;
    }
    if (this.touches.size > 2) return;
    const hit = this.hitTest(wx, wy);
    const loose = hit && !hit.placed ? hit : null;
    if (loose && s.touch.doubleTapRotate && this.meta?.hard && performance.now() - this.lastTap.t < 320 && this.lastTap.g === loose.id) {
      this.clickRotate(loose); this.lastTap = { t: 0, g: -1 }; return;
    }
    if (loose) this.lastTap = { t: performance.now(), g: loose.id };
    if (!loose && this.pocket.length) this.pocketTap = { x, y, wx, wy, pointerId: e.pointerId };
    if (loose && s.touch.dragPiecesOneFinger && this.startDrag(loose, wx, wy, 'left', e.pointerId)) {
      if (s.touch.longPressPocket && loose.pieces.length === 1) {
        this.longPress = window.setTimeout(() => {
          if (this.drag && !this.drag.moved && this.drag.g === loose.id) {
            this.drag = null;
            this.send({ t: 'd', g: loose.id, x: loose.x, y: loose.y, r: loose.r });
            loose.held = 0;
            setTimeout(() => this.pocketGroup(loose), 60);
            navigator.vibrate?.(20);
          }
        }, 480);
      }
      return;
    }
    this.pan = { x, y, pointerId: e.pointerId };
  }
  private onTouchMove(e: PointerEvent, x: number, y: number) {
    if (!this.touches.has(e.pointerId)) return;
    this.touches.set(e.pointerId, { x, y });
    if (this.pinch && this.touches.size >= 2) {
      const [a, b] = [...this.touches.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      this.cam.x -= (mx - this.pinch.mx) / this.cam.zoom; this.cam.y -= (my - this.pinch.my) / this.cam.zoom;
      this.setZoom(this.cam.zoom * (d / (this.pinch.d || d)), mx, my);
      this.pinch = { d, mx, my };
      return;
    }
    this.pointer = { x, y, inside: true };
    if (this.pocketTap?.pointerId === e.pointerId && Math.hypot(x - this.pocketTap.x, y - this.pocketTap.y) > 10) this.pocketTap = null;
    if (this.pan?.pointerId === e.pointerId) {
      this.cam.x -= (x - this.pan.x) / this.cam.zoom; this.cam.y -= (y - this.pan.y) / this.cam.zoom;
      this.pan.x = x; this.pan.y = y; this.camAnim = null; this.overlayDirty = true;
    }
    if (this.drag?.pointerId === e.pointerId) {
      if (!this.drag.moved && Math.hypot(x - this.drag.sx, y - this.drag.sy) > 8) { this.drag.moved = true; clearTimeout(this.longPress); }
      this.dragTo(...this.screenToWorld(x, y));
    }
    this.queueCursor();
  }
  private onTouchUp(e: PointerEvent) {
    this.touches.delete(e.pointerId);
    clearTimeout(this.longPress);
    if (this.touches.size < 2) this.pinch = null;
    if (this.pan?.pointerId === e.pointerId) this.pan = null;
    if (this.drag?.pointerId === e.pointerId) this.endDrag();
    const tap = this.pocketTap;
    if (tap?.pointerId === e.pointerId) { this.pocketTap = null; if (!this.touches.size) this.placePocket(tap.wx, tap.wy); }
  }

  private queueCursor() {
    if (this.cursorQueued || !this.you || this.you.spectator) return;
    this.cursorQueued = true;
    const wait = Math.max(0, 50 - (performance.now() - this.lastCursorSent));
    setTimeout(() => {
      this.cursorQueued = false;
      if (!this.pointer.inside && !this.drag) return;
      this.lastCursorSent = performance.now();
      const [wx, wy] = this.screenToWorld(this.pointer.x, this.pointer.y);
      this.send({ t: 'c', x: Math.round(wx * 10) / 10, y: Math.round(wy * 10) / 10 });
    }, wait);
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    const tgt = e.target as HTMLElement | null;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT' || tgt.isContentEditable)) return;
    if (document.querySelector('[data-puzzle-modal]')) return;
    const s = getSettings().controls;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    this.fast = modHeld(s.fasterMod, e);
    const action = (Object.keys(s.keys) as KeyAction[]).find(k => s.keys[k] && s.keys[k].toLowerCase() === key.toLowerCase());
    if (!action) return;
    if (['left', 'up', 'right', 'down', 'zoomIn', 'zoomOut'].includes(action)) {
      if (down) this.keys.add(action); else this.keys.delete(action);
      e.preventDefault();
      this.dirty = true;
      return;
    }
    if (!down || e.repeat) return;
    e.preventDefault();
    const force = modHeld(s.forceMod, e);
    switch (action) {
      case 'rotCW': this.rotate(1); break;
      case 'rotCCW': this.rotate(-1); break;
      case 'shapes': case 'organizeAll': case 'shuffleAll': case 'zones':
        this.onEvent?.({ type: 'action', a: action, force }); break;
      case 'highlight': this.toggleHighlight(); break;
      case 'center': this.center(); break;
      case 'fit': this.fitAll(); break;
      case 'preview': this.onEvent?.({ type: 'preview' }); break;
      case 'chat': this.onEvent?.({ type: 'focusChat' }); break;
    }
  }

  // ── Confetti ─────────────────────────────────────────────────────────────
  burstConfetti() {
    const colors = ['#fb7c37', '#f43f5e', '#a855f7', '#22c55e', '#eab308', '#3b82f6', '#ffffff'];
    for (let side = 0; side < 2; side++) {
      for (let i = 0; i < 140; i++) {
        const ang = (side ? -1 : 1) * (0.35 + Math.random() * 0.6);
        const sp = 9 + Math.random() * 11;
        this.confetti.push({
          x: side ? this.cssW : 0, y: this.cssH,
          vx: Math.sin(ang) * sp, vy: -Math.cos(ang) * sp * 1.25,
          r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
          c: colors[(Math.random() * colors.length) | 0], w: 6 + Math.random() * 6, h: 3 + Math.random() * 5, life: 1,
        });
      }
    }
  }

  // ── Render loop ──────────────────────────────────────────────────────────
  private frame = (t: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const s = getSettings();
    const dtMs = Math.min(100, t - this.lastFrame || 16);
    if (s.perf.fpsCap && dtMs < 1000 / s.perf.fpsCap - 2) return;
    this.lastFrame = t;
    const dt = dtMs / 1000;
    this.frames++;
    if (t - this.fpsAt > 1000) { this.fps = Math.round(this.frames * 1000 / (t - this.fpsAt)); this.frames = 0; this.fpsAt = t; }

    let active = false;
    let scene = false; // the table itself changed (pieces moved, GIF frame, shine); camera moves are caught in draw()
    if (this.anim && this.stepAnim(t)) active = scene = true;
    // keyboard pan/zoom
    if (this.keys.size) {
      const sp = (this.fast ? 1500 : 600) * dt / this.cam.zoom;
      if (this.keys.has('left')) this.cam.x -= sp;
      if (this.keys.has('right')) this.cam.x += sp;
      if (this.keys.has('up')) this.cam.y -= sp;
      if (this.keys.has('down')) this.cam.y += sp;
      if (this.keys.has('zoomIn')) this.setZoom(this.cam.zoom * Math.exp(dt * (this.fast ? 3 : 1.6)), this.pointer.inside ? this.pointer.x : this.cssW / 2, this.pointer.inside ? this.pointer.y : this.cssH / 2);
      if (this.keys.has('zoomOut')) this.setZoom(this.cam.zoom * Math.exp(-dt * (this.fast ? 3 : 1.6)), this.pointer.inside ? this.pointer.x : this.cssW / 2, this.pointer.inside ? this.pointer.y : this.cssH / 2);
      this.camAnim = null;
      if (this.drag) this.dragTo(...this.screenToWorld(this.pointer.x, this.pointer.y));
      active = true;
    }
    // carrying a piece away from the middle slides the table along with it.
    // Touch (on by default, s.touch.edgePan; only once the piece has actually moved, so picking one
    // up doesn't scroll): 360°. A dead oval in the middle of the screen (TOUCH_PAN_DEAD of the way
    // to each edge); outside it the table moves in the exact direction of the finger from the
    // centre, easing in (k^1.5) and reaching full speed at TOUCH_PAN_FULL, a bit before the edge.
    // Mouse: the "Edge scrolling" setting, a 40px band along each edge.
    const touchDrag = !!this.drag && this.touches.has(this.drag.pointerId);
    if (this.drag && (touchDrag ? s.touch.edgePan && this.drag.moved : s.controls.moveOnEdge)) {
      const { x, y } = this.pointer;
      let ex = 0, ey = 0;
      if (touchDrag) {
        const hx = this.cssW / 2, hy = this.cssH / 2, dx = x - hx, dy = y - hy;
        const r = Math.hypot(dx / hx, dy / hy), len = Math.hypot(dx, dy);
        const k = Math.min(1, Math.max(0, (r - TOUCH_PAN_DEAD) / (TOUCH_PAN_FULL - TOUCH_PAN_DEAD)));
        if (k > 0 && len > 0) { const sp = k * Math.sqrt(k); ex = dx / len * sp; ey = dy / len * sp; }
      } else {
        const m = 40, ramp = (d: number) => Math.min(1, Math.max(0, (m - d) / m));
        ex = x < m ? -ramp(x) : x > this.cssW - m ? ramp(this.cssW - x) : 0;
        ey = y < m ? -ramp(y) : y > this.cssH - m ? ramp(this.cssH - y) : 0;
      }
      const maxSp = touchDrag ? 1000 : 900; // screen px per second at full speed
      if (ex || ey) {
        this.cam.x += ex * maxSp * dt / this.cam.zoom; this.cam.y += ey * maxSp * dt / this.cam.zoom;
        this.camAnim = null; this.wheelZoom = null;
        this.dragTo(...this.screenToWorld(x, y)); active = true;
      }
    }
    // overlay camera
    if (this.opts.mode === 'overlay' && this.opts.overlay && this.status === 'ready') {
      const o = this.opts.overlay;
      let target: { x: number; y: number; zoom: number } | null = null;
      if (o.cam === 'frame' && this.meta) target = this.fitBox([0, 0, this.meta.w, this.meta.h], 1.15);
      else if (o.cam === 'follow') {
        const p = [...this.players.values()].find(q => q.name.toLowerCase() === o.follow.toLowerCase()) || [...this.players.values()].find(q => q.owner);
        if (p) target = { x: p.dx, y: p.dy, zoom: o.zoom || 0.6 };
      }
      if (!target) {
        if (t - this.overlayBoxAt > 700) { this.overlayBox = this.tableBox(); this.overlayBoxAt = t; }
        if (this.overlayBox) target = this.fitBox(this.overlayBox, 1.06);
      }
      if (target) this.camAnim = target;
    }
    if (this.wheelZoom) {
      const w = this.wheelZoom;
      const k = 1 - Math.exp(-dt / 0.09); // ~90ms glide
      const z = this.cam.zoom + (w.z - this.cam.zoom) * k;
      this.setZoom(Math.abs(w.z - z) / w.z < 0.002 ? w.z : z, w.sx, w.sy);
      if (this.cam.zoom === w.z) this.wheelZoom = null;
      if (this.drag) this.dragTo(...this.screenToWorld(w.sx, w.sy));
      active = true;
    }
    if (this.camAnim) {
      const k = 1 - Math.pow(0.0015, dt);
      this.cam.x += (this.camAnim.x - this.cam.x) * k;
      this.cam.y += (this.camAnim.y - this.cam.y) * k;
      this.cam.zoom += (this.camAnim.zoom - this.cam.zoom) * k;
      if (Math.abs(this.camAnim.x - this.cam.x) * this.cam.zoom < 0.3 && Math.abs(this.camAnim.zoom - this.cam.zoom) / this.cam.zoom < 0.001 && this.opts.mode !== 'overlay') this.camAnim = null;
      active = true;
    }
    // interpolate remote pieces + cursors
    const k = s.a11y.reducedMotion ? 1 : 1 - Math.pow(0.00002, dt);
    for (const g of this.groups.values()) {
      if (g.dx !== g.x || g.dy !== g.y) {
        g.dx += (g.x - g.dx) * k; g.dy += (g.y - g.dy) * k;
        if (Math.abs(g.x - g.dx) < 0.05 && Math.abs(g.y - g.dy) < 0.05) { g.dx = g.x; g.dy = g.y; }
        active = true; // gliding groups are drawn on top of the table picture (see draw)
      }
    }
    const now = performance.now();
    for (const p of this.players.values()) {
      if (p.dx !== p.x || p.dy !== p.y) {
        p.dx += (p.x - p.dx) * k; p.dy += (p.y - p.dy) * k;
        if (Math.abs(p.x - p.dx) < 0.05 && Math.abs(p.y - p.dy) < 0.05) { p.dx = p.x; p.dy = p.y; }
        active = true;
      }
      if (p.pid !== this.you?.pid && (cursorDef(p.cursor).animated || (p.bubble && p.bubble.until > now) || now - p.last < 5000)) active = true;
    }
    if (this.confetti.length) active = true;
    if (this.borderGlow && now - this.borderGlow < BORDER_MS) active = true;
    if ((this.highlightOn || this.autoHighlightActive) && s.a11y.shine) active = true; // the pulse is an overlay (see draw)
    if (s.perf.debug) active = true;

    if (!active && !this.dirty && !this.overlayDirty) return;
    if (this.dirty) scene = true;
    this.dirty = false; this.overlayDirty = false;
    this.draw(t, s, scene);
    if (this.screenCtx && this.back) {
      // one 'copy' blit replaces the whole screen at once (also clears it for transparent overlays)
      const sc = this.screenCtx;
      sc.setTransform(1, 0, 0, 1, 0, 0);
      sc.globalCompositeOperation = 'copy';
      sc.drawImage(this.back, 0, 0);
      sc.globalCompositeOperation = 'source-over';
    }
  };

  /** The "border done" light: two comets race round the outline from the top-left corner and meet at the
   *  bottom-right (first 65%), then the whole border flashes and fades. k = 0..1. */
  private drawBorderGlow(ctx: CanvasRenderingContext2D, pts: [number, number][], k: number, dpr: number, still: boolean) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const segLen = pts.map((p, i) => { const q = pts[(i + 1) % 4]; return Math.hypot(q[0] - p[0], q[1] - p[1]); });
    const total = segLen.reduce((a, b) => a + b, 0);
    const at = (d: number): [number, number] => { // point at distance d clockwise round the outline
      d = ((d % total) + total) % total;
      for (let i = 0; i < 4; i++) {
        if (d <= segLen[i]) { const p = pts[i], q = pts[(i + 1) % 4], f = segLen[i] ? d / segLen[i] : 0; return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]; }
        d -= segLen[i];
      }
      return pts[0];
    };
    const outline = () => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); };
    const RUN = 0.65;
    if (!still && k < RUN) {
      const e = k / RUN, head = (1 - Math.pow(1 - e, 2)) * total / 2, tail = Math.min(head, total * 0.18);
      // No shadowBlur anywhere: it is very slow on big canvases (Kiernen's laptop fell from 120 to 30 fps).
      // The glow is one small pre-drawn picture stamped along the path instead.
      const glow = borderGlowSprite(), R = 26 * dpr;
      for (const dir of [1, -1]) {
        // what the light has passed stays softly lit
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) { const [x, y] = at(dir * head * (i / 24)); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
        ctx.strokeStyle = 'rgba(255,170,100,0.18)'; ctx.lineWidth = 8 * dpr; ctx.stroke();
        ctx.strokeStyle = 'rgba(255,200,140,0.45)'; ctx.lineWidth = 2.5 * dpr; ctx.stroke();
        // the comet: glow stamps that shrink and fade along the tail, brightest at the head
        for (let i = 11; i >= 0; i--) {
          const f = 1 - i / 12, [x, y] = at(dir * (head - tail * (i / 12))), r = R * (0.35 + 0.65 * f);
          ctx.globalAlpha = f * f; ctx.drawImage(glow, x - r, y - r, r * 2, r * 2);
        }
        ctx.globalAlpha = 1;
      }
    } else {
      // the flash: the whole border lights up, then fades (a soft one for reduced motion); wide faint strokes = the glow
      const f = still ? Math.sin(Math.PI * k) * 0.8 : (k - RUN) / (1 - RUN), a = still ? f : f < 0.15 ? f / 0.15 : 1 - (f - 0.15) / 0.85;
      outline();
      for (const [w, col] of [[22, '255,140,60,0.12'], [12, '255,170,100,0.25'], [6, '255,215,160,0.6'], [2, '255,255,255,0.85']] as const) {
        const [r, g, b, al] = col.split(','); ctx.strokeStyle = `rgba(${r},${g},${b},${Number(al) * a})`; ctx.lineWidth = w * dpr * (0.6 + 0.4 * a); ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Draws a frame. scene = the table (background, frame, pieces) changed and must be redrawn; otherwise the kept
   *  picture of it is reused and only cursors, labels and effects are drawn on top. With 1100 pieces a full redraw
   *  is 2200+ drawImage calls, and other players' cursors alone used to trigger one every frame (Kiernen: 44 fps). */
  private draw(t: number, s: PuzzleSettings, scene = true) {
    const out = this.ctx, cv = this.canvas;
    if (!out || !cv) return;
    const dpr = this.dpr, W = cv.width, H = cv.height;
    const overlay = this.opts.mode === 'overlay' ? this.opts.overlay! : null;
    const bg = (c: CanvasRenderingContext2D, w: number, h: number) => {
      c.setTransform(1, 0, 0, 1, 0, 0);
      if (overlay && !overlay.bg) c.clearRect(0, 0, w, h);
      else { c.fillStyle = overlay?.bg || s.bg; c.fillRect(0, 0, w, h); }
    };
    if (this.status !== 'ready' || !this.meta) { bg(out, W, H); this.layerKey = ''; return; }
    const meta = this.meta;
    const S = dpr * this.cam.zoom;
    // Moving groups (carried by anyone, or gliding to a new spot) are left out of the kept table picture and drawn on
    // top every frame, so dragging a piece doesn't redraw the other 1000. The picture is rebuilt when that set changes.
    const live: Group[] = [];
    let liveKey = '';
    for (const id of this.order) {
      const g = this.groups.get(id);
      if (g && !g.pocket && (g.held || g.dx !== g.x || g.dy !== g.y)) { live.push(g); liveKey += id + ','; }
    }
    // The picture is 20% bigger than the screen on each side: panning just slides it (one copy), and it is only
    // redrawn once the pan goes past that edge, or on a zoom.
    const MX = Math.round(W * 0.2), MY = Math.round(H * 0.2), LW = W + 2 * MX, LH = H + 2 * MY;
    if (!this.layer) { this.layer = document.createElement('canvas'); this.layerCtx = this.layer.getContext('2d', { alpha: true }); }
    if (this.layer.width !== LW || this.layer.height !== LH) { this.layer.width = LW; this.layer.height = LH; scene = true; }
    const key = `${W}|${H}|${this.cam.zoom}|${dpr}`;
    if (key !== this.layerKey || liveKey !== this.layerLive) scene = true;
    let offX = Math.round((this.layerCam.x - this.cam.x) * S), offY = Math.round((this.layerCam.y - this.cam.y) * S);
    if (Math.abs(offX) > MX || Math.abs(offY) > MY) scene = true;
    let ctx = this.layerCtx!;
    if (scene) {
      this.layerKey = key; this.layerLive = liveKey; this.layerCam = { x: this.cam.x, y: this.cam.y }; offX = offY = 0;
      bg(ctx, LW, LH);
    }
    // while drawing the picture: positions in it (its own camera, plus the margin); switched to the screen afterwards
    const lc = this.layerCam;
    let tx = (wx: number) => (wx - lc.x) * S + W / 2 + MX;
    let ty = (wy: number) => (wy - lc.y) * S + H / 2 + MY;

    // frame
    if (scene && (!overlay || overlay.frame)) {
      ctx.fillStyle = 'rgba(0,0,0,0.13)';
      ctx.fillRect(tx(0), ty(0), meta.w * S, meta.h * S);
      if (s.ghost && !meta.mystery && this.pic && !overlay) {
        ctx.globalAlpha = 0.2; ctx.drawImage(this.pic, tx(0), ty(0), meta.w * S, meta.h * S); ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = Math.max(1, 2 * dpr);
      ctx.strokeRect(tx(0), ty(0), meta.w * S, meta.h * S);
    }

    // pieces
    const viewL = lc.x - (W / 2 + MX) / S, viewR = lc.x + (W / 2 + MX) / S;
    const viewT = lc.y - (H / 2 + MY) / S, viewB = lc.y + (H / 2 + MY) / S;
    const { cols } = meta;
    const pw = this.pw, ph = this.ph, pad = this.pad, sw = pw + 2 * pad, sh = ph + 2 * pad;
    const hl = (this.highlightOn || this.autoHighlightActive) && !overlay;
    const myPid = this.you?.pid;
    const shadowsOn = s.a11y.shadows && this.shadows.length === this.sprites.length && this.shadows.length > 0;
    const L = Math.min(pw, ph);
    const showPieces = !overlay || overlay.pieces;
    let shineTo: CanvasRenderingContext2D | null = null; // set while building the table picture with the shine on
    const shineAlpha = 0.1 + 0.1 * Math.sin(t / 220);
    const drawGroup = (g: Group) => {
        const [a, b, c, d] = this.worldBB(g);
        if (c < viewL || a > viewR || d < viewT || b > viewB) return;
        const [ra, rb, rc, rd] = ROT[g.r];
        const lifted = g.held === myPid && this.drag?.g === g.id;
        const ox = tx(g.dx), oy = ty(g.dy);
        ctx.setTransform(S * ra, S * rb, S * rc, S * rd, ox, oy);
        if (shadowsOn && !g.placed) {
          const off = L * (lifted ? 0.12 : 0.04);
          const [sx, sy] = rotV(off, off, (4 - g.r) & 3);
          ctx.globalAlpha = lifted ? 0.8 : 0.6;
          for (const p of g.pieces) {
            const pc = p % cols, pr = (p / cols) | 0;
            ctx.drawImage(this.shadows[p], pc * pw - pad + sx, pr * ph - pad + sy, sw, sh);
          }
          ctx.globalAlpha = 1;
        }
        const single = g.pieces.length === 1 && !g.placed;
        // never enlarge a piece someone is carrying: you need to see exactly where it fits
        const enlarge = hl && single && s.a11y.enlarge && !g.held;
        for (const p of g.pieces) {
          const pc = p % cols, pr = (p / cols) | 0;
          if (enlarge) {
            const cx = (pc + 0.5) * pw, cy = (pr + 0.5) * ph, e = 1.08;
            this.blit(ctx, p, cx - (pw / 2 + pad) * e, cy - (ph / 2 + pad) * e, sw * e, sh * e);
          } else this.blit(ctx, p, pc * pw - pad, pr * ph - pad, sw, sh);
        }
        // the shine overlay: this group hides any shine under it (it's drawn on top of those pieces)
        if (shineTo && !(hl && single)) {
          shineTo.setTransform(ctx.getTransform());
          shineTo.globalCompositeOperation = 'destination-out'; shineTo.fillStyle = '#000';
          for (const p of g.pieces) { const pc = p % cols, pr = (p / cols) | 0; shineTo.translate(pc * pw, pr * ph); shineTo.fill(this.paths[p]); shineTo.translate(-pc * pw, -pr * ph); }
          shineTo.globalCompositeOperation = 'source-over';
        }
        if (hl && single) {
          const p = g.pieces[0], pc = p % cols, pr = (p / cols) | 0;
          ctx.save();
          ctx.translate(pc * pw, pr * ph);
          if (enlarge) { ctx.translate(pw / 2, ph / 2); ctx.scale(1.08, 1.08); ctx.translate(-pw / 2, -ph / 2); }
          if (s.a11y.shine) {
            if (shineTo) { shineTo.setTransform(ctx.getTransform()); shineTo.fillStyle = '#fff'; shineTo.fill(this.paths[p]); } // pulsed in draw()
            else { ctx.fillStyle = `rgba(255,255,255,${shineAlpha})`; ctx.fill(this.paths[p]); }
          }
          if (s.a11y.outline) { ctx.save(); ctx.clip(this.paths[p]); ctx.lineWidth = 4 / this.cam.zoom; ctx.strokeStyle = '#ffe14d'; ctx.stroke(this.paths[p]); ctx.restore(); }
          ctx.restore();
        }
        // someone else is holding it: outline in their colour
        if (g.held && g.held !== myPid && !overlay) {
          const holder = this.players.get(g.held);
          if (holder) {
            ctx.lineWidth = 2.5 / this.cam.zoom; ctx.strokeStyle = holder.color;
            for (const p of g.pieces) {
              const pc = p % cols, pr = (p / cols) | 0;
              ctx.save(); ctx.translate(pc * pw, pr * ph); ctx.stroke(this.paths[p]); ctx.restore();
            }
          }
        }
    };
    // Highlight shine (R): drawn once, solid, into its own picture while the table picture is built, then faded in
    // and out over it each frame. Pulsing it inside the table picture redrew every piece every frame.
    const shineOn = hl && s.a11y.shine && showPieces;
    if (scene && showPieces) {
      ctx.imageSmoothingEnabled = true;
      if (shineOn) {
        if (!this.shineLayer) { this.shineLayer = document.createElement('canvas'); this.shineCtx = this.shineLayer.getContext('2d'); }
        if (this.shineLayer.width !== LW || this.shineLayer.height !== LH) { this.shineLayer.width = LW; this.shineLayer.height = LH; }
        shineTo = this.shineCtx; shineTo!.setTransform(1, 0, 0, 1, 0, 0); shineTo!.clearRect(0, 0, LW, LH);
      }
      for (const id of this.order) {
        const g = this.groups.get(id);
        if (!g || g.pocket || (liveKey && live.includes(g))) continue;
        drawGroup(g);
      }
      shineTo = null;
      this.shineReady = shineOn;
    }

    // finished: fade the whole picture in over the frame so the result has no seams
    if (!scene) { /* kept picture already has it */ }
    else if (this.done && this.pic && (!overlay || overlay.pieces)) {
      if (!this.doneShownAt) this.doneShownAt = performance.now();
      const a = Math.min(1, (performance.now() - this.doneShownAt) / 1200);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = a;
      ctx.drawImage(this.pic, tx(0), ty(0), meta.w * S, meta.h * S);
      ctx.globalAlpha = 1;
      if (a < 1) this.dirty = true;
    } else this.doneShownAt = 0;

    // the table picture onto the frame, then everything that moves on its own goes on top
    out.setTransform(1, 0, 0, 1, 0, 0);
    out.globalCompositeOperation = 'copy'; out.globalAlpha = 1;
    out.drawImage(this.layer, offX - MX, offY - MY);
    out.globalCompositeOperation = 'source-over';
    ctx = out;
    tx = (wx: number) => (wx - this.cam.x) * S + W / 2;
    ty = (wy: number) => (wy - this.cam.y) * S + H / 2;
    if (shineOn && this.shineReady && this.shineLayer) {
      out.globalAlpha = shineAlpha; out.drawImage(this.shineLayer, offX - MX, offY - MY); out.globalAlpha = 1;
    }
    if (showPieces && live.length) { ctx.imageSmoothingEnabled = true; for (const g of live) drawGroup(g); }

    // border finished: a light runs round it, then the whole outline flashes and fades
    if (this.borderGlow && (!overlay || overlay.pieces)) {
      const k = (performance.now() - this.borderGlow) / BORDER_MS;
      if (k >= 1) this.borderGlow = 0;
      else {
        const r = this.borderComplete();
        const g = typeof r === 'object' ? r : null;
        // the border's corners on screen (device px): the group's own transform, or the frame for placed pieces
        const corner = (lx: number, ly: number): [number, number] => {
          if (!g) return [tx(lx), ty(ly)];
          const [ra, rb, rc, rd] = ROT[g.r];
          return [tx(g.dx) + (ra * lx + rc * ly) * S, ty(g.dy) + (rb * lx + rd * ly) * S];
        };
        this.drawBorderGlow(ctx, [corner(0, 0), corner(meta.w, 0), corner(meta.w, meta.h), corner(0, meta.h)], k, dpr, s.a11y.reducedMotion);
      }
    }

    // cursors (CSS px)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const now = performance.now();
    const showCursors = !overlay || overlay.cursors;
    const showNames = overlay ? overlay.names : s.players.usernames !== 'never';
    const autoSize = Math.max(0.5, Math.min(1, 0.45 + this.cam.zoom * 0.9));
    const size = (overlay ? 1.2 : 1) * (s.players.sizeMode === 'auto' && !overlay ? autoSize : s.players.size);
    if (showCursors) {
      const holders = new Set<number>();
      for (const g of this.groups.values()) if (g.held && !g.pocket) holders.add(g.held); // pocketed pieces don't count
      for (const p of this.players.values()) {
        if (p.pid === myPid) continue;
        if (!p.last && p.x === meta.w / 2 && p.y === meta.h / 2) continue; // hasn't moved yet
        const [sx, sy] = this.worldToScreen(p.dx, p.dy);
        if (sx < -50 || sy < -50 || sx > this.cssW + 50 || sy > this.cssH + 50) continue;
        const idle = now - p.last;
        let alpha = overlay ? 1 : s.players.opacity;
        if (!overlay && s.players.opacityMode === 'dynamic') alpha *= idle < 2500 ? 1 : Math.max(0.3, 1 - (idle - 2500) / 3000);
        ctx.globalAlpha = alpha;
        const trail = p.trail.map(q => { const [a, b] = this.worldToScreen(q.x, q.y); return { x: a, y: b, t: q.t }; });
        // holding a piece = their mouse button is down: show the pressed cursor (with a ring when it starts)
        const press = p.press || (p.press = { down: false, at: 0 }), holding = holders.has(p.pid);
        if (holding && !press.down) press.at = now;
        press.down = holding;
        drawCursor(ctx, cursorDef(p.cursor), sx, sy, size, now, p.color, trail, false, press);
        const pocketN = [...this.groups.values()].filter(g => g.pocket && g.held === p.pid).length;
        if (showNames && (overlay || s.players.usernames === 'always' || idle < 2500)) this.drawLabel(ctx, p.name + (pocketN ? `  +${pocketN}` : ''), p.color, sx + 14 * size, sy + 22 * size);
        if (p.bubble && p.bubble.until > now && (overlay || s.players.chatBubbles)) this.drawBubble(ctx, p.bubble.text, sx, sy - 10, Math.min(1, (p.bubble.until - now) / 600));
        ctx.globalAlpha = 1;
      }
    }

    // own pocket: a stack to the top right of the cursor showing only the latest piece, with a count when there's more than one
    const top = this.groups.get(this.pocket[this.pocket.length - 1]);
    if (top && this.pointer.inside && !overlay) {
      const k = this.pocket.length;
      const thumb = Math.max(30, Math.min(60, L * this.cam.zoom));
      const cx = this.pointer.x + 20 + thumb / 2, cy = this.pointer.y - 14 - thumb / 2;
      const sc = thumb / L;
      // the next pieces in the pocket peek out behind the latest one (the real pieces, no cards)
      for (let j = Math.min(k - 1, 2); j >= 1; j--) {
        const under = this.groups.get(this.pocket[k - 1 - j]);
        if (!under) continue;
        ctx.save();
        ctx.translate(cx + j * 7, cy - j * 7);
        ctx.rotate(under.r * Math.PI / 2);
        ctx.globalAlpha = j === 1 ? 0.8 : 0.55;
        this.blit(ctx, under.pieces[0], -(pw / 2 + pad) * sc, -(ph / 2 + pad) * sc, sw * sc, sh * sc);
        ctx.restore();
      }
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(top.r * Math.PI / 2);
      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
      this.blit(ctx, top.pieces[0], -(pw / 2 + pad) * sc, -(ph / 2 + pad) * sc, sw * sc, sh * sc);
      ctx.restore();
      if (k > 1) {
        const bx = cx + thumb * 0.42 + 10, by = cy - thumb * 0.42 - 10, rad = 11;
        ctx.save();
        ctx.fillStyle = '#fb7c37'; ctx.strokeStyle = '#1b1019'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(bx, by, rad, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#1a0c08'; ctx.font = 'bold 12px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(k), bx, by + 0.5);
        ctx.restore();
      }
    }

    // (your own custom cursor is drawn by the room's OwnCursor layer, above all the UI)

    // confetti
    if (this.confetti.length) {
      const g = 0.35;
      this.confetti = this.confetti.filter(c => c.life > 0 && c.y < this.cssH + 40);
      for (const c of this.confetti) {
        c.vy += g; c.vx *= 0.99; c.vy *= 0.99; c.x += c.vx; c.y += c.vy; c.r += c.vr; c.life -= 0.004;
        ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.r); ctx.globalAlpha = Math.min(1, c.life * 2);
        ctx.fillStyle = c.c; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h * Math.abs(Math.cos(c.r * 2)));
        ctx.restore();
      }
    }

    if (s.perf.debug && !overlay) {
      const lines = [`${this.fps} fps`, `ping ${this.ping} ms`, `${this.n} pieces · ${this.groups.size} groups`, `zoom ${this.cam.zoom.toFixed(3)}`, `sprites ${this.sprites[0]?.width || 0}px${s.perf.lowLatency ? ' · low latency' : ''}`];
      ctx.font = '12px ui-monospace, monospace';
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(this.cssW - 200, 64, 190, lines.length * 16 + 10);
      ctx.fillStyle = '#9ef59e';
      lines.forEach((l, i) => ctx.fillText(l, this.cssW - 192, 80 + i * 16));
    }
  }

  private drawLabel(ctx: CanvasRenderingContext2D, text: string, color: string, x: number, y: number) {
    ctx.font = '600 12px Inter, system-ui, sans-serif';
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.roundRect(x, y, w, 19, 6); ctx.fill();
    const hex = color.replace('#', '');
    const lum = (parseInt(hex.slice(0, 2), 16) * 299 + parseInt(hex.slice(2, 4), 16) * 587 + parseInt(hex.slice(4, 6), 16) * 114) / 1000;
    ctx.fillStyle = lum > 150 ? '#140c14' : '#ffffff';
    ctx.fillText(text, x + 6, y + 14);
  }

  private drawBubble(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, alpha: number) {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.font = '13px Inter, system-ui, sans-serif';
    const w = Math.min(260, ctx.measureText(text).width + 18);
    const bx = x - 4, by = y - 30;
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.beginPath(); ctx.roundRect(bx, by, w, 26, 10); ctx.fill();
    ctx.beginPath(); ctx.moveTo(bx + 8, by + 26); ctx.lineTo(bx + 4, by + 33); ctx.lineTo(bx + 16, by + 26); ctx.fill();
    ctx.fillStyle = '#140c14';
    ctx.save(); ctx.beginPath(); ctx.rect(bx, by, w - 6, 26); ctx.clip();
    ctx.fillText(text, bx + 9, by + 17.5);
    ctx.restore();
    ctx.restore();
  }

  /** Average colour per piece cell, bucketed: 0–5 hue sextants, 6 dark, 7 light/grey. Used for "organize by zones". */
  static zonesFor(canvas: HTMLCanvasElement, cols: number, rows: number): number[] {
    const s = document.createElement('canvas');
    s.width = cols * 4; s.height = rows * 4;
    const x = s.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(canvas, 0, 0, s.width, s.height);
    const d = x.getImageData(0, 0, s.width, s.height).data;
    const out: number[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      let R = 0, G = 0, B = 0;
      for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 4; xx++) {
        const i = ((r * 4 + yy) * s.width + (c * 4 + xx)) * 4;
        R += d[i]; G += d[i + 1]; B += d[i + 2];
      }
      R /= 16 * 255; G /= 16 * 255; B /= 16 * 255;
      const mx = Math.max(R, G, B), mn = Math.min(R, G, B), v = mx, sat = mx ? (mx - mn) / mx : 0;
      if (v < 0.22) { out.push(6); continue; }
      if (sat < 0.18) { out.push(7); continue; }
      let h = 0;
      if (mx === R) h = ((G - B) / (mx - mn)) % 6; else if (mx === G) h = (B - R) / (mx - mn) + 2; else h = (R - G) / (mx - mn) + 4;
      h = (h * 60 + 360) % 360;
      out.push(Math.floor(h / 60) % 6);
    }
    return out;
  }
}

export { isEdgePiece };
