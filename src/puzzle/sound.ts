// Synthesised puzzle sounds (no audio files): one short click per action, nothing layered.
import { getSettings } from './settings';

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

export type PuzzleSound = 'pick' | 'drop' | 'snap' | 'frame' | 'chat' | 'party' | 'join';

/** mine = caused by this player (uses the "your moves" volume); others use "other players" volume. */
export function playSound(kind: PuzzleSound, mine = true) {
  const s = getSettings().sound;
  const vol = kind === 'chat' || kind === 'join' ? s.chat : (mine ? s.pieces : s.others);
  if (vol <= 0.001) return;
  const a = ac(); if (!a) return;
  const t = a.currentTime + 0.004;
  const out = a.createGain(); out.gain.value = vol; out.connect(a.destination);
  const j = () => 1 + (Math.random() - 0.5) * 0.12; // a little pitch variety so repeats don't sound robotic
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
