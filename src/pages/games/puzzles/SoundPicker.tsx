// Sound editor for Admin → Puzzles → Sounds: pick the sound for each puzzle action, either a synthesised one
// (presets + tuner) or part of a sound file Kiernen uploads (waveform trim, pitch, volume, fades).
// The picks are saved on the puzzle server and used by every player.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Check, RotateCcw, Volume2, Upload, Loader2, Square, Music, Wand2, X } from 'lucide-react';
import {
  SOUND_ACTIONS, SOUND_PRESETS, SYNTH_TYPES, DEFAULT_SOUNDS, previewSynth, cleanParams, cleanSample, isSample, loadSfx, putSfx, previewSample, ac as audioCtx,
  type PuzzleSound, type SynthParams, type SampleParams, type SoundRecipe, type SoundSet, type SfxFile,
} from '@/puzzle/sound';

const same = (a: SoundRecipe, b: SynthParams) => !isSample(a) && a.type === b.type && Math.round(a.pitch) === Math.round(b.pitch) && Math.round(a.length) === Math.round(b.length) && Math.abs(a.bright - b.bright) < 0.01 && Math.abs(a.body - b.body) < 0.01;
const typeName = (p: SynthParams) => SYNTH_TYPES.find(t => t[0] === p.type)![1];
const MAX_LEN = 5; // seconds of the original a sound may keep

function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="block">
      <div className="flex justify-between text-sm mb-1.5"><span className="font-semibold text-gray-200">{label}</span><span className="tabular-nums text-orange-400 font-semibold">{fmt(value)}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))}
        className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-orange-500"
        style={{ background: `linear-gradient(to right, #fb7c37 ${pct}%, rgba(255,255,255,0.12) ${pct}%)` }} />
    </label>
  );
}

