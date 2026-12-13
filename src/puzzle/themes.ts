// Gallery themes for the create page. The site owner manages them in Admin → Puzzles → Pictures: the whole
// list (themes, their order, colours and pictures) is saved on the puzzle server (/api/puzzle-gallery) and
// uploaded pictures are hosted there too. Until the first save, defaultGallery() is used: the built-in photo
// categories (picsum, src/puzzle/gallery.ts) plus empty holiday and fun themes.
// Picking a theme is the first step of making a puzzle, so each one has a cover, a colour and a line about it.
import { useSyncExternalStore } from 'react';
import { GALLERY_CATEGORIES, galleryPhoto } from './gallery';
import { PUZZLE_API } from './api';

export type ThemeGroup = 'seasonal' | 'photos' | 'fun';
export interface Credit { name: string; url: string | null }
/** A picture as stored: an upload on the puzzle server, or a picsum photo. */
export interface PicData { id: string; kind: 'up' | 'picsum'; w: number; h: number; credit: Credit | null; gif?: boolean }
export interface ThemeData {
  key: string; label: string; emoji: string; blurb: string; group: ThemeGroup; accent: string;
  /** Holidays: a built-in holiday key (see HOLIDAYS) or a fixed 'MM-DD' date. */
  holiday: string | null;
  hidden?: boolean; pics: PicData[];
}
export interface GalleryData { themes: ThemeData[]; updatedAt?: number }

/** One gallery picture, ready to show. */
export interface Pic { key: string; id: string; kind: PicData['kind']; author: string; url: string | null; width: number; height: number; thumb: string; gif: boolean; full: (w: number) => string; data: PicData }
export interface Theme extends Omit<ThemeData, 'pics'> { pics: Pic[]; next?: (from: Date) => Date }

export function toPic(p: PicData): Pic {
  if (p.kind === 'picsum') {
    const g = galleryPhoto(p.id);
    const credit = p.credit || { name: g.author, url: g.url };
    return {
      key: 'p' + p.id, id: p.id, kind: p.kind, author: credit.name, url: credit.url, width: p.w || g.width, height: p.h || g.height, gif: false, data: p,
      thumb: `https://picsum.photos/id/${p.id}/360/240`,
      full: w => `https://picsum.photos/id/${p.id}/${w}/${Math.round(w * (p.h || g.height) / (p.w || g.width))}`,
    };
  }
  const base = `${PUZZLE_API}/api/puzzles/gallery/`;
  return {
    key: 'u' + p.id, id: p.id, kind: p.kind, author: p.credit?.name || '', url: p.credit?.url || null, width: p.w, height: p.h, gif: !!p.gif, data: p,
    thumb: `${base}t/${p.id}.jpg`, full: () => `${base}${p.id}.${p.gif ? 'gif' : 'jpg'}`,
  };
}

// ── Holiday dates ───────────────────────────────────────────────────────────
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d);
/** Gregorian Easter Sunday (anonymous algorithm). */
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), dd = ((h + l - 7 * m + 114) % 31) + 1;
  return day(y, month, dd);
}
/** US Thanksgiving: 4th Thursday of November. */
function thanksgiving(y: number) { const first = day(y, 11, 1).getDay(); return day(y, 11, 1 + ((4 - first + 7) % 7) + 21); }
/** Next occurrence of a yearly date, counting the day itself (and the day after, so it stays featured on the day). */
const yearly = (f: (y: number) => Date) => (from: Date) => {
  const today = day(from.getFullYear(), from.getMonth() + 1, from.getDate());
  const yesterday = new Date(today.getTime() - 86400000);
  const d = f(from.getFullYear());
  return d >= yesterday ? d : f(from.getFullYear() + 1);
};
export const HOLIDAYS: { key: string; label: string; when: string; date: (y: number) => Date }[] = [
  { key: 'newyear', label: 'New Year', when: '1 January', date: y => day(y, 1, 1) },
  { key: 'valentine', label: "Valentine's Day", when: '14 February', date: y => day(y, 2, 14) },
  { key: 'stpatrick', label: "St Patrick's Day", when: '17 March', date: y => day(y, 3, 17) },
  { key: 'easter', label: 'Easter', when: 'Easter Sunday', date: easter },
  { key: 'halloween', label: 'Halloween', when: '31 October', date: y => day(y, 10, 31) },
  { key: 'thanksgiving', label: 'Thanksgiving', when: '4th Thursday of November', date: thanksgiving },
  { key: 'christmas', label: 'Christmas', when: '25 December', date: y => day(y, 12, 25) },
];
function holidayNext(h: string | null) {
  if (!h) return undefined;
  const known = HOLIDAYS.find(x => x.key === h);
  if (known) return yearly(known.date);
  const m = /^(\d{2})-(\d{2})$/.exec(h);
  return m ? yearly(y => day(y, +m[1], +m[2])) : undefined;
}

