import { useSyncExternalStore } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { getFirestoreDb } from '@/lib/firebase';

// ---------------------------------------------------------------------------
// The store's public settings, managed in Admin → Store.
// The bot (discord-bot/shop.js) writes them to Firestore `siteSettings/shop`
// as one JSON string field `json`. Cached in localStorage so the merch pages
// render straight away on the next visit.
// ---------------------------------------------------------------------------

export interface ShopDrop {
  handle: string;
  title: string;
  image: string | null;
  price: string | null;
  /** The "was" price during a sale (shown crossed out). */
  compareAt?: string | null;
  currency: string;
  /** null = "Coming soon": no date yet. */
  releaseAt: string | null;
  released: boolean;
  /** "Coming soon" secret: the bot sends no name/price and a fake handle. */
  hidden?: boolean;
}

export interface DeliverySettings {
  methods: { name: string; min: number; max: number }[];
  production: Record<string, [number, number]>;
  defaultProduction: [number, number];
}

export interface ShopPublic {
  storeDomain: string;
  storefrontToken: string;
  banner: { text: string; endsAt: string | null } | null;
  drops: ShopDrop[];
  /** Making + shipping days (discord-bot/shop.js DELIVERY_DEFAULT, Admin → Store → Orders → Delivery times). */
  delivery?: DeliverySettings;
  /** Link to the Discord message with the Notify me (Drops role) button. */
}

const EMPTY: ShopPublic = { storeDomain: '', storefrontToken: '', banner: null, drops: [] };
const CACHE_KEY = 'tb_shop_public';

function readCache(): { value: ShopPublic; cached: boolean } {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) return { value: { ...EMPTY, ...JSON.parse(raw) }, cached: true };
  } catch { /* ignore */ }
  return { value: EMPTY, cached: false };
}

const initial = readCache();
let state = { ...initial.value, ready: initial.cached };
const listeners = new Set<() => void>();
let started = false;
let resolveReady: () => void = () => {};
const readyPromise = new Promise<void>((r) => { resolveReady = r; });
if (initial.cached) resolveReady();

function start() {
  if (started) return;
  started = true;
  const db = getFirestoreDb();
  if (!db) { state = { ...state, ready: true }; resolveReady(); return; }
  // Don't hang the store if Firestore is slow or blocked.
  setTimeout(() => { if (!state.ready) { state = { ...state, ready: true }; listeners.forEach((l) => l()); resolveReady(); } }, 6000);
  onSnapshot(
    doc(db, 'siteSettings', 'shop'),
    (snap) => {
      if (snap.metadata.fromCache && !snap.exists()) return;
      let value = EMPTY;
      try { value = { ...EMPTY, ...JSON.parse(String(snap.data()?.json || '{}')) }; } catch { /* keep empty */ }
      state = { ...value, ready: true };
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(value)); } catch { /* ignore */ }
      listeners.forEach((l) => l());
      resolveReady();
    },
    (err) => {
      console.warn('shop settings:', err.message);
      state = { ...state, ready: true };
      listeners.forEach((l) => l());
      resolveReady();
    },
  );
}

function subscribe(cb: () => void) {
  start();
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function getShopPublic() {
  start();
  return state;
}

/** Resolves once the store settings are known (from cache or Firestore). */
export function shopReady(): Promise<void> {
  start();
  return readyPromise;
}

export function useShopPublic() {
  return useSyncExternalStore(subscribe, () => state);
}

/** Upcoming (or just released) drop for a product handle, if any. */
export function dropFor(handle: string, s = state): ShopDrop | undefined {
  return s.drops.find((d) => d.handle === handle);
}
