/**
 * Visitor language + currency (the flag menu in the top bar, LocaleMenu.tsx).
 *
 * Currency: prices come from Shopify in the store's currency (EUR). If the
 * store sells in the visitor's currency (Shopify → Settings → Markets), the
 * Storefront API is asked for that market (@inContext, see shopify.ts) and the
 * real local price is shown and charged. Otherwise the price is converted with
 * the day's ECB exchange rates (frankfurter.dev, cached a day) and shown as an
 * estimate ("≈"); the cart says what will actually be charged.
 *
 * Language: the site is written in English. Picking another language turns on
 * Google's website translator for this visitor (googtrans cookie + its
 * script, loaded only then) and reloads. Nothing is sent to Google for
 * visitors who stay on English.
 *
 * Stored per browser in localStorage `tb-locale`.
 */
import { useSyncExternalStore } from 'react';

export interface CurrencyDef { code: string; name: string; flag: string; country: string }

// flag = flagcdn.com code; country = the country Shopify is asked for.
export const CURRENCIES: CurrencyDef[] = [
  { code: 'EUR', name: 'Euro', flag: 'eu', country: 'IE' },
  { code: 'USD', name: 'US dollar', flag: 'us', country: 'US' },
  { code: 'GBP', name: 'British pound', flag: 'gb', country: 'GB' },
  { code: 'CAD', name: 'Canadian dollar', flag: 'ca', country: 'CA' },
  { code: 'AUD', name: 'Australian dollar', flag: 'au', country: 'AU' },
  { code: 'NZD', name: 'New Zealand dollar', flag: 'nz', country: 'NZ' },
  { code: 'CHF', name: 'Swiss franc', flag: 'ch', country: 'CH' },
  { code: 'SEK', name: 'Swedish krona', flag: 'se', country: 'SE' },
  { code: 'NOK', name: 'Norwegian krone', flag: 'no', country: 'NO' },
  { code: 'DKK', name: 'Danish krone', flag: 'dk', country: 'DK' },
  { code: 'PLN', name: 'Polish złoty', flag: 'pl', country: 'PL' },
  { code: 'CZK', name: 'Czech koruna', flag: 'cz', country: 'CZ' },
  { code: 'HUF', name: 'Hungarian forint', flag: 'hu', country: 'HU' },
  { code: 'RON', name: 'Romanian leu', flag: 'ro', country: 'RO' },
  { code: 'TRY', name: 'Turkish lira', flag: 'tr', country: 'TR' },
  { code: 'JPY', name: 'Japanese yen', flag: 'jp', country: 'JP' },
  { code: 'KRW', name: 'South Korean won', flag: 'kr', country: 'KR' },
  { code: 'INR', name: 'Indian rupee', flag: 'in', country: 'IN' },
  { code: 'SGD', name: 'Singapore dollar', flag: 'sg', country: 'SG' },
  { code: 'HKD', name: 'Hong Kong dollar', flag: 'hk', country: 'HK' },
  { code: 'PHP', name: 'Philippine peso', flag: 'ph', country: 'PH' },
  { code: 'BRL', name: 'Brazilian real', flag: 'br', country: 'BR' },
  { code: 'MXN', name: 'Mexican peso', flag: 'mx', country: 'MX' },
  { code: 'ZAR', name: 'South African rand', flag: 'za', country: 'ZA' },
  { code: 'ILS', name: 'Israeli shekel', flag: 'il', country: 'IL' },
];

export interface LanguageDef { code: string; name: string; flag: string }
export const LANGUAGES: LanguageDef[] = [
  { code: 'en', name: 'English', flag: 'gb' },
  { code: 'es', name: 'Español', flag: 'es' },
  { code: 'fr', name: 'Français', flag: 'fr' },
  { code: 'de', name: 'Deutsch', flag: 'de' },
  { code: 'it', name: 'Italiano', flag: 'it' },
  { code: 'pt', name: 'Português', flag: 'pt' },
  { code: 'nl', name: 'Nederlands', flag: 'nl' },
  { code: 'pl', name: 'Polski', flag: 'pl' },
  { code: 'sv', name: 'Svenska', flag: 'se' },
  { code: 'tr', name: 'Türkçe', flag: 'tr' },
  { code: 'ga', name: 'Gaeilge', flag: 'ie' },
  { code: 'ja', name: '日本語', flag: 'jp' },
  { code: 'ko', name: '한국어', flag: 'kr' },
];

export const flagUrl = (code: string) => `https://flagcdn.com/w40/${code}.png`;

// Countries using the euro, for guessing a first-time visitor's currency.
const EURO = 'AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' ');

function guessCurrency(): string {
  for (const tag of navigator.languages ?? [navigator.language]) {
    const region = tag.split('-')[1]?.toUpperCase();
    if (!region) continue;
    if (EURO.includes(region)) return 'EUR';
    const c = CURRENCIES.find((x) => x.country === region);
    if (c) return c.code;
  }
  return 'EUR';
}

