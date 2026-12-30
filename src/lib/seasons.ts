// ---------------------------------------------------------------------------
// Seasons: which holiday (if any) is on right now. Exactly one season is ever
// active, so two effect systems can't run at the same time.
//
// Each season has dates (visitor's own time zone, `end` is the first day it's
// OFF, at 00:00) and a mode set in Admin → Site Settings:
//   auto = follow the dates, on = on now whatever the date, off = never.
// The dates repeat every year. Adding a holiday = an entry in SEASONS, its
// effect in PageLayout and its card in SiteSettingsTab.
// ---------------------------------------------------------------------------

export type SeasonId = 'newyear' | 'christmas' | 'valentine' | 'halloween';
export type SeasonMode = 'auto' | 'on' | 'off';
/** Dates are 'MM-DD'. A season may run over New Year (12-30 to 01-04). */
export interface SeasonConfig { mode: SeasonMode; start: string; end: string }

/** In priority order: the first one that's on wins. */
export const SEASONS: { id: SeasonId; label: string; start: string; end: string }[] = [
  { id: 'newyear', label: 'New Year', start: '12-30', end: '01-04' },
  { id: 'christmas', label: 'Christmas & winter', start: '12-01', end: '12-30' },
  { id: 'valentine', label: "Valentine's Day", start: '02-07', end: '02-15' },
  { id: 'halloween', label: 'Halloween', start: '10-20', end: '11-01' },
];

export const DEFAULT_SEASONS = Object.fromEntries(
  SEASONS.map((s) => [s.id, { mode: 'auto', start: s.start, end: s.end }]),
) as Record<SeasonId, SeasonConfig>;

export const isMonthDay = (v: unknown): v is string =>
  typeof v === 'string' && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);

export function inDates(c: { start: string; end: string }, now: Date): boolean {
  const md = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return c.start <= c.end ? md >= c.start && md < c.end : md >= c.start || md < c.end;
}

export function resolveSeason(seasons: Record<SeasonId, SeasonConfig>, now: Date): SeasonId | null {
  const forced = SEASONS.find((s) => seasons[s.id].mode === 'on');
  if (forced) return forced.id;
  return SEASONS.find((s) => seasons[s.id].mode === 'auto' && inDates(seasons[s.id], now))?.id ?? null;
}

// ---------------------------------------------------------------------------
// Testing clock. Only in development, or in a browser that has opened
// Admin → Site Settings (which sets TEST_KEY). Other visitors can't use these:
//   ?fxtest            test panel with a button for every effect
//   ?nyTest=15         pretend it's 15 seconds before New Year
//   ?fxdate=2027-01-04T00:00   pretend it's that moment (schedule still applies)
// ---------------------------------------------------------------------------

const TEST_KEY = 'tb-fx-test';

export function allowFxTesting() {
  try { localStorage.setItem(TEST_KEY, '1'); } catch { /* private mode */ }
}

function testingAllowed() {
  try { return import.meta.env.DEV || localStorage.getItem(TEST_KEY) === '1'; } catch { return false; }
}

/** The new year being counted down to (July to December) or just begun (January to June). */
export const yearFor = (now: Date) => (now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear());
export const midnightOf = (year: number) => new Date(year, 0, 1, 0, 0, 0, 0).getTime();

const test = (() => {
  const off = { offset: 0, force: false, panel: false };
  if (typeof window === 'undefined' || !testingAllowed()) return off;
  const q = new URLSearchParams(window.location.search);
  const secs = Number(q.get('nyTest'));
  if (secs > 0) return { offset: midnightOf(yearFor(new Date())) - secs * 1000 - Date.now(), force: true, panel: q.has('fxtest') };
  const at = q.get('fxdate') ? new Date(q.get('fxdate')!).getTime() : NaN;
  if (Number.isFinite(at)) return { offset: at - Date.now(), force: false, panel: q.has('fxtest') };
  return q.has('fxtest') ? { offset: 0, force: true, panel: true } : off;
})();

export const fxTest = {
  /** The test panel is open. */
  panel: test.panel,
  /** New Year is forced on for this browser only. */
  force: test.force,
  /** Any kind of preview: don't touch the "already seen" flags. */
  active: test.force || test.offset !== 0,
};

/** The time, as the seasonal effects see it. */
export const fxNow = () => Date.now() + test.offset;

/** Link preview screenshots: no countdown or fireworks frozen into a picture. */
export const isRobot = typeof navigator !== 'undefined' && navigator.webdriver && !fxTest.active;

// ---------------------------------------------------------------------------
// Where the effects run
// ---------------------------------------------------------------------------

const OFF = /^\/(admin|account|verify-email|reset-password|ticket|rec|overlay|d|submit-review)(\/|$)|^\/games\/clout-clicker|^\/tools\/(resume-builder|multichat|socials-rotator|ripple)/;
const CALM = /^\/(tech-support|my-tickets|reviews|deck|meet)(\/|$)|^\/tools\/|^\/merch\/track|^\/games\/puzzles\//;

/** 'off' on sign-in, account, admin and app-like pages; 'calm' (much less) on pages with forms. */
export function fxPolicy(pathname: string): 'full' | 'calm' | 'off' {
  if (OFF.test(pathname)) return 'off';
  return CALM.test(pathname) ? 'calm' : 'full';
}
