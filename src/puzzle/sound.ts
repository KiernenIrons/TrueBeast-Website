// Puzzle sounds. Each action plays ONE sound, described by a small recipe: either synthesised in the browser
// (SynthParams) or part of a sound file the site owner uploaded (SampleParams). He picks them for everyone in
// Admin → Puzzles → Sounds (saved on the puzzle server, /api/puzzle-sounds); DEFAULT_SOUNDS fill in the rest.
// For uploaded sounds the admin page renders the kept part (trim, pitch, fades) into a short mono WAV ("bake"),
// so players only download that, never the whole original.
import { useSyncExternalStore } from 'react';
import { getSettings } from './settings';
import { PUZZLE_API } from './api';
import { pitchShift } from './pitchShift';

export type PuzzleSound = 'pick' | 'drop' | 'snap' | 'frame' | 'border' | 'sort' | 'chat' | 'party' | 'join';
export type SynthType = 'wood' | 'pop' | 'click' | 'bubble' | 'chime' | 'horn';
/** One EQ band: [frequency Hz, gain dB -18..18, width Q 0.3..12]. */
export type EqBand = [number, number, number];
/** The EQ: 5 bands; the first is a low shelf (everything below it), the last a high shelf, the rest bells. */
export type Tone = EqBand[];
export const EQ_BANDS = 5;
export const FLAT: Tone = [[90, 0, 0.7], [300, 0, 1], [1200, 0, 1], [4000, 0, 1], [11000, 0, 0.7]];
export const flatEq = (): Tone => FLAT.map(b => [...b] as EqBand);
export const bandType = (i: number): BiquadFilterType => i === 0 ? 'lowshelf' : i === EQ_BANDS - 1 ? 'highshelf' : 'peaking';
/** Shared by both kinds: vol 0..3 (over 1 = louder than the original, softly limited); vary = random pitch per play,
 *  up to ± that many semitones (0 = always the same); eq = tone. */
interface Common { vol: number; vary: number; eq: Tone }
/** pitch in Hz, length in ms, bright/body 0..1 */
export interface SynthParams extends Common { type: SynthType; pitch: number; length: number; bright: number; body: number }
/** Part of an uploaded file: src = the original, bake = the rendered WAV players get ('' = not rendered yet);
 *  start (s) and length (ms) are in the original's time; semis = pitch shift; tape = the old way (pitch also changes
 *  speed and length), otherwise the length is kept; fades in ms; boost = gain the bake was scaled down by to fit (>= 1). */
export interface SampleParams extends Common { type: 'sample'; src: string; bake: string; start: number; length: number; semis: number; tape: boolean; fadeIn: number; fadeOut: number; boost: number }
export type SoundRecipe = SynthParams | SampleParams;
export const isSample = (r: SoundRecipe): r is SampleParams => r.type === 'sample';

export const SYNTH_TYPES: [SynthType, string, string][] = [
  ['wood', 'Wood tock', 'A knock on a wooden block'],
  ['pop', 'Pop', 'Round pop with a quick pitch drop, like a cork'],
  ['click', 'Click', 'A short crisp tick'],
  ['bubble', 'Bubble', 'A little upward bloop'],
  ['chime', 'Chime', 'A soft bell ding'],
  ['horn', 'Party horn', 'A buzzy party blower toot'],
];

export const SOUND_ACTIONS: [PuzzleSound, string, string][] = [
  ['pick', 'Pick up a piece', 'You grab a piece'],
  ['drop', 'Put a piece down', 'You let go and nothing joins'],
  ['snap', 'Pieces join', 'Two pieces click together'],
  ['frame', 'Locks into the frame', 'A piece lands in its final spot'],
  ['border', 'Border finished', 'The last edge piece goes in (a light runs round the border)'],
  ['sort', 'Sort or shuffle', 'Someone sorts or shuffles the pieces'],
  ['chat', 'Chat message', 'Someone sends a message'],
  ['join', 'Player joins', 'Someone joins the table'],
  ['party', 'Puzzle finished', 'The last piece goes in'],
];

const VARY = 0.35; // the small default variety (about ±2%), same as before random pitch could be set
const P = (type: SynthType, pitch: number, length: number, bright: number, body: number, vol: number): SynthParams => ({ type, pitch, length, bright, body, vol, vary: VARY, eq: flatEq() });

