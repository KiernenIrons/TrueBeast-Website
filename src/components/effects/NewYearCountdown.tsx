import { useEffect, useState } from 'react';
import { fxNow, isRobot, midnightOf, yearFor } from '@/lib/seasons';
import { useSeason } from '@/hooks/useSeason';
import { useSiteSettings } from '@/lib/siteSettings';

// ---------------------------------------------------------------------------
// New Year countdown above the home page's title (Admin → Site Settings → New
// Year → Countdown). Counts to midnight in the visitor's own time zone, then
// says Happy New Year until the season ends. Same height either way, and it's
// there from the first paint, so nothing moves. Screen readers get one plain
// sentence that only changes by the hour, plus the new year when it comes.
// ---------------------------------------------------------------------------

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default function NewYearCountdown() {
  const { newYear } = useSiteSettings();
  const show = useSeason() === 'newyear' && newYear.effects.countdown && !isRobot;
  const [now, setNow] = useState(fxNow);

  useEffect(() => {
    if (!show) return;
    let id = 0;
    // Wakes just after each second turns, so it never skips or drifts.
    const tick = () => { setNow(fxNow()); id = window.setTimeout(tick, 1005 - (fxNow() % 1000)); };
    tick();
    return () => window.clearTimeout(id);
  }, [show]);

  if (!show) return null;
  const year = yearFor(new Date(now));
  // Rounded up to whole seconds, so it reads 1, then turns over at midnight itself.
  const left = Math.max(0, Math.ceil((midnightOf(year) - now) / 1000));
  const d = Math.floor(left / 86400), h = Math.floor(left / 3600) % 24, m = Math.floor(left / 60) % 60, s = left % 60;

  return (
    <div className="tb-countdown inline-flex items-center rounded-2xl px-4 sm:px-5 h-[84px] mb-6" data-snow data-fx-ignore>
      {left === 0 ? (
        <p className="font-display font-extrabold text-2xl sm:text-3xl text-gradient" role="status">Happy New Year {year}!</p>
      ) : (
        <>
          <p className="sr-only">New Year&apos;s countdown: {d || h ? [d && plural(d, 'day'), h && plural(h, 'hour')].filter(Boolean).join(' and ') : 'less than an hour'} until {year}.</p>
          <div aria-hidden>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-orange-300 mb-1.5">New Year&apos;s Countdown</p>
            <div className="flex gap-4 sm:gap-5">
              {([[d, 'days'], [h, 'hours'], [m, 'minutes'], [s, 'seconds']] as const).map(([v, label]) => (
                <span key={label} className="flex items-baseline gap-1">
                  <span className="font-display font-extrabold text-[28px] leading-none text-white tabular-nums min-w-[2ch] text-right">{String(v).padStart(2, '0')}</span>
                  <span className="text-[11px] font-semibold uppercase text-gray-400"><span className="sm:hidden">{label === 'minutes' ? 'min' : label === 'seconds' ? 'sec' : label === 'hours' ? 'hrs' : label}</span><span className="hidden sm:inline">{label}</span></span>
                </span>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
