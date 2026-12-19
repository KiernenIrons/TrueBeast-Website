/**
 * Analytics reading side (admin only).
 *
 * Raw events live in `analytics` (see src/lib/analytics.ts). Reading weeks of
 * raw events on every visit would be slow and costly, so each finished UTC day
 * is summarised once into `analyticsDaily/{YYYY-MM-DD}` by whoever opens the
 * dashboard first, and only today's events are read raw. Old events from the
 * previous tracker (no vid/device fields) are summarised too.
 */

import {
  collection, doc, documentId, getDocs, limit, orderBy, query, setDoc, startAfter, where,
  type QueryDocumentSnapshot, type DocumentData, type Query, type QuerySnapshot,
} from 'firebase/firestore';
import { getFirestoreDb } from '@/lib/firebase';
import { parseUA } from '@/lib/analytics';

export type Counts = Record<string, number>;

export interface DayStats {
  day: string;
  views: number;
  sessions: number;
  visitors: number;
  newVisitors: number;
  bounces: number;
  engagedSeconds: number;
  signedInViews: number;
  pages: Counts;
  pageSeconds: Counts;
  entries: Counts;
  sources: Counts;
  referrers: Counts;
  countries: Counts;
  devices: Counts;
  browsers: Counts;
  os: Counts;
  themes: Counts;
  clicks: Counts;
  outbound: Counts;
  events: Counts;
  /** `${type}|${item}` for item-level events (merch_view|hoodie, add_to_cart|hoodie, ...) */
  items: Counts;
  /** checkout_start value per currency */
  checkoutValue: Counts;
  ticketCategories: Counts;
  /** `${type}|${label}` for the feature events (FEATURES): what people convert, download, make… */
  features: Counts;
  errors: Counts;
  hours: number[];
  vids: string[];
  v: number;
}

export type RawEvent = Record<string, any> & { type: string; ts: string; page?: string };

// 3 (Dec 2026): adds `features`. Bumping makes the dashboard re-summarise saved days once.
const SUMMARY_VERSION = 3;

/**
 * Things people do on the site, beyond page views. Each is sent with track(type, { label })
 * where the feature happens; the dashboard's "What people did" card lists them.
 * Add new ones here (and track() them where they happen).
 */
export const FEATURES: Record<string, string> = {
  file_convert: 'Files converted',
  yt_download: 'YouTube downloads',
  puzzle_create: 'Puzzles made',
  puzzle_finish: 'Puzzles finished (per player there)',
  meet_create: 'Meet schedules made',
  twitch_connect: 'Twitch connected (supporter perks)',
  ticket_submit: 'Support tickets sent',
  review_submit: 'Reviews left',
  sign_up: 'New accounts',
  order_track: 'Parcel tracking lookups',
  deck_setup: 'Decks set up (PCs)',
  deck_pair: 'Deck devices paired',
};

/**
 * Pages with an ID in the address (one puzzle room, one Meet event…) grouped into one row,
 * so a busy day of puzzle rooms doesn't push the real pages off the list.
 */
export function pageGroup(path: string): string {
  const rules: [RegExp, string][] = [
    [/^\/games\/puzzles\/groups\/[^/]+$/, 'Puzzle groups (each group)'],
    [/^\/games\/puzzles\/(?!new$|groups$)[^/]+$/, 'Puzzle rooms (each room)'],
    [/^\/meet\/[^/]+$/, 'Meet events (each event)'],
    [/^\/cards\/u\/[^/]+$/, 'Card profiles (each profile)'],
  ];
  for (const [re, name] of rules) if (re.test(path)) return name;
  return path;
}
/** Counts keyed by page path, regrouped with pageGroup. */
export function groupPages(c: Counts): Counts {
  const out: Counts = {};
  for (const [k, v] of Object.entries(c || {})) { const g = pageGroup(k); out[g] = (out[g] || 0) + v; }
  return out;
}
const PAGE = 5000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function utcDay(d: Date | number = new Date()): string {
  return new Date(d).toISOString().slice(0, 10);
}
export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return utcDay(d);
}
export function daysBetween(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end && out.length < 3000; d = addDays(d, 1)) out.push(d);
  return out;
}

function inc(map: Counts, key: string | undefined | null, by = 1) {
  let k = String(key ?? '').trim().slice(0, 140) || '(none)';
  // Firestore reserves __name__ style keys.
  if (/^__.*__$/.test(k)) k = k.slice(2, -2) || '(none)';
  map[k] = (map[k] || 0) + by;
}

