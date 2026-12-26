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
import { createRequire } from 'node:module';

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

// ---------------------------------------------------------------------------
// Search engines: src/data/seo.json (same file the live site reads in
// src/lib/seo.ts; keep seoFor/isNoindex here in step with that file).
// ---------------------------------------------------------------------------

export function seoData(root) {
  return JSON.parse(fs.readFileSync(path.join(root, 'src', 'data', 'seo.json'), 'utf8'));
}

/** Converter landing pages the converter can really do (checked against convert-server/formats.js). */
export function conversionPairs(root, data = seoData(root)) {
  let canConvert = () => true;
  try {
    canConvert = createRequire(import.meta.url)(path.join(root, 'convert-server', 'formats.js')).canConvert;
  } catch (e) { console.warn('seo: could not load formats.js, not checking pairs:', e.message); }
  const names = data.converter.names;
  const out = [];
  for (const slug of data.converter.pairs) {
    const [from, to] = slug.split('-to-');
    if (!canConvert(from, to)) { console.warn(`seo: dropping ${slug}, the converter can't do it`); continue; }
    out.push({ slug, from, to, fromName: names[from] || from.toUpperCase(), toName: names[to] || to.toUpperCase() });
  }
  return out;
}

export function seoFor(route, data, pairs) {
  if (data.pages[route]) return data.pages[route];
  const m = route.match(/^tools\/file-converter\/(.+)$/);
  const c = m && pairs.find((p) => p.slug === m[1]);
  if (!c) return null;
  const fill = (s) => s.replace(/\{A\}/g, c.fromName).replace(/\{B\}/g, c.toName);
  const base = data.pages['tools/file-converter'];
  const x = data.converter.details?.[c.slug] ?? {};
  return {
    title: x.title ?? fill(data.converter.title), description: x.description ?? fill(data.converter.description),
    h1: x.h1 ?? fill(data.converter.h1), intro: x.intro ?? fill(data.converter.intro), note: data.converter.notes[c.slug],
    steps: x.steps, about: x.about,
    schema: 'app', category: base.category, faq: [...(x.faq ?? []), ...(base.faq ?? [])],
  };
}