/** Ready-made sounds shown on the picker page. */
export const SOUND_PRESETS: [string, SynthParams][] = [
  ['Wood tock', P('wood', 1150, 45, 0.5, 0.4, 0.7)],
  ['Low wood tock', P('wood', 720, 60, 0.35, 0.55, 0.7)],
  ['Hollow knock', P('wood', 480, 90, 0.25, 0.8, 0.8)],
  ['Soft pop', P('pop', 620, 90, 0.45, 0.7, 0.85)],
  ['Deep pop', P('pop', 380, 120, 0.35, 0.8, 0.95)],
  ['Cork pop', P('pop', 900, 70, 0.8, 0.6, 0.85)],
  ['Bubble', P('bubble', 650, 110, 0.4, 0.5, 0.7)],
  ['Big bubble', P('bubble', 380, 170, 0.6, 0.6, 0.8)],
  ['Crisp click', P('click', 2400, 18, 0.75, 0.3, 0.6)],
  ['Soft click', P('click', 1300, 28, 0.35, 0.55, 0.6)],
  ['Tick', P('click', 3600, 10, 0.9, 0.2, 0.5)],
  ['Ding', P('chime', 1320, 380, 0.4, 0.5, 0.55)],
  ['Bright chime', P('chime', 1760, 600, 0.75, 0.4, 0.5)],
  ['Low bell', P('chime', 660, 700, 0.5, 0.6, 0.6)],
  ['Party horn', P('horn', 440, 800, 0.55, 0.6, 0.8)],
  ['Low party horn', P('horn', 300, 900, 0.45, 0.7, 0.85)],
  ['Squeaky party horn', P('horn', 640, 650, 0.75, 0.8, 0.7)],
  ['Long party blowout', P('horn', 400, 1400, 0.6, 0.5, 0.8)],
];

export const DEFAULT_SOUNDS: Record<PuzzleSound, SynthParams> = {
  pick: P('wood', 1150, 45, 0.5, 0.4, 0.6),
  drop: P('wood', 760, 55, 0.35, 0.5, 0.55),
  snap: P('pop', 620, 90, 0.55, 0.7, 0.9),
  frame: P('pop', 880, 110, 0.7, 0.7, 1),
  border: P('chime', 1760, 700, 0.75, 0.45, 0.6),
  sort: P('wood', 520, 160, 0.3, 0.75, 0.6),
  chat: P('bubble', 700, 120, 0.4, 0.5, 0.6),
  join: P('chime', 1320, 350, 0.4, 0.5, 0.5),
  party: P('horn', 440, 800, 0.55, 0.6, 0.8),
};

