import { useEffect, useState } from 'react';
import { PartyPopper, X } from 'lucide-react';
import { Fireworks } from '@/components/effects/HolidayEffects';
import { usePrefs } from '@/lib/prefs';

// ---------------------------------------------------------------------------
// New Year countdown strip (Admin → Site Settings → Countdown). Shows from
// December 1 to the end of January 1, in the visitor's own time zone. At
// midnight it switches to "Happy New Year" and sets off a fireworks finale.
// Preview: add ?nyTest=15 to any page to count down 15 seconds from now.
// ---------------------------------------------------------------------------

const DISMISS_KEY = 'tb-ny-dismissed';

function nextNewYear(now: Date) {
  return new Date(now.getFullYear() + 1, 0, 1, 0, 0, 0);
}

function testTarget(): number | null {
  const s = Number(new URLSearchParams(window.location.search).get('nyTest'));
  return Number.isFinite(s) && s > 0 ? Date.now() + s * 1000 : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

export default function NewYearCountdown() {
  const { hideSnow: hideEffects } = usePrefs();
  const [test] = useState(testTarget);
  const [now, setNow] = useState(() => Date.now());
  const [finaleUntil, setFinaleUntil] = useState(0);
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem(DISMISS_KEY) === '1');

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const d = new Date(now);
  const target = test ?? nextNewYear(d).getTime();
  // On January 1 we're celebrating the year that just began.
  const isNewYearsDay = test ? now >= test : d.getMonth() === 0 && d.getDate() === 1;
  const inDecember = d.getMonth() === 11;
  const year = test || !isNewYearsDay ? new Date().getFullYear() + 1 : d.getFullYear();
  const left = Math.max(0, target - now);

  // Midnight passed while the page was open (or opened on New Year's Day):
  // fireworks finale. Long if you watched it happen, short otherwise.
  useEffect(() => {
    if (!isNewYearsDay) return;
    setFinaleUntil((f) => f || Date.now() + (left === 0 && performance.now() > 3000 ? 90_000 : 20_000));
  }, [isNewYearsDay, left]);

  if (!test && !inDecember && !isNewYearsDay) return null;
  const showFinale = finaleUntil > now && !hideEffects;

  if (dismissed) return showFinale ? <Fireworks finale /> : null;

  const days = Math.floor(left / 86_400_000);
  const hours = Math.floor(left / 3_600_000) % 24;
  const mins = Math.floor(left / 60_000) % 60;
  const secs = Math.floor(left / 1000) % 60;
  const unit = (v: string, label: string) => (
    <span className="inline-flex items-baseline gap-0.5">
      <span className="font-display text-xl sm:text-2xl text-white tabular-nums leading-none">{v}</span>
      <span className="text-[11px] font-semibold text-gray-400 uppercase">{label}</span>
    </span>
  );

  return (
    <>
      {showFinale && <Fireworks finale />}
      <div className="max-w-7xl mx-auto px-5 sm:px-8 pt-4">
        <div
          className="tb-countdown relative rounded-2xl px-4 sm:px-6 py-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-center"
          role="timer"
          aria-live="off"
        >
          <PartyPopper className="w-5 h-5 text-orange-300 shrink-0" aria-hidden />
          {isNewYearsDay ? (
            <p className="font-display text-xl sm:text-2xl text-white">
              Happy New Year! <span className="text-gradient">Welcome to {year}</span>
            </p>
          ) : (
            <>
              <p className="text-sm font-semibold uppercase tracking-[0.14em] text-orange-300">Countdown to {year}</p>
              <p className="flex items-baseline gap-3" aria-label={`${days} days, ${hours} hours, ${mins} minutes, ${secs} seconds to go`}>
                {days > 0 && unit(String(days), 'd')}
                {unit(pad(hours), 'h')}
                {unit(pad(mins), 'm')}
                {unit(pad(secs), 's')}
              </p>
            </>
          )}
          <button
            type="button"
            onClick={() => { sessionStorage.setItem(DISMISS_KEY, '1'); setDismissed(true); }}
            aria-label="Hide countdown"
            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
}