function topN(map: Counts, n: number): Counts {
  const entries = Object.entries(map);
  if (entries.length <= n) return map;
  entries.sort((a, b) => b[1] - a[1]);
  const kept = Object.fromEntries(entries.slice(0, n));
  const rest = entries.slice(n).reduce((s, [, v]) => s + v, 0);
  if (rest) kept['(other)'] = (kept['(other)'] || 0) + rest;
  return kept;
}

/** Turn a referrer host into a friendly source name. */
export function sourceName(ref?: string, src?: string): string {
  if (src) {
    const s = src.toLowerCase();
    const named = sourceName(s.includes('.') ? s : s + '.com');
    return named === s + '.com' ? src : named;
  }
  if (!ref) return 'Direct';
  const h = ref.toLowerCase().split('/')[0];
  const rules: [RegExp, string][] = [
    [/(^|\.)google\./, 'Google'], [/(^|\.)bing\.com$/, 'Bing'], [/duckduckgo\.com$/, 'DuckDuckGo'],
    [/(^|\.)yahoo\./, 'Yahoo'], [/(^|\.)discord(app)?\.(com|gg)$/, 'Discord'],
    [/(^|\.)youtube\.com$|^youtu\.be$/, 'YouTube'], [/(^|\.)twitch\.tv$/, 'Twitch'],
    [/^t\.co$|(^|\.)twitter\.com$|(^|\.)x\.com$/, 'X / Twitter'], [/(^|\.)reddit\.com$/, 'Reddit'],
    [/(^|\.)facebook\.com$|^fb\.me$|^l\.facebook\.com$/, 'Facebook'], [/(^|\.)instagram\.com$/, 'Instagram'],
    [/(^|\.)tiktok\.com$/, 'TikTok'], [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'LinkedIn'],
    [/(^|\.)github\.com$/, 'GitHub'], [/(^|\.)shopify\.com$|myshopify\.com$/, 'Shopify'],
    [/(^|\.)chatgpt\.com$|openai\.com$/, 'ChatGPT'], [/(^|\.)claude\.ai$/, 'Claude'],
  ];
  for (const [re, name] of rules) if (re.test(h)) return name;
  return h;
}

export function emptyStats(day: string): DayStats {
  return {
    day, views: 0, sessions: 0, visitors: 0, newVisitors: 0, bounces: 0, engagedSeconds: 0, signedInViews: 0,
    pages: {}, pageSeconds: {}, entries: {}, sources: {}, referrers: {}, countries: {}, devices: {}, browsers: {},
    os: {}, themes: {}, clicks: {}, outbound: {}, events: {}, items: {}, checkoutValue: {}, ticketCategories: {},
    features: {}, errors: {}, hours: Array(24).fill(0), vids: [], v: SUMMARY_VERSION,
  };
}

// ---------------------------------------------------------------------------
// Summarise raw events into one DayStats
// ---------------------------------------------------------------------------

const ITEM_EVENTS = new Set(['merch_view', 'add_to_cart', 'checkout_start']);

