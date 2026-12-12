import { useSyncExternalStore } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { getFirestoreDb } from '@/lib/firebase';
import { SITE_CONFIG, type Giveaway } from '@/config';

// ---------------------------------------------------------------------------
// Giveaways, managed in Admin → Giveaways.
// Stored in Firestore `siteSettings/giveaways` as one JSON string field `json`
// (anyone can read; the super admin or an admin with the `giveaways`
// permission can write, see firestore.rules). Until the first save, the list
// in SITE_CONFIG.giveaways is used, so nothing disappears.
// Images are either a path under public/ (old entries, e.g.
// "assets/images/winners/Keyboard.jpg"), a full URL, or an uploaded photo
// shrunk to a small JPEG data URL.
// ---------------------------------------------------------------------------

export type { Giveaway };

const CACHE_KEY = 'tb_giveaways';
const DOC_PATH = ['siteSettings', 'giveaways'] as const;

interface State { list: Giveaway[]; fromFirestore: boolean; ready: boolean }

function readCache(): State {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) return { list: JSON.parse(raw), fromFirestore: true, ready: false };
  } catch { /* ignore */ }
  return { list: SITE_CONFIG.giveaways ?? [], fromFirestore: false, ready: false };
}

let state: State = readCache();
const listeners = new Set<() => void>();
let started = false;

function set(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

function start() {
  if (started) return;
  started = true;
  const db = getFirestoreDb();
  if (!db) { set({ ...state, ready: true }); return; }
  onSnapshot(
    doc(db, ...DOC_PATH),
    (snap) => {
      if (snap.metadata.fromCache && !snap.exists()) return;
      const json = snap.data()?.json;
      if (typeof json === 'string') {
        try {
          const list = JSON.parse(json) as Giveaway[];
          localStorage.setItem(CACHE_KEY, json);
          set({ list, fromFirestore: true, ready: true });
          return;
        } catch { /* fall through to the config list */ }
      }
      localStorage.removeItem(CACHE_KEY);
      set({ list: SITE_CONFIG.giveaways ?? [], fromFirestore: false, ready: true });
    },
    (err) => { console.warn('giveaways:', err.message); set({ ...state, ready: true }); },
  );
}

function subscribe(cb: () => void) {
  start();
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** Live giveaway list (updates as soon as an admin saves). */
export function useGiveaways(): State {
  return useSyncExternalStore(subscribe, () => state);
}

export async function saveGiveaways(list: Giveaway[], email: string): Promise<void> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firebase is not configured');
  const json = JSON.stringify(list);
  if (json.length > 900_000) throw new Error('Too many uploaded photos to fit. Use smaller photos or image links for some giveaways.');
  await setDoc(doc(db, ...DOC_PATH), { json, updatedAt: serverTimestamp(), updatedBy: email });
}

/** <img src> for a giveaway's image. */
export function giveawayImageSrc(image: string | undefined | null): string | null {
  if (!image) return null;
  if (/^(data:|https?:\/\/)/.test(image)) return image;
  return `/${image.replace(/^\/+/, '')}`;
}

/** Shrinks an uploaded photo to a JPEG data URL (max 720px wide/tall). */
export function shrinkImage(file: File, max = 720, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file isn't an image we can read.")); };
    img.src = url;
  });
}
