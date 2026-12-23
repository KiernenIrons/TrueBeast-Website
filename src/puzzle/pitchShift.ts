// Pitch shifting that keeps the length (so a sound doesn't speed up or slow down like a tape).
// WSOLA: the audio is stretched in time by overlapping short windowed slices, each slice nudged to where it
// lines up best with the one before (no warbling), then resampled back to the original length, which moves
// the pitch. Good for short game sounds; runs offline on plain sample arrays.

function hann(n: number) { const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)); return w; }

/** Time-stretch x by factor r (output ≈ x.length * r) without changing pitch. */
function timeStretch(x: Float32Array, sr: number, r: number) {
  let N = Math.round(sr * 0.03); // 30 ms slices
  N = Math.max(64, Math.min(N, Math.floor(x.length / 2))) & ~1;
  const Hs = N / 2, Ha = Hs / r, tol = Math.round(N / 4);
  const win = hann(N);
  const outLen = Math.ceil(x.length * r) + N;
  const y = new Float32Array(outLen), wsum = new Float32Array(outLen);
  const X = (i: number) => (i >= 0 && i < x.length ? x[i] : 0);
  let prev = 0;
  for (let k = 0; ; k++) {
    const outPos = k * Hs, nominal = Math.round(k * Ha);
    if (outPos + N > outLen || nominal >= x.length) break;
    let best = nominal;
    if (k > 0) { // the slice that best continues the previous one, near where it should be
      const nat = prev + Hs;
      let bestScore = -Infinity;
      for (let p = Math.max(0, nominal - tol); p <= nominal + tol; p += 2) {
        let s = 0;
        for (let j = 0; j < Hs; j += 2) s += X(p + j) * X(nat + j);
        if (s > bestScore) { bestScore = s; best = p; }
      }
    }
    for (let j = 0; j < N; j++) { y[outPos + j] += X(best + j) * win[j]; wsum[outPos + j] += win[j]; }
    prev = best;
  }
  for (let i = 0; i < outLen; i++) if (wsum[i] > 0.05) y[i] /= wsum[i];
  return y;
}

/** Returns x shifted by `semis` semitones, the same length. */
export function pitchShift(x: Float32Array, sr: number, semis: number): Float32Array {
  if (Math.abs(semis) < 0.01 || x.length < 64) return x.slice();
  const r = Math.pow(2, semis / 12);
  // pad the front by half a slice so the very first sound (a click's attack) gets full weight
  const pad = Math.max(32, Math.round(sr * 0.015));
  const xp = new Float32Array(x.length + pad); xp.set(x, pad);
  const y = timeStretch(xp, sr, r);
  const out = new Float32Array(x.length);
  for (let i = 0; i < out.length; i++) {
    const p = (i + pad) * r, i0 = Math.floor(p), f = p - i0;
    const a = y[i0] ?? 0, b = y[i0 + 1] ?? 0;
    out[i] = a + (b - a) * f;
  }
  return out;
}