// ── Shared picks (same for every player) ────────────────────────────────────
const TYPES = new Set(SYNTH_TYPES.map(t => t[0]));
const clamp = (v: unknown, lo: number, hi: number, d: number) => typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
export const MAX_VOL = 3, MAX_VARY = 6, MAX_EQ = 18;
export function cleanEq(v: unknown): Tone {
  const a = Array.isArray(v) ? v : [];
  return FLAT.map((d, i) => { const b = Array.isArray(a[i]) ? a[i] : []; return [clamp(b[0], 20, 20000, d[0]), clamp(b[1], -MAX_EQ, MAX_EQ, 0), clamp(b[2], 0.3, 12, d[2])] as EqBand; });
}
export function cleanParams(raw: unknown, d: SynthParams): SynthParams {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SynthParams>;
  return {
    type: TYPES.has(r.type as SynthType) ? r.type as SynthType : d.type,
    pitch: clamp(r.pitch, 80, 5000, d.pitch), length: clamp(r.length, 5, 2000, d.length),
    bright: clamp(r.bright, 0, 1, d.bright), body: clamp(r.body, 0, 1, d.body), vol: clamp(r.vol, 0, MAX_VOL, d.vol),
    vary: clamp(r.vary, 0, MAX_VARY, d.vary), eq: r.eq ? cleanEq(r.eq) : cleanEq(d.eq),
  };
}
const FILE_RE = /^[A-Za-z0-9]{10,20}\.(mp3|wav|ogg|webm|m4a|flac)$/;
export function cleanSample(raw: Partial<SampleParams>): SampleParams | null {
  if (!FILE_RE.test(raw.src || '')) return null;
  return {
    type: 'sample', src: raw.src!, bake: /^[A-Za-z0-9]{10,20}\.wav$/.test(raw.bake || '') ? raw.bake! : '',
    start: clamp(raw.start, 0, 3600, 0), length: clamp(raw.length, 20, 5000, 500), semis: clamp(raw.semis, -24, 24, 0),
    vol: clamp(raw.vol, 0, MAX_VOL, 0.8), fadeIn: clamp(raw.fadeIn, 0, 2000, 0), fadeOut: clamp(raw.fadeOut, 0, 2000, 30),
    vary: clamp(raw.vary, 0, MAX_VARY, VARY), eq: cleanEq(raw.eq), boost: clamp(raw.boost, 1, 64, 1),
    // sounds saved before natural pitch existed were made the tape way; keep them sounding the same
    tape: typeof raw.tape === 'boolean' ? raw.tape : raw.vary === undefined,
  };
}
export type SoundSet = Record<PuzzleSound, SoundRecipe>;
export function toSoundSet(raw: unknown): SoundSet {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: SoundSet = { ...DEFAULT_SOUNDS };
  for (const k of Object.keys(out) as PuzzleSound[]) {
    const v = r[k] as Partial<SampleParams> | undefined; if (!v) continue;
    out[k] = v.type === 'sample' ? cleanSample(v) || DEFAULT_SOUNDS[k] : cleanParams(v, DEFAULT_SOUNDS[k]);
  }
  return out;
}
/** An uploaded sound file in the library (Admin → Puzzles → Sounds). dur in seconds. */
export interface SfxFile { file: string; name: string; dur: number }
export const sfxUrl = (file: string) => `${PUZZLE_API}/api/puzzles/sfx/${file}`;
// decoded audio by file name (baked clips for players, originals for the admin editor)
const buffers = new Map<string, AudioBuffer | Promise<AudioBuffer | null> | null>();
let decoder: BaseAudioContext | null = null;
/** Download and decode a sound file once; resolves null if it can't be read. */
export function loadSfx(file: string): Promise<AudioBuffer | null> {
  const have = buffers.get(file);
  if (have instanceof Promise) return have;
  if (have !== undefined) return Promise.resolve(have);
  if (!decoder) {
    const O = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    decoder = O ? new O(1, 1, 44100) : ac();
  }
  const p = fetch(sfxUrl(file)).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))
    .then(b => decoder!.decodeAudioData(b)).then(buf => { buffers.set(file, buf); return buf; })
    .catch(() => { buffers.delete(file); return null; });
  buffers.set(file, p);
  return p;
}
/** Remember an already-decoded buffer (the admin page after uploading a file). */
export function putSfx(file: string, buf: AudioBuffer) { buffers.set(file, buf); }
function readySfx(file: string) { const b = buffers.get(file); return b && !(b instanceof Promise) ? b : null; }
function preloadBakes(set: SoundSet) { for (const r of Object.values(set)) if (isSample(r) && r.bake) loadSfx(r.bake).then(() => sampleVariants(r)); }

/** The EQ's filters in front of dest; returns the node to connect the sound into (dest itself when flat). */
export function eqChain(a: BaseAudioContext, eq: Tone, dest: AudioNode): AudioNode {
  let next = dest;
  for (let i = eq.length - 1; i >= 0; i--) {
    const [freq, gain, q] = eq[i];
    if (Math.abs(gain) < 0.05) continue;
    const f = a.createBiquadFilter(); f.type = bandType(i); f.frequency.value = freq; f.gain.value = gain; f.Q.value = q;
    f.connect(next); next = f;
  }
  return next;
}

/** Renders a recipe from the original file: trim, tone, pitch (natural keeps the length) and fades.
 *  Returns the samples at 44.1 kHz, peak-limited to fit a WAV, and the gain taken off to fit (boost >= 1). */
