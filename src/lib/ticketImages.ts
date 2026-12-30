/**
 * Pictures on support tickets. The file goes to the bot's server
 * (discord-bot/ticket-images.js); the ticket or reply in Firestore only keeps
 * the returned names (`images`). Links are always built here from a checked
 * name, so a tampered ticket can't make the page load anything else.
 */
import { useCallback, useEffect, useRef, useState, type ClipboardEvent } from 'react';

const API = `${import.meta.env.VITE_RECORDER_API || 'https://truebeast-beast-bot.fly.dev'}/api/ticket-images`;

export const MAX_TICKET_IMAGES = 5;
const MAX_SOURCE_BYTES = 40 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const NAME_RE = /^[a-f0-9]{32}\.jpg$/;

export function imageNames(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string' && NAME_RE.test(n)).slice(0, MAX_TICKET_IMAGES) : [];
}

export const ticketImageUrl = (ticketId: string, name: string) => `${API}/${encodeURIComponent(ticketId)}/${name}`;

/** Redraw as a JPEG: smaller, and photo location data is dropped. */
async function toJpeg(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  try {
    // Limit by area, not width, so long phone screenshots stay readable.
    const scale = Math.min(1, 8000 / Math.max(bmp.width, bmp.height), Math.sqrt(6_000_000 / (bmp.width * bmp.height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.9, 0.75, 0.55]) {
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
      if (blob && blob.size <= MAX_UPLOAD_BYTES) return blob;
    }
    throw new Error('too big');
  } finally {
    bmp.close();
  }
}

export interface PickedImage {
  key: string;
  blob: Blob;
  preview: string;
  /** Set once uploaded, so trying again doesn't upload it twice. */
  uploaded?: { ticketId: string; name: string };
}

export function useTicketImages() {
  const [items, setItems] = useState<PickedImage[]>([]);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const itemsRef = useRef<PickedImage[]>([]);

  const commit = useCallback((next: PickedImage[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  useEffect(() => () => itemsRef.current.forEach((i) => URL.revokeObjectURL(i.preview)), []);

  const add = useCallback(async (files: File[]) => {
    if (!files.length) return;
    setError('');
    setAdding(true);
    let problem = '';
    for (const file of files) {
      if (itemsRef.current.length >= MAX_TICKET_IMAGES) {
        problem = `You can add up to ${MAX_TICKET_IMAGES} pictures per message.`;
        break;
      }
      try {
        if (file.size > MAX_SOURCE_BYTES) throw new Error('too big');
        const blob = await toJpeg(file);
        if (itemsRef.current.length >= MAX_TICKET_IMAGES) continue;
        commit([...itemsRef.current, { key: crypto.randomUUID(), blob, preview: URL.createObjectURL(blob) }]);
      } catch {
        problem = `Couldn't open "${file.name}". Try a PNG or JPG under 40 MB.`;
      }
    }
    setError(problem);
    setAdding(false);
  }, [commit]);

  const remove = useCallback((key: string) => {
    const gone = itemsRef.current.find((i) => i.key === key);
    if (gone) URL.revokeObjectURL(gone.preview);
    setError('');
    commit(itemsRef.current.filter((i) => i.key !== key));
  }, [commit]);

  const clear = useCallback(() => {
    itemsRef.current.forEach((i) => URL.revokeObjectURL(i.preview));
    setError('');
    commit([]);
  }, [commit]);

  /** Ctrl+V a screenshot anywhere in the form. Pasted text is left alone. */
  const onPaste = useCallback((e: ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
    if (!files.length || e.clipboardData.types.includes('text/plain')) return;
    e.preventDefault();
    void add(files);
  }, [add]);

  /** Uploads everything picked. Returns the names, or null (with `error` set) if any failed. */
  const upload = useCallback(async (ticketId: string): Promise<string[] | null> => {
    setError('');
    const names: string[] = [];
    for (const item of itemsRef.current) {
      if (item.uploaded?.ticketId !== ticketId) {
        try {
          const res = await fetch(`${API}/${encodeURIComponent(ticketId)}`, {
            method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: item.blob, signal: AbortSignal.timeout(60_000),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !NAME_RE.test(data.name)) throw new Error(data.error || '');
          item.uploaded = { ticketId, name: data.name };
        } catch (err) {
          const why = err instanceof Error && /^(Too many|That|This|Pictures)/.test(err.message) ? err.message : "Couldn't upload your pictures.";
          setError(`${why} Nothing was sent yet: try again, or remove the pictures and send without them.`);
          return null;
        }
      }
      names.push(item.uploaded!.name);
    }
    return names;
  }, []);

  return { items, error, adding, add, remove, clear, onPaste, upload };
}

export type TicketImagesState = ReturnType<typeof useTicketImages>;
