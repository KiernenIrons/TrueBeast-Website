import { useSyncExternalStore } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { getFirestoreDb } from '@/lib/firebase';
import { SITE_CONFIG } from '@/config';

// ---------------------------------------------------------------------------
// The Toolkit page (/tools), managed in Admin → Tools.
// Stored in Firestore `siteSettings/tools` as one JSON string field `json`
// (anyone can read; the super admin or an admin with the `tools` permission
// can write, see firestore.rules). Until the first save, the recommended list
// comes from SITE_CONFIG.tools and the built tools show as coded in Tools.tsx.
// ---------------------------------------------------------------------------

export const DEFAULT_CATEGORIES = ['Gaming', 'Streaming', 'PC & Hardware', 'Utilities', 'Creative'];

/** A tool in "Recommended by Kiernen". */
export interface RecTool {
  id: string;
  name: string;
  description: string;
  url: string;
  category: string;
  emoji: string;
  /** Logo/picture: a full URL or an uploaded data URL. Shown instead of the emoji. */
  image?: string;
  hidden?: boolean;
}

/** Changes to one of the tools Kiernen built (the code keeps its icon, colour and link). */
export interface BuiltOverride {
  name?: string;
  description?: string;
  tag?: string;
  beta?: boolean;
  hidden?: boolean;
}

export interface ToolkitData {
  recommended: RecTool[];
  built: Record<string, BuiltOverride>;
  /** Order of the built tools by id (missing ids keep their coded place at the end). */
  builtOrder?: string[];
}

const CACHE_KEY = 'tb_toolkit';
const DOC_PATH = ['siteSettings', 'tools'] as const;

export function toolId(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'tool';
}

function fallback(): ToolkitData {
  return {
    recommended: (SITE_CONFIG.tools ?? []).map((t) => ({ ...t, id: toolId(t.name) })),
    built: {},
  };
}

interface State { data: ToolkitData; fromFirestore: boolean; ready: boolean }

function parse(json: string): ToolkitData {
  const d = JSON.parse(json) as Partial<ToolkitData>;
  return { recommended: d.recommended ?? [], built: d.built ?? {}, builtOrder: d.builtOrder };
}

function readCache(): State {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) return { data: parse(raw), fromFirestore: true, ready: false };
  } catch { /* ignore */ }
  return { data: fallback(), fromFirestore: false, ready: false };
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
          const data = parse(json);
          localStorage.setItem(CACHE_KEY, json);
          set({ data, fromFirestore: true, ready: true });
          return;
        } catch { /* fall through to the coded list */ }
      }
      localStorage.removeItem(CACHE_KEY);
      set({ data: fallback(), fromFirestore: false, ready: true });
    },
    (err) => { console.warn('toolkit:', err.message); set({ ...state, ready: true }); },
  );
}

function subscribe(cb: () => void) {
  start();
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** Live toolkit settings (updates as soon as an admin saves). */
export function useToolkit(): State {
  return useSyncExternalStore(subscribe, () => state);
}

export async function saveToolkit(data: ToolkitData, email: string): Promise<void> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firebase is not configured');
  const json = JSON.stringify(data);
  if (json.length > 900_000) throw new Error('Too many uploaded pictures to fit. Use smaller pictures or image links for some tools.');
  await setDoc(doc(db, ...DOC_PATH), { json, updatedAt: serverTimestamp(), updatedBy: email });
}

/** Shrinks an uploaded logo to a small PNG data URL (keeps transparency). */
export function shrinkLogo(file: File, max = 160): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file isn't an image we can read.")); };
    img.src = url;
  });
}
