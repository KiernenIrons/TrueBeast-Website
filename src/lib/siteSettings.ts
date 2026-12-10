import { useSyncExternalStore } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { getFirestoreDb } from '@/lib/firebase';

// ---------------------------------------------------------------------------
// Site-wide settings Kiernen toggles in Admin → Site Settings.
// Stored in Firestore `siteSettings/public` (anyone can read it, only the
// super admin can write it; see firestore.rules). The last known value is
// cached in localStorage so effects show up instantly on the next visit.
// ---------------------------------------------------------------------------

export interface SiteSettings {
  /** Gentle snowfall that settles on headings, images and cards. */
  snow: boolean;
  /** New Year: fireworks bursting in the background now and then. */
  fireworks: boolean;
  /** New Year: a countdown strip under the header (December 1 to January 1). */
  newYearCountdown: boolean;
  /** Valentine's Day: hearts floating up the page. */
  hearts: boolean;
  /** Halloween: bats flitting across the page. */
  bats: boolean;
}

const DEFAULTS: SiteSettings = { snow: false, fireworks: false, newYearCountdown: false, hearts: false, bats: false };
const KEYS = Object.keys(DEFAULTS) as (keyof SiteSettings)[];
const CACHE_KEY = 'tb_site_settings';
const DOC_PATH = ['siteSettings', 'public'] as const;

function readCache(): SiteSettings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') };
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
      const d = snap.data() ?? {};
      state = { ...DEFAULTS };
      for (const k of KEYS) state[k] = d[k] === true;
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

/** Super admin only (enforced by firestore.rules). */
export async function saveSiteSettings(patch: Partial<SiteSettings>, email: string): Promise<void> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firebase is not configured');
  await setDoc(doc(db, ...DOC_PATH), { ...patch, updatedAt: serverTimestamp(), updatedBy: email }, { merge: true });
}
