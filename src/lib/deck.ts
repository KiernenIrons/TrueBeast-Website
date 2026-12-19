/**
 * TrueBeast Deck: shared client code for the PC page (/deck), the remote (/d) and the editor.
 * The relay is the `truebeast-deck` Cloudflare worker (cloudflare-worker/deck/worker.js).
 */

export const RELAY = 'https://truebeast-deck.kiernens-account.workers.dev';
const WS_RELAY = RELAY.replace(/^http/, 'ws');
export const HELPER_DOWNLOAD = {
  windows: 'https://github.com/KiernenIrons/TrueBeast-Website/releases/download/deck-helper/TrueBeastDeck.exe',
  mac: 'https://github.com/KiernenIrons/TrueBeast-Website/releases/download/deck-helper/TrueBeastDeck-mac.zip',
};
/** Twitch app used for the "Connect Twitch" buttons (same app as supporter perks). Redirect: https://truebeast.io/deck */
export const TWITCH_CLIENT_ID = '8rnbgg2gtabu68xqcfkacb02u23s9b';

// ---------------------------------------------------------------------------
// Board model
// ---------------------------------------------------------------------------

export type MediaKey = 'playpause' | 'next' | 'prev' | 'volup' | 'voldown' | 'volmute';
export type Action =
  | { kind: 'none' }
  | { kind: 'obs.scene'; scene: string }
  | { kind: 'obs.stream' } | { kind: 'obs.record' } | { kind: 'obs.replay' }
  | { kind: 'obs.mute'; input: string }
  | { kind: 'twitch.clip' } | { kind: 'twitch.marker'; text?: string }
  | { kind: 'twitch.ad'; length: number } | { kind: 'twitch.chat'; text: string }
  | { kind: 'discord.webhook'; url: string; text: string }
  | { kind: 'sound'; sound: string; name: string; volume?: number }
  | { kind: 'media'; key: MediaKey }
  | { kind: 'mic' }
  | { kind: 'keys'; keys: string[] }
  | { kind: 'text'; text: string }
  | { kind: 'url'; url: string }
  | { kind: 'app'; path: string }
  | { kind: 'page'; page: string }
  | { kind: 'multi'; steps: { action: Action; delay?: number }[] };
export type ActionKind = Action['kind'];

/** def = the catalogue entry's name (two entries can share a kind, e.g. Discord mute and Press keys). */
export interface DeckButton { id: string; label: string; icon: string; color: string; action: Action; def?: string }
export interface DeckPage { id: string; name: string; buttons: DeckButton[] }
export interface Board { v: 1; pages: DeckPage[] }

export interface DeckState {
  obs?: { connected?: boolean; streaming?: boolean; streamSince?: number; recording?: boolean; recordSince?: number; scene?: string; scenes?: string[]; inputs?: string[]; muted?: Record<string, boolean>; replay?: boolean };
  mic?: { muted?: boolean };
}
export interface Presence {
  pcName: string; pc: number;
  helper: { host: string; os: string; obs: boolean; version: string } | null;
  obs: boolean;
  twitch: { login: string; expired?: boolean } | null;
  devices: { id: string; name: string; online: boolean; lastUsed: number }[];
}

export const uid = (n = 8) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');

// ---------------------------------------------------------------------------
// What buttons can do
// ---------------------------------------------------------------------------

export type Needs = 'web' | 'helper' | 'obs' | 'twitch' | 'pc';
export const NEEDS: Record<Needs, { label: string; tone: string }> = {
  web: { label: 'No install', tone: 'text-emerald-300 bg-emerald-400/10' },
  helper: { label: 'Needs helper', tone: 'text-violet-300 bg-violet-400/10' },
  obs: { label: 'OBS on this PC', tone: 'text-orange-300 bg-orange-400/10' },
  twitch: { label: 'Connect Twitch', tone: 'text-purple-300 bg-purple-500/15' },
  pc: { label: 'Deck page open on PC', tone: 'text-sky-300 bg-sky-400/10' },
};