// ---- State -----------------------------------------------------------------

const KEY = 'tb-locale';
interface LocaleState { lang: string; currency: string }

function load(): LocaleState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && LANGUAGES.some((l) => l.code === s.lang) && CURRENCIES.some((c) => c.code === s.currency)) return s;
  } catch { /* ignore */ }
  // Language stays English until picked (picking turns on the translator).
  return { lang: 'en', currency: guessCurrency() };
}

let state: LocaleState = load();
let version = 0;
const listeners = new Set<() => void>();
const emit = () => { version++; listeners.forEach((l) => l()); };

export function getLocale() { return state; }

export function setCurrency(code: string) {
  if (!CURRENCIES.some((c) => c.code === code)) return;
  state = { ...state, currency: code };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
  emit();
}

export function setLanguage(code: string) {
  if (!LANGUAGES.some((l) => l.code === code) || code === state.lang) return;
  state = { ...state, lang: code };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
  setTranslateCookie(code);
  window.location.reload();
}

/** Re-renders the caller when the currency, rates or market change. */
export function useLocale() {
  useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => version);
  return { ...state, market: marketCountry(), rates };
}

export const currencyDef = (code = state.currency) => CURRENCIES.find((c) => c.code === code) ?? CURRENCIES[0];

// ---- Exchange rates (ECB via frankfurter.dev, base EUR) --------------------

const FX_KEY = 'tb-fx';
let rates: Record<string, number> | null = null;
try {
  const c = JSON.parse(localStorage.getItem(FX_KEY) || 'null');
  if (c?.rates && Date.now() - c.at < 24 * 3600 * 1000) rates = c.rates;
} catch { /* ignore */ }

let fxLoading = false;
function loadRates() {
  if (rates || fxLoading) return;
  fxLoading = true;
  fetch('https://api.frankfurter.dev/v1/latest?base=EUR')
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (!j?.rates) return;
      rates = { ...j.rates, EUR: 1 };
      try { localStorage.setItem(FX_KEY, JSON.stringify({ at: Date.now(), rates })); } catch { /* ignore */ }
      emit();
    })
    .catch(() => {})
    .finally(() => { fxLoading = false; });
}

/** amount in `from` → the visitor's currency, or null if it can't be converted. */
export function convert(amount: number, from: string, to = state.currency): number | null {
  if (from === to) return amount;
  if (!rates) { loadRates(); return null; }
  const a = rates[from], b = rates[to];
  return a && b ? (amount / a) * b : null;
}

// ---- Shopify markets -------------------------------------------------------

// Countries the store sells to, with their currency (Shopify Markets). Filled
// by shopify.ts once; until then (or if it's only Ireland) prices stay EUR.
let markets: Record<string, string> = {};
export function setMarkets(m: Record<string, string>) { markets = m; emit(); }

/** The country to ask Shopify for, if the store sells in the visitor's currency. */
export function marketCountry(): string | null {
  const c = currencyDef();
  return markets[c.country] === c.code ? c.country : null;
}

// ---- Translation (Google website translator) -------------------------------

function setTranslateCookie(lang: string) {
  const domains = [''];
  if (/(^|\.)truebeast\.io$/.test(location.hostname)) domains.push('; domain=.truebeast.io');
  for (const dom of domains) {
    document.cookie = lang === 'en'
      ? `googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${dom}`
      : `googtrans=/en/${lang}; path=/${dom}`;
  }
}

/** Called once at startup: loads the translator only when a language is picked. */
export function startTranslation() {
  if (state.lang === 'en') {
    if (document.cookie.includes('googtrans=/')) setTranslateCookie('en');
    return;
  }
  setTranslateCookie(state.lang);
  patchDomForTranslation();
  const holder = document.createElement('div');
  holder.id = 'tb-gt';
  holder.style.display = 'none';
  document.body.appendChild(holder);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).tbGtInit = () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = (window as any).google;
    if (g?.translate?.TranslateElement) new g.translate.TranslateElement({ pageLanguage: 'en', autoDisplay: false }, 'tb-gt');
  };
  const s = document.createElement('script');
  s.src = 'https://translate.google.com/translate_a/element.js?cb=tbGtInit';
  s.async = true;
  document.head.appendChild(s);
  document.documentElement.classList.add('tb-translated');
}

// The translator wraps text in <font> tags behind React's back, and React then
// crashes when it removes or moves a node that's no longer where it left it.
// Known fix: make those two DOM calls forgiving (only while translating).
function patchDomForTranslation() {
  const origRemove = Node.prototype.removeChild;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (Node.prototype as any).removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) return child;
    return origRemove.call(this, child) as T;
  };
  const origInsert = Node.prototype.insertBefore;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (Node.prototype as any).insertBefore = function <T extends Node>(this: Node, node: T, ref: Node | null): T {
    if (ref && ref.parentNode !== this) return origInsert.call(this, node, null) as T;
    return origInsert.call(this, node, ref) as T;
  };
}
