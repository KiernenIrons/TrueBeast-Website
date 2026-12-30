import { useSyncExternalStore } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { getFirestoreDb } from '@/lib/firebase';
import { DEFAULT_SEASONS, isMonthDay, type SeasonConfig, type SeasonId } from '@/lib/seasons';
import { DEFAULT_NEW_YEAR, readNewYear, type NewYearSettings } from '@/lib/newYearSettings';

// ---------------------------------------------------------------------------
// Site-wide settings Kiernen toggles in Admin → Site Settings.
// Stored in Firestore `siteSettings/public` (anyone can read it, only the
// super admin can write it; see firestore.rules). The last known value is
// cached in localStorage so effects show up instantly on the next visit.
// ---------------------------------------------------------------------------

export interface SiteSettings {
  /** Gentle snowfall that settles on headings, images and cards. */
  snow: boolean;
  /** Valentine's Day: hearts floating up the page. */
  hearts: boolean;
  /** Halloween: bats flitting across the page. */
  bats: boolean;
  /** When each holiday runs (src/lib/seasons.ts). Snow, hearts and bats only show during theirs. */
  seasons: Record<SeasonId, SeasonConfig>;
  /** Fireworks, confetti, streamers, countdown… (src/lib/newYearSettings.ts). */
  newYear: NewYearSettings;
}

/** The plain on/off settings. */
export type SiteToggle = 'snow' | 'hearts' | 'bats';
const TOGGLES: SiteToggle[] = ['snow', 'hearts', 'bats'];

const DEFAULTS: SiteSettings = { snow: false, hearts: false, bats: false, seasons: DEFAULT_SEASONS, newYear: DEFAULT_NEW_YEAR };

/** Database doc or cached copy (possibly from an older version) → valid settings. */
function parse(d: Record<string, unknown>): SiteSettings {
  const out: SiteSettings = { ...DEFAULTS, seasons: { ...DEFAULT_SEASONS }, newYear: readNewYear(d.newYear) };
  for (const k of TOGGLES) out[k] = d[k] === true;
  const saved = (d.seasons ?? {}) as Partial<Record<SeasonId, Partial<SeasonConfig>>>;
  for (const id of Object.keys(DEFAULT_SEASONS) as SeasonId[]) {
    const s = saved[id], def = DEFAULT_SEASONS[id];
    out.seasons[id] = {
      mode: s?.mode === 'on' || s?.mode === 'off' ? s.mode : 'auto',
      start: isMonthDay(s?.start) ? s.start : def.start,
      end: isMonthDay(s?.end) ? s.end : def.end,
    };
  }
  return out;
}

const CACHE_KEY = 'tb_site_settings';
const DOC_PATH = ['siteSettings', 'public'] as const;

function readCache(): SiteSettings {
  try {
    return parse(JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'));
  } catch {
    return DEFAULTS;
  }
}

let state: SiteSettings = readCache();
const listeners = new Set<() => void>();
let started = false;

function start() {
  if (started) return;
  started = true;
  const db = getFirestoreDb();
  if (!db) return;
  onSnapshot(
    doc(db, ...DOC_PATH),
    (snap) => {
      // Offline, Firestore reports an empty doc from its cache: keep the localStorage value instead.
      if (snap.metadata.fromCache && !snap.exists()) return;
      state = parse(snap.data() ?? {});
      localStorage.setItem(CACHE_KEY, JSON.stringify(state));
      listeners.forEach((l) => l());
    },
    (err) => console.warn('siteSettings:', err.message),
  );
}

function subscribe(cb: () => void) {
  start();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Live site settings. Updates everywhere as soon as Kiernen saves. */
export function useSiteSettings(): SiteSettings {
  return useSyncExternalStore(subscribe, () => state);
}

/** Nested parts can be saved one field at a time: they're merged into what's there. */
export interface SiteSettingsPatch {
  snow?: boolean; hearts?: boolean; bats?: boolean;
  seasons?: Partial<Record<SeasonId, Partial<SeasonConfig>>>;
  newYear?: { preset?: NewYearSettings['preset']; effects?: Partial<NewYearSettings['effects']>; params?: Partial<NewYearSettings['params']>; resetAt?: number };
}

/** Super admin only (enforced by firestore.rules). */
export async function saveSiteSettings(patch: SiteSettingsPatch, email: string): Promise<void> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firebase is not configured');
  await setDoc(doc(db, ...DOC_PATH), { ...patch, updatedAt: serverTimestamp(), updatedBy: email }, { merge: true });
}