export interface ActionDef { kind: ActionKind; name: string; needs: Needs; icon: string; label: string; make: () => Action; hint?: string }
export const CATEGORIES: { name: string; actions: ActionDef[] }[] = [
  { name: 'OBS', actions: [
    { kind: 'obs.scene', name: 'Switch scene', needs: 'obs', icon: 'Monitor', label: 'Scene', make: () => ({ kind: 'obs.scene', scene: '' }) },
    { kind: 'obs.stream', name: 'Go live / stop', needs: 'obs', icon: 'Radio', label: 'Go live', make: () => ({ kind: 'obs.stream' }) },
    { kind: 'obs.record', name: 'Start / stop recording', needs: 'obs', icon: 'CircleDot', label: 'Record', make: () => ({ kind: 'obs.record' }) },
    { kind: 'obs.replay', name: 'Save replay', needs: 'obs', icon: 'History', label: 'Save replay', make: () => ({ kind: 'obs.replay' }), hint: 'Turn on the Replay Buffer in OBS first (Settings → Output).' },
    { kind: 'obs.mute', name: 'Mute a mic or source', needs: 'obs', icon: 'MicOff', label: 'Mute', make: () => ({ kind: 'obs.mute', input: '' }) },
  ] },
  { name: 'Twitch', actions: [
    { kind: 'twitch.clip', name: 'Make a clip', needs: 'twitch', icon: 'Scissors', label: 'Clip that', make: () => ({ kind: 'twitch.clip' }) },
    { kind: 'twitch.marker', name: 'Drop a stream marker', needs: 'twitch', icon: 'Bookmark', label: 'Marker', make: () => ({ kind: 'twitch.marker', text: '' }) },
    { kind: 'twitch.ad', name: 'Run an ad', needs: 'twitch', icon: 'Megaphone', label: 'Run ad', make: () => ({ kind: 'twitch.ad', length: 60 }) },
    { kind: 'twitch.chat', name: 'Send a chat message', needs: 'twitch', icon: 'MessageSquare', label: 'Chat', make: () => ({ kind: 'twitch.chat', text: '' }) },
  ] },
  { name: 'Discord', actions: [
    { kind: 'keys', name: 'Mute (your Discord keybind)', needs: 'helper', icon: 'MicOff', label: 'Discord mute', make: () => ({ kind: 'keys', keys: [] }), hint: 'In Discord: Settings → Keybinds → Toggle Mute. Set a keybind there, then record the same keys here.' },
    { kind: 'keys', name: 'Deafen (your Discord keybind)', needs: 'helper', icon: 'HeadphoneOff', label: 'Deafen', make: () => ({ kind: 'keys', keys: [] }), hint: 'In Discord: Settings → Keybinds → Toggle Deafen. Set a keybind there, then record the same keys here.' },
    { kind: 'discord.webhook', name: 'Post to a channel (webhook)', needs: 'web', icon: 'Send', label: 'Post', make: () => ({ kind: 'discord.webhook', url: '', text: '' }), hint: 'Channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL.' },
  ] },
  { name: 'Sound & mic', actions: [
    { kind: 'mic', name: 'Mute / unmute my mic', needs: 'helper', icon: 'Mic', label: 'Mic', make: () => ({ kind: 'mic' }), hint: 'Mutes your default microphone in Windows / macOS, so it works in every app.' },
    { kind: 'media', name: 'Volume, play / pause, next', needs: 'helper', icon: 'Volume2', label: 'Play / pause', make: () => ({ kind: 'media', key: 'playpause' }) },
    { kind: 'sound', name: 'Play a sound (soundboard)', needs: 'pc', icon: 'Music', label: 'Sound', make: () => ({ kind: 'sound', sound: '', name: '' }), hint: 'Plays on your PC through the deck page, so keep truebeast.io/deck open there.' },
  ] },
  { name: 'Apps & websites', actions: [
    { kind: 'url', name: 'Open a website', needs: 'helper', icon: 'Globe', label: 'Website', make: () => ({ kind: 'url', url: '' }) },
    { kind: 'app', name: 'Open an app, game, file or folder', needs: 'helper', icon: 'AppWindow', label: 'Open', make: () => ({ kind: 'app', path: '' }) },
  ] },
  { name: 'Keys & text', actions: [
    { kind: 'keys', name: 'Press keys', needs: 'helper', icon: 'Keyboard', label: 'Keys', make: () => ({ kind: 'keys', keys: [] }) },
    { kind: 'text', name: 'Type some text', needs: 'helper', icon: 'Type', label: 'Type', make: () => ({ kind: 'text', text: '' }) },
  ] },
  { name: 'Multi-step', actions: [
    { kind: 'multi', name: 'Do several things in a row', needs: 'web', icon: 'ListOrdered', label: 'Combo', make: () => ({ kind: 'multi', steps: [] }) },
    { kind: 'page', name: 'Go to another page', needs: 'web', icon: 'Folder', label: 'Page', make: () => ({ kind: 'page', page: '' }) },
  ] },
];

