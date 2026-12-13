// HTTP helpers + local storage for the multiplayer puzzles (server: discord-bot/puzzles.js)

export const PUZZLE_API = (import.meta.env.VITE_PUZZLE_API || import.meta.env.VITE_RECORDER_API || 'https://truebeast-beast-bot.fly.dev').replace(/\/$/, '');
export const PUZZLE_WS = PUZZLE_API.replace(/^http/, 'ws') + '/api/puzzle-ws';
export const SITE_URL = 'https://truebeast.io';

export function apiUrl(path: string) { return path.startsWith('http') ? path : PUZZLE_API + path; }

export interface Credit { name: string; url: string | null }

export interface RoomSummary {
  id: string;
  name: string;
  thumb: string | null;
  pieces: number;
  cols: number;
  rows: number;
  players: number;
  maxPlayers: number;
  progress: number;
  hard: boolean;
  mystery: boolean;
  hasPassword: boolean;
  registeredOnly: boolean;
  visibility: 'public' | 'unlisted' | 'group';
  groupId: string | null;
  groupName: string | null;
  createdAt: number;
  lastActive: number;
  startedAt: number | null;
  completedAt: number | null;
  ownerName: string;
  locked: boolean;
  credit: Credit | null;
  playerList?: { name: string; color: string }[];
}

export interface GroupMember { uid: string; name: string; role: 'owner' | 'mod' | 'member'; joinedAt: number }
export interface PuzzleGroup {
  id: string;
  name: string;
  description?: string;
  emoji: string;
  color: string;
  visibility: 'public' | 'private';
  createdAt?: number;
  ownerName?: string;
  memberCount: number;
  role?: 'owner' | 'mod' | 'member' | null;
  code?: string;
  members?: GroupMember[];
  rooms?: number;
  locked?: boolean;
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }).catch(() => null);
  if (!res) throw new Error('Couldn\'t reach the puzzle server. Check your connection and try again.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Something went wrong (${res.status}).`);
  return data as T;
}

// ── Local storage ───────────────────────────────────────────────────────────
const KEYS = 'tb-puzzle-keys';
const RECENT = 'tb-puzzle-recent';
const CID = 'tb-puzzle-cid';

export function clientId(): string {
  let id = localStorage.getItem(CID);
  if (!id || !/^[A-Za-z0-9_-]{8,40}$/.test(id)) {
    const a = new Uint8Array(12);
    crypto.getRandomValues(a);
    id = 'c' + Array.from(a, b => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
    localStorage.setItem(CID, id);
  }
  return id;
}

export interface RoomKeys { ownerKey?: string; obsKey?: string }
export function getRoomKeys(id: string): RoomKeys {
  try { return JSON.parse(localStorage.getItem(KEYS) || '{}')[id] || {}; } catch { return {}; }
}
export function saveRoomKeys(id: string, keys: RoomKeys) {
  let all: Record<string, RoomKeys> = {};
  try { all = JSON.parse(localStorage.getItem(KEYS) || '{}'); } catch { /* ignore */ }
  all[id] = { ...all[id], ...keys };
  localStorage.setItem(KEYS, JSON.stringify(all));
}
export function ownedRoomIds(): string[] {
  try { return Object.keys(JSON.parse(localStorage.getItem(KEYS) || '{}')); } catch { return []; }
}
export function recentRooms(): string[] {
  try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; }
}
export function addRecentRoom(id: string) {
  const list = [id, ...recentRooms().filter(x => x !== id)].slice(0, 40);
  localStorage.setItem(RECENT, JSON.stringify(list));
}
export function forgetRecentRoom(id: string) {
  localStorage.setItem(RECENT, JSON.stringify(recentRooms().filter(x => x !== id)));
}

export function formatDuration(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export function timeAgo(ts: number) {
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60); if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
export function forgetRoomKeys(id: string) {
  try {
    const all = JSON.parse(localStorage.getItem(KEYS) || '{}');
    delete all[id];
    localStorage.setItem(KEYS, JSON.stringify(all));
  } catch { /* ignore */ }
}
/** Can this browser delete the puzzle without signing in? (it made it, so it has the owner key) */
export function hasOwnerKey(id: string) { return !!getRoomKeys(id).ownerKey; }

/** Delete a puzzle for everyone. Works with the owner key this browser kept, or as the signed-in maker. */
export async function deletePuzzle(id: string, token?: string | null) {
  await api(`/api/puzzles/${id}`, { method: 'DELETE', body: { ownerKey: getRoomKeys(id).ownerKey || '' }, token });
  forgetRoomKeys(id); forgetRecentRoom(id);
}
