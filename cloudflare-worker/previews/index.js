/**
 * TrueBeast — link previews for pages that can't be prebuilt
 * =========================================================
 * Routes (wrangler.toml): /meet/*, /games/puzzles/*, /cards/u/*, /merch/*
 *
 * Every fixed page gets its preview at build time (scripts/og-routes.mjs).
 * Pages whose address holds an ID (puzzle rooms, puzzle groups, Meet events,
 * card profiles, merch made after the last deploy) have no file on GitHub
 * Pages, so it answers 404 and Discord shows nothing. This worker asks GitHub
 * Pages first and returns its answer untouched unless it is a 404. On a 404
 * for one of the pages below it serves the parent page (the full app, with
 * og: tags) with a 200 and swaps in the room / group / event / product's own
 * name, description and picture. Subrequests to the same zone skip this
 * worker, so the fetches below go straight to GitHub Pages.
 */

const SITE = 'https://truebeast.io';
const BOT = 'https://truebeast-beast-bot.fly.dev';
const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/truebeast-support/databases/(default)/documents';
const CARDS_FIRESTORE = 'https://firestore.googleapis.com/v1/projects/truebeast-cards/databases/(default)/documents';
// Public web API keys (the same ones shipped in the site's JS); the security rules allow these reads.
const API_KEY = 'AIzaSyClA0dmz4D3TDbhwvWmUeVinW6A18NQUUU';
const CARDS_API_KEY = 'AIzaSyDHvQn2RVR53m0dS-T15SY02LQj0pMDU1s';
const SHOPIFY_API = '2026-10';

const PAGES = [
  // noindex: private or short-lived pages that shouldn't be in search results (seo.json's noindex list).
  // Google found puzzle rooms and took them for copies of the lobby (Search Console, Dec 2026).
  { re: /^\/meet\/([a-z0-9]{6,20})\/?$/, shell: '/meet/', load: meetEvent, noindex: true },
  { re: /^\/games\/puzzles\/groups\/([A-Za-z0-9]{6,16})\/?$/, shell: '/games/puzzles/groups/', load: puzzleGroup, noindex: true },
  { re: /^\/games\/puzzles\/([A-Za-z0-9]{6,16})\/?$/, shell: '/games/puzzles/', load: puzzleRoom, noindex: true },
  { re: /^\/cards\/u\/([A-Za-z0-9_]{1,40})\/?$/, shell: '/cards/', load: cardProfile, noindex: true },
  { re: /^\/merch\/([a-z0-9][a-z0-9-]{0,120})\/?$/, shell: '/merch/', load: merchProduct },
];

export default {
  async fetch(request) {
    if (request.method !== 'GET') return fetch(request);
    const url = new URL(request.url);
    const page = PAGES.find((p) => p.re.test(url.pathname));
    if (!page) return fetch(request);

    const origin = await fetch(request);
    if (origin.status !== 404) return origin;

    const id = decodeURIComponent(url.pathname.match(page.re)[1]);
    const [shell, meta] = await Promise.all([
      fetch(SITE + page.shell),
      page.load(id).catch(() => null),
    ]);
    if (!shell.ok) return origin;

    const pageUrl = SITE + url.pathname.replace(/\/$/, '');
    // Merch: only real products may be indexed; teasers (soon-…, upcoming drops) change or vanish at release.
    const noindex = page.noindex || !!meta?.noindex || (page.shell === '/merch/' && !meta?.product);
    const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60' };
    if (noindex) headers['x-robots-tag'] = 'noindex';
    return new Response(rewrite(shell, meta, pageUrl, noindex).body, { status: 200, headers });
  },
};

/** meta = { title, description, image?, imageW?, imageH? } or null (then only og:url changes). */
function rewrite(shell, meta, pageUrl, noindex = false) {
  const set = (value) => ({ element(el) { if (value) el.setAttribute('content', value); } });
  const drop = { element(el) { el.remove(); } };
  let r = new HTMLRewriter()
    .on('meta[name="robots"]', noindex ? drop : { element() {} })
    .on('head', { element(el) { if (noindex) el.append('<meta name="robots" content="noindex">', { html: true }); } })
    .on('meta[property="og:url"]', set(pageUrl))
    .on('link[rel="canonical"]', { element(el) { el.setAttribute('href', pageUrl); } });
  if (!meta) return r.transform(shell);
  r = r
    .on('title', { element(el) { el.setInnerContent(meta.title); } })
    .on('meta[property="og:title"]', set(meta.title))
    .on('meta[name="twitter:title"]', set(meta.title))
    .on('meta[property="og:description"]', set(meta.description))
    .on('meta[name="twitter:description"]', set(meta.description))
    .on('meta[name="description"]', set(meta.description));
  if (meta.image) {
    r = r
      .on('meta[property="og:image"]', set(meta.image))
      .on('meta[name="twitter:image"]', set(meta.image))
      .on('meta[property="og:image:width"]', meta.imageW ? set(String(meta.imageW)) : drop)
      .on('meta[property="og:image:height"]', meta.imageH ? set(String(meta.imageH)) : drop);
  }
  return r.transform(shell);
}

async function getJson(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(3500) });
  return res.ok ? res.json() : null;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const trim = (s, n = 180) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