export async function renderSampleData(buf: AudioBuffer, p: SampleParams): Promise<{ data: Float32Array; sr: number; boost: number }> {
  const sr = 44100, rate = p.tape ? Math.pow(2, p.semis / 12) : 1;
  const start = Math.min(p.start, Math.max(0, buf.duration - 0.01));
  const len = Math.min(p.length / 1000, buf.duration - start);
  const n = Math.max(1, Math.ceil((len / rate) * sr));
  const off = new OfflineAudioContext(1, n, sr);
  const src = off.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
  src.connect(eqChain(off, p.eq, off.destination)); src.start(0, start, len);
  let data: Float32Array = (await off.startRendering()).getChannelData(0);
  if (!p.tape && Math.abs(p.semis) >= 0.01) data = pitchShift(data, sr, p.semis);
  else data = data.slice();
  const fi = Math.min(Math.round((p.fadeIn / 1000) * sr), data.length >> 1), fo = Math.min(Math.round((p.fadeOut / 1000) * sr), data.length >> 1);
  for (let i = 0; i < fi; i++) data[i] *= i / fi;
  for (let i = 0; i < fo; i++) data[data.length - 1 - i] *= i / fo;
  let peak = 0; for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i]); if (v > peak) peak = v; }
  const boost = peak > 0.98 ? peak / 0.98 : 1;
  if (boost > 1) for (let i = 0; i < data.length; i++) data[i] /= boost;
  return { data, sr, boost };
}
/** Admin preview: renders the recipe exactly like the bake and plays it (with one random pitch pick). */
export async function previewSample(buf: AudioBuffer, p: SampleParams, vol = 0.9) {
  const a = ac(); if (!a) return;
  const { data, sr, boost } = await renderSampleData(buf, p);
  let d = data;
  const v = randSemis(p.vary);
  if (Math.abs(v) >= 0.05 && !p.tape) d = pitchShift(d, sr, v);
  const b = a.createBuffer(1, d.length, sr); b.getChannelData(0).set(d);
  const s = a.createBufferSource(); s.buffer = b;
  if (p.tape) s.playbackRate.value = Math.pow(2, v / 12);
  s.connect(outFor(a, vol * p.vol * boost)); s.start(a.currentTime + 0.01);
}
/** Renders the recipe into a mono 16-bit WAV (what players download). */
export async function bakeSample(buf: AudioBuffer, p: SampleParams): Promise<{ blob: Blob; boost: number }> {
  const { data, sr, boost } = await renderSampleData(buf, p);
  const n = data.length;
  const wav = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) wav.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); wav.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, sr, true);
  wav.setUint32(28, sr * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); str(36, 'data'); wav.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, data[i])); wav.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return { blob: new Blob([wav.buffer], { type: 'audio/wav' }), boost };
}
/** A random pitch offset in semitones within ±vary. */
const randSemis = (vary: number) => vary > 0 ? (Math.random() * 2 - 1) * vary : 0;
// Natural-pitch random variety for uploaded sounds: a few copies of the baked clip shifted across ±vary,
// made once in the background, and one picked at random per play.
const variants = new Map<string, AudioBuffer[]>();
const VARIANTS = 7;
function sampleVariants(p: SampleParams): AudioBuffer[] | null {
  if (p.tape || p.vary < 0.05 || !p.bake) return null;
  const key = p.bake + '|' + p.vary, have = variants.get(key);
  if (have) return have.length ? have : null;
  const base = readySfx(p.bake); if (!base) return null;
  const list: AudioBuffer[] = []; variants.set(key, list);
  const d = base.getChannelData(0);
  let i = 0;
  const step = () => { // one copy per tick so a long clip never freezes the page
    if (i >= VARIANTS) return;
    const semis = -p.vary + (2 * p.vary * i) / (VARIANTS - 1); i++;
    const out = pitchShift(d, base.sampleRate, semis);
    const b = new AudioBuffer({ length: out.length, sampleRate: base.sampleRate, numberOfChannels: 1 }); b.getChannelData(0).set(out);
    list.push(b); setTimeout(step, 0);
  };
  setTimeout(step, 0);
  return null;
}
try { localStorage.removeItem('tb-puzzle-sounds-v2'); } catch { /* old per-browser picks: players no longer choose */ }
let picks: SoundSet = { ...DEFAULT_SOUNDS };
let fetched = false;
const listeners = new Set<() => void>();
export function getSoundPicks() { return picks; }
/** Replace everyone's sounds (from the server, or live while the owner edits them). */
export function setSharedSounds(raw: unknown) { picks = toSoundSet(raw); preloadBakes(picks); listeners.forEach(l => l()); }
/** Fetch the owner's sound picks once per page load. */
export function loadSharedSounds() {
  if (fetched) return; fetched = true;
  fetch(PUZZLE_API + '/api/puzzle-sounds').then(r => r.ok ? r.json() : null).then(d => { if (d?.sounds) setSharedSounds(d.sounds); }).catch(() => { fetched = false; });
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useSoundPicks() { return useSyncExternalStore(subscribe, getSoundPicks, getSoundPicks); }

// ── Audio ───────────────────────────────────────────────────────────────────
let ctx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;
/** The shared audio context (created on first use). */
export function ac() {
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}
let limiter: DynamicsCompressorNode | null = null;
/** Output gain for one sound. Above 100% it goes through a limiter so louder doesn't mean crackly. */
function outFor(a: AudioContext, gain: number): GainNode {
  const g = a.createGain(); g.gain.value = gain;
  if (gain > 1) {
    if (!limiter || limiter.context !== a) {
      limiter = a.createDynamicsCompressor();
      limiter.threshold.value = -3; limiter.knee.value = 2; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.08;
      limiter.connect(a.destination);
    }
    g.connect(limiter);
  } else g.connect(a.destination);
  return g;
}
function noise(a: AudioContext) {
  if (!noiseBuf || noiseBuf.sampleRate !== a.sampleRate) {
    noiseBuf = a.createBuffer(1, Math.floor(a.sampleRate * 2), a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = a.createBufferSource(); s.buffer = noiseBuf; return s;
}
/** Gain node (connected to dest) with a fast attack and an exponential decay over len seconds. */
function env(a: AudioContext, dest: AudioNode, t: number, peak: number, len: number, attack = 0.002) {
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + Math.max(0.003, len));
  g.connect(dest);
  return g;
}
function osc(a: AudioContext, type: OscillatorType, dest: AudioNode, t: number, stop: number) {
  const o = a.createOscillator(); o.type = type; o.connect(dest); o.start(t); o.stop(stop + 0.03); return o;
}

/** Render one sound recipe into dest starting at t (exported so it can be measured offline). */
export function render(a: AudioContext, p: SynthParams, dest: AudioNode, t: number) {
  const len = p.length / 1000, f = p.pitch;
  switch (p.type) {
    case 'wood': {
      // modal synthesis: a block of wood rings at a few inharmonic modes that each decay away,
      // with a tiny pitch dip at the strike and a short noise 'knock' on top
      const modes: [number, number, number][] = [[1, 0.75, 1], [2.71, 0.2 + p.bright * 0.45, 0.45], [5.15, p.bright * 0.25, 0.22], [0.5, p.body * 0.35, 1.1]];
      for (const [m, amp, d] of modes) if (amp > 0.01) {
        const o = osc(a, 'sine', env(a, dest, t, amp, len * d, 0.0008), t, t + len * d + 0.01);
        o.frequency.setValueAtTime(f * m * 1.04, t); o.frequency.exponentialRampToValueAtTime(f * m, t + 0.006);
      }
      const n = noise(a), bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 2.2; bp.Q.value = 1.4;
      n.connect(bp); bp.connect(env(a, dest, t, 0.35 + p.bright * 0.3, 0.005, 0.0004)); n.start(t, Math.random()); n.stop(t + 0.015);
      break;
    }
    case 'pop': {
      // a sine that drops quickly from high to its pitch, plus a tiny transient
      const o = osc(a, 'sine', env(a, dest, t, 0.9, len, 0.0015), t, t + len + 0.01);
      const drop = Math.min(0.03, len * 0.35);
      o.frequency.setValueAtTime(f * (1.8 + p.bright * 2.2), t);
      o.frequency.exponentialRampToValueAtTime(f, t + drop);
      o.frequency.exponentialRampToValueAtTime(f * (0.92 - p.body * 0.12), t + len);
      const n = noise(a), hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500 + p.bright * 4000;
      n.connect(hp); hp.connect(env(a, dest, t, 0.25 * p.bright + 0.01, 0.006, 0.0005)); n.start(t, Math.random()); n.stop(t + 0.02);
      if (p.body > 0.3) { // a soft lower tone underneath for roundness
        const o2 = osc(a, 'sine', env(a, dest, t, 0.35 * (p.body - 0.3), len * 0.8, 0.003), t, t + len);
        o2.frequency.setValueAtTime(f * 0.9, t); o2.frequency.exponentialRampToValueAtTime(f * 0.5, t + len);
      }
      break;
    }
    case 'click': {
      const n = noise(a), bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * (1 + p.bright); bp.Q.value = 0.9;
      n.connect(bp); bp.connect(env(a, dest, t, 2.2, len, 0.0005)); n.start(t, Math.random()); n.stop(t + len + 0.01);
      const o = osc(a, 'triangle', env(a, dest, t, 0.6 * p.body + 0.05, len * 1.2, 0.0005), t, t + len * 1.2);
      o.frequency.setValueAtTime(f * 0.6, t); o.frequency.exponentialRampToValueAtTime(f * 0.4, t + len);
      break;
    }
    case 'bubble': {
      const o = osc(a, 'sine', env(a, dest, t, 0.8, len, 0.004), t, t + len);
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * (1.5 + p.bright * 1.2), t + len * 0.7);
      if (p.body > 0.2) {
        const o2 = osc(a, 'triangle', env(a, dest, t, 0.2 * p.body, len * 0.6, 0.004), t, t + len);
        o2.frequency.setValueAtTime(f * 2, t); o2.frequency.exponentialRampToValueAtTime(f * 3, t + len * 0.7);
      }
      break;
    }
    case 'chime': {
      // bell partials; the higher ones fade faster
      const parts: [number, number, number][] = [[1, 1, 1], [2.76, 0.12 + p.bright * 0.5, 0.6], [5.4, p.bright * 0.3, 0.35], [0.5, p.body * 0.4, 1.2]];
      for (const [m, amp, d] of parts) if (amp > 0.01) { const o = osc(a, 'sine', env(a, dest, t, 0.5 * amp, len * d, 0.002), t, t + len * d); o.frequency.value = f * m; }
      break;
    }
    case 'horn': {
      // party blower: two detuned saws through a resonant low-pass, a pitch "unroll" up, flutter, then a sag at the end
      const out = a.createGain();
      out.gain.setValueAtTime(0.0001, t);
      out.gain.exponentialRampToValueAtTime(0.32, t + 0.025);
      out.gain.setValueAtTime(0.32, t + Math.max(0.03, len - 0.09));
      out.gain.exponentialRampToValueAtTime(0.0001, t + len);
      const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900 + p.bright * 3200; lp.Q.value = 5;
      lp.connect(out); out.connect(dest);
      const lfo = a.createOscillator(), lfoG = a.createGain();
      lfo.frequency.value = 16 + p.body * 14; lfoG.gain.value = f * 0.025 * (0.4 + p.body);
      lfo.connect(lfoG); lfo.start(t); lfo.stop(t + len + 0.05);
      for (const det of [0, 7]) {
        const o = osc(a, 'sawtooth', lp, t, t + len);
        o.detune.value = det;
        o.frequency.setValueAtTime(f * 0.8, t);
        o.frequency.exponentialRampToValueAtTime(f, t + Math.min(0.09, len * 0.2));
        o.frequency.setValueAtTime(f, t + Math.max(0.1, len - 0.12));
        o.frequency.exponentialRampToValueAtTime(f * 0.86, t + len);
        lfoG.connect(o.frequency);
      }
      // breath
      const n = noise(a), bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.7;
      const ng = a.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.06, t + 0.02); ng.gain.exponentialRampToValueAtTime(0.0001, t + len);
      n.connect(bp); bp.connect(ng); ng.connect(dest); n.start(t, Math.random()); n.stop(t + len + 0.02);
      break;
    }
  }
}

