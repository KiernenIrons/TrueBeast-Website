// Puzzle sounds. Each action plays one sound: either a sample from the CC0 library
// (public/sounds/puzzle, picked on /games/puzzles/sounds) or the built-in synthesised click.
import { useSyncExternalStore } from 'react';
import { getSettings } from './settings';
import { isLibrarySound, soundRate, soundUrl } from './soundLibrary';

export type PuzzleSound = 'pick' | 'drop' | 'snap' | 'frame' | 'chat' | 'party' | 'join';

export const SOUND_ACTIONS: [PuzzleSound, string, string][] = [
  ['pick', 'Pick up a piece', 'You grab a piece'],
  ['drop', 'Put a piece down', 'You let go and nothing joins'],
  ['snap', 'Pieces join', 'Two pieces click together'],
  ['frame', 'Locks into the frame', 'A piece lands in its final spot'],
  ['chat', 'Chat message', 'Someone sends a message'],
  ['join', 'Player joins', 'Someone joins the table'],
  ['party', 'Puzzle finished', 'The last piece goes in'],
];

/** Defaults for everyone; per-browser picks override them. ('synth', the old built-in click, is only a fallback if a file fails.) */
export const DEFAULT_SOUND_PICKS: Record<PuzzleSound, string> = {
  pick: 'clicks/classic_click', drop: 'clicks/ball_tap', snap: 'pops/hard_pop_click', frame: 'pops/dry_pop',
  chat: 'pops/message_pop', join: 'wins/quick_tone', party: 'party/happy_party_horn',
};

const PICK_KEY = 'tb-puzzle-sounds';
let picks: Record<PuzzleSound, string> = loadPicks();
const pickListeners = new Set<() => void>();
function loadPicks(): Record<PuzzleSound, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(PICK_KEY) || '{}');
    const out = { ...DEFAULT_SOUND_PICKS };
    for (const k of Object.keys(out) as PuzzleSound[]) if (isLibrarySound(raw[k])) out[k] = raw[k]; // old 'synth' picks fall back to the new defaults
    return out;
  } catch { return { ...DEFAULT_SOUND_PICKS }; }
}
export function getSoundPicks() { return picks; }
export function setSoundPick(kind: PuzzleSound, id: string) {
  picks = { ...picks, [kind]: id };
  localStorage.setItem(PICK_KEY, JSON.stringify(picks));
  pickListeners.forEach(l => l());
}
export function resetSoundPicks() { picks = { ...DEFAULT_SOUND_PICKS }; localStorage.removeItem(PICK_KEY); pickListeners.forEach(l => l()); }
function subscribePicks(l: () => void) { pickListeners.add(l); return () => { pickListeners.delete(l); }; }
export function useSoundPicks() { return useSyncExternalStore(subscribePicks, getSoundPicks, getSoundPicks); }