export function isNoindex(route, data) {
  if (data.noindexExcept.includes(route)) return false;
  return data.noindex.some((p) => (p.endsWith('/*') ? route.startsWith(p.slice(0, -1)) : route === p || route.startsWith(p + '/')));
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
        body: JSON.stringify({ query: '{ products(first: 100) { nodes { handle title description featuredImage { url } options { name optionValues { name } } priceRange { minVariantPrice { amount currencyCode } } } } }' }),
      });
      const json = await res.json();
      const nodes = json.data?.products?.nodes ?? [];
      // Colour versions are separate products with the same name (Fleeced Boxy Hoodie twice), and Google
      // took them for copies of each other (Search Console, Dec 2026): every product has its colours in the
      // title (MerchProduct.tsx does the same).
      for (const p of nodes) {
        const opt = (re) => (p.options || []).find((o) => re.test(o.name))?.optionValues?.map((v) => v.name) ?? [];
        const colours = opt(/colou?r/i);
        const ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];
        const sizes = opt(/size/i).sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
        const name = colours.length ? `${p.title} (${colours.join(', ')})` : p.title;
        const text = (p.description || 'Official TrueBeast merch, made to order and shipped to your door.').replace(/\s+/g, ' ').trim();
        pages.set(p.handle, {
          route: `merch/${p.handle}`,
          title: `${name} | TrueBeast Merch`,
          description: text.slice(0, 180),
          product: { name, text, colours, sizes, image: p.featuredImage?.url || null, price: p.priceRange?.minVariantPrice || null },
        });
      }
    }
    // Upcoming drops aren't on the storefront yet. Secret "coming soon" ones
    // (hidden) never reveal their name.
    for (const d of shop.drops ?? []) {
      if (pages.has(d.handle)) continue;
      pages.set(d.handle, {
        route: `merch/${d.handle}`,
        noindex: true, // a teaser that changes or disappears at release: not for search results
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
  const data = seoData(root);
  const pairs = conversionPairs(root, data);
  const list = new Map();
  const add = (p) => {
    const seo = seoFor(p.route, data, pairs);
    const o = { ...over.get(p.route), ...(seo && { title: seo.title, description: seo.description }) };
    list.set(p.route, {
      route: p.route,
      slug: o.slug || slugFor(p.route),
      title: o.title || p.title || `${titleCase(p.route)} | TrueBeast`,
      description: o.description || p.description || DEFAULT_DESC,
      image: o.image || p.image,
      auto: !o.title && !p.title,
      seo,
      shell: seo ? shellHtml(p.route, seo, data, pairs) : p.product ? productShell(p.product) : '',
      ld: seo ? structuredData(p.route, seo, data) : p.product ? productLd(p.route, p.product) : null,
      noindex: !!p.noindex || isNoindex(p.route, data),
    });
  };
  for (const route of over.keys()) add({ route });
  for (const route of appRoutes(root)) if (!list.has(route)) add({ route });
  for (const c of pairs) add({ route: `tools/file-converter/${c.slug}`, image: `${SITE}/og/tools-file-converter.jpg` });
  if (merch) for (const p of await merchPages()) if (!list.has(p.route)) add(p);
  return [...list.values()];
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const pageUrl = (route) => `${SITE}/${route ? `${route}/` : ''}`;
const FREE = { '@type': 'Offer', price: '0', priceCurrency: 'EUR' };

/** schema.org JSON-LD: tells Google what the page is (a free web app, a free service, a game...). */
function structuredData(route, seo, data) {
  const s = data.site;
  const url = pageUrl(route);
  const org = { '@type': 'Organization', '@id': `${SITE}/#org`, name: s.name, url: `${SITE}/`, logo: s.logo, founder: { '@type': 'Person', name: s.founder }, sameAs: s.sameAs };
  const name = seo.h1 || seo.title;
  const graph = [];
  switch (seo.schema) {
    case 'home':
      graph.push({ '@type': 'WebSite', '@id': `${SITE}/#site`, name: s.name, alternateName: ['TrueBeast.io', 'truebeast.io'], url: `${SITE}/`, description: seo.description, publisher: { '@id': `${SITE}/#org` } }, org);
      break;
    case 'app':
      graph.push({
        '@type': 'WebApplication', name, ...(seo.alternateName ? { alternateName: seo.alternateName } : {}), url, description: seo.description, applicationCategory: seo.category || 'UtilitiesApplication',
        operatingSystem: 'Any (runs in your web browser)', browserRequirements: 'Requires JavaScript', isAccessibleForFree: true, offers: FREE,
        publisher: { '@id': `${SITE}/#org` },
      }, org);
      break;
    case 'service':
      graph.push({
        '@type': 'Service', name, url, description: seo.description, serviceType: 'Computer and tech support',
        areaServed: 'Worldwide', offers: FREE, provider: { '@id': `${SITE}/#org` },
        availableChannel: { '@type': 'ServiceChannel', serviceUrl: url },
      }, org);
      break;
    case 'game':
      graph.push({
        '@type': 'VideoGame', name, url, description: seo.description, genre: route.startsWith('games/puzzles') ? ['Puzzle', 'Jigsaw puzzle'] : 'Casual',
        gamePlatform: 'Web browser', applicationCategory: 'Game', operatingSystem: 'Any', isAccessibleForFree: true, offers: FREE,
        publisher: { '@id': `${SITE}/#org` },
      }, org);
      break;
    default:
      graph.push({ '@type': seo.schema === 'collection' ? 'CollectionPage' : 'WebPage', name, url, description: seo.description, isPartOf: { '@type': 'WebSite', name: s.name, url: `${SITE}/` } });
  }
  if (seo.faq?.length) {
    graph.push({ '@type': 'FAQPage', url, mainEntity: seo.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  }
  // Breadcrumbs for nested pages (Home > Tools > File Converter > JPG to PNG).
  const parts = route.split('/').filter(Boolean);
  if (parts.length > 1) {
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [{ name: 'Home', route: '' }, ...parts.map((_, i) => {
        const r = parts.slice(0, i + 1).join('/');
        const t = seoFor(r, data, []);
        return { name: i === parts.length - 1 ? name : (t?.h1 || titleCase(r)), route: r };
      })].map((b, i) => ({ '@type': 'ListItem', position: i + 1, name: b.name, item: pageUrl(b.route) })),
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

// Main pages, linked from every prebuilt page so crawlers find them all.
const SHELL_LINKS = [
  ['', 'Home'], ['tech-support', 'Free Tech Support'], ['tools/file-converter', 'File Converter'],
  ['tools/youtube-downloader', 'YouTube Downloader'], ['meet', 'Meeting Scheduler'], ['tools/qr-generator', 'QR Code Generator'],
  ['tools/resume-builder', 'Resume Builder'], ['games/puzzles', 'Jigsaw Puzzles'], ['tools', 'All tools'], ['games', 'Games'],
  ['giveaways', 'Giveaways'], ['merch', 'Merch'],
];

/**
 * Plain HTML of the page's heading, text and questions, placed inside
 * <div id="root"> so search engines (and link checkers) read it before any
 * JavaScript runs. React replaces it when the app starts. It says the same
 * as the live page (both come from seo.json).
 */
function shellHtml(route, seo, data, pairs) {
  const a = (r, t) => `<a href="/${r ? `${r}/` : ''}" style="color:inherit">${esc(t)}</a>`;
  let h = `<div class="seo-shell" style="max-width:46rem;margin:0 auto;padding:6rem 1.25rem 3rem;font-family:Inter,system-ui,sans-serif;line-height:1.6;opacity:.85">`;
  h += `<h1 style="font-size:2rem;margin:0 0 1rem">${esc(seo.h1 || seo.title)}</h1>`;
  if (seo.intro) h += `<p>${esc(seo.intro)}</p>`;
  if (seo.note) h += `<p>${esc(seo.note)}</p>`;
  if (seo.steps?.length) h += `<h2 style="font-size:1.3rem;margin-top:2rem">${esc(`How to convert ${seo.h1.replace(/ Converter$/, '')}`)}</h2><ol>${seo.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`;
  for (const para of seo.about ?? []) h += `<p>${esc(para)}</p>`;
  if (seo.faq?.length) {
    h += '<h2 style="font-size:1.3rem;margin-top:2rem">Questions</h2>';
    for (const f of seo.faq) h += `<h3 style="font-size:1rem;margin:1rem 0 .25rem">${esc(f.q)}</h3><p style="margin:0">${esc(f.a)}</p>`;
  }
  if (route.startsWith('tools/file-converter')) {
    h += `<h2 style="font-size:1.3rem;margin-top:2rem">Popular conversions</h2><p>${pairs.map((c) => a(`tools/file-converter/${c.slug}`, `${c.fromName} to ${c.toName}`)).join(' · ')}</p>`;
  }
  h += `<nav style="margin-top:2rem">${SHELL_LINKS.filter(([r]) => r !== route).map(([r, t]) => a(r, t)).join(' · ')}</nav>`;
  return h + '</div>';
}

/** A product page's name, price, options and description as plain HTML, like shellHtml (React replaces it). */
function productShell(pr) {
  let h = `<div class="seo-shell" style="max-width:46rem;margin:0 auto;padding:6rem 1.25rem 3rem;font-family:Inter,system-ui,sans-serif;line-height:1.6;opacity:.85">`;
  h += `<h1 style="font-size:2rem;margin:0 0 1rem">${esc(pr.name)}</h1>`;
  if (pr.price) h += `<p>From ${esc(Number(pr.price.amount).toFixed(2))} ${esc(pr.price.currencyCode)}. Official TrueBeast merch, made to order and shipped worldwide.</p>`;
  if (pr.colours.length) h += `<p>Colours: ${esc(pr.colours.join(', '))}</p>`;
  if (pr.sizes.length) h += `<p>Sizes: ${esc(pr.sizes.join(', '))}</p>`;
  for (const para of pr.text.split(/(?<=\.)\s+(?=[A-Z])/).reduce((a, s) => { const l = a[a.length - 1]; if (l && l.length < 280) a[a.length - 1] = `${l} ${s}`; else a.push(s); return a; }, [])) h += `<p>${esc(para)}</p>`;
  h += `<nav style="margin-top:2rem"><a href="/merch/" style="color:inherit">All TrueBeast merch</a></nav>`;
  return h + '</div>';
}

/** Product structured data, so Google can show the price. */
function productLd(route, pr) {
  const ld = { '@context': 'https://schema.org', '@type': 'Product', name: pr.name, description: pr.text.slice(0, 500), brand: { '@type': 'Brand', name: 'TrueBeast' }, url: pageUrl(route) };
  if (pr.image) ld.image = pr.image;
  if (pr.price) ld.offers = { '@type': 'Offer', price: Number(pr.price.amount).toFixed(2), priceCurrency: pr.price.currencyCode, availability: 'https://schema.org/InStock', url: pageUrl(route) };
  return ld;
}

/** sitemap.xml: every page search engines should list (not private or noindex ones). */
export function sitemapXml(pages) {
  const day = new Date().toISOString().slice(0, 10);
  const urls = pages.filter((p) => !p.noindex).map((p) => `  <url><loc>${esc(pageUrl(p.route))}</loc><lastmod>${day}</lastmod></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

/** Canonical address, noindex for private pages, and the JSON-LD. */
function searchHead(p, url) {
  let h = `\n    <link rel="canonical" href="${url}">`;
  if (p.noindex) h += '\n    <meta name="robots" content="noindex">';
  if (p.ld) h += `\n    <script type="application/ld+json">${JSON.stringify(p.ld).replace(/</g, '\\u003c')}</script>`;
  return h;
}

/** dist/<route>/index.html: the built page with this route's og: tags. */
export function writeOgHtml(dist, base, p, version) {
  const url = `${SITE}/${p.route ? `${p.route}/` : ''}`;
  const image = p.image || `${SITE}/og/${p.slug}.jpg?v=${version}`;
  const size = p.image ? '' : `\n    <meta property="og:image:width" content="${OG_W}">\n    <meta property="og:image:height" content="${OG_H}">`;
  const html = base
    .replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(p.title)}">`)
    .replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(p.description)}">\n    <meta name="description" content="${esc(p.description)}" data-prebuilt>`)
    .replace(/<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${url}">`)
    .replace(/<meta property="og:image"[^>]*>/, `<meta property="og:image" content="${image}">${size}\n    <meta name="twitter:image" content="${image}">\n    <meta name="theme-color" content="#fb7c37">`)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(p.title)}</title>${searchHead(p, url)}`)
    .replace(/<div id="root"><\/div>/, () => `<div id="root">${p.shell || ''}</div>`);
  const dir = path.join(dist, p.route);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

export function buildVersion() {
  return (process.env.GITHUB_SHA || String(Date.now())).slice(0, 10);
}
