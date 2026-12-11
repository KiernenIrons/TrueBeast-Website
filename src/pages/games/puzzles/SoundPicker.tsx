// /games/puzzles/sounds: pick and tune the synthesised sound for each puzzle action.
// Picks are saved in this browser (tb-puzzle-sounds-v2) and used by the game straight away.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ArrowLeft, Play, Check, Copy, RotateCcw, Volume2 } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import {
  SOUND_ACTIONS, SOUND_PRESETS, SYNTH_TYPES, DEFAULT_SOUNDS, previewSynth, setSoundPick, resetSoundPicks, useSoundPicks,
  type PuzzleSound, type SynthParams,
} from '@/puzzle/sound';

const same = (a: SynthParams, b: SynthParams) => a.type === b.type && Math.round(a.pitch) === Math.round(b.pitch) && Math.round(a.length) === Math.round(b.length) && Math.abs(a.bright - b.bright) < 0.01 && Math.abs(a.body - b.body) < 0.01;
const typeName = (p: SynthParams) => SYNTH_TYPES.find(t => t[0] === p.type)![1];
const describe = (p: SynthParams) => SOUND_PRESETS.find(([, q]) => same(p, q))?.[0] || `Custom ${typeName(p).toLowerCase()}`;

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

export default function PuzzleSoundPicker() {
  const picks = useSoundPicks();
  const [active, setActive] = useState<PuzzleSound>('snap');
  const [copied, setCopied] = useState(false);
  const cur = picks[active];
  const activeName = SOUND_ACTIONS.find(a => a[0] === active)![1];

  const set = (p: SynthParams, play = true) => { setSoundPick(active, p); if (play) previewSynth(p); };
  const tweak = (patch: Partial<SynthParams>) => set({ ...cur, ...patch }, false);
  const copyPicks = () => {
    const text = SOUND_ACTIONS.map(([k, name]) => `${name}: ${describe(picks[k])} ${JSON.stringify(picks[k])}`).join('\n');
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  };

  return (
    <PageLayout title="Puzzle sounds | TrueBeast" description="Pick and tune the sound for each action in TrueBeast jigsaw puzzles.">
      <Helmet><meta name="robots" content="noindex" /></Helmet>
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8">
        <Link to="/games/puzzles" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-white mb-4"><ArrowLeft size={15} /> Puzzles</Link>
        <div className="flex flex-wrap items-end gap-4 mb-6">
          <div className="flex-1 min-w-[260px]">
            <h1 className="font-display text-4xl sm:text-5xl text-white">Puzzle sounds</h1>
            <p className="text-gray-400 mt-1 max-w-2xl">Every sound is made live in your browser. Pick an action, choose a starting sound, then shape it with the sliders. Changes play in your puzzles right away on this browser.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={resetSoundPicks} className="btn-secondary inline-flex items-center gap-2 px-4 py-2 text-sm"><RotateCcw size={15} /> Reset all</button>
            <button type="button" onClick={copyPicks} className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm">{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy my picks'}</button>
          </div>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 mb-8">
          {SOUND_ACTIONS.map(([k, name, desc]) => (
            <div key={k} role="button" tabIndex={0} onClick={() => setActive(k)} onKeyDown={e => { if (e.key === 'Enter') setActive(k); }}
              className={`glass cursor-pointer p-3 transition-all ${active === k ? '!border-orange-500 shadow-[0_0_22px_-6px_rgba(251,124,55,0.9)]' : 'hover:!border-white/25'}`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className={`font-display text-lg leading-tight ${active === k ? 'text-orange-400' : 'text-white'}`}>{name}</div>
                  <div className="text-[11px] text-gray-500 leading-snug">{desc}</div>
                </div>
                <button type="button" aria-label={`Play ${name}`} onClick={e => { e.stopPropagation(); previewSynth(picks[k]); }}
                  className="h-7 w-7 shrink-0 rounded-full bg-white/10 hover:bg-orange-500 hover:text-[#1a0c08] flex items-center justify-center transition-colors"><Volume2 size={13} /></button>
              </div>
              <div className="mt-2 text-xs font-semibold text-gray-300 truncate">{describe(picks[k])}</div>
            </div>
          ))}
        </div>

        <div className="grid lg:grid-cols-[1fr_380px] gap-6 items-start">
          {/* Presets */}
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

          {/* Tuner */}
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
            <div className="space-y-4" onPointerUp={() => previewSynth(picks[active])} onKeyUp={() => previewSynth(picks[active])}>
              <Slider label="Pitch" value={cur.pitch} min={80} max={4000} step={10} fmt={v => `${Math.round(v)} Hz`} onChange={v => tweak({ pitch: v })} />
              <Slider label="Length" value={cur.length} min={5} max={1600} step={5} fmt={v => `${Math.round(v)} ms`} onChange={v => tweak({ length: v })} />
              <Slider label="Brightness" value={cur.bright} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)}%`} onChange={v => tweak({ bright: v })} />
              <Slider label="Body" value={cur.body} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)}%`} onChange={v => tweak({ body: v })} />
              <Slider label="Volume" value={cur.vol} min={0} max={1} step={0.01} fmt={v => `${Math.round(v * 100)}%`} onChange={v => tweak({ vol: v })} />
            </div>
            <button type="button" onClick={() => set(DEFAULT_SOUNDS[active])} className="mt-5 text-xs text-gray-400 hover:text-white inline-flex items-center gap-1.5"><RotateCcw size={12} /> Back to the default for this action</button>
          </section>
        </div>
      </div>
    </PageLayout>
  );
}