// ── Audio plumbing ──────────────────────────────────────────────────────────
let ctx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;
function ac() {
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

// decoded samples, keyed by URL (pitched variants share one buffer)
const buffers = new Map<string, AudioBuffer | Promise<AudioBuffer | null> | 'error'>();
function fetchSample(a: AudioContext, id: string): Promise<AudioBuffer | null> {
  const url = soundUrl(id);
  const b = buffers.get(url);
  if (b instanceof AudioBuffer) return Promise.resolve(b);
  if (b === 'error' || !url) return Promise.resolve(null);
  if (b) return b;
  const p = fetch(url).then(r => r.arrayBuffer()).then(d => a.decodeAudioData(d))
    .then(buf => { buffers.set(url, buf); return buf; })
    .catch(() => { buffers.set(url, 'error'); return null; });
  buffers.set(url, p);
  return p;
}
function loadSample(a: AudioContext, id: string): AudioBuffer | null {
  const b = buffers.get(soundUrl(id));
  if (b instanceof AudioBuffer) return b;
  if (!b) fetchSample(a, id);
  return null;
}
function playBuffer(a: AudioContext, buf: AudioBuffer, id: string, out: AudioNode, t: number) {
  const s = a.createBufferSource(); s.buffer = buf; s.playbackRate.value = soundRate(id); s.connect(out); s.start(t);
}
/** Start loading the picked samples so the first play isn't silent. */
export function preloadSounds() {
  const a = ac(); if (!a) return;
  Object.values(picks).forEach(id => { if (id !== 'synth') loadSample(a, id); });
}

function noise(a: AudioContext) {
  if (!noiseBuf || noiseBuf.sampleRate !== a.sampleRate) {
    noiseBuf = a.createBuffer(1, Math.floor(a.sampleRate * 0.2), a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = a.createBufferSource(); s.buffer = noiseBuf; return s;
}

/** One click: a filtered noise transient plus a tiny pitched "tock" body. */
function click(a: AudioContext, dest: AudioNode, t: number, { freq = 3000, body = 1800, len = 0.012, vol = 1, q = 1.2 } = {}) {
  const n = noise(a), f = a.createBiquadFilter(), g = a.createGain();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  n.connect(f); f.connect(g); g.connect(dest);
  n.start(t, Math.random() * 0.15); n.stop(t + len + 0.01);
  if (body) {
    const o = a.createOscillator(), og = a.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(body, t); o.frequency.exponentialRampToValueAtTime(body * 0.6, t + len * 1.4);
    og.gain.setValueAtTime(vol * 0.55, t); og.gain.exponentialRampToValueAtTime(0.0001, t + len * 1.4);
    o.connect(og); og.connect(dest); o.start(t); o.stop(t + len * 1.5 + 0.01);
  }
}

function synth(kind: PuzzleSound, a: AudioContext, out: AudioNode, t: number) {
  const j = () => 1 + (Math.random() - 0.5) * 0.12;
  switch (kind) {
    case 'pick': click(a, out, t, { freq: 4200 * j(), body: 2600 * j(), len: 0.01, vol: 0.45 }); break;
    case 'drop': click(a, out, t, { freq: 2400 * j(), body: 1300 * j(), len: 0.014, vol: 0.4 }); break;
    case 'snap': click(a, out, t, { freq: 3400 * j(), body: 2000 * j(), len: 0.016, vol: 1 }); break;
    case 'frame': click(a, out, t, { freq: 4600 * j(), body: 2800 * j(), len: 0.02, vol: 1 }); break;
    case 'chat': click(a, out, t, { freq: 5200, body: 3100, len: 0.008, vol: 0.5 }); break;
    case 'join': click(a, out, t, { freq: 3800, body: 2200, len: 0.01, vol: 0.5 }); break;
    case 'party': click(a, out, t, { freq: 1600, body: 900, len: 0.05, vol: 1.2, q: 0.7 }); break;
  }
}

/** Play a sound id ('synth' needs a kind) at a volume, ignoring settings. Used by the picker page. */
export function previewSound(id: string, kind: PuzzleSound = 'snap', vol = 0.7) {
  const a = ac(); if (!a) return;
  const out = a.createGain(); out.gain.value = vol; out.connect(a.destination);
  const t = a.currentTime + 0.004;
  if (id === 'synth') return synth(kind, a, out, t);
  const buf = loadSample(a, id);
  if (buf) return playBuffer(a, buf, id, out, t);
  // first time: play as soon as it's decoded
  fetchSample(a, id).then(b => { if (b) playBuffer(a, b, id, out, a.currentTime); });
}

/** mine = caused by this player (uses the "your moves" volume); others use "other players" volume. */
export function playSound(kind: PuzzleSound, mine = true) {
  const s = getSettings().sound;
  const vol = kind === 'chat' || kind === 'join' ? s.chat : (mine ? s.pieces : s.others);
  if (vol <= 0.001) return;
  const a = ac(); if (!a) return;
  const t = a.currentTime + 0.004;
  const out = a.createGain(); out.gain.value = vol; out.connect(a.destination);
  const id = picks[kind];
  const buf = loadSample(a, id);
  if (buf) return playBuffer(a, buf, id, out, t);
  if (buffers.get(soundUrl(id)) === 'error') synth(kind, a, out, t); // file failed: built-in click instead
  // otherwise it's still loading (they preload when the room opens), so stay quiet this once
}
