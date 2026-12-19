/** Soundboard files live in this PC browser's IndexedDB (they play on the PC through the deck page). */
const DB = 'tb-deck', STORE = 'sounds';

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function putSound(id: string, blob: Blob) {
  const d = await db();
  await new Promise<void>((res, rej) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(blob, id); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}
export async function getSound(id: string): Promise<Blob | null> {
  const d = await db();
  return new Promise((res) => { const r = d.transaction(STORE).objectStore(STORE).get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); });
}

const playing = new Map<string, HTMLAudioElement>();
/** Plays (or, pressed again while playing, stops) a sound. */
export async function playSound(id: string, volume = 1) {
  const cur = playing.get(id);
  if (cur && !cur.paused) { cur.pause(); playing.delete(id); return; }
  const blob = await getSound(id);
  if (!blob) throw new Error('That sound isn\'t saved in this browser. Add it again in the editor on this PC.');
  const a = new Audio(URL.createObjectURL(blob));
  a.volume = Math.max(0, Math.min(1, volume));
  playing.set(id, a);
  a.onended = () => { URL.revokeObjectURL(a.src); playing.delete(id); };
  try { await a.play(); } catch { throw new Error('Your browser blocked the sound. Click anywhere on the deck page on your PC once, then try again.'); }
}