const fmtTime = (s: number) => s >= 60 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}` : `${s.toFixed(2)}s`;

export interface SoundEditorProps {
  picks: SoundSet; onChange: (next: SoundSet) => void;
  library: SfxFile[]; onLibrary: (next: SfxFile[]) => void;
  /** uploads an original file, returns its name on the server */
  upload: (f: File) => Promise<string>;
}

export function SoundEditor({ picks, onChange, library, onLibrary, upload }: SoundEditorProps) {
  const [active, setActive] = useState<PuzzleSound>('sort');
  const [mode, setMode] = useState<'synth' | 'file'>(isSample(picks.sort) ? 'file' : 'synth');
  const lastSynth = useRef<Partial<Record<PuzzleSound, SynthParams>>>({});
  const cur = picks[active];
  const activeName = SOUND_ACTIONS.find(a => a[0] === active)![1];
  const nameOf = (file: string) => library.find(l => l.file === file)?.name || 'Uploaded sound';
  const describe = (p: SoundRecipe) => isSample(p) ? `Your sound: ${nameOf(p.src)}` : SOUND_PRESETS.find(([, q]) => same(p, q))?.[0] || `Custom ${typeName(p).toLowerCase()}`;
  const setRecipe = (r: SoundRecipe) => onChange({ ...picks, [active]: r });
  const setSynth = (p: SynthParams, play = true) => { setRecipe(cleanParams(p, DEFAULT_SOUNDS[active])); if (play) previewSynth(p); };
  const play = (k: PuzzleSound) => {
    const r = picks[k];
    if (!isSample(r)) return previewSynth(r);
    loadSfx(r.src).then(buf => buf && previewSample(buf, r));
  };
  const pickAction = (k: PuzzleSound) => { setActive(k); setMode(isSample(picks[k]) ? 'file' : 'synth'); };
  const toSynth = () => {
    setMode('synth');
    if (isSample(cur)) setRecipe(lastSynth.current[active] || DEFAULT_SOUNDS[active]);
  };
  const toFile = () => { if (!isSample(cur)) lastSynth.current[active] = cur; setMode('file'); };

  return (
    <div>
      {/* Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-8">
        {SOUND_ACTIONS.map(([k, name, desc]) => (
          <div key={k} role="button" tabIndex={0} onClick={() => pickAction(k)} onKeyDown={e => { if (e.key === 'Enter') pickAction(k); }}
            className={`glass cursor-pointer p-3 transition-all ${active === k ? '!border-orange-500 shadow-[0_0_22px_-6px_rgba(251,124,55,0.9)]' : 'hover:!border-white/25'}`}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className={`font-display text-lg leading-tight ${active === k ? 'text-orange-400' : 'text-white'}`}>{name}</div>
                <div className="text-[11px] text-gray-500 leading-snug">{desc}</div>
              </div>
              <button type="button" aria-label={`Play ${name}`} onClick={e => { e.stopPropagation(); play(k); }}
                className="h-7 w-7 shrink-0 rounded-full bg-white/10 hover:bg-orange-500 hover:text-[#1a0c08] flex items-center justify-center transition-colors"><Volume2 size={13} /></button>
            </div>
            <div className="mt-2 text-xs font-semibold text-gray-300 truncate flex items-center gap-1">{isSample(picks[k]) && <Music size={11} className="text-orange-400 shrink-0" />}{describe(picks[k])}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-5">
        <span className="text-sm text-gray-400 mr-1">Sound for <span className="text-orange-400 font-semibold">{activeName}</span>:</span>
        <button type="button" onClick={toSynth} className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-semibold ${mode === 'synth' ? 'bg-orange-500 text-[#1a0c08]' : 'bg-white/5 text-gray-300 hover:bg-white/10'}`}><Wand2 size={14} /> Built-in sound</button>
        <button type="button" onClick={toFile} className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-semibold ${mode === 'file' ? 'bg-orange-500 text-[#1a0c08]' : 'bg-white/5 text-gray-300 hover:bg-white/10'}`}><Music size={14} /> Your own sound file</button>
      </div>

      {mode === 'file'
        ? <FileSoundEditor recipe={isSample(cur) ? cur : null} onChange={setRecipe} library={library} onLibrary={onLibrary} upload={upload} picks={picks} />
        : <SynthEditor cur={isSample(cur) ? DEFAULT_SOUNDS[active] : cur} activeName={activeName} describe={describe} set={setSynth} onReset={() => setSynth(DEFAULT_SOUNDS[active])} />}
    </div>
  );
}

// ── Built-in (synthesised) sounds ───────────────────────────────────────────

function SynthEditor({ cur, activeName, describe, set, onReset }: { cur: SynthParams; activeName: string; describe: (p: SoundRecipe) => string; set: (p: SynthParams, play?: boolean) => void; onReset: () => void }) {
  const tweak = (patch: Partial<SynthParams>) => set({ ...cur, ...patch }, false);
  return (
    <div className="grid lg:grid-cols-[1fr_380px] gap-6 items-start">
      <section>
        <h2 className="font-display text-2xl text-white mb-1">Starting sounds</h2>
        <p className="text-sm text-gray-400 mb-3">Choosing for <span className="text-orange-400 font-semibold">{activeName}</span>. Click to hear it and use it.</p>
        {SYNTH_TYPES.map(([type, tName, tDesc]) => (
          <div key={type} className="mb-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1.5">{tName} <span className="normal-case tracking-normal font-normal">· {tDesc}</span></div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {SOUND_PRESETS.filter(([, p]) => p.type === type).map(([name, p]) => {
                const on = same(cur, p);
                return (
                  <button key={name} type="button" onClick={() => set(p)}
                    className={`flex items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium border transition-all ${on ? 'border-orange-500 bg-orange-500/15 text-white shadow-[0_0_16px_-4px_rgba(251,124,55,0.8)]' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.08] hover:border-white/25'}`}>
                    <span className={`h-6 w-6 shrink-0 rounded-full flex items-center justify-center ${on ? 'bg-orange-500 text-[#1a0c08]' : 'bg-white/10'}`}>{on ? <Check size={12} strokeWidth={3} /> : <Play size={10} />}</span>
                    <span className="truncate">{name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>
      <section className="glass p-5 lg:sticky lg:top-20">
        <div className="flex items-center gap-2 mb-1">
          <h2 className="font-display text-2xl text-white flex-1">Tune it</h2>
          <button type="button" onClick={() => previewSynth(cur)} className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-sm"><Play size={13} /> Play</button>
        </div>
        <p className="text-xs text-gray-400 mb-4">{activeName} · {describe(cur)}. Let go of a slider to hear it.</p>
        <div className="grid grid-cols-3 gap-1.5 mb-5">
          {SYNTH_TYPES.map(([t, name]) => (
            <button key={t} type="button" onClick={() => set({ ...cur, type: t })}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-all ${cur.type === t ? 'bg-orange-500 text-[#1a0c08]' : 'bg-white/[0.06] hover:bg-white/10 text-gray-300'}`}>{name}</button>
          ))}
        </div>
        <div className="space-y-4" onPointerUp={() => previewSynth(cur)} onKeyUp={() => previewSynth(cur)}>
          <Slider label="Pitch" value={cur.pitch} min={80} max={4000} step={10} fmt={v => `${Math.round(v)} Hz`} onChange={v => tweak({ pitch: v })} />
          <Slider label="Length" value={cur.length} min={5} max={1600} step={5} fmt={v => `${Math.round(v)} ms`} onChange={v => tweak({ length: v })} />
          <Slider label="Brightness" value={cur.bright} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)}%`} onChange={v => tweak({ bright: v })} />
          <Slider label="Body" value={cur.body} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)}%`} onChange={v => tweak({ body: v })} />
          <Slider label="Volume" value={cur.vol} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)}%`} onChange={v => tweak({ vol: v })} />
        </div>
        <button type="button" onClick={onReset} className="mt-5 text-xs text-gray-400 hover:text-white inline-flex items-center gap-1.5"><RotateCcw size={12} /> Back to the default for this action</button>
      </section>
    </div>
  );
}

