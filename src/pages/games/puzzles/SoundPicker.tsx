// /games/puzzles/sounds: audition the CC0 sound library and pick one sound per puzzle action.
// Picks are saved in this browser (tb-puzzle-sounds) and used by the game straight away.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ArrowLeft, Play, Check, Copy, RotateCcw, Volume2 } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { SOUND_ACTIONS, previewSound, setSoundPick, resetSoundPicks, useSoundPicks, type PuzzleSound } from '@/puzzle/sound';
import { soundGroups, soundLabel } from '@/puzzle/soundLibrary';

const GROUPS = soundGroups();
const label = soundLabel;

export default function PuzzleSoundPicker() {
  const picks = useSoundPicks();
  const [active, setActive] = useState<PuzzleSound>('pick');
  const [copied, setCopied] = useState(false);
  const activeName = SOUND_ACTIONS.find(a => a[0] === active)![1];

  const choose = (id: string) => { previewSound(id, active); setSoundPick(active, id); };
  const copyPicks = () => {
    const text = SOUND_ACTIONS.map(([k, name]) => `${name}: ${picks[k]}`).join('\n');
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  };
  // which actions use this sound (shown as little tags on the tiles)
  const usedBy = (id: string) => SOUND_ACTIONS.filter(([k]) => picks[k] === id && k !== active).map(a => a[1]);

  const Tile = ({ id }: { id: string }) => {
    const on = picks[active] === id;
    const others = usedBy(id);
    return (
      <button type="button" onClick={() => choose(id)} title={others.length ? `Also used for: ${others.join(', ')}` : undefined}
        className={`relative flex items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium border transition-all ${on ? 'border-orange-500 bg-orange-500/15 text-white shadow-[0_0_16px_-4px_rgba(251,124,55,0.8)]' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.08] hover:border-white/25'}`}>
        <span className={`h-6 w-6 shrink-0 rounded-full flex items-center justify-center ${on ? 'bg-orange-500 text-[#1a0c08]' : 'bg-white/10'}`}>{on ? <Check size={12} strokeWidth={3} /> : <Play size={10} />}</span>
        <span className="truncate capitalize">{label(id)}</span>
        {others.length > 0 && <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-violet-400" />}
      </button>
    );
  };

  return (
    <PageLayout title="Puzzle sounds | TrueBeast" description="Pick the sound for each action in TrueBeast jigsaw puzzles.">
      <Helmet><meta name="robots" content="noindex" /></Helmet>
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8">
        <Link to="/games/puzzles" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-white mb-4"><ArrowLeft size={15} /> Puzzles</Link>
        <div className="flex flex-wrap items-end gap-4 mb-6">
          <div className="flex-1 min-w-[260px]">
            <h1 className="font-display text-4xl sm:text-5xl text-white">Puzzle sounds</h1>
            <p className="text-gray-400 mt-1 max-w-2xl">Pick an action, then click sounds below to hear them. The one you click last is used for that action, and it plays in your puzzles right away on this browser.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={resetSoundPicks} className="btn-secondary inline-flex items-center gap-2 px-4 py-2 text-sm"><RotateCcw size={15} /> Reset</button>
            <button type="button" onClick={copyPicks} className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm">{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy my picks'}</button>
          </div>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 mb-8 lg:sticky lg:top-20 z-10">
          {SOUND_ACTIONS.map(([k, name, desc]) => (
            <div key={k} role="button" tabIndex={0} onClick={() => setActive(k)} onKeyDown={e => { if (e.key === 'Enter') setActive(k); }}
              className={`glass cursor-pointer p-3 transition-all ${active === k ? '!border-orange-500 shadow-[0_0_22px_-6px_rgba(251,124,55,0.9)]' : 'hover:!border-white/25'}`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className={`font-display text-lg leading-tight ${active === k ? 'text-orange-400' : 'text-white'}`}>{name}</div>
                  <div className="text-[11px] text-gray-500 leading-snug">{desc}</div>
                </div>
                <button type="button" aria-label={`Play ${name}`} onClick={e => { e.stopPropagation(); previewSound(picks[k], k); }}
                  className="h-7 w-7 shrink-0 rounded-full bg-white/10 hover:bg-orange-500 hover:text-[#1a0c08] flex items-center justify-center transition-colors"><Volume2 size={13} /></button>
              </div>
              <div className="mt-2 text-xs font-semibold text-gray-300 truncate capitalize">{label(picks[k])}</div>
            </div>
          ))}
        </div>

        <div className="text-sm text-gray-400 mb-3">Choosing for <span className="text-orange-400 font-semibold">{activeName}</span>. A purple dot means another action already uses that sound.</div>
        <div className="mb-6"><div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2"><Tile id="synth" /></div></div>

        {GROUPS.map(pack => (
          <section key={pack.pack} className="mb-8">
            <h2 className="font-display text-2xl text-white">{pack.label}</h2>
            <div className="text-[11px] text-gray-500 mb-3">{pack.credit}</div>
            <div className="space-y-4">
              {pack.groups.map(([g, ids]) => (
                <div key={g}>
                  {g && <div className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1.5 capitalize">{g.replace(/_/g, ' ')}</div>}
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">{ids.map(id => <Tile key={id} id={id} />)}</div>
                </div>
              ))}
            </div>
          </section>
        ))}
        <p className="text-xs text-gray-500">Credits are listed under each pack.</p>
      </div>
    </PageLayout>
  );
}
