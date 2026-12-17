// What search engines see for each page. The text lives in src/data/seo.json,
// which scripts/og-routes.mjs also reads for the prebuilt HTML + sitemap.xml,
// so the live page and the copy Google fetches first always agree.
import data from '@/data/seo.json';

export interface SeoFaq { q: string; a: string }
export interface SeoPage {
  title: string;
  description: string;
  h1?: string;
  intro?: string;
  schema?: string;
  category?: string;
  faq?: SeoFaq[];
  note?: string;
  alternateName?: string[];
}

const pages = data.pages as Record<string, SeoPage>;
const conv = data.converter;
const names = conv.names as Record<string, string>;
const notes = conv.notes as Record<string, string>;

/** Route key for a pathname: no leading/trailing slashes. */
export const routeKey = (pathname: string) => pathname.replace(/^\/+|\/+$/g, '');

export interface ConversionPair { slug: string; from: string; to: string; fromName: string; toName: string }

export const CONVERSIONS: ConversionPair[] = conv.pairs.map((slug) => {
  const [from, to] = slug.split('-to-');
  return { slug, from, to, fromName: names[from] || from.toUpperCase(), toName: names[to] || to.toUpperCase() };
});

export function conversion(slug: string | undefined): ConversionPair | null {
  return CONVERSIONS.find((c) => c.slug === slug) || null;
}

/** Short name for links ("Word (DOCX)" -> "Word"). */
export const shortName = (n: string) => n.replace(/\s*\(.*\)$/, '');

function fill(s: string, c: ConversionPair) {
  return s.replace(/\{A\}/g, c.fromName).replace(/\{B\}/g, c.toName);
}

export function seoFor(pathname: string): SeoPage | null {
  const key = routeKey(pathname);
  if (pages[key]) return pages[key];
  const m = key.match(/^tools\/file-converter\/(.+)$/);
  const c = m && conversion(m[1]);
  if (c) {
    const base = pages['tools/file-converter'];
    return {
      title: fill(conv.title, c),
      description: fill(conv.description, c),
      h1: fill(conv.h1, c),
      intro: fill(conv.intro, c),
      note: notes[c.slug],
      schema: 'app',
      category: base.category,
      faq: base.faq,
    };
  }
  return null;
}

function match(key: string, pattern: string) {
  return pattern.endsWith('/*') ? key.startsWith(pattern.slice(0, -1)) : key === pattern || key.startsWith(pattern + '/');
}

/** Private or throwaway pages (accounts, tickets, single puzzle rooms) stay out of search results. */
export function isNoindex(pathname: string): boolean {
  const key = routeKey(pathname);
  if (data.noindexExcept.includes(key)) return false;
  return data.noindex.some((p) => match(key, p));
}

export const SITE_URL = data.site.url;