// ── Your own sound file ─────────────────────────────────────────────────────

function FileSoundEditor({ recipe, onChange, library, onLibrary, upload, picks }: {
  recipe: SampleParams | null; onChange: (r: SoundRecipe) => void; library: SfxFile[]; onLibrary: (l: SfxFile[]) => void;
  upload: (f: File) => Promise<string>; picks: SoundSet;
}) {
  const [buf, setBuf] = useState<AudioBuffer | null>(null);
  const [loading, setLoading] = useState(false);
  const [upBusy, setUpBusy] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const src = recipe?.src || '';
  useEffect(() => {
    if (!src) { setBuf(null); return; }
    let live = true; setLoading(true); setErr('');
    loadSfx(src).then(b => { if (!live) return; setBuf(b); setLoading(false); if (!b) setErr('Couldn\'t play that file in this browser.'); });
    return () => { live = false; };
  }, [src]);

  const set = (patch: Partial<SampleParams>) => { if (recipe) onChange({ ...recipe, ...patch, bake: '' }); };
  const choose = (file: string, dur: number) => {
    const length = Math.min(MAX_LEN, Math.max(0.05, dur)) * 1000;
    onChange(cleanSample({ type: 'sample', src: file, start: 0, length: Math.min(length, 1000), semis: 0, vol: 0.8, fadeIn: 0, fadeOut: 30 })!);
  };
  const onFiles = async (files: FileList | null) => {
    const f = files?.[0]; if (!f) return;
    setUpBusy(true); setErr('');
    try {
      const decoded = await audioCtx()!.decodeAudioData(await f.arrayBuffer()).catch(() => { throw new Error('That file couldn\'t be read as audio. Try an MP3 or WAV.'); });
      const name = await upload(f);
      putSfx(name, decoded);
      onLibrary([...library, { file: name, name: f.name.replace(/\.[^.]+$/, '').slice(0, 80), dur: decoded.duration }]);
      choose(name, decoded.duration);
    } catch (e) { setErr((e as Error).message); }
    setUpBusy(false);
    if (fileRef.current) fileRef.current.value = '';
  };
  const usedBy = (file: string) => SOUND_ACTIONS.filter(([k]) => { const r = picks[k]; return isSample(r) && r.src === file; }).map(a => a[1]);

  return (
    <div className="space-y-5">
      <section className="glass p-5">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <h2 className="font-display text-2xl text-white flex-1">Your sound files</h2>
          <input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac" className="hidden" onChange={e => onFiles(e.target.files)} />
          <button type="button" disabled={upBusy} onClick={() => fileRef.current?.click()} className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-sm">
            {upBusy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Upload a sound
          </button>
        </div>
        <p className="text-xs text-gray-400 mb-3">MP3, WAV, OGG, M4A or FLAC, up to 15 MB. Upload once, then use any part of it for any action. Players only download the short part you keep.</p>
        {library.length === 0 ? <div className="text-sm text-gray-500 py-3">No sound files yet.</div> : (
          <div className="flex flex-wrap gap-2">
            {library.map(l => {
              const on = src === l.file, used = usedBy(l.file);
              return (
                <div key={l.file} className={`flex items-center gap-1 rounded-xl border pl-3 pr-1 py-1 text-sm ${on ? 'border-orange-500 bg-orange-500/15 text-white' : 'border-white/10 bg-white/[0.03] text-gray-300'}`}>
                  <button type="button" onClick={() => choose(l.file, l.dur)} className="flex items-center gap-1.5 py-0.5" title={used.length ? `Used for: ${used.join(', ')}` : 'Not used yet'}>
                    <Music size={13} className={on ? 'text-orange-400' : ''} /> <span className="max-w-[220px] truncate font-medium">{l.name}</span> <span className="text-xs text-gray-500">{fmtTime(l.dur)}</span>
                  </button>
                  <button type="button" aria-label={`Remove ${l.name}`} disabled={used.length > 0} title={used.length ? `In use for ${used.join(', ')}` : 'Remove this file'}
                    onClick={() => { if (confirm(`Remove "${l.name}" from your sound files?`)) onLibrary(library.filter(x => x.file !== l.file)); }}
                    className="h-6 w-6 rounded-lg flex items-center justify-center text-gray-500 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:pointer-events-none"><X size={12} /></button>
                </div>
              );
            })}
          </div>
        )}
        {err && <div className="text-sm text-rose-300 mt-3">{err}</div>}
      </section>

      {!recipe ? (
        <div className="glass p-6 text-sm text-gray-400">Pick a sound file above (or upload one) to choose which part plays.</div>
      ) : loading || !buf ? (
        <div className="glass p-8 flex items-center justify-center gap-2 text-gray-400"><Loader2 className="animate-spin" size={18} /> Loading the sound…</div>
      ) : <Trimmer buf={buf} recipe={recipe} set={set} />}
    </div>
  );
}

/** Waveform of buf between view[0] and view[1] (seconds) with the kept part highlighted and draggable. */
function Wave({ buf, view, sel, onSel, playhead, height, hint }: {
  buf: AudioBuffer; view: [number, number]; sel: [number, number]; onSel: (s: [number, number]) => void; playhead: number | null; height: number; hint: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(100, Math.round(e.contentRect.width))));
    ro.observe(cv); return () => ro.disconnect();
  }, []);
  // min/max per pixel column, only redone when the view or width changes
  const peaks = useMemo(() => {
    const d = buf.getChannelData(0), sr = buf.sampleRate, out = new Float32Array(w * 2);
    const a0 = Math.floor(view[0] * sr), per = Math.max(1, ((view[1] - view[0]) * sr) / w);
    for (let x = 0; x < w; x++) {
      let lo = 0, hi = 0;
      const i0 = Math.floor(a0 + x * per), i1 = Math.min(d.length, Math.floor(a0 + (x + 1) * per));
      const step = Math.max(1, Math.floor((i1 - i0) / 400)); // long views: sample the column, plenty for a picture
      for (let i = i0; i < i1; i += step) { const v = d[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      out[x * 2] = lo; out[x * 2 + 1] = hi;
    }
    return out;
  }, [buf, view[0], view[1], w]); // eslint-disable-line react-hooks/exhaustive-deps
  const X = (t: number) => ((t - view[0]) / (view[1] - view[0])) * w;
  const T = (x: number) => view[0] + (x / w) * (view[1] - view[0]);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = w * dpr; cv.height = height * dpr;
    const c = cv.getContext('2d')!; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, height);
    const x0 = X(sel[0]), x1 = X(sel[1]), mid = height / 2;
    c.fillStyle = 'rgba(251,124,55,0.16)'; c.fillRect(x0, 0, x1 - x0, height);
    for (let x = 0; x < w; x++) {
      const inSel = x >= x0 && x <= x1;
      c.fillStyle = inSel ? '#fb7c37' : 'rgba(255,255,255,0.35)';
      const lo = peaks[x * 2], hi = peaks[x * 2 + 1];
      c.fillRect(x, mid - hi * mid * 0.95, 1, Math.max(1, (hi - lo) * mid * 0.95));
    }
    c.fillStyle = '#fb7c37';
    for (const hx of [x0, x1]) { c.fillRect(hx - 1, 0, 2, height); c.fillRect(hx - 5, 0, 10, 8); c.fillRect(hx - 5, height - 8, 10, 8); }
    if (playhead !== null && playhead >= view[0] && playhead <= view[1]) { c.fillStyle = '#fff'; c.fillRect(X(playhead) - 1, 0, 2, height); }
  }); // redraw every render (cheap: peaks are cached)
  const drag = useRef<{ mode: 'start' | 'end' | 'move' | 'new'; t0: number; s: [number, number] } | null>(null);
  const fit = (a: number, b: number): [number, number] => {
    const dur = buf.duration;
    let s0 = Math.max(0, Math.min(a, b)), s1 = Math.min(dur, Math.max(a, b));
    if (s1 - s0 > MAX_LEN) s1 = s0 + MAX_LEN;
    if (s1 - s0 < 0.02) s1 = Math.min(dur, s0 + 0.02);
    return [s0, s1];
  };
  const down = (e: React.PointerEvent) => {
    const r = (e.target as HTMLElement).getBoundingClientRect(), x = e.clientX - r.left, t = T(x);
    const x0 = X(sel[0]), x1 = X(sel[1]);
    const mode = Math.abs(x - x0) < 8 ? 'start' : Math.abs(x - x1) < 8 ? 'end' : x > x0 && x < x1 ? 'move' : 'new';
    drag.current = { mode, t0: t, s: sel };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    if (mode === 'new') onSel(fit(t, t + 0.02));
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current, cv = ref.current; if (!d || !cv) return;
    const r = cv.getBoundingClientRect(), t = T(e.clientX - r.left);
    if (d.mode === 'start') { const s0 = Math.max(0, Math.min(t, d.s[1] - 0.02, d.s[1])); onSel([Math.max(s0, d.s[1] - MAX_LEN), d.s[1]]); }
    else if (d.mode === 'end') onSel(fit(d.s[0], Math.max(t, d.s[0] + 0.02)));
    else if (d.mode === 'move') { const len = d.s[1] - d.s[0]; const s0 = Math.max(0, Math.min(buf.duration - len, d.s[0] + t - d.t0)); onSel([s0, s0 + len]); }
    else onSel(fit(d.t0, t));
  };
  const cursorFor = (e: React.PointerEvent) => {
    if (drag.current) return;
    const r = (e.target as HTMLElement).getBoundingClientRect(), x = e.clientX - r.left;
    (e.target as HTMLElement).style.cursor = Math.abs(x - X(sel[0])) < 8 || Math.abs(x - X(sel[1])) < 8 ? 'ew-resize' : x > X(sel[0]) && x < X(sel[1]) ? 'grab' : 'crosshair';
  };
  return (
    <div>
      <canvas ref={ref} className="w-full rounded-xl bg-black/30 border border-white/10 touch-none select-none" style={{ height }}
        onPointerDown={down} onPointerMove={e => { move(e); cursorFor(e); }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
      <div className="flex justify-between text-[11px] text-gray-500 mt-1"><span>{fmtTime(view[0])}</span><span>{hint}</span><span>{fmtTime(view[1])}</span></div>
    </div>
  );
}

