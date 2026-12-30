import { useEffect, useState } from 'react';
import { fxNow } from '@/lib/seasons';
import type { Engine } from './engine';
import { PATTERNS } from './fireworks';

// Test panel (?fxtest): sets off each New Year effect by hand and shows how
// hard it's working. Only opens in development or in the admin's own browser
// (see fxTest in src/lib/seasons.ts); it changes nothing for anyone else.

export default function FxTestPanel({ engine, year }: { engine: Engine; year: number }) {
  const [, tick] = useState(0);
  const [open, setOpen] = useState(true);
  useEffect(() => { const id = window.setInterval(() => tick((n) => n + 1), 400); return () => window.clearInterval(id); }, []);

  const b = (label: string, run: () => void) => (
    <button key={label} type="button" onClick={run} className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-xs text-white hover:bg-white/15">{label}</button>
  );
  const go = (q: string) => () => { window.location.search = `?fxtest&${q}`; };
  return (
    <aside data-fx-ignore data-no-fx aria-label="Seasonal effects test panel" className="fixed left-3 bottom-3 z-[60] w-72 rounded-xl border border-white/15 bg-[#1b1019]/95 p-3 text-xs text-white space-y-2">
      <div className="flex justify-between items-center">
        <strong>Effects test</strong>
        {b(open ? 'Hide' : 'Show', () => setOpen(!open))}
      </div>
      {open && (
        <>
          <p className="text-white/70 tabular-nums">
            {Math.round(engine.stats.fps)} fps · {engine.stats.work.toFixed(1)} ms · quality {Math.round(engine.world.quality * 100)}%<br />
            {engine.fireworks.count + engine.sparks.list.length} sparks · {engine.confetti.falling.length} falling · {engine.confetti.settled} settled · {engine.streamers.list.length} streamers<br />
            Clock: {new Date(fxNow()).toLocaleString()}
          </p>
          <div className="flex flex-wrap gap-1">{PATTERNS.map((p) => b(p, () => engine.firework(p)))}{b('volley', () => engine.volley())}</div>
          <div className="flex flex-wrap gap-1">
            {b('confetti shower', () => engine.shower(80))}
            {b('click burst', () => engine.pop(innerWidth / 2, innerHeight / 2))}
            {b('double click', () => engine.bigBang(innerWidth / 2, innerHeight / 2))}
            {b('streamer', () => engine.streamers.spawn())}
            {b('clear confetti', () => engine.reset())}
            {b(engine.ambient ? 'pause automatic' : 'resume automatic', () => { engine.ambient = !engine.ambient; })}
          </div>
          <div className="flex flex-wrap gap-1">
            {b('midnight in 10s', go('nyTest=10'))}
            {b('after midnight', go(`fxdate=${year}-01-01T09:00`))}
            {b('10s before it ends', go(`fxdate=${year}-01-03T23:59:50`))}
          </div>
        </>
      )}
    </aside>
  );
}
