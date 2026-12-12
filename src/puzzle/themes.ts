// Gallery themes for the create page: photo categories (picsum, src/puzzle/gallery.ts), holidays and fun/art
// (public-domain and CC0 pictures hosted in public/puzzle-art, listed in src/puzzle/galleryArt.ts).
// Picking a theme is the first step of making a puzzle, so each one has a cover, a colour and a line about it.
import { GALLERY_CATEGORIES, galleryPhoto } from './gallery';
import { ART, ART_THEMES } from './galleryArt';

export type ThemeGroup = 'seasonal' | 'photos' | 'fun';
export interface Theme {
  key: string; label: string; emoji: string; blurb: string; group: ThemeGroup; accent: string; ids: string[];
  /** Holidays: the next date it falls on, on or after `from`. */
  next?: (from: Date) => Date;
}
/** One gallery picture, photo or artwork. */
export interface Pic { id: string; author: string; width: number; height: number; url: string; title?: string; thumb: string; art: boolean; full: (w: number) => string }

export function pic(id: string): Pic {
  const a = ART[id];
  if (a) {
    const [author, width, height, url, title] = a;
    return { id, author, width, height, url, title, art: true, thumb: `/puzzle-art/t/${id}.jpg`, full: () => `/puzzle-art/${id}.jpg` };
  }
  const p = galleryPhoto(id);
  return {
    ...p, art: false, thumb: `https://picsum.photos/id/${id}/360/240`,
    full: w => `https://picsum.photos/id/${id}/${w}/${Math.round(w * p.height / p.width)}`,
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

const ART_META: Omit<Theme, 'ids'>[] = [
  { key: 'christmas', label: 'Christmas', emoji: '🎄', group: 'seasonal', accent: '#e2453c', blurb: 'Snowy villages, Santa and old Christmas postcards.', next: yearly(y => day(y, 12, 25)) },
  { key: 'newyear', label: 'New Year', emoji: '🎆', group: 'seasonal', accent: '#ffd23f', blurb: 'Vintage New Year cards for a fresh start.', next: yearly(y => day(y, 1, 1)) },
  { key: 'valentine', label: "Valentine's", emoji: '💘', group: 'seasonal', accent: '#ff4f8b', blurb: 'Hearts, cupids and sweet old valentines.', next: yearly(y => day(y, 2, 14)) },
  { key: 'stpatrick', label: "St Patrick's", emoji: '☘️', group: 'seasonal', accent: '#3ccf6e', blurb: 'Shamrocks, green and a little luck.', next: yearly(y => day(y, 3, 17)) },
  { key: 'easter', label: 'Easter', emoji: '🐣', group: 'seasonal', accent: '#b38cff', blurb: 'Chicks, bunnies and spring flowers.', next: yearly(easter) },
  { key: 'halloween', label: 'Halloween', emoji: '🎃', group: 'seasonal', accent: '#ff7a1a', blurb: 'Witches, black cats and grinning pumpkins.', next: yearly(y => day(y, 10, 31)) },
  { key: 'thanksgiving', label: 'Thanksgiving', emoji: '🦃', group: 'seasonal', accent: '#d9822b', blurb: 'Turkeys, harvests and autumn colours.', next: yearly(thanksgiving) },
  { key: 'fun', label: 'Fun & cartoons', emoji: '🎪', group: 'fun', accent: '#ff5fd2', blurb: 'Cartoon cats, circus posters and storybook pictures.' },
  { key: 'art', label: 'Famous art', emoji: '🎨', group: 'fun', accent: '#6c8cff', blurb: 'Van Gogh, Monet, Hokusai and more. Real puzzle classics.' },
];

export const THEMES: Theme[] = [
  ...ART_META.filter(t => ART_THEMES[t.key]?.length).map(t => ({ ...t, ids: ART_THEMES[t.key] })),
  ...GALLERY_CATEGORIES.map(g => ({ key: g.key, label: g.label, group: 'photos' as const, ids: g.ids, ...(PHOTO_META[g.key] || { emoji: '📷', accent: '#fb7c37', blurb: '' }) })),
];
export const THEME_MAP = new Map(THEMES.map(t => [t.key, t]));
export const ALL_IDS = [...new Set(THEMES.flatMap(t => t.ids))];

export const daysUntil = (d: Date, from = new Date()) =>
  Math.round((day(d.getFullYear(), d.getMonth() + 1, d.getDate()).getTime() - day(from.getFullYear(), from.getMonth() + 1, from.getDate()).getTime()) / 86400000);

/** Holidays sorted by how soon they come round; the first one is "featured" when it's within 45 days. */
export function seasonal(from = new Date()) {
  const list = THEMES.filter(t => t.next).map(t => ({ theme: t, days: daysUntil(t.next!(from), from) })).sort((a, b) => a.days - b.days);
  return { list, featured: list[0] && list[0].days <= 45 ? list[0] : null };
}