export const MEDIA_KEYS: { key: MediaKey; name: string; icon: string }[] = [
  { key: 'playpause', name: 'Play / pause', icon: 'Play' }, { key: 'next', name: 'Next track', icon: 'SkipForward' },
  { key: 'prev', name: 'Previous track', icon: 'SkipBack' }, { key: 'volup', name: 'Volume up', icon: 'Volume2' },
  { key: 'voldown', name: 'Volume down', icon: 'Volume1' }, { key: 'volmute', name: 'Mute sound', icon: 'VolumeX' },
];

export function needsOf(a: Action): Needs {
  for (const c of CATEGORIES) for (const d of c.actions) if (d.kind === a.kind) return d.needs;
  return 'web';
}
/** Which helper / PC / Twitch things a whole board needs (for the setup checklist). */
export function boardNeeds(b: Board | null): Set<Needs> {
  const out = new Set<Needs>();
  const walk = (a: Action) => { if (a.kind === 'multi') a.steps.forEach((s) => walk(s.action)); else if (a.kind !== 'none') out.add(needsOf(a)); };
  b?.pages.forEach((p) => p.buttons.forEach((x) => walk(x.action)));
  return out;
}

export function describeAction(a: Action): string {
  switch (a.kind) {
    case 'obs.scene': return a.scene ? `Scene: ${a.scene}` : 'Pick a scene';
    case 'obs.mute': return a.input ? `Mute ${a.input}` : 'Pick a source';
    case 'keys': return a.keys.length ? prettyKeys(a.keys) : 'Record keys';
    case 'media': return MEDIA_KEYS.find((m) => m.key === a.key)?.name || '';
    case 'sound': return a.name || 'Pick a sound';
    case 'url': return a.url.replace(/^https?:\/\//, '') || 'Add a link';
    case 'app': return a.path.split(/[\\/]/).pop() || 'Pick an app';
    case 'multi': return `${a.steps.length} step${a.steps.length === 1 ? '' : 's'}`;
    default: for (const c of CATEGORIES) for (const d of c.actions) if (d.kind === a.kind) return d.name;
  }
  return '';
}

// ---------------------------------------------------------------------------
// Live state on buttons
// ---------------------------------------------------------------------------

export function fmtDur(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`;
}
/** on = draw the button "active"; sub = small line under the label; red = an alarming on (live / muted). */
export function buttonLive(b: DeckButton, st: DeckState, now: number): { on: boolean; red: boolean; sub?: string; label?: string } {
  const a = b.action, obs = st.obs;
  switch (a.kind) {
    case 'obs.stream': return obs?.streaming ? { on: true, red: true, sub: obs.streamSince ? `LIVE ${fmtDur(now - obs.streamSince)}` : 'LIVE' } : { on: false, red: false };
    case 'obs.record': return obs?.recording ? { on: true, red: true, sub: obs.recordSince ? `REC ${fmtDur(now - obs.recordSince)}` : 'REC' } : { on: false, red: false };
    case 'obs.scene': return { on: !!a.scene && obs?.scene === a.scene, red: false, sub: obs?.scene === a.scene && a.scene ? 'ON SCREEN' : undefined };
    case 'obs.mute': return obs?.muted?.[a.input] ? { on: true, red: true, sub: 'MUTED' } : { on: false, red: false };
    case 'mic': return st.mic?.muted ? { on: true, red: true, sub: 'MUTED', label: 'Mic muted' } : { on: false, red: false };
    default: return { on: false, red: false };
  }
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

const KEY_NAMES: Record<string, string> = {
  ctrl: 'Ctrl', shift: 'Shift', alt: 'Alt', win: 'Win', space: 'Space', enter: 'Enter', esc: 'Esc', tab: 'Tab',
  backspace: 'Backspace', delete: 'Delete', up: '↑', down: '↓', left: '←', right: '→', pageup: 'Page Up', pagedown: 'Page Down',
  home: 'Home', end: 'End', insert: 'Insert', printscreen: 'Print Screen',
};
const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
export function prettyKeys(keys: string[]) {
  return keys.map((k) => (k === 'win' && isMac ? 'Cmd' : k === 'alt' && isMac ? 'Option' : KEY_NAMES[k] || k.toUpperCase())).join(' + ');
}
/** KeyboardEvent → helper key name (pyautogui names), or null for a lone modifier. */
export function keyFromEvent(e: KeyboardEvent): string | null {
  const c = e.code;
  if (/^Key[A-Z]$/.test(c)) return c.slice(3).toLowerCase();
  if (/^Digit\d$/.test(c)) return c.slice(5);
  if (/^Numpad\d$/.test(c)) return 'num' + c.slice(6);
  if (/^F\d{1,2}$/.test(c)) return c.toLowerCase();
  const map: Record<string, string> = {
    Space: 'space', Enter: 'enter', NumpadEnter: 'enter', Escape: 'esc', Tab: 'tab', Backspace: 'backspace', Delete: 'delete',
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', PageUp: 'pageup', PageDown: 'pagedown',
    Home: 'home', End: 'end', Insert: 'insert', PrintScreen: 'printscreen', Minus: '-', Equal: '=', BracketLeft: '[',
    BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`',
    NumpadAdd: 'add', NumpadSubtract: 'subtract', NumpadMultiply: 'multiply', NumpadDivide: 'divide', NumpadDecimal: 'decimal',
  };
  return map[c] || null;
}
export function comboFromEvent(e: KeyboardEvent): string[] | null {
  const k = keyFromEvent(e);
  if (!k) return null;
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('ctrl');
  if (e.shiftKey) mods.push('shift');
  if (e.altKey) mods.push('alt');
  if (e.metaKey) mods.push('win');
  return [...mods, k];
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export const COLORS = ['#2a1a27', '#3a2213', '#5a1720', '#1d2b45', '#2b1d3f', '#16332a', '#3b3413', '#3a1a33', '#262626'];

const btn = (label: string, icon: string, action: Action, color = COLORS[0], def?: string): DeckButton => ({ id: uid(), label, icon, color, action, ...(def ? { def } : {}) });
export const TEMPLATES: { id: string; name: string; blurb: string; make: () => DeckButton[] }[] = [
  { id: 'stream', name: 'Streaming', blurb: 'OBS scenes, go live, record, clip, mic', make: () => [
    btn('Go live', 'Radio', { kind: 'obs.stream' }), btn('Record', 'CircleDot', { kind: 'obs.record' }),
    btn('Clip that', 'Scissors', { kind: 'twitch.clip' }, COLORS[4]), btn('Mic', 'Mic', { kind: 'mic' }),
    btn('Save replay', 'History', { kind: 'obs.replay' }), btn('Marker', 'Bookmark', { kind: 'twitch.marker' }, COLORS[4]),
    btn('Starting soon', 'Monitor', { kind: 'obs.scene', scene: '' }, COLORS[1]), btn('Gaming', 'Gamepad2', { kind: 'obs.scene', scene: '' }, COLORS[1]),
    btn('Be right back', 'Coffee', { kind: 'obs.scene', scene: '' }, COLORS[1]),
  ] },
  { id: 'music', name: 'Music & sound', blurb: 'Play / pause, skip, volume, mute', make: () => [
    btn('Previous', 'SkipBack', { kind: 'media', key: 'prev' }, COLORS[5]), btn('Play / pause', 'Play', { kind: 'media', key: 'playpause' }, COLORS[5]),
    btn('Next', 'SkipForward', { kind: 'media', key: 'next' }, COLORS[5]), btn('Volume down', 'Volume1', { kind: 'media', key: 'voldown' }),
    btn('Mute sound', 'VolumeX', { kind: 'media', key: 'volmute' }), btn('Volume up', 'Volume2', { kind: 'media', key: 'volup' }),
  ] },
  { id: 'discord', name: 'Discord', blurb: 'Mic, mute and deafen keybinds, post to a channel', make: () => [
    btn('Mic', 'Mic', { kind: 'mic' }), btn('Discord mute', 'MicOff', { kind: 'keys', keys: [] }, COLORS[3], 'Mute (your Discord keybind)'),
    btn('Deafen', 'HeadphoneOff', { kind: 'keys', keys: [] }, COLORS[3], 'Deafen (your Discord keybind)'), btn('Going live!', 'Send', { kind: 'discord.webhook', url: '', text: 'I\'m live! Come hang out.' }, COLORS[3]),
  ] },
];

export function newBoard(): Board {
  return { v: 1, pages: [{ id: uid(), name: 'Stream', buttons: TEMPLATES[0].make() }] };
}

// ---------------------------------------------------------------------------
// Saved credentials (this browser)
// ---------------------------------------------------------------------------

export interface PcCreds { deck: string; key: string }
export interface RemoteCreds { deck: string; dev: string; token: string; pcName: string }
const PC_KEY = 'tb-deck-pc', REMOTES_KEY = 'tb-deck-remotes', LAST_KEY = 'tb-deck-last';
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
export const pcCreds = () => read<PcCreds | null>(PC_KEY, null);
export const setPcCreds = (c: PcCreds | null) => (c ? localStorage.setItem(PC_KEY, JSON.stringify(c)) : localStorage.removeItem(PC_KEY));
export const remotes = () => read<RemoteCreds[]>(REMOTES_KEY, []);
export function saveRemote(r: RemoteCreds) {
  const list = remotes().filter((x) => x.deck !== r.deck);
  localStorage.setItem(REMOTES_KEY, JSON.stringify([r, ...list]));
  localStorage.setItem(LAST_KEY, r.deck);
}
export function forgetRemote(deck: string) {
  localStorage.setItem(REMOTES_KEY, JSON.stringify(remotes().filter((x) => x.deck !== deck)));
}
export const lastRemote = () => { const l = localStorage.getItem(LAST_KEY); const all = remotes(); return all.find((r) => r.deck === l) || all[0] || null; };
export const setLastRemote = (deck: string) => localStorage.setItem(LAST_KEY, deck);

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

export async function relayPost<T = any>(path: string, body: unknown, token?: string | null): Promise<T> {
  const r = await fetch(RELAY + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new Error(d.error || `Something went wrong (${r.status}).`);
  return d;
}

export function defaultPcName() {
  const p = navigator.platform || '';
  if (/Win/.test(p)) return 'My Windows PC';
  if (/Mac/.test(p)) return 'My Mac';
  if (/Linux/.test(p)) return 'My PC';
  return 'My computer';
}
export function deviceName() {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/CrOS/.test(ua)) return 'Chromebook';
  return 'Browser';
}

// ---------------------------------------------------------------------------
// Live connection
// ---------------------------------------------------------------------------

export type DeckMsg =
  | { t: 'hello'; role: string; cid: string; pcName: string; board: Board | null; state: DeckState; presence: Presence }
  | { t: 'board'; board: Board; by: string }
  | { t: 'state'; state: DeckState }
  | { t: 'presence'; presence: Presence }
  | { t: 'ack'; n: number; ok: boolean; err?: string }
  | { t: 'code'; code: string; secret: string; exp: number }
  | { t: 'do'; action: Action; n: number | null; to: string }
  | { t: 'paired'; name: string }
  | { t: 'unpaired' }
  | { t: 'error'; err: string };

export type ConnStatus = 'connecting' | 'open' | 'closed' | 'refused';

/** Reconnecting WebSocket to the relay. Presses resolve when the PC answers (or time out). */
export class DeckConn {
  ws: WebSocket | null = null;
  status: ConnStatus = 'connecting';
  cid = '';
  private n = 0;
  private waits = new Map<number, { res: (r: { ok: boolean; err?: string; ms: number }) => void; at: number }>();
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  onMsg: (m: DeckMsg) => void = () => {};
  onStatus: (s: ConnStatus) => void = () => {};

  constructor(private params: Record<string, string>) { this.open(); }

  private setStatus(s: ConnStatus) { this.status = s; this.onStatus(s); }

  private open() {
    if (this.stopped) return;
    this.setStatus('connecting');
    const ws = new WebSocket(`${WS_RELAY}/ws?${new URLSearchParams(this.params)}`);
    this.ws = ws;
    let opened = false;
    ws.onopen = () => {
      opened = true; this.retry = 0; this.setStatus('open');
      if (this.ping) clearInterval(this.ping);
      this.ping = setInterval(() => { if (ws.readyState === 1) ws.send('ping'); }, 25000);
    };
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      let m: DeckMsg; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'hello') this.cid = m.cid;
      if (m.t === 'ack') {
        const w = this.waits.get(m.n);
        if (w) { this.waits.delete(m.n); w.res({ ok: m.ok, err: m.err, ms: Date.now() - w.at }); }
      }
      if (m.t === 'unpaired') { this.stopped = true; this.setStatus('refused'); }
      this.onMsg(m);
    };
    ws.onclose = (e) => {
      if (this.ping) clearInterval(this.ping);
      if (this.stopped) return;
      // A refused upgrade (bad key / unpaired) closes before opening: don't hammer.
      if (!opened && this.retry >= 3) { this.setStatus('refused'); }
      else this.setStatus('closed');
      if (e.code === 4003) { this.stopped = true; this.setStatus('refused'); return; }
      const wait = Math.min(15000, 600 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.open(), wait);
    };
  }

  /** Reconnect now (page became visible again, network came back). */
  kick() {
    if (this.stopped) return;
    if (this.ws && this.ws.readyState <= 1) return;
    if (this.timer) clearTimeout(this.timer);
    this.retry = 0;
    this.open();
  }

  send(o: object) { if (this.ws?.readyState === 1) { this.ws.send(JSON.stringify(o)); return true; } return false; }

  private await(o: object): Promise<{ ok: boolean; err?: string; ms: number }> {
    const n = ++this.n;
    return new Promise((res) => {
      if (!this.send({ ...o, n })) return res({ ok: false, err: 'Not connected. Reconnecting…', ms: 0 });
      this.waits.set(n, { res, at: Date.now() });
      setTimeout(() => { if (this.waits.has(n)) { this.waits.delete(n); res({ ok: false, err: 'Your PC didn\'t answer. Is it on and connected?', ms: 0 }); } }, 8000);
    });
  }
  press(id: string) { return this.await({ t: 'press', id }); }
  test(action: Action) { return this.await({ t: 'run', action }); }

  close() { this.stopped = true; if (this.timer) clearTimeout(this.timer); if (this.ping) clearInterval(this.ping); this.ws?.close(); }
}
