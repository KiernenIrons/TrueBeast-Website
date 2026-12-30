import { useEffect, useState } from 'react';
import { fxNow, fxTest, resolveSeason, type SeasonId } from '@/lib/seasons';
import { useSiteSettings } from '@/lib/siteSettings';

/** The holiday that's on right now, or null. Switches by itself when the dates say so, no reload needed. */
export function useSeason(): SeasonId | null {
  const { seasons } = useSiteSettings();
  const now = () => (fxTest.force ? 'newyear' : resolveSeason(seasons, new Date(fxNow())));
  const [, tick] = useState<SeasonId | null>(null);
  useEffect(() => {
    const check = () => tick(now());
    check();
    const id = window.setInterval(check, 5000);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', check); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seasons]);
  return now();
}
