// Per-browser puzzle settings + player profile (localStorage)
import { useSyncExternalStore } from 'react';
import { cursorDef, onCursorsChange } from './cursors';

export type MouseButton = 'left' | 'middle' | 'right' | 'none';
export type Modifier = 'shift' | 'ctrl' | 'alt' | 'none';

export const KEY_ACTIONS = {
  movement: [
    ['left', 'Move left'], ['up', 'Move up'], ['right', 'Move right'], ['down', 'Move down'],
    ['zoomOut', 'Zoom out'], ['zoomIn', 'Zoom in'],
  ],
  actions: [
    ['rotCCW', 'Turn left'], ['rotCW', 'Turn right'],
    ['organize', 'Tidy loose pieces'], ['organizeAll', 'Tidy everything'],
    ['shuffle', 'Scatter loose pieces'], ['shuffleAll', 'Scatter everything'],
    ['highlight', 'Spotlight loose pieces'], ['center', 'Jump to the frame'],
    ['preview', 'Show the picture'], ['zones', 'Sort by colour & edges'],
    ['chat', 'Type in chat'], ['fit', 'Zoom to fit'],
  ],
} as const;
export type KeyAction = typeof KEY_ACTIONS.movement[number][0] | typeof KEY_ACTIONS.actions[number][0];

export interface PuzzleSettings {
  controls: {
    moveOnEdge: boolean;
    toggleMode: boolean;
    panButton: MouseButton;
    pickButton: MouseButton;
    rotateButton: MouseButton;
    pocketButton: MouseButton;
    pocketDropMod: Modifier;
    fasterMod: Modifier;
    forceMod: Modifier;
    zoomSpeed: number;
    keys: Record<KeyAction, string>;
  };
  touch: {
    doubleTapRotate: boolean;
    longPressPocket: boolean;
    dragPiecesOneFinger: boolean;
    /** carrying a piece near the screen edge slides the table along (phones/tablets) */
    edgePan: boolean;
  };
  sound: { pieces: number; others: number; chat: number };
  players: {
    sizeMode: 'auto' | 'fixed';
    size: number;          // 0.5 – 1
    opacityMode: 'static' | 'dynamic';
    opacity: number;       // 0 – 1
    usernames: 'always' | 'moving' | 'never';
    showOwnCursor: boolean;
    chatBubbles: boolean;
  };
  a11y: {
    autoHighlight: boolean;
    outline: boolean;
    shine: boolean;
    enlarge: boolean;
    reducedMotion: boolean;
    confetti: boolean;
    hideCursorDrag: boolean;
    shadows: boolean;
  };
  perf: {
    distinct: 'never' | 'auto' | 'always';
    quality: 'low' | 'auto' | 'high';
    fpsCap: 0 | 30 | 60;
    lowLatency: boolean;
    debug: boolean;
  };
  bg: string;
  ghost: boolean;
  /** settings revision, for one-off migrations */
  rev: number;
}

export const DEFAULT_SETTINGS: PuzzleSettings = {
  controls: {
    moveOnEdge: false, toggleMode: false,
    panButton: 'left', pickButton: 'left', rotateButton: 'left', pocketButton: 'right',
    pocketDropMod: 'shift', fasterMod: 'shift', forceMod: 'ctrl', zoomSpeed: 1,
    keys: {
      left: 'a', up: 'w', right: 'd', down: 's', zoomOut: 'z', zoomIn: 'c',
      rotCCW: 'q', rotCW: 'e', organize: 'o', organizeAll: 'p', shuffle: 'k', shuffleAll: 'l',
      highlight: 'r', center: 'x', preview: 'f', zones: '', chat: 'Enter', fit: 'v',
    },
  },
  touch: { doubleTapRotate: true, longPressPocket: true, dragPiecesOneFinger: true, edgePan: true },
  sound: { pieces: 0.5, others: 0.24, chat: 0.3 },
  players: { sizeMode: 'auto', size: 1, opacityMode: 'static', opacity: 1, usernames: 'always', showOwnCursor: true, chatBubbles: true },
  a11y: { autoHighlight: true, outline: true, shine: true, enlarge: false, reducedMotion: false, confetti: true, hideCursorDrag: false, shadows: true },
  perf: { distinct: 'auto', quality: 'auto', fpsCap: 0, lowLatency: false, debug: false },
  bg: '#2a1a2b',
  ghost: false,
  rev: 3,
};