export function summarise(day: string, events: RawEvent[]): DayStats {
  const s = emptyStats(day);
  const sorted = [...events].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  const sessions = new Map<string, { views: number; first?: RawEvent }>();
  const visitors = new Set<string>();
  const newVids = new Set<string>();

  for (const e of sorted) {
    const sid = String(e.sid || e.sessionId || '');
    const vid = String(e.vid || sid);
    const page = String(e.page || '/').replace(/\/+$/, '') || '/';
    if (!e.type || page.startsWith('/admin')) continue;
    inc(s.events, e.type);

    switch (e.type) {
      case 'page_view': {
        s.views++;
        inc(s.pages, page);
        if (e.signedIn) s.signedInViews++;
        const h = new Date(e.ts).getUTCHours();
        if (h >= 0 && h < 24) s.hours[h]++;
        if (vid) visitors.add(vid);
        if (e.nv && vid) newVids.add(vid);
        if (sid) {
          const ses = sessions.get(sid) ?? { views: 0 };
          ses.views++;
          if (!ses.first) ses.first = e;
          sessions.set(sid, ses);
        }
        break;
      }
      case 'time_on_page': {
        const sec = Math.min(Number(e.seconds) || 0, 3 * 3600);
        s.engagedSeconds += sec;
        inc(s.pageSeconds, page, sec);
        break;
      }
      case 'click': inc(s.clicks, e.label || e.text || 'unknown'); break;
      case 'outbound': inc(s.outbound, e.label || 'unknown'); break;
      case 'js_error': inc(s.errors, `${e.label || 'Unknown error'} (${page})`); break;
      case 'ticket_submit': inc(s.ticketCategories, e.label || 'Other'); break;
      default: break;
    }
    if (FEATURES[e.type]) inc(s.features, `${e.type}|${String(e.label || '').slice(0, 80)}`);
    if (ITEM_EVENTS.has(e.type)) {
      for (const item of String(e.item || '').split(',').filter(Boolean)) {
        inc(s.items, `${e.type}|${item}`, e.type === 'add_to_cart' ? Number(e.value) || 1 : 1);
      }
      if (e.type === 'checkout_start' && typeof e.value === 'number') inc(s.checkoutValue, e.label || 'USD', e.value);
    }
  }

  // Per-session facts come from the session's first page view.
  for (const ses of sessions.values()) {
    s.sessions++;
    if (ses.views === 1) s.bounces++;
    const f = ses.first;
    if (!f) continue;
    const page = String(f.page || '/').replace(/\/+$/, '') || '/';
    inc(s.entries, page);
    const ref = f.ref || (f.referrer ? safeHost(f.referrer) : '');
    inc(s.sources, sourceName(ref, f.src));
    if (ref) inc(s.referrers, ref);
    const ua = f.device ? null : parseUA(String(f.ua || ''));
    inc(s.devices, f.device || ua!.device);
    inc(s.browsers, f.browser || ua!.browser);
    inc(s.os, f.os || ua!.os);
    inc(s.countries, f.country || 'Unknown');
    if (f.theme) inc(s.themes, f.theme);
  }

  s.visitors = visitors.size;
  s.newVisitors = newVids.size;
  s.vids = [...visitors].slice(0, 20000);
  s.pages = topN(s.pages, 300);
  s.pageSeconds = topN(s.pageSeconds, 300);
  s.referrers = topN(s.referrers, 150);
  s.clicks = topN(s.clicks, 150);
  s.outbound = topN(s.outbound, 150);
  s.errors = topN(s.errors, 50);
  s.features = topN(s.features, 200);
  return s;
}

function safeHost(url: string): string {
  try {
    const u = new URL(url);
    if (/truebeast\.io$/.test(u.hostname) || u.hostname === 'localhost') return '';
    return u.hostname.replace(/^www\./, '');
  } catch { return ''; }
}

// ---------------------------------------------------------------------------
// Merge many days into one
// ---------------------------------------------------------------------------

export function mergeStats(days: DayStats[], label = 'range'): DayStats {
  const out = emptyStats(label);
  const vids = new Set<string>();
  let visitorFallback = 0;
  const countKeys = ['pages', 'pageSeconds', 'entries', 'sources', 'referrers', 'countries', 'devices', 'browsers',
    'os', 'themes', 'clicks', 'outbound', 'events', 'items', 'checkoutValue', 'ticketCategories', 'features', 'errors'] as const;
  for (const d of days) {
    out.views += d.views; out.sessions += d.sessions; out.newVisitors += d.newVisitors;
    out.bounces += d.bounces; out.engagedSeconds += d.engagedSeconds; out.signedInViews += d.signedInViews;
    for (const k of countKeys) for (const [key, v] of Object.entries(d[k] || {})) out[k][key] = (out[k][key] || 0) + v;
    (d.hours || []).forEach((v, i) => { out.hours[i] += v; });
    if (d.vids?.length) d.vids.forEach((v) => vids.add(v)); else visitorFallback += d.visitors;
  }
  out.visitors = vids.size + visitorFallback;
  return out;
}

// ---------------------------------------------------------------------------
// Firestore
// ---------------------------------------------------------------------------

async function fetchEvents(startISO: string, endISO: string, onProgress?: (n: number) => void): Promise<RawEvent[]> {
  const db = getFirestoreDb();
  if (!db) return [];
  const out: RawEvent[] = [];
  let last: QueryDocumentSnapshot<DocumentData> | null = null;
  for (;;) {
    const parts = [where('ts', '>=', startISO), where('ts', '<', endISO), orderBy('ts'), limit(PAGE)];
    const q: Query<DocumentData> = last ? query(collection(db, 'analytics'), ...parts, startAfter(last)) : query(collection(db, 'analytics'), ...parts);
    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    snap.docs.forEach((d) => out.push({ id: d.id, ...d.data() } as unknown as RawEvent));
    onProgress?.(out.length);
    if (snap.size < PAGE || out.length >= 400000) break;
    last = snap.docs[snap.docs.length - 1];
  }
  return out;
}

