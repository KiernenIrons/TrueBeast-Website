// Synthesised puzzle sounds (no audio files): pick-up tick, snap clack, frame thunk, chat blip, party popper.
import { getSettings } from './settings';

let ctx: AudioContext | null = null;
function ac() {
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function noise(a: AudioContext, dur: number) {
  const buf = a.createBuffer(1, Math.max(1, Math.floor(a.sampleRate * dur)), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const s = a.createBufferSource(); s.buffer = buf; return s;
}

function out(a: AudioContext, vol: number) {
  const g = a.createGain(); g.gain.value = vol; g.connect(a.destination); return g;
}

function tone(a: AudioContext, dest: AudioNode, type: OscillatorType, f0: number, f1: number, t0: number, dur: number, peak = 1) {
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.02);
}

function click(a: AudioContext, dest: AudioNode, t0: number, freq: number, dur: number, peak: number) {
  const n = noise(a, dur); const f = a.createBiquadFilter(); const g = a.createGain();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 2.5;
  g.gain.setValueAtTime(peak, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  n.connect(f); f.connect(g); g.connect(dest); n.start(t0);
}

export type PuzzleSound = 'pick' | 'drop' | 'snap' | 'frame' | 'chat' | 'party' | 'join';

/** mine = caused by this player (uses the "pieces" volume); others use "other players" volume. */
export function playSound(kind: PuzzleSound, mine = true) {
  const s = getSettings().sound;
  const vol = kind === 'chat' || kind === 'join' ? s.chat : (mine ? s.pieces : s.others);
  if (vol <= 0.001) return;
  const a = ac(); if (!a) return;
  const t = a.currentTime + 0.005;
  const o = out(a, vol * 0.9);
  switch (kind) {
    case 'pick': click(a, o, t, 2600, 0.035, 0.35); break;
    case 'drop': click(a, o, t, 1400, 0.05, 0.3); break;
    case 'snap':
      click(a, o, t, 1800, 0.06, 0.9);
      tone(a, o, 'triangle', 1250, 520, t, 0.07, 0.45);
      click(a, o, t + 0.035, 3200, 0.03, 0.3);
      break;
    case 'frame':
      tone(a, o, 'sine', 300, 120, t, 0.16, 0.7);
      click(a, o, t, 900, 0.08, 0.6);
      break;
    case 'chat':
      tone(a, o, 'sine', 880, 660, t, 0.12, 0.35);
      tone(a, o, 'sine', 1320, 990, t + 0.06, 0.1, 0.2);
      break;
    case 'join': tone(a, o, 'sine', 520, 780, t, 0.14, 0.25); break;
    case 'party': {
      // popper: noise burst sweeping up, then a little arpeggio
      const n = noise(a, 0.35); const f = a.createBiquadFilter(); const g = a.createGain();
      f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(600, t); f.frequency.exponentialRampToValueAtTime(5000, t + 0.25);
      g.gain.setValueAtTime(1.2, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      n.connect(f); f.connect(g); g.connect(o); n.start(t);
      [523, 659, 784, 1047].forEach((fr, i) => tone(a, o, 'triangle', fr, fr, t + 0.12 + i * 0.09, 0.25, 0.35));
      break;
    }
  }
}
