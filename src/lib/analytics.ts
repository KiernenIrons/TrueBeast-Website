/**
 * TrueBeast Analytics (v2)
 * ========================
 * First-party analytics written straight to Firestore (`analytics` collection,
 * one doc per event). The admin panel's Analytics tab reads these, rolls each
 * finished day up into `analyticsDaily/{YYYY-MM-DD}` and charts the result.
 *
 * Tracked automatically (see `initAnalytics`, called once from main.tsx, and
 * `trackPageView`, called by App on every route change):
 *   page_view      every page, including in-app navigation
 *   time_on_page   seconds the page was actually visible
 *   click          anything with data-track="label"
 *   outbound       links to other sites (label = host + path)
 *   js_error       uncaught errors (max 3 per page, own scripts only)
 *
 * Fire your own:  track('add_to_cart', { item: 'hoodie', value: 2 })
 *
 * Who: a random visitor ID (localStorage) and a session ID that ends after
 * 30 minutes idle. No names, emails or IPs are stored; the country comes from
 * Cloudflare's /cdn-cgi/trace (truebeast.io sits behind Cloudflare).
 * Bots, headless browsers (including our own link-preview screenshotter),
 * /admin, /overlay and browsers that opted out (admin panel toggle) are skipped.
 *
 * Every field written must be allowed by `match /analytics/{eventId}` in firestore.rules.
 */

import { collection, addDoc } from 'firebase/firestore';
import { getFirestoreDb } from '@/lib/firebase';