// ── Meet events ─────────────────────────────────────────────────────────────
async function meetEvent(id) {
  const [event, people] = await Promise.all([
    getJson(`${FIRESTORE}/meetEvents/${id}?key=${API_KEY}&mask.fieldPaths=name`),
    getJson(`${FIRESTORE}/meetEvents/${id}/people?key=${API_KEY}&pageSize=300&mask.fieldPaths=name`).catch(() => null),
  ]);
  const name = event?.fields?.name?.stringValue;
  if (!name) return null;
  const count = (people?.documents ?? []).length;
  const responded = count === 0 ? 'Be the first to respond.' : `${count} ${count === 1 ? 'person has' : 'people have'} responded.`;
  return { title: `${name} — add your times | Meet`, description: `${responded} Drag over when you're free and see the best time for everyone.` };
}

// ── Puzzle rooms + groups (served by the bot) ───────────────────────────────
async function puzzleRoom(id) {
  const room = (await getJson(`${BOT}/api/puzzles/${id}`))?.room;
  if (!room) return null;
  const pct = Math.round((room.progress || 0) * 100);
  const state = room.completedAt
    ? 'Finished! Come see the full picture.'
    : room.players > 0
      ? `${plural(room.players, 'player')} puzzling right now, ${pct}% done. Jump in and help.`
      : pct > 0 ? `${pct}% done. Jump in and help finish it.` : 'Fresh and unstarted. Jump in and place the first piece.';
  const extras = [room.hard && 'hard mode', room.mystery && 'mystery picture', room.groupName && `in ${room.groupName}`].filter(Boolean);
  return {
    title: `${room.name} | ${room.pieces}-piece jigsaw puzzle`,
    description: trim(`${state} Multiplayer jigsaw on TrueBeast, no download needed${extras.length ? ` (${extras.join(', ')})` : ''}.`),
    image: room.mystery ? null : `${BOT}/api/puzzles/og/${room.id}.jpg`,
    imageW: 1200,
    imageH: 630,
  };
}

async function puzzleGroup(id) {
  const g = (await getJson(`${BOT}/api/puzzle-groups/${id}`))?.group;
  if (!g) return null;
  const desc = !g.locked && g.description ? g.description : `A ${g.visibility === 'private' ? 'private ' : ''}jigsaw puzzle group on TrueBeast.`;
  return {
    title: `${g.emoji ? g.emoji + ' ' : ''}${g.name} | Puzzle group`,
    description: trim(`${desc} ${plural(g.memberCount || 0, 'member')}.`),
  };
}

// ── Card collection profiles ────────────────────────────────────────────────
async function cardProfile(login) {
  const rows = await getJson(`${CARDS_FIRESTORE}:runQuery?key=${CARDS_API_KEY}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'userCollections' }],
        where: { fieldFilter: { field: { fieldPath: 'twitchUserLogin' }, op: 'EQUAL', value: { stringValue: login.toLowerCase() } } },
        select: { fields: [{ fieldPath: 'twitchUserDisplayName' }, { fieldPath: 'totalCards' }, { fieldPath: 'totalValue' }] },
        limit: 1,
      },
    }),
  });
  const f = rows?.[0]?.document?.fields;
  const num = (v) => Number(v?.integerValue ?? v?.doubleValue ?? 0);
  const name = f?.twitchUserDisplayName?.stringValue || login;
  if (!f) return { title: `${name} | Card Collection | TrueBeast`, description: 'Cards opened live on stream show up here.' };
  return {
    title: `${name}'s card collection | TrueBeast`,
    description: `${plural(num(f.totalCards), 'card')} collected, worth ${num(f.totalValue)}. See every card ${name} has pulled live on stream.`,
  };
}

// ── Merch made after the last deploy ────────────────────────────────────────
async function merchProduct(handle) {
  const doc = await getJson(`${FIRESTORE}/siteSettings/shop?key=${API_KEY}`);
  const shop = JSON.parse(doc?.fields?.json?.stringValue || '{}');
  const drop = (shop.drops ?? []).find((d) => d.handle === handle);
  if (drop?.hidden || handle.startsWith('soon-')) {
    return { title: 'Something new is coming | TrueBeast Merch', description: 'A new TrueBeast drop is on the way. Join the Discord to hear the moment it drops.' };
  }
  if (shop.storeDomain && shop.storefrontToken) {
    const json = await getJson(`https://${shop.storeDomain}/api/${SHOPIFY_API}/graphql.json`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Shopify-Storefront-Access-Token': shop.storefrontToken },
      body: JSON.stringify({
        query: 'query($h:String!){ product(handle:$h){ title description featuredImage{ url width height } } }',
        variables: { h: handle },
      }),
    }).catch(() => null);
    const p = json?.data?.product;
    if (p) return { ...merchMeta(p.title, p.description, p.featuredImage?.url), product: true };
  }
  if (drop) {
    return { ...merchMeta(drop.title, '', drop.image), title: `${drop.title} | Coming soon to TrueBeast Merch`, description: 'A new TrueBeast drop is on the way. Get pinged on Discord the moment it drops.' };
  }
  return null;
}

function merchMeta(title, description, image) {
  let img = null;
  if (image) {
    const u = new URL(image);
    u.searchParams.set('width', '1200');
    img = u.toString();
  }
  return {
    title: `${title} | TrueBeast Merch`,
    description: trim(description || 'Official TrueBeast merch, made to order and shipped to your door.'),
    image: img,
  };
}