/** Play a recipe at a volume, ignoring settings (picker page). */
export function previewSynth(p: SynthParams, vol = 0.8) {
  const a = ac(); if (!a) return;
  playSynth(a, p, vol, 0.005);
}
function playSynth(a: AudioContext, p: SynthParams, vol: number, at: number) {
  const out = outFor(a, vol * p.vol);
  render(a, { ...p, pitch: p.pitch * Math.pow(2, randSemis(p.vary) / 12) }, eqChain(a, p.eq, out), a.currentTime + at);
}

/** Warms up the audio context; synthesised sounds need no loading. */
export function preloadSounds() { ac(); loadSharedSounds(); }

/** mine = caused by this player (uses the "your moves" volume); others use "other players" volume. */
export function playSound(kind: PuzzleSound, mine = true) {
  // a puzzle tab you can't see stays quiet (other players keep moving pieces in rooms left open in the background)
  if (typeof document !== 'undefined' && document.hidden) return;
  const s = getSettings().sound;
  const vol = kind === 'chat' || kind === 'join' ? s.chat : (mine ? s.pieces : s.others);
  if (vol <= 0.001) return;
  const a = ac(); if (!a) return;
  const p = picks[kind];
  if (isSample(p)) { // the baked clip (tone and pitch are baked in), plus random pitch
    const base = p.bake ? readySfx(p.bake) : null;
    if (!base) { if (p.bake) loadSfx(p.bake); return; }
    const vars = sampleVariants(p);
    const s = a.createBufferSource();
    s.buffer = vars ? vars[Math.floor(Math.random() * vars.length)] : base;
    if (p.tape) s.playbackRate.value = Math.pow(2, randSemis(p.vary) / 12);
    s.connect(outFor(a, vol * p.vol * p.boost)); s.start(a.currentTime + 0.004);
    return;
  }
  playSynth(a, p, vol, 0.004);
}