// ── Defaults (until the owner saves a gallery) ─────────────────────────────
const PHOTO_META: Record<string, { emoji: string; accent: string; blurb: string }> = {
  nature: { emoji: '🏔️', accent: '#4cbf73', blurb: 'Mountains, forests and wide open skies.' },
  water: { emoji: '🌊', accent: '#3aa0ff', blurb: 'Coasts, lakes and waterfalls. Lots of tricky blues.' },
  animals: { emoji: '🦊', accent: '#f2a541', blurb: 'Furry, feathered and scaly friends.' },
  city: { emoji: '🏙️', accent: '#9b8cff', blurb: 'Streets, skylines and buildings with sharp lines.' },
  road: { emoji: '🛣️', accent: '#c9a36b', blurb: 'Roads, rails and places to go.' },
  food: { emoji: '🍕', accent: '#ff7058', blurb: 'Snacks, drinks and tasty colours.' },
  plants: { emoji: '🌸', accent: '#ff7ab8', blurb: 'Flowers, leaves and gardens up close.' },
  things: { emoji: '🎸', accent: '#c7a6ff', blurb: 'Everyday objects, gadgets and bits and bobs.' },
};
const SHELLS: Omit<ThemeData, 'pics'>[] = [
  { key: 'christmas', label: 'Christmas', emoji: '🎄', group: 'seasonal', accent: '#e2453c', blurb: 'Snow, lights and Christmas cheer.', holiday: 'christmas' },
  { key: 'newyear', label: 'New Year', emoji: '🎆', group: 'seasonal', accent: '#ffd23f', blurb: 'Fireworks and a fresh start.', holiday: 'newyear' },
  { key: 'valentine', label: "Valentine's", emoji: '💘', group: 'seasonal', accent: '#ff4f8b', blurb: 'Hearts, roses and sweet things.', holiday: 'valentine' },
  { key: 'stpatrick', label: "St Patrick's", emoji: '☘️', group: 'seasonal', accent: '#3ccf6e', blurb: 'Shamrocks, green and a little luck.', holiday: 'stpatrick' },
  { key: 'easter', label: 'Easter', emoji: '🐣', group: 'seasonal', accent: '#b38cff', blurb: 'Chicks, bunnies and spring flowers.', holiday: 'easter' },
  { key: 'halloween', label: 'Halloween', emoji: '🎃', group: 'seasonal', accent: '#ff7a1a', blurb: 'Pumpkins, ghosts and spooky nights.', holiday: 'halloween' },
  { key: 'thanksgiving', label: 'Thanksgiving', emoji: '🦃', group: 'seasonal', accent: '#d9822b', blurb: 'Harvests, feasts and autumn colours.', holiday: 'thanksgiving' },
  { key: 'fun', label: 'Fun & cartoons', emoji: '🎪', group: 'fun', accent: '#ff5fd2', blurb: 'Cartoons, drawings and silly stuff.', holiday: null },
  { key: 'art', label: 'Famous art', emoji: '🎨', group: 'fun', accent: '#6c8cff', blurb: 'Paintings and posters. Real puzzle classics.', holiday: null },
];
export function defaultGallery(): GalleryData {
  return {
    themes: [
      ...SHELLS.map(t => ({ ...t, pics: [] })),
      ...GALLERY_CATEGORIES.map(g => ({
        key: g.key, label: g.label, group: 'photos' as const, holiday: null,
        ...(PHOTO_META[g.key] || { emoji: '📷', accent: '#fb7c37', blurb: '' }),
        pics: g.ids.map(id => { const p = galleryPhoto(id); return { id, kind: 'picsum' as const, w: p.width, h: p.height, credit: null }; }),
      })),
    ],
  };
}

export function buildThemes(g: GalleryData, all = false): Theme[] {
  return g.themes
    .filter(t => all || (!t.hidden && t.pics.length))
    .map(t => ({ ...t, pics: t.pics.map(toPic), next: t.group === 'seasonal' ? holidayNext(t.holiday) : undefined }));
}

// ── Live gallery (fetched once per page load) ──────────────────────────────
let data: GalleryData | null = null;
let fallback: GalleryData | null = null;
let state: 'idle' | 'loading' | 'ready' = 'idle';
const listeners = new Set<() => void>();
let snap = { data: null as GalleryData | null, ready: false };
const notify = () => { snap = { data, ready: state === 'ready' }; listeners.forEach(l => l()); };
function load() {
  if (state !== 'idle') return;
  state = 'loading';
  fetch(PUZZLE_API + '/api/puzzle-gallery').then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(d => { data = d.gallery || null; state = 'ready'; notify(); })
    .catch(() => { state = 'ready'; notify(); });
}
/** After the owner saves in the admin panel. */
export function setGalleryCache(g: GalleryData) { data = g; state = 'ready'; notify(); }
/** The gallery as the owner set it up (or the defaults), and whether it has loaded. */
export function useGallery() {
  load();
  const s = useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, () => snap);
  return { gallery: s.data || (fallback ??= defaultGallery()), saved: !!s.data, ready: s.ready };
}

export const daysUntil = (d: Date, from = new Date()) =>
  Math.round((day(d.getFullYear(), d.getMonth() + 1, d.getDate()).getTime() - day(from.getFullYear(), from.getMonth() + 1, from.getDate()).getTime()) / 86400000);

/** Holidays sorted by how soon they come round; the first one is "featured" when it's within 45 days. */
export function seasonal(themes: Theme[], from = new Date()) {
  const list = themes.filter(t => t.next).map(t => ({ theme: t, days: daysUntil(t.next!(from), from) })).sort((a, b) => a.days - b.days);
  return { list, featured: list[0] && list[0].days <= 45 ? list[0] : null };
}