export const ANALYTICS_OPTOUT_KEY = 'tb-analytics-optout';
const VID_KEY = 'tb_vid';
const SESSION_KEY = 'tb_session';
const COUNTRY_KEY = 'tb_country';
const SESSION_IDLE_MS = 30 * 60 * 1000;
const SKIP_PATHS = [/^\/admin/, /^\/overlay\//, /^\/rec\//];
const BOT_UA = /bot|crawl|spider|slurp|headless|lighthouse|prerender|preview|facebookexternalhit|embedly|discordbot|whatsapp|telegram/i;

export type TrackData = {
  label?: string;
  item?: string;
  value?: number;
  seconds?: number;
  title?: string;
};

// ---------------------------------------------------------------------------
// Visitor / session identity
// ---------------------------------------------------------------------------

function rid(): string {
  const b = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(b, (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 14);
}

function store(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

let newVisitor = false;
function visitorId(): string {
  const ls = store();
  let v = ls?.getItem(VID_KEY);
  if (!v) {
    v = rid();
    newVisitor = true;
    ls?.setItem(VID_KEY, v);
  }
  return v;
}

/** Same session across tabs until 30 minutes without activity. */
let sessionIsNew = false;
function sessionId(): string {
  const ls = store();
  const now = Date.now();
  try {
    const s = JSON.parse(ls?.getItem(SESSION_KEY) || 'null') as { id: string; last: number } | null;
    if (s && now - s.last < SESSION_IDLE_MS) {
      ls?.setItem(SESSION_KEY, JSON.stringify({ id: s.id, last: now }));
      return s.id;
    }
  } catch { /* new session */ }
  const id = rid();
  sessionIsNew = true;
  ls?.setItem(SESSION_KEY, JSON.stringify({ id, last: now }));
  return id;
}

// ---------------------------------------------------------------------------
// Device details (also used by the dashboard to read old events)
// ---------------------------------------------------------------------------

export function parseUA(ua: string, width?: number): { device: string; browser: string; os: string } {
  const device = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)
    ? 'Tablet'
    : /Mobi|iPhone|iPod|Android|IEMobile|Opera Mini/i.test(ua) || (width !== undefined && width < 700)
      ? 'Mobile'
      : 'Desktop';
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome|CriOS/.test(ua) ? 'Chrome'
    : /Safari/.test(ua) ? 'Safari'
    : 'Other';
  const os = /Windows/.test(ua) ? 'Windows'
    : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Android/.test(ua) ? 'Android'
    : /CrOS/.test(ua) ? 'ChromeOS'
    : /Linux/.test(ua) ? 'Linux'
    : 'Other';
  return { device, browser, os };
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let enabled = false;
let vid = '';
let country = '';
let signedIn = false;
let currentPage = '';
let pageViewsThisSession = 0;
let visibleSince = 0;
let visibleMs = 0;
let errorsThisPage = 0;
const queue: Record<string, unknown>[] = [];
let countryReady: Promise<void> | null = null;

function isOptedOut(): boolean {
  return store()?.getItem(ANALYTICS_OPTOUT_KEY) === '1';
}

function shouldSkipPath(path: string): boolean {
  return SKIP_PATHS.some((re) => re.test(path));
}

function utcDay(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function clip(s: unknown, n: number): string {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

// On localhost events are only logged (window.__tbEvents), never saved.
const LOCAL = typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);

function send(evt: Record<string, unknown>) {
  if (LOCAL) {
    const w = window as unknown as { __tbEvents?: unknown[] };
    (w.__tbEvents ??= []).push(evt);
    console.debug('[analytics]', evt.type, evt);
    return;
  }
  const db = getFirestoreDb();
  if (!db) return;
  addDoc(collection(db, 'analytics'), evt).catch((err: { code?: string }) => {
    if (err?.code === 'permission-denied' && import.meta.env.DEV) {
      console.warn('[analytics] Firestore rejected an event; check firestore.rules', evt);
    }
  });
}

function flush() {
  while (queue.length) {
    const evt = queue.shift()!;
    if (country) evt.country = country;
    send(evt);
  }
}

/** Record one event. Safe to call before init or when tracking is off (it is then dropped). */
export function track(type: string, data: TrackData = {}, page = currentPage || window.location.pathname, extra?: Record<string, unknown>): void {
  if (!enabled || shouldSkipPath(page)) return;
  const ua = navigator.userAgent;
  const { device, browser, os } = parseUA(ua, window.innerWidth);
  const evt: Record<string, unknown> = {
    v: 2,
    type: clip(type, 40),
    page: clip(page, 200) || '/',
    ts: new Date().toISOString(),
    day: utcDay(),
    sid: sessionId(),
    vid,
    device,
    browser,
    os,
    lang: clip(navigator.language || '', 12),
    theme: document.documentElement.classList.contains('light') ? 'light' : 'dark',
    signedIn,
  };
  if (data.label) evt.label = clip(data.label, 150);
  if (data.item) evt.item = clip(data.item, 100);
  if (data.title) evt.title = clip(data.title, 150);
  if (typeof data.value === 'number' && Number.isFinite(data.value)) evt.value = Math.round(data.value * 100) / 100;
  if (typeof data.seconds === 'number' && Number.isFinite(data.seconds)) evt.seconds = Math.max(0, Math.min(Math.round(data.seconds), 6 * 3600));
  if (extra) Object.assign(evt, extra);

  queue.push(evt);
  // Give the Cloudflare country lookup a moment on the first event, then send.
  if (countryReady) countryReady.then(flush); else flush();
}

// ---------------------------------------------------------------------------
// Page views + visible time
// ---------------------------------------------------------------------------

function sendTimeOnPage() {
  if (!currentPage) return;
  if (visibleSince) visibleMs += Date.now() - visibleSince;
  visibleSince = document.visibilityState === 'visible' ? Date.now() : 0;
  const seconds = Math.round(visibleMs / 1000);
  visibleMs = 0;
  if (seconds >= 1) track('time_on_page', { seconds }, currentPage);
}

function externalReferrer(): string {
  try {
    if (!document.referrer) return '';
    const u = new URL(document.referrer);
    if (u.hostname === window.location.hostname) return '';
    return clip(u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname : ''), 150);
  } catch { return ''; }
}

/** Call on every route change (App does this). */
export function trackPageView(rawPath: string): void {
  if (!enabled) return;
  const path = rawPath.replace(/\/+$/, '') || '/';
  if (path === currentPage) return;
  sendTimeOnPage();
  currentPage = path;
  errorsThisPage = 0;
  visibleMs = 0;
  visibleSince = document.visibilityState === 'visible' ? Date.now() : 0;
  if (shouldSkipPath(path)) return;

  sessionId(); // starts a new session if this is one (sets sessionIsNew)
  const first = pageViewsThisSession === 0;
  pageViewsThisSession++;
  const extra: Record<string, unknown> = {};
  if (first && sessionIsNew) {
    const ref = externalReferrer();
    const params = new URLSearchParams(window.location.search);
    const src = params.get('utm_source') || params.get('ref') || params.get('source');
    if (ref) extra.ref = ref;
    if (src) extra.src = clip(src, 60);
    extra.entry = true;
  }
  if (first && newVisitor) extra.nv = true;
  // The page sets its title a moment after the route changes.
  window.setTimeout(() => {
    track('page_view', { title: document.title.replace(/\s*[|·]\s*TrueBeast.*$/i, '') }, path, extra);
  }, 400);
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

/** Tell analytics whether someone is signed in (no ID is stored, only yes/no). */
export function setAnalyticsUser(isSignedIn: boolean) {
  signedIn = isSignedIn;
}

export function setAnalyticsOptOut(out: boolean) {
  const ls = store();
  if (out) ls?.setItem(ANALYTICS_OPTOUT_KEY, '1'); else ls?.setItem(ANALYTICS_OPTOUT_KEY, '0');
  enabled = !out && !isBot();
}

export function isAnalyticsOptedOut(): boolean {
  return isOptedOut();
}

function isBot(): boolean {
  return navigator.webdriver === true || BOT_UA.test(navigator.userAgent);
}

let booted = false;
export function initAnalytics(): void {
  if (booted || typeof window === 'undefined') return;
  booted = true;
  if (isBot() || isOptedOut()) return;
  enabled = true;
  vid = visitorId();

  // Country from Cloudflare (same origin, free, no cookies). Cached per tab.
  const cached = sessionStorage.getItem(COUNTRY_KEY);
  if (cached) country = cached;
  else if (/truebeast\.io$/.test(window.location.hostname)) {
    countryReady = Promise.race([
      fetch('/cdn-cgi/trace', { cache: 'no-store' })
        .then((r) => (r.ok ? r.text() : ''))
        .then((t) => {
          const m = /^loc=([A-Z]{2})$/m.exec(t);
          if (m && m[1] !== 'XX') { country = m[1]; sessionStorage.setItem(COUNTRY_KEY, country); }
        })
        .catch(() => {}),
      new Promise<void>((r) => setTimeout(r, 1500)),
    ]).then(() => { countryReady = null; });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sendTimeOnPage();
    else visibleSince = Date.now();
  });
  window.addEventListener('pagehide', () => sendTimeOnPage());

  // Clicks: [data-track] elements, plus every link to another site.
  document.addEventListener('click', (e) => {
    const target = e.target as Element | null;
    const tracked = target?.closest?.('[data-track]');
    if (tracked) {
      track('click', { label: tracked.getAttribute('data-track') || '', title: clip(tracked.textContent, 80) });
      return;
    }
    const a = target?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a) return;
    try {
      const u = new URL(a.href, window.location.href);
      if (!/^https?:$/.test(u.protocol) || u.hostname === window.location.hostname) return;
      track('outbound', { label: u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname : ''), title: clip(a.textContent, 80) });
    } catch { /* ignore */ }
  }, true);

  // Errors from our own code (not browser extensions), a few per page.
  const ownScript = (file?: string) => !file || file.startsWith(window.location.origin);
  const report = (msg: string) => {
    if (errorsThisPage >= 3 || !msg || /ResizeObserver loop|Script error\.?$/i.test(msg)) return;
    errorsThisPage++;
    track('js_error', { label: msg });
  };
  window.addEventListener('error', (e) => { if (ownScript(e.filename)) report(clip(e.message, 150)); });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { message?: string } | string | undefined;
    const msg = typeof r === 'string' ? r : r?.message || '';
    if (/permission|network|offline|Failed to fetch|aborted/i.test(msg)) return; // expected noise
    report(clip(msg, 150));
  });
}

export const TBAnalytics = { track, trackPageView, initAnalytics };
export default TBAnalytics;