const KEY = 'tb-puzzle-settings';
let current: PuzzleSettings = load();
const listeners = new Set<() => void>();

function merge<T>(base: T, over: unknown): T {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) {
    if (!(k in out)) continue;
    const b = out[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) ? merge(b, v) : (typeof v === typeof b ? v : b);
  }
  return out as T;
}

function load(): PuzzleSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    const s = merge(DEFAULT_SETTINGS, raw);
    if (s.bg === '#4e8d89') s.bg = DEFAULT_SETTINGS.bg; // old default
    // rev 2: your own custom cursor is shown by default (it used to be off)
    if ((raw?.rev || 0) < 2) { s.players = { ...s.players, showOwnCursor: true }; s.rev = 2; }
    // rev 3: spotlight no longer enlarges pieces by default (it hid where they fit)
    if ((raw?.rev || 0) < 3) { s.a11y = { ...s.a11y, enlarge: false }; s.rev = 3; }
    return s;
  } catch { return DEFAULT_SETTINGS; }
}

export function getSettings() { return current; }
export function setSettings(fn: (s: PuzzleSettings) => PuzzleSettings) {
  current = fn(current);
  localStorage.setItem(KEY, JSON.stringify(current));
  listeners.forEach(l => l());
}
export function resetSettings(section?: keyof PuzzleSettings) {
  setSettings(s => section ? { ...s, [section]: DEFAULT_SETTINGS[section] } : DEFAULT_SETTINGS);
}
export function subscribeSettings(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
export function useSettings() { return useSyncExternalStore(subscribeSettings, getSettings, getSettings); }

// ── Profile ─────────────────────────────────────────────────────────────────
/** name = the site username when signed in (registered), otherwise the guest name.
 *  unlocked = every special cursor this account may use (picked, kept from the old set, Christmas); kept = old drawn
 *  cursors kept after the Dec 2026 makeover (their picks were refunded); picksLeft = picks it can still spend (1 to
 *  start, more from puzzle points); points / prevPickAt / nextPickAt drive the progress bar; allCursors = super admin;
 *  xmasOpen = Christmas cursors can be claimed now, xmasClaimed = the one this account took this Christmas. */
export interface PuzzleProfile {
  name: string; color: string; cursor: string; set: boolean; registered: boolean;
  unlocked: string[]; kept: string[]; picksLeft: number; points: number; prevPickAt: number; nextPickAt: number; allCursors: boolean; unlockKnown: boolean;
  xmasOpen: boolean; xmasClaimed: string | null;
}
/** What /api/puzzle-unlock says about the signed-in account. */
export interface AccountUnlock { cursors: string[]; spent: number; kept: string[]; all: boolean; points: number; picks: number; next: number; prev: number; xmas: { open: boolean; claimed: string | null } }
interface StoredProfile { name: string; color: string; cursor: string; set: boolean }
const PKEY = 'tb-puzzle-profile';
export const PLAYER_COLORS = ['#fb7c37', '#f43f5e', '#ec4899', '#a855f7', '#6366f1', '#3b82f6', '#06b6d4', '#14b8a6', '#22c55e', '#84cc16', '#eab308', '#f97316', '#ffffff', '#94a3b8'];

let stored: StoredProfile = loadProfile();
let accountName: string | null = null;
let accountUnlock: AccountUnlock | null = null; // null = not fetched yet
let profile: PuzzleProfile = compute();
/** Free cursors for everyone; an account adds the ones it unlocked (the super admin gets all). */
export function cursorAllowed(id: string) {
  if (cursorDef(id).tier === 'free') return true;
  if (accountName === null || !accountUnlock) return false;
  return accountUnlock.all || accountUnlock.cursors.includes(id);
}
const plisteners = new Set<() => void>();
function compute(): PuzzleProfile {
  const registered = accountName !== null;
  const cursor = cursorAllowed(stored.cursor) ? stored.cursor : 'arrow';
  return {
    ...stored, name: accountName ?? stored.name, cursor, registered, set: stored.set || registered,
    unlocked: registered ? accountUnlock?.cursors ?? [] : [],
    kept: registered ? accountUnlock?.kept ?? [] : [],
    picksLeft: registered && accountUnlock ? Math.max(0, accountUnlock.picks - accountUnlock.spent) : 0,
    xmasOpen: !!accountUnlock?.xmas.open, xmasClaimed: accountUnlock?.xmas.claimed ?? null,
    points: accountUnlock?.points ?? 0, prevPickAt: accountUnlock?.prev ?? 0, nextPickAt: accountUnlock?.next ?? 300,
    allCursors: registered && !!accountUnlock?.all, unlockKnown: registered && !!accountUnlock,
  };
}
/** Called by usePuzzleAccount: the signed-in user's site username, or null for guests. */
export function setAccountName(name: string | null) {
  if (name === accountName) return;
  accountName = name;
  if (name === null) accountUnlock = null;
  profile = compute();
  plisteners.forEach(l => l());
}
export type UnlockReply = { cursors?: string[]; spent?: number; kept?: string[]; cursor?: string | null; all?: boolean; points?: number; picks?: number; next?: number; prev?: number; xmas?: { open?: boolean; claimed?: string | null }; error?: string };
/** Server reply -> AccountUnlock (older servers only sent { cursor }). */
export function toAccountUnlock(d: UnlockReply): AccountUnlock {
  const cursors = d.cursors ?? (d.cursor ? [d.cursor] : []);
  return {
    cursors, spent: d.spent ?? cursors.length, kept: d.kept ?? [], all: !!d.all, points: d.points ?? 0, picks: d.picks ?? 1, next: d.next ?? 300, prev: d.prev ?? 0,
    xmas: { open: !!d.xmas?.open, claimed: d.xmas?.claimed ?? null },
  };
}
// the uploaded cursor list arrives after the profile is first worked out: tiers may change, so work it out again
onCursorsChange(() => { profile = compute(); plisteners.forEach(l => l()); });

/** Called once the server says which cursors this account unlocked and how many points it has. */
export function setAccountUnlock(u: AccountUnlock | null) {
  accountUnlock = u;
  profile = compute();
  plisteners.forEach(l => l());
}
function loadProfile(): StoredProfile {
  try {
    const p = JSON.parse(localStorage.getItem(PKEY) || 'null');
    if (p && typeof p.name === 'string') return { name: p.name, color: p.color || PLAYER_COLORS[0], cursor: p.cursor || 'arrow', set: true };
  } catch { /* ignore */ }
  return { name: 'Guest' + Math.floor(1000 + Math.random() * 9000), color: PLAYER_COLORS[Math.floor(Math.random() * 11)], cursor: 'arrow', set: false };
}
export function getProfile() { return profile; }
export function setProfile(p: Partial<StoredProfile>) {
  if (p.cursor && !cursorAllowed(p.cursor)) delete p.cursor;
  stored = { ...stored, ...p, set: true };
  stored.name = stored.name.slice(0, 24).trim() || 'Guest';
  localStorage.setItem(PKEY, JSON.stringify(stored));
  profile = compute();
  plisteners.forEach(l => l());
}
export function useProfile() {
  return useSyncExternalStore(l => { plisteners.add(l); return () => { plisteners.delete(l); }; }, () => profile, () => profile);
}

export function keyLabel(k: string) {
  if (!k) return '—';
  if (k === ' ') return 'Space';
  return k.length === 1 ? k.toUpperCase() : k;
}