function Trimmer({ buf, recipe, set }: { buf: AudioBuffer; recipe: SampleParams; set: (p: Partial<SampleParams>) => void }) {
  const sel: [number, number] = [recipe.start, Math.min(buf.duration, recipe.start + recipe.length / 1000)];
  const setSel = ([a, b]: [number, number]) => set({ start: Math.round(a * 1000) / 1000, length: Math.round((b - a) * 1000) });
  const len = sel[1] - sel[0], pad = Math.max(0.15, len * 0.4);
  const zoom: [number, number] = [Math.max(0, sel[0] - pad), Math.min(buf.duration, sel[1] + pad)];
  // listening to the whole file (to find the bit you want), with a moving playhead
  const [head, setHead] = useState<number | null>(null);
  const player = useRef<{ src: AudioBufferSourceNode; at: number; from: number; raf: number } | null>(null);
  const stop = () => { const p = player.current; if (!p) return; try { p.src.stop(); } catch { /* already stopped */ } cancelAnimationFrame(p.raf); player.current = null; setHead(null); };
  useEffect(() => stop, []); // eslint-disable-line react-hooks/exhaustive-deps
  const listen = (from: number) => {
    stop();
    const a = audioCtx(); if (!a) return;
    const src = a.createBufferSource(); src.buffer = buf; src.connect(a.destination);
    const at = a.currentTime + 0.02; src.start(at, from);
    const tick = () => { const p = player.current; if (!p) return; const t = p.from + (a.currentTime - p.at); if (t >= buf.duration) { stop(); return; } setHead(t); p.raf = requestAnimationFrame(tick); };
    player.current = { src, at, from, raf: requestAnimationFrame(tick) };
    src.onended = () => { if (player.current?.src === src) stop(); };
  };
  const playPart = () => { stop(); previewSample(buf, recipe); };
  const rel = () => playPart();

  return (
    <section className="glass p-5 space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-2xl text-white flex-1">Choose the part to keep</h2>
        {head === null
          ? <button type="button" onClick={() => listen(sel[0])} className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-sm"><Play size={13} /> Listen from here on</button>
          : <button type="button" onClick={stop} className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-sm"><Square size={12} /> Stop</button>}
        <button type="button" onClick={playPart} className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm"><Play size={13} /> Play the part</button>
      </div>
      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1.5">Whole file</div>
        <Wave buf={buf} view={[0, buf.duration]} sel={sel} onSel={setSel} playhead={head} height={84} hint="Drag across the part you want · drag the orange edges to resize · drag the middle to move it" />
      </div>
      <div onPointerUp={rel}>
        <div className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1.5">Zoomed in on your part (fine-tune the edges; it plays when you let go)</div>
        <Wave buf={buf} view={zoom} sel={sel} onSel={setSel} playhead={head} height={110} hint={`Keeping ${Math.round(len * 1000)} ms from ${fmtTime(sel[0])}`} />
      </div>
      <div className="grid sm:grid-cols-2 gap-x-8 gap-y-4" onPointerUp={rel} onKeyUp={rel}>
        <Slider label="Start" value={sel[0]} min={0} max={Math.max(0.01, buf.duration - 0.02)} step={0.001} fmt={fmtTime} onChange={v => setSel([v, Math.min(buf.duration, v + len)])} />
        <Slider label="Length" value={recipe.length} min={20} max={Math.min(MAX_LEN, buf.duration) * 1000} step={5} fmt={v => `${Math.round(v)} ms`} onChange={v => set({ length: Math.min(v, (buf.duration - sel[0]) * 1000) })} />
        <Slider label="Pitch" value={recipe.semis} min={-12} max={12} step={0.5} fmt={v => v === 0 ? 'Normal' : `${v > 0 ? '+' : ''}${v} semitones`} onChange={v => set({ semis: v })} />
        <Slider label="Volume" value={recipe.vol} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)}%`} onChange={v => set({ vol: v })} />
        <Slider label="Fade in" value={recipe.fadeIn} min={0} max={Math.min(1000, recipe.length / 2)} step={5} fmt={v => `${Math.round(v)} ms`} onChange={v => set({ fadeIn: v })} />
        <Slider label="Fade out" value={recipe.fadeOut} min={0} max={Math.min(1000, recipe.length / 2)} step={5} fmt={v => `${Math.round(v)} ms`} onChange={v => set({ fadeOut: v })} />
      </div>
      <p className="text-xs text-gray-500">Pitch works like speeding a tape up or slowing it down: higher also makes it shorter. Up to {MAX_LEN} seconds can be kept. When you save, the part is turned into a small file that every player gets.</p>
    </section>
  );
}
