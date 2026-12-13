// Link previews (Discord, X, iMessage...): which pages get one, and the HTML
// copy that carries their og: tags.
//
// Every page gets a preview automatically:
//   * every fixed route in src/App.tsx (new pages included, nothing to add),
//   * every merch product (/merch/<handle>) and upcoming drop, read from
//     Shopify at build time (the deploy also rebuilds daily).
// og-pages.json only holds overrides: a nicer title/description, a fixed
// image, or a slug. Private pages (admin, overlays, recordings) are skipped.
//
// Used by the og-pages plugin in vite.config.ts (writes the HTML copies),
// scripts/og-screenshots.mjs (screenshots each page into dist/og/<slug>.jpg)
// and the deploy workflow's "fill in missing previews" step.
import fs from 'node:fs';
import path from 'node:path';

export const OG_W = 1800;
export const OG_H = 945;
const SITE = 'https://truebeast.io';
const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/truebeast-support/databases/(default)/documents';
const API_KEY = 'AIzaSyClA0dmz4D3TDbhwvWmUeVinW6A18NQUUU'; // public web key (also in the site's JS)
const SHOPIFY_API = '2026-10';

// Never give these a preview page (private, or not meant to be shared).
const SKIP = [/^admin(\/|$)/, /^overlay(\/|$)/, /^rec(\/|$)/];

const DEFAULT_DESC = 'Gaming, community, and good vibes from Kiernen Irons. Videos, merch, giveaways, free tech support and tools.';

export function slugFor(route) {
  return route ? route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() : 'home';
}

function titleCase(route) {
  const last = route.split('/').filter(Boolean).pop() || '';
  return last.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Fixed routes from src/App.tsx (no :params, no private ones). */
export function appRoutes(root) {
  const src = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  const out = new Set();
  for (const m of src.matchAll(/<Route\s+path="([^"]+)"(?:\s+element=\{<(\w+))?/g)) {
    if (m[2] === 'Navigate') continue; // redirects (old addresses) get the app shell, no preview of their own
    const route = m[1].replace(/^\/+|\/+$/g, '');
    if (route.includes(':') || route.includes('*')) continue;
    if (SKIP.some((re) => re.test(route))) continue;
    out.add(route);
  }
  return [...out];
}

function overrides(root) {
  const { pages } = JSON.parse(fs.readFileSync(path.join(root, 'og-pages.json'), 'utf8'));
  return new Map(pages.map((p) => [p.route, p]));
}

/** Merch products + upcoming drops from Shopify. Never throws. */
export async function merchPages() {
  try {
    const doc = await (await fetch(`${FIRESTORE}/siteSettings/shop?key=${API_KEY}`)).json();
    const shop = JSON.parse(doc.fields?.json?.stringValue || '{}');
    const pages = new Map();
    if (shop.storeDomain && shop.storefrontToken) {
      const res = await fetch(`https://${shop.storeDomain}/api/${SHOPIFY_API}/graphql.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Storefront-Access-Token': shop.storefrontToken },
        body: JSON.stringify({ query: '{ products(first: 100) { nodes { handle title description } } }' }),
      });
      const json = await res.json();
      for (const p of json.data?.products?.nodes ?? []) {
        pages.set(p.handle, {
          route: `merch/${p.handle}`,
          title: `${p.title} | TrueBeast Merch`,
          description: (p.description || 'Official TrueBeast merch, made to order and shipped to your door.').replace(/\s+/g, ' ').trim().slice(0, 180),
        });
      }
    }
    // Upcoming drops aren't on the storefront yet. Secret "coming soon" ones
    // (hidden) never reveal their name.
    for (const d of shop.drops ?? []) {
      if (pages.has(d.handle)) continue;
      pages.set(d.handle, {
        route: `merch/${d.handle}`,
        title: d.hidden ? 'Something new is coming | TrueBeast Merch' : `${d.title} | Coming soon to TrueBeast Merch`,
        description: d.hidden ? 'A new TrueBeast drop is on the way. Join the Discord to hear the moment it drops.' : 'A new TrueBeast drop is on the way. Get pinged on Discord the moment it drops.',
      });
    }
    return [...pages.values()];
  } catch (e) {
    console.warn('og: could not read merch from Shopify:', e.message);
    return [];
  }
}

/**
 * Every page that gets a preview: { route, slug, title, description, image?, auto }.
 * auto = no title in og-pages.json, so the screenshot step may replace the
 * title/description with what the rendered page itself says.
 */
export async function allPages(root, { merch = true } = {}) {
  const over = overrides(root);
  const list = new Map();
  const add = (p) => {
    const o = over.get(p.route) || {};
    list.set(p.route, {
      route: p.route,
      slug: o.slug || slugFor(p.route),
      title: o.title || p.title || `${titleCase(p.route)} | TrueBeast`,
      description: o.description || p.description || DEFAULT_DESC,
      image: o.image,
      auto: !o.title && !p.title,
    });
  };
  for (const route of over.keys()) add({ route });
  for (const route of appRoutes(root)) if (!list.has(route)) add({ route });
  if (merch) for (const p of await merchPages()) if (!list.has(p.route)) add(p);
  return [...list.values()];
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** dist/<route>/index.html: the built page with this route's og: tags. */
export function writeOgHtml(dist, base, p, version) {
  const url = `${SITE}/${p.route ? `${p.route}/` : ''}`;
  const image = p.image || `${SITE}/og/${p.slug}.jpg?v=${version}`;
  const size = p.image ? '' : `\n    <meta property="og:image:width" content="${OG_W}">\n    <meta property="og:image:height" content="${OG_H}">`;
  const html = base
    .replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(p.title)}">`)
    .replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(p.description)}">\n    <meta name="description" content="${esc(p.description)}">`)
    .replace(/<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${url}">`)
    .replace(/<meta property="og:image"[^>]*>/, `<meta property="og:image" content="${image}">${size}\n    <meta name="twitter:image" content="${image}">\n    <meta name="theme-color" content="#fb7c37">`)
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(p.title)}</title>`);
  const dir = path.join(dist, p.route);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

export function buildVersion() {
  return (process.env.GITHUB_SHA || String(Date.now())).slice(0, 10);
}
