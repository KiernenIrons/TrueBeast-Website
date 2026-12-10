import { useSyncExternalStore } from 'react';

// ---------------------------------------------------------------------------
// Personal display preferences (Account → Preferences), kept in this browser.
//  - reduceEffects: always use performance mode (no blur, minimal animation)
//  - hideSnow: hide the site-wide snow for this visitor only
// theme.ts reads REDUCE_KEY at startup so the class is on <html> before paint.
// ---------------------------------------------------------------------------

export const REDUCE_KEY = 'tb-reduce-effects';
const SNOW_KEY = 'tb-hide-snow';

export interface Prefs { reduceEffects: boolean; hideSnow: boolean }

function read(): Prefs {
  return {
    reduceEffects: localStorage.getItem(REDUCE_KEY) === '1',
    hideSnow: localStorage.getItem(SNOW_KEY) === '1',
  };
}

let state = read();
const listeners = new Set<() => void>();

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  localStorage.setItem(key === 'reduceEffects' ? REDUCE_KEY : SNOW_KEY, value ? '1' : '0');
  if (key === 'reduceEffects') document.documentElement.classList.toggle('perf-mode', !!value);
  state = { ...state, [key]: value };
  listeners.forEach((l) => l());
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => state,
  );
}