async function earliestEventDay(): Promise<string | null> {
  const db = getFirestoreDb();
  if (!db) return null;
  const snap = await getDocs(query(collection(db, 'analytics'), orderBy('ts'), limit(1)));
  const ts = snap.docs[0]?.data().ts;
  return typeof ts === 'string' && ts.length >= 10 ? ts.slice(0, 10) : null;
}

async function readSummaries(start: string, end: string): Promise<Map<string, DayStats>> {
  const db = getFirestoreDb();
  const map = new Map<string, DayStats>();
  if (!db) return map;
  const snap = await getDocs(query(collection(db, 'analyticsDaily'), where(documentId(), '>=', start), where(documentId(), '<=', end)));
  snap.docs.forEach((d) => {
    const data = d.data() as DayStats;
    if (data.v === SUMMARY_VERSION) map.set(d.id, { ...emptyStats(d.id), ...data });
  });
  return map;
}

export interface LoadResult {
  /** One entry per day in the range, oldest first. */
  days: DayStats[];
  /** Today's raw events, newest first (for the live feed). */
  today: RawEvent[];
  /** Set when daily summaries could not be saved (rules not published yet). */
  saveError?: string;
  firstDay: string | null;
}

/**
 * Stats for every UTC day from `start` to today. `start === null` means
 * "since the first event ever". Finished days are summarised once and saved.
 */
export async function loadAnalytics(start: string | null, onStatus?: (msg: string) => void): Promise<LoadResult> {
  const db = getFirestoreDb();
  const today = utcDay();
  const firstDay = await earliestEventDay().catch(() => null);
  let from = start ?? firstDay ?? today;
  if (firstDay && from < firstDay) from = firstDay;
  if (from > today) from = today;

  const days = daysBetween(from, today);
  let summariesBlocked = false;
  const saved = days.length > 1
    ? await readSummaries(from, addDays(today, -1)).catch(() => { summariesBlocked = true; return new Map<string, DayStats>(); })
    : new Map<string, DayStats>();

  // A day is "finished" an hour after it ends (late tabs still sending time-on-page).
  const finishedBefore = utcDay(Date.now() - 60 * 60 * 1000);
  const missing = days.filter((d) => d !== today && !saved.has(d));
  let saveError: string | undefined = summariesBlocked ? 'analyticsDaily is not readable yet' : undefined;

  if (missing.length) {
    onStatus?.(`Summarising ${missing.length} day${missing.length === 1 ? '' : 's'} of history…`);
    // Group missing days into runs so each run is one paged query.
    const runs: string[][] = [];
    for (const d of missing) {
      const run = runs[runs.length - 1];
      if (run && addDays(run[run.length - 1], 1) === d) run.push(d); else runs.push([d]);
    }
    for (const run of runs) {
      const events = await fetchEvents(`${run[0]}T00:00:00.000Z`, `${addDays(run[run.length - 1], 1)}T00:00:00.000Z`,
        (n) => onStatus?.(`Reading history… ${n.toLocaleString()} events`));
      const byDay = new Map<string, RawEvent[]>();
      for (const e of events) {
        const d = String(e.ts).slice(0, 10);
        (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(e);
      }
      for (const d of run) {
        const stats = summarise(d, byDay.get(d) ?? []);
        saved.set(d, stats);
        if (db && d < finishedBefore && !saveError) {
          await setDoc(doc(db, 'analyticsDaily', d), stats).catch((err: Error) => { saveError = err.message; });
        }
      }
    }
  }

  onStatus?.('Reading today…');
  const todayEvents = await fetchEvents(`${today}T00:00:00.000Z`, `${addDays(today, 1)}T00:00:00.000Z`);
  saved.set(today, summarise(today, todayEvents));

  return {
    days: days.map((d) => saved.get(d) ?? emptyStats(d)),
    today: todayEvents.sort((a, b) => String(b.ts).localeCompare(String(a.ts))),
    saveError,
    firstDay,
  };
}
