/**
 * Shop admin API (truebeast.io/admin → Store tab).
 *
 * Runs on the recorder's HTTP server (:8080, truebeast-beast-bot.fly.dev),
 * paths /api/shop/*. The browser can't hold Shopify admin credentials, so the
 * admin panel talks to this, and this talks to Shopify's Admin GraphQL API.
 *
 * Credentials: a Dev Dashboard app installed on the store (client ID +
 * secret), exchanged for a 24-hour token with the client credentials grant
 * (POST https://<shop>.myshopify.com/admin/oauth/access_token). Set from the
 * admin panel's "Connect" form and saved to /data/shop.json on the Fly volume
 * (never sent back to the browser). Env vars SHOPIFY_SHOP, SHOPIFY_CLIENT_ID,
 * SHOPIFY_CLIENT_SECRET (or a legacy SHOPIFY_ADMIN_TOKEN) override the file.
 *
 * What the site sees: everything public (store domain, the Headless public
 * Storefront token, the store banner and scheduled drops) is mirrored to
 * Firestore siteSettings/shop as one JSON string field `json`. The site's
 * /merch pages read that doc, and read products/carts from the Storefront API.
 *
 * "On the website" = published to the Headless storefront's publication. A
 * scheduled drop unpublishes the product until its release time; the ticker
 * here publishes it (and sets it Active) when the time comes, even if the bot
 * was down at that moment.
 *
 * Who may call: the super admin, or an admin whose adminRoles doc has
 * permissions.merch === true. Connecting/disconnecting is super admin only.
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const countdown = require('./drop-countdown');
// Drops no longer post to Discord (Kiernen announces them by hand, Dec 2026,
// with Admin → Announcements' scheduler).

const API_VERSION = '2026-10';
const ADMIN_EMAIL = 'kiernenyt@gmail.com';
const FIREBASE_PROJECT = process.env.FIREBASE_PROJECT_ID;
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY;
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents`;
const DATA_DIR = process.env.RECORDINGS_DIR || (fs.existsSync('/data') ? '/data' : path.join(__dirname, 'data'));
const STATE_FILE = path.join(DATA_DIR, 'shop.json');
const MIN = 60 * 1000;

// Scopes the Dev Dashboard app version needs (shown in the setup guide too).
const NEEDED_SCOPES = ['read_products', 'write_products', 'read_publications', 'write_publications', 'read_discounts', 'write_discounts', 'read_orders', 'read_inventory', 'read_customers', 'write_customers'];

let state = {
    shop: '', clientId: '', clientSecret: '',
    publicationId: '', storefrontToken: '',
    banner: { text: '', endsAt: null },
    drops: {}, // productId → { productId, handle, title, image, price, currency, releaseAt, status, createdAt, releasedAt }
    delivery: null, // see DELIVERY_DEFAULT
};

// Delivery estimates for buyers (Account → Orders), from TapStitch's times (Dec 2026): days to make each
// item, and days in transit per shipping method (matched by name against the order's shipping line).
// Edited in Admin → Store → Orders → Delivery times.
const DELIVERY_DEFAULT = {
    methods: [{ name: 'Special Line', min: 9, max: 14 }, { name: 'Express', min: 5, max: 7 }],
    production: { 'essential-cotton-t-shirt': [1, 3] }, // handle -> [min, max] days
    defaultProduction: [4, 6],
};
const deliverySettings = () => state.delivery || DELIVERY_DEFAULT;
const DAY = 24 * 60 * MIN;

/**
 * Estimated delivery window for an order: { from, to, basis: 'carrier'|'shipped'|'ordered', late }.
 * Before it ships: order date + the slowest item's making time + shipping time. After it ships:
 * the carrier's date if it has one, else ship date + shipping time. null when delivered or cancelled.
 */
function deliveryEstimate({ createdAt, cancelled, shippingMethod, handles, shipments }) {
    if (cancelled) return null;
    const live = (shipments || []).filter(s => s && !/CANCEL/i.test(s.status || ''));
    if (live.length && live.every(s => s.deliveredAt || /DELIVERED/i.test(s.status || ''))) return null;
    const d = deliverySettings();
    const title = String(shippingMethod || '').toLowerCase();
    const m = d.methods.find(x => x.name && title.includes(x.name.toLowerCase())) || d.methods[0] || { min: 9, max: 14 };
    const carrier = live.map(s => s.estimatedDeliveryAt).filter(Boolean).sort().pop();
    let from, to, basis;
    if (carrier) { from = to = new Date(carrier).getTime(); basis = 'carrier'; }
    else if (live.length) {
        const shipped = Math.min(...live.map(s => new Date(s.inTransitAt || s.createdAt).getTime()));
        from = shipped + m.min * DAY; to = shipped + m.max * DAY; basis = 'shipped';
    } else {
        const made = (handles || []).map(h => d.production[h] || d.defaultProduction);
        const pMin = Math.max(0, ...made.map(x => x[0])), pMax = Math.max(0, ...made.map(x => x[1]));
        const at = new Date(createdAt).getTime();
        from = at + (pMin + m.min) * DAY; to = at + (pMax + m.max) * DAY; basis = 'ordered';
    }
    return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), basis, late: to < Date.now() - DAY };
}

function saveDelivery(body) {
    const int = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
    const pair = (a, label) => {
        const lo = int(a?.[0], 0, 120), hi = int(a?.[1], 0, 120);
        if (lo === null || hi === null || hi < lo) throw Object.assign(new Error(`${label}: enter whole days, with the second number at least the first.`), { status: 400 });
        return [lo, hi];
    };
    const methods = (Array.isArray(body.methods) ? body.methods : []).slice(0, 20).map(x => {
        const name = String(x?.name || '').trim().slice(0, 60);
        if (!name) throw Object.assign(new Error('Every shipping method needs a name.'), { status: 400 });
        const [min, max] = pair([x.min, x.max], name);
        return { name, min, max };
    });
    if (!methods.length) throw Object.assign(new Error('Add at least one shipping method.'), { status: 400 });
    const production = {};
    for (const [h, a] of Object.entries(body.production || {}).slice(0, 200)) {
        if (!/^[a-z0-9-]{1,120}$/.test(h) || a === null) continue;
        production[h] = pair(a, h);
    }
    state.delivery = { methods, production, defaultProduction: pair(body.defaultProduction, 'Default making time') };
    return state.delivery;
}
let token = { value: '', expiresAt: 0, scopes: [] };
let lastError = '';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

async function loadState() {
    try { state = { ...state, ...JSON.parse(await fsp.readFile(STATE_FILE, 'utf8')) }; }
    catch (e) { if (e.code !== 'ENOENT') console.error('[Shop] could not read shop.json:', e.message); }
}
async function saveState() {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    const tmp = STATE_FILE + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(state, null, 2));
    await fsp.rename(tmp, STATE_FILE);
}

function creds() {
    return {
        shop: normalizeShop(process.env.SHOPIFY_SHOP || state.shop),
        clientId: process.env.SHOPIFY_CLIENT_ID || state.clientId,
        clientSecret: process.env.SHOPIFY_CLIENT_SECRET || state.clientSecret,
        staticToken: process.env.SHOPIFY_ADMIN_TOKEN || state.adminToken || '',
    };
}

/** "https://admin.shopify.com/store/abc", "abc.myshopify.com", "abc" → "abc" */
function normalizeShop(input) {
    const s = String(input || '').trim().toLowerCase();
    const m = /admin\.shopify\.com\/store\/([a-z0-9-]+)/.exec(s) || /^(?:https?:\/\/)?([a-z0-9][a-z0-9-]*)\.myshopify\.com/.exec(s) || /^([a-z0-9][a-z0-9-]*)$/.exec(s);
    return m ? m[1] : '';
}
const isConnected = () => { const c = creds(); return !!(c.shop && ((c.clientId && c.clientSecret) || c.staticToken)); };

// ---------------------------------------------------------------------------
// Shopify
// ---------------------------------------------------------------------------

async function getToken(force = false) {
    const c = creds();
    if (!c.shop) throw new Error('The store isn\'t connected yet.');
    if (c.staticToken && !(c.clientId && c.clientSecret)) return c.staticToken;
    if (!force && token.value && token.expiresAt > Date.now() + 5 * MIN) return token.value;
    if (!c.clientId || !c.clientSecret) throw new Error('The store isn\'t connected yet.');
    const res = await fetch(`https://${c.shop}.myshopify.com/admin/oauth/access_token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret }).toString(),
    });
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* html error page */ }
    if (!res.ok || !json.access_token) {
        const why = json.error_description || json.error || json.errors || `HTTP ${res.status}`;
        throw new Error(friendlyTokenError(String(typeof why === 'string' ? why : JSON.stringify(why))));
    }
    token = { value: json.access_token, expiresAt: Date.now() + (Number(json.expires_in) || 86399) * 1000, scopes: String(json.scope || '').split(',').filter(Boolean) };
    return token.value;
}

function friendlyTokenError(msg) {
    if (/app_not_installed/i.test(msg)) return 'The app isn\'t installed on the store yet. In the Dev Dashboard, open the app and click Install app, then try again.';
    if (/shop_not_permitted|not.*organization/i.test(msg)) return 'Shopify says this app isn\'t allowed on this store. Create the app in the Dev Dashboard while signed in with the same account that owns the store, then install it on the store.';
    if (/invalid_client|application_cannot_be_found|client.*(id|secret)/i.test(msg)) return 'Shopify didn\'t accept the Client ID or secret. Copy both again from the app\'s Settings page in the Dev Dashboard.';
    if (/HTTP 404/.test(msg)) return 'That store address wasn\'t found. Check the store name.';
    return `Shopify refused the connection: ${msg}`;
}

async function gql(query, variables = {}, retried = false) {
    const c = creds();
    const t = await getToken();
    const res = await fetch(`https://${c.shop}.myshopify.com/admin/api/${API_VERSION}/graphql.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': t },
        body: JSON.stringify({ query, variables }),
    });
    if (res.status === 401 && !retried) { token.value = ''; return gql(query, variables, true); }
    if (res.status === 429 && !retried) { await new Promise(r => setTimeout(r, 1500)); return gql(query, variables, true); }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.errors ? (Array.isArray(json.errors) ? json.errors[0]?.message : String(json.errors)) : `Shopify error (HTTP ${res.status})`);
    if (json.errors?.length) {
        const msg = json.errors[0].message || 'Shopify error';
        if (/access denied|ACCESS_DENIED/i.test(msg) || json.errors[0].extensions?.code === 'ACCESS_DENIED') {
            throw new Error(`The app is missing a permission for this (${msg}). Add the scopes from the setup guide to the app, release a new version and approve it on the store.`);
        }
        throw new Error(msg);
    }
    return json.data;
}

function userErrors(errs) {
    if (errs?.length) throw new Error(errs.map(e => e.message).join(' '));
}

// ---------------------------------------------------------------------------
// Public mirror (Firestore siteSettings/shop)
// ---------------------------------------------------------------------------

function publicView() {
    const now = Date.now();
    const drops = Object.values(state.drops)
        .filter(d => d.status === 'scheduled' || (d.status === 'released' && now - (d.releasedAt || 0) < 24 * 60 * MIN))
        .map(d => {
            // "Coming soon" (no date yet) stays a secret: no name, price or real
            // handle in the public mirror, so it can't be read from devtools or
            // the URL either. The site shows blurred placeholders instead.
            if (d.status === 'scheduled' && !d.releaseAt) {
                const key = crypto.createHash('sha256').update(`tb-soon:${d.productId}`).digest('hex').slice(0, 10);
                // Shopify's CDN can resize: send a 40px copy so the full photo
                // isn't sitting one right-click away. Blurred, it looks the same.
                let image = d.image || null;
                if (image) { try { const u = new URL(image); u.searchParams.set('width', '40'); image = u.toString(); } catch { /* keep */ } }
                return { handle: `soon-${key}`, hidden: true, title: '', image, price: null, compareAt: null, currency: d.currency, releaseAt: null, released: false };
            }
            return { handle: d.handle, title: d.title, image: d.image, price: d.price, compareAt: d.compareAt || null, currency: d.currency, releaseAt: d.releaseAt, released: d.status === 'released' };
        });
    const c = creds();
    const bannerLive = state.banner?.text && (!state.banner.endsAt || new Date(state.banner.endsAt).getTime() > now);
    return {
        storeDomain: c.shop && state.storefrontToken ? `${c.shop}.myshopify.com` : '',
        storefrontToken: state.storefrontToken || '',
        banner: bannerLive ? state.banner : null,
        drops,
        // Making + shipping days, so product pages and the cart can say roughly when it arrives.
        delivery: deliverySettings(),
        updatedAt: new Date().toISOString(),
    };
}

let mirrorTimer = null;
function syncPublic() {
    clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(async () => {
        try {
            const res = await fetch(`${FS_BASE}/siteSettings/shop?updateMask.fieldPaths=json&key=${FIREBASE_API_KEY}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fields: { json: { stringValue: JSON.stringify(publicView()) } } }),
            });
            if (!res.ok) console.error('[Shop] public mirror failed:', res.status, (await res.text()).slice(0, 200));
        } catch (e) { console.error('[Shop] public mirror failed:', e.message); }
    }, 300);
}

// ---------------------------------------------------------------------------
// Publications (which sales channel = "the website")
// ---------------------------------------------------------------------------

async function listPublications() {
    let nodes;
    try {
        nodes = (await gql('{ publications(first: 30) { nodes { id name catalog { title } } } }')).publications.nodes;
    } catch {
        nodes = (await gql('{ publications(first: 30) { nodes { id catalog { title } } } }')).publications.nodes;
    }
    return nodes.map(p => ({ id: p.id, title: p.name || (p.catalog?.title || p.id).replace(/^Channel Catalog \d+ for /, '') }));
}

async function ensurePublication() {
    if (state.publicationId) return state.publicationId;
    const pubs = await listPublications().catch(() => []);
    const pick = pubs.find(p => /headless/i.test(p.title))
        || (pubs.filter(p => !/online store|point of sale|^shop$|facebook|instagram|google|tiktok|inbox/i.test(p.title)).length === 1
            ? pubs.find(p => !/online store|point of sale|^shop$|facebook|instagram|google|tiktok|inbox/i.test(p.title)) : null);
    if (pick) { state.publicationId = pick.id; await saveState(); }
    return state.publicationId;
}

async function setOnSite(productId, on) {
    const pub = await ensurePublication();
    if (!pub) throw new Error('Pick which sales channel is the website first (Store tab → Setup).');
    const m = on ? 'publishablePublish' : 'publishableUnpublish';
    const d = await gql(`mutation($id: ID!, $pub: ID!) { ${m}(id: $id, input: [{ publicationId: $pub }]) { userErrors { field message } } }`, { id: productId, pub });
    userErrors(d[m].userErrors);
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

async function listProducts() {
    const pub = await ensurePublication();
    const pubField = pub ? 'publishedOnPublication(publicationId: $pub)' : '';
    const d = await gql(`query${pub ? '($pub: ID!)' : ''} {
        products(first: 100, sortKey: UPDATED_AT, reverse: true) { nodes {
            id title handle status productType totalInventory tracksInventory updatedAt ${pubField}
            featuredMedia { preview { image { url } } }
            variants(first: 100) { nodes { id title price compareAtPrice inventoryQuantity sku } }
        } }
        shop { currencyCode }
    }`, pub ? { pub } : {});
    return {
        currency: d.shop.currencyCode,
        products: d.products.nodes.map(p => ({
            id: p.id, title: p.title, handle: p.handle, status: p.status, productType: p.productType,
            totalInventory: p.totalInventory, tracksInventory: p.tracksInventory, updatedAt: p.updatedAt,
            onSite: pub ? !!p.publishedOnPublication : null,
            image: p.featuredMedia?.preview?.image?.url || null,
            variants: p.variants.nodes,
            drop: state.drops[p.id]?.status === 'scheduled' ? state.drops[p.id] : null,
        })),
    };
}

async function updateProduct(id, body) {
    // Rename: only the title changes. The handle (the /merch/<handle> link) stays, so
    // links already shared keep working. The site reads titles from Shopify, so it follows.
    if (typeof body.title === 'string') {
        const title = body.title.replace(/\s+/g, ' ').trim();
        if (!title) throw new Error('The name can\'t be empty.');
        if (title.length > 255) throw new Error('That name is too long (255 characters max).');
        const d = await gql('mutation($p: ProductUpdateInput!) { productUpdate(product: $p) { userErrors { field message } } }', { p: { id, title } });
        userErrors(d.productUpdate.userErrors);
        if (state.drops[id]) { state.drops[id].title = title; await saveState().catch(() => {}); }
    }
    if (body.status && ['ACTIVE', 'DRAFT', 'ARCHIVED'].includes(body.status)) {
        const d = await gql('mutation($p: ProductUpdateInput!) { productUpdate(product: $p) { userErrors { field message } } }', { p: { id, status: body.status } });
        userErrors(d.productUpdate.userErrors);
    }
    if (Array.isArray(body.variants) && body.variants.length) {
        const variants = body.variants.map(v => {
            const out = { id: String(v.id) };
            if (v.price !== undefined) out.price = money(v.price);
            if (v.compareAtPrice !== undefined) out.compareAtPrice = v.compareAtPrice === null || v.compareAtPrice === '' ? null : money(v.compareAtPrice);
            return out;
        });
        const d = await gql('mutation($pid: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $pid, variants: $v) { userErrors { field message } } }', { pid: id, v: variants });
        userErrors(d.productVariantsBulkUpdate.userErrors);
        if (state.drops[id]?.status === 'scheduled') await refreshDrop(state.drops[id]).catch(() => {});
    }
    if (typeof body.onSite === 'boolean') {
        // A product with a scheduled release is shown as a countdown and goes on sale by itself.
        // The switch used to cancel the release (selling it early), and switching back off then
        // hid it with its countdown gone (Dec 2026). Releases are only changed from Manage now.
        if (state.drops[id]?.status === 'scheduled') {
            throw new Error('This product has a scheduled release, so the website shows its countdown. Use Manage → Release now or Cancel release to change that.');
        }
        await setOnSite(id, body.onSite);
    }
}

function money(v) {
    const n = Number(String(v).replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(n) || n < 0) throw new Error(`"${v}" isn't a valid price.`);
    return n.toFixed(2);
}

// ---------------------------------------------------------------------------
// Drops (scheduled releases)
// ---------------------------------------------------------------------------

// The product's photo/title/price as the teaser shows them. compareAt = the
// "was" price (a sale), shown crossed out.
async function productSnapshot(productId) {
    const d = await gql(`query($id: ID!) { product(id: $id) {
        id title handle status featuredMedia { preview { image { url } } }
        variants(first: 1) { nodes { price compareAtPrice } }
    } shop { currencyCode } }`, { id: productId });
    const p = d.product;
    if (!p || p.status === 'ARCHIVED') {
        const e = new Error(p ? 'That product is archived.' : 'That product doesn\'t exist anymore.');
        e.gone = true; // deleted/archived in Shopify, not a hiccup: its drop must go
        throw e;
    }
    const v = p.variants.nodes[0] || {};
    return {
        productId, handle: p.handle, title: p.title, image: p.featuredMedia?.preview?.image?.url || null,
        price: v.price || null, compareAt: v.compareAtPrice && Number(v.compareAtPrice) > Number(v.price) ? v.compareAtPrice : null,
        currency: d.shop.currencyCode,
    };
}

async function refreshDrop(drop) {
    Object.assign(drop, await productSnapshot(drop.productId));
    await saveState();
    syncPublic();
}

// releaseAtIso null/empty = "Coming soon" (no date yet): hidden from sale, shown
// as a teaser, released by hand (or later given a date).
async function scheduleDrop(productId, releaseAtIso) {
    const soon = !releaseAtIso;
    const at = soon ? null : new Date(releaseAtIso).getTime();
    if (!soon && !Number.isFinite(at)) throw new Error('Pick a release date and time.');
    if (!soon && at < Date.now() + MIN) throw new Error('Pick a time at least a minute from now.');
    const snap = await productSnapshot(productId);
    await setOnSite(productId, false); // nobody can buy it before the drop
    state.drops[productId] = {
        ...snap,
        releaseAt: soon ? null : new Date(at).toISOString(), status: 'scheduled', createdAt: new Date().toISOString(),
    };
    await saveState();
    syncPublic();
    return state.drops[productId];
}

async function cancelDrop(productId, releaseNow) {
    const drop = state.drops[productId];
    if (!drop) return;
    if (releaseNow) return releaseDrop(drop);
    drop.status = 'cancelled';
    await saveState();
    syncPublic();
}

async function releaseDrop(drop) {
    const d = await gql('mutation($p: ProductUpdateInput!) { productUpdate(product: $p) { userErrors { field message } } }', { p: { id: drop.productId, status: 'ACTIVE' } });
    userErrors(d.productUpdate.userErrors);
    await setOnSite(drop.productId, true);
    drop.status = 'released';
    drop.releasedAt = Date.now();
    await saveState();
    syncPublic();
    console.log(`[Shop] Released ${drop.title}`);
    await refreshDrop(drop).catch(() => {});
}
let ticking = false;
let lastSnapRefresh = 0;
async function tick() {
    if (ticking || !isConnected()) return;
    ticking = true;
    try {
        for (const drop of Object.values(state.drops)) {
            if (drop.status !== 'scheduled' || !drop.releaseAt || new Date(drop.releaseAt).getTime() > Date.now()) continue;
            try { await releaseDrop(drop); lastError = ''; }
            catch (e) { lastError = `Couldn't release ${drop.title}: ${e.message}`; console.error('[Shop]', lastError); }
        }
        // Drops show a copy of the product (name, photo, price). Re-check
        // Shopify every 2 minutes so price/name changes made there show up.
        const now = Date.now();
        if (now - lastSnapRefresh > 2 * MIN) {
            lastSnapRefresh = now;
            let changed = false;
            for (const drop of Object.values(state.drops)) {
                const live = drop.status === 'scheduled' || (drop.status === 'released' && now - (drop.releasedAt || 0) < 24 * 60 * MIN);
                if (!live) continue;
                try {
                    const snap = await productSnapshot(drop.productId);
                    for (const k of ['handle', 'title', 'image', 'price', 'compareAt', 'currency']) {
                        if ((drop[k] ?? null) !== (snap[k] ?? null)) { drop[k] = snap[k]; changed = true; }
                    }
                } catch (e) {
                    // Deleted or archived in Shopify: take its teaser off the site.
                    // Any other error is a Shopify hiccup: keep the old copy.
                    if (e.gone) {
                        drop.status = 'cancelled';
                        drop.cancelledWhy = 'product deleted or archived in Shopify';
                        changed = true;
                        console.log(`[Shop] Removed drop for ${drop.title || drop.productId}: ${e.message}`);
                    }
                }
            }
            if (changed) { await saveState(); syncPublic(); }
        }
        // Expired banners / old drops drop out of the public view.
        if (state.banner?.endsAt && new Date(state.banner.endsAt).getTime() < now && state.banner.text) {
            state.banner = { text: '', endsAt: null };
            await saveState();
            syncPublic();
        }
        // Live countdown cards on Discord (drop-countdown.js): redraw each minute, flip to "Out now" at release.
        // Not awaited: a slow Discord edit must never hold up releasing drops.
        countdown.countdownTick(state.drops).catch(e => console.error('[Shop] countdown:', e.message));
    } finally { ticking = false; }
}

// ---------------------------------------------------------------------------
// Discounts
// ---------------------------------------------------------------------------

const GETS = `customerGets {
    value { __typename ... on DiscountPercentage { percentage } ... on DiscountAmount { amount { amount currencyCode } } }
    items { __typename ... on AllDiscountItems { allItems } ... on DiscountProducts { products(first: 10) { nodes { title } } } ... on DiscountCollections { collections(first: 5) { nodes { title } } } }
}`;
const MIN_REQ = `minimumRequirement { __typename ... on DiscountMinimumSubtotal { greaterThanOrEqualToSubtotal { amount currencyCode } } ... on DiscountMinimumQuantity { greaterThanOrEqualToQuantity } }`;

async function listDiscounts() {
    const d = await gql(`{ discountNodes(first: 60, reverse: true, sortKey: CREATED_AT) { nodes { id discount {
        __typename
        ... on DiscountCodeBasic { title status startsAt endsAt asyncUsageCount usageLimit appliesOncePerCustomer codes(first: 1) { nodes { code } } ${GETS} ${MIN_REQ} }
        ... on DiscountAutomaticBasic { title status startsAt endsAt asyncUsageCount ${GETS} ${MIN_REQ} }
        ... on DiscountCodeFreeShipping { title status startsAt endsAt asyncUsageCount usageLimit codes(first: 1) { nodes { code } } ${MIN_REQ} }
        ... on DiscountAutomaticFreeShipping { title status startsAt endsAt asyncUsageCount }
        ... on DiscountCodeBxgy { title status startsAt endsAt asyncUsageCount codes(first: 1) { nodes { code } } }
        ... on DiscountAutomaticBxgy { title status startsAt endsAt asyncUsageCount }
        ... on DiscountCodeApp { title status startsAt endsAt asyncUsageCount codes(first: 1) { nodes { code } } }
        ... on DiscountAutomaticApp { title status startsAt endsAt asyncUsageCount }
    } } } }`);
    return d.discountNodes.nodes.map(n => {
        const x = n.discount || {};
        const t = x.__typename || '';
        const v = x.customerGets?.value;
        const items = x.customerGets?.items;
        return {
            id: n.id,
            kind: /^DiscountCode/.test(t) ? 'code' : 'automatic',
            type: /FreeShipping/.test(t) ? 'freeShipping' : /Bxgy/.test(t) ? 'bxgy' : /App/.test(t) ? 'app' : 'basic',
            title: x.title, status: x.status, startsAt: x.startsAt, endsAt: x.endsAt,
            used: x.asyncUsageCount ?? 0, usageLimit: x.usageLimit ?? null, oncePerCustomer: !!x.appliesOncePerCustomer,
            code: x.codes?.nodes?.[0]?.code || null,
            percentage: v?.__typename === 'DiscountPercentage' ? v.percentage : null,
            amount: v?.__typename === 'DiscountAmount' ? v.amount : null,
            appliesTo: !items ? null : items.__typename === 'AllDiscountItems' ? 'Everything'
                : items.__typename === 'DiscountProducts' ? items.products.nodes.map(p => p.title).join(', ')
                : items.__typename === 'DiscountCollections' ? items.collections.nodes.map(c => c.title).join(', ') : null,
            minSubtotal: x.minimumRequirement?.greaterThanOrEqualToSubtotal || null,
            minQuantity: x.minimumRequirement?.greaterThanOrEqualToQuantity || null,
        };
    });
}

async function createDiscount(b) {
    const title = String(b.title || '').trim().slice(0, 120);
    const code = String(b.code || '').trim().toUpperCase().replace(/\s+/g, '');
    const kind = b.kind === 'automatic' ? 'automatic' : 'code';
    const type = b.type === 'freeShipping' ? 'freeShipping' : 'basic';
    if (kind === 'code' && !/^[A-Z0-9_-]{4,40}$/.test(code)) throw new Error('Codes need 4 to 40 letters, numbers, - or _.');
    if (kind === 'code' && b.singleUse && code.length < 10) throw new Error('Single-use codes should be hard to guess: use at least 10 characters (the Random button makes a strong one).');
    if (!title && kind === 'automatic') throw new Error('Give the discount a name (shown at checkout).');
    const startsAt = b.startsAt ? new Date(b.startsAt).toISOString() : new Date().toISOString();
    const endsAt = b.endsAt ? new Date(b.endsAt).toISOString() : null;
    if (endsAt && endsAt <= startsAt) throw new Error('The end time has to be after the start.');

    const minimumRequirement = Number(b.minSubtotal) > 0
        ? { subtotal: { greaterThanOrEqualToSubtotal: money(b.minSubtotal) } }
        : undefined;

    let customerGets;
    if (type === 'basic') {
        const pct = Number(b.percentage);
        const amt = Number(b.amount);
        let value;
        if (pct > 0) {
            if (pct > 100) throw new Error('A percentage can\'t be more than 100.');
            value = { percentage: pct / 100 };
        } else if (amt > 0) value = { discountAmount: { amount: money(amt), appliesOnEachItem: false } };
        else throw new Error('Enter a percentage or an amount off.');
        const productIds = Array.isArray(b.productIds) ? b.productIds.filter(id => /^gid:\/\/shopify\/Product\/\d+$/.test(id)) : [];
        customerGets = { value, items: productIds.length ? { products: { productsToAdd: productIds } } : { all: true } };
    }

    const common = { title: title || code, startsAt, endsAt, ...(minimumRequirement ? { minimumRequirement } : {}) };
    const codeExtras = {
        code,
        usageLimit: b.singleUse ? 1 : Number(b.usageLimit) > 0 ? Math.floor(Number(b.usageLimit)) : null,
        appliesOncePerCustomer: b.singleUse ? true : !!b.oncePerCustomer,
        combinesWith: { orderDiscounts: false, productDiscounts: false, shippingDiscounts: true },
    };

    // Newer API versions use `context`, older ones `customerSelection`; try one, then the other.
    const tryBoth = async (build, run) => {
        try { return await run(build({ context: { all: 'ALL' } })); }
        catch (e) {
            if (!/context|customerSelection|InputObject|argument|field/i.test(e.message)) throw e;
            return run(build({ customerSelection: { all: true } }));
        }
    };

    if (kind === 'code' && type === 'basic') {
        return tryBoth(sel => ({ ...common, ...codeExtras, ...sel, customerGets }), async input => {
            const d = await gql('mutation($d: DiscountCodeBasicInput!) { discountCodeBasicCreate(basicCodeDiscount: $d) { codeDiscountNode { id } userErrors { field message } } }', { d: input });
            userErrors(d.discountCodeBasicCreate.userErrors);
            return d.discountCodeBasicCreate.codeDiscountNode.id;
        });
    }
    if (kind === 'code' && type === 'freeShipping') {
        return tryBoth(sel => ({ ...common, ...codeExtras, ...sel, destination: { all: true } }), async input => {
            const d = await gql('mutation($d: DiscountCodeFreeShippingInput!) { discountCodeFreeShippingCreate(freeShippingCodeDiscount: $d) { codeDiscountNode { id } userErrors { field message } } }', { d: input });
            userErrors(d.discountCodeFreeShippingCreate.userErrors);
            return d.discountCodeFreeShippingCreate.codeDiscountNode.id;
        });
    }
    if (kind === 'automatic' && type === 'freeShipping') {
        const d = await gql('mutation($d: DiscountAutomaticFreeShippingInput!) { discountAutomaticFreeShippingCreate(freeShippingAutomaticDiscount: $d) { automaticDiscountNode { id } userErrors { field message } } }',
            { d: { ...common, destination: { all: true }, combinesWith: { orderDiscounts: false, productDiscounts: true, shippingDiscounts: false } } });
        userErrors(d.discountAutomaticFreeShippingCreate.userErrors);
        return d.discountAutomaticFreeShippingCreate.automaticDiscountNode.id;
    }
    const d = await gql('mutation($d: DiscountAutomaticBasicInput!) { discountAutomaticBasicCreate(automaticBasicDiscount: $d) { automaticDiscountNode { id } userErrors { field message } } }',
        { d: { ...common, customerGets, combinesWith: { orderDiscounts: false, productDiscounts: false, shippingDiscounts: true } } });
    userErrors(d.discountAutomaticBasicCreate.userErrors);
    return d.discountAutomaticBasicCreate.automaticDiscountNode.id;
}

async function discountAction(id, action) {
    const isCode = /DiscountCodeNode/.test(id);
    const name = {
        activate: isCode ? 'discountCodeActivate' : 'discountAutomaticActivate',
        deactivate: isCode ? 'discountCodeDeactivate' : 'discountAutomaticDeactivate',
        delete: isCode ? 'discountCodeDelete' : 'discountAutomaticDelete',
    }[action];
    if (!name) throw new Error('Unknown action');
    const d = await gql(`mutation($id: ID!) { ${name}(id: $id) { userErrors { field message } } }`, { id });
    userErrors(d[name].userErrors);
}

// ---------------------------------------------------------------------------
// Orders (last 60 days is all read_orders allows)
// ---------------------------------------------------------------------------

async function listOrders() {
    const since = new Date(Date.now() - 30 * 24 * 60 * MIN).toISOString().slice(0, 10);
    const d = await gql(`query($q: String!) {
        orders(first: 100, reverse: true, sortKey: CREATED_AT, query: $q) { nodes {
            id name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus email
            totalPriceSet { shopMoney { amount currencyCode } }
            subtotalLineItemsQuantity
            lineItems(first: 5) { nodes { title quantity variantTitle } }
        } }
    }`, { q: `created_at:>=${since}` });
    const orders = d.orders.nodes.map(o => ({
        id: o.id, name: o.name, createdAt: o.createdAt, cancelled: !!o.cancelledAt, email: (o.email || '').toLowerCase(),
        payment: o.displayFinancialStatus, fulfillment: o.displayFulfillmentStatus,
        total: o.totalPriceSet?.shopMoney, items: o.subtotalLineItemsQuantity,
        lines: o.lineItems.nodes.map(l => `${l.quantity} × ${l.title}${l.variantTitle ? ` (${l.variantTitle})` : ''}`),
    }));
    const paid = orders.filter(o => !o.cancelled && /PAID|PARTIALLY_REFUNDED/.test(o.payment || ''));
    const revenue = {};
    for (const o of paid) if (o.total) revenue[o.total.currencyCode] = (revenue[o.total.currencyCode] || 0) + Number(o.total.amount);
    return { orders, last30: { count: paid.length, items: paid.reduce((s, o) => s + (o.items || 0), 0), revenue } };
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

async function status() {
    const c = creds();
    const base = {
        connected: isConnected(), shop: c.shop || null, adminUrl: c.shop ? `https://admin.shopify.com/store/${c.shop}` : null,
        fromEnv: !!process.env.SHOPIFY_CLIENT_ID, neededScopes: NEEDED_SCOPES,
        storefrontToken: !!state.storefrontToken, publicationId: state.publicationId || null,
        banner: state.banner, lastError,
        drops: Object.values(state.drops).filter(d => d.status === 'scheduled').sort((a, b) => (a.releaseAt || '9999').localeCompare(b.releaseAt || '9999')),
    };
    if (!base.connected) return base;
    try {
        const d = await gql('{ shop { name currencyCode myshopifyDomain primaryDomain { url } } }');
        let plan = null;
        try { plan = (await gql('{ shop { plan { publicDisplayName partnerDevelopment } } }')).shop.plan; } catch { /* older field names */ }
        const publications = await listPublications().catch(() => []);
        await ensurePublication();
        const granted = token.scopes;
        return {
            ...base, ok: true, name: d.shop.name, currency: d.shop.currencyCode, domain: d.shop.myshopifyDomain,
            primaryUrl: d.shop.primaryDomain?.url || null, plan,
            publications, publicationId: state.publicationId || null,
            missingScopes: granted.length ? NEEDED_SCOPES.filter(s => !granted.includes(s) && !granted.includes(s.replace('read_', 'write_'))) : [],
        };
    } catch (e) {
        return { ...base, ok: false, error: e.message };
    }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

const authCache = new Map(); // idToken → { email, super, until }
async function whoIs(req) {
    const idToken = /^Bearer (\S{20,4096})$/.exec(req.headers.authorization || '')?.[1];
    if (!idToken) return null;
    const hit = authCache.get(idToken);
    if (hit && hit.until > Date.now()) return hit;
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
    }).catch(() => null);
    if (!res?.ok) return null;
    const email = (await res.json().catch(() => ({}))).users?.[0]?.email?.toLowerCase();
    if (!email) return null;
    let allowed = email === ADMIN_EMAIL;
    if (!allowed) {
        // Admin roles live in Firestore adminRoles/{email}; the bot can read them.
        const r = await fetch(`${FS_BASE}/adminRoles/${encodeURIComponent(email)}?key=${FIREBASE_API_KEY}`).catch(() => null);
        const doc = r?.ok ? await r.json().catch(() => null) : null;
        allowed = doc?.fields?.permissions?.mapValue?.fields?.merch?.booleanValue === true;
    }
    if (authCache.size > 500) authCache.clear();
    const who = { email, super: email === ADMIN_EMAIL, allowed, until: Date.now() + 5 * MIN };
    authCache.set(idToken, who);
    return who;
}

function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}
function readBody(req, limit = 20000) {
    return new Promise((resolve, reject) => {
        let data = '';
        req.on('data', c => { data += c; if (data.length > limit) { reject(new Error('too big')); req.destroy(); } });
        req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('bad json')); } });
        req.on('error', reject);
    });
}

const isShopPath = p => p.startsWith('/api/shop/');

// Per-IP limit: the panel makes a handful of calls; this stops anyone hammering
// the endpoint (each unknown token costs a Firebase lookup).
const hits = new Map(); // ip -> timestamps in the last minute
function tooMany(ip) {
    const now = Date.now();
    const list = (hits.get(ip) || []).filter(t => now - t < MIN);
    list.push(now);
    hits.set(ip, list);
    if (hits.size > 5000) hits.clear();
    return list.length > 90;
}

async function handleShopHttp(req, res, url) {
    const ip = req.headers['fly-client-ip'] || req.socket.remoteAddress;
    if (tooMany(ip)) return send(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
    const who = await whoIs(req);
    if (!who?.allowed) return send(res, 401, { error: 'Sign in with an admin account that has Store access.' });
    const p = url.pathname.slice('/api/shop'.length);
    const body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req).catch(() => null) : null;
    if (body === null && ['POST', 'PATCH', 'PUT'].includes(req.method)) return send(res, 400, { error: 'Bad request' });

    try {
        if (p === '/status' && req.method === 'GET') return send(res, 200, { ...(await status()), canConnect: who.super });

        if (p === '/connect' && req.method === 'POST') {
            if (!who.super) return send(res, 403, { error: 'Only Kiernen can connect the store.' });
            const shop = normalizeShop(body.shop);
            if (!shop) return send(res, 400, { error: 'Enter the store name (the part before .myshopify.com).' });
            const prev = { ...state };
            state.shop = shop;
            if (body.clientId) state.clientId = String(body.clientId).trim();
            if (body.clientSecret) state.clientSecret = String(body.clientSecret).trim();
            if (typeof body.storefrontToken === 'string' && body.storefrontToken.trim()) state.storefrontToken = body.storefrontToken.trim();
            token = { value: '', expiresAt: 0, scopes: [] };
            try {
                await getToken(true);
                await gql('{ shop { name } }');
            } catch (e) {
                state = prev;
                token = { value: '', expiresAt: 0, scopes: [] };
                return send(res, 400, { error: e.message });
            }
            if (prev.shop && prev.shop !== shop) state.publicationId = '';
            await saveState();
            await ensurePublication().catch(() => {});
            syncPublic();
            return send(res, 200, await status());
        }

        if (p === '/disconnect' && req.method === 'POST') {
            if (!who.super) return send(res, 403, { error: 'Only Kiernen can disconnect the store.' });
            state.clientId = ''; state.clientSecret = ''; state.storefrontToken = ''; state.publicationId = '';
            token = { value: '', expiresAt: 0, scopes: [] };
            await saveState();
            syncPublic();
            return send(res, 200, await status());
        }

        if (p === '/settings' && req.method === 'POST') {
            if (typeof body.publicationId === 'string') state.publicationId = body.publicationId;
            if (typeof body.storefrontToken === 'string') {
                if (!who.super) return send(res, 403, { error: 'Only Kiernen can change the storefront token.' });
                state.storefrontToken = body.storefrontToken.trim();
            }
            if (body.banner !== undefined) {
                const text = String(body.banner?.text || '').trim().slice(0, 140);
                const endsAt = body.banner?.endsAt ? new Date(body.banner.endsAt).toISOString() : null;
                state.banner = { text, endsAt: text ? endsAt : null };
            }
            await saveState();
            syncPublic();
            return send(res, 200, await status());
        }

        if (p === '/products' && req.method === 'GET') return send(res, 200, await listProducts());
        let m = /^\/products\/(\d+)$/.exec(p);
        if (m && req.method === 'PATCH') {
            await updateProduct(`gid://shopify/Product/${m[1]}`, body);
            return send(res, 200, { ok: true });
        }
        m = /^\/products\/(\d+)\/drop$/.exec(p);
        if (m && req.method === 'POST') return send(res, 200, { drop: await scheduleDrop(`gid://shopify/Product/${m[1]}`, body.comingSoon ? null : body.releaseAt || 'missing') });
        if (m && req.method === 'DELETE') {
            await cancelDrop(`gid://shopify/Product/${m[1]}`, url.searchParams.get('release') === 'now');
            return send(res, 200, { ok: true });
        }

        // Live countdowns on Discord
        if (p === '/countdowns' && req.method === 'GET') return send(res, 200, { ...(await countdown.countdownChannels()), countdowns: await countdown.countdownList() });
        if (p === '/countdowns' && req.method === 'POST') {
            const ids = (Array.isArray(body.productIds) ? body.productIds : []).map(String);
            return send(res, 200, { countdowns: await countdown.postCountdown(ids, String(body.channelId || ''), state.drops) });
        }
        m = /^\/countdowns\/([a-f0-9]{10})$/.exec(p);
        if (m && req.method === 'DELETE') return send(res, 200, { countdowns: await countdown.removeCountdown(m[1]) });

        if (p === '/discounts' && req.method === 'GET') return send(res, 200, { discounts: await listDiscounts() });
        if (p === '/discounts' && req.method === 'POST') return send(res, 200, { id: await createDiscount(body) });
        m = /^\/discounts\/(DiscountCodeNode|DiscountAutomaticNode)\/(\d+)(?:\/(activate|deactivate))?$/.exec(p);
        if (m) {
            const id = `gid://shopify/${m[1]}/${m[2]}`;
            if (m[3] && req.method === 'POST') { await discountAction(id, m[3]); return send(res, 200, { ok: true }); }
            if (!m[3] && req.method === 'DELETE') { await discountAction(id, 'delete'); return send(res, 200, { ok: true }); }
        }

        if (p === '/orders' && req.method === 'GET') return send(res, 200, await listOrders());
        if (p === '/delivery' && req.method === 'GET') return send(res, 200, deliverySettings());
        if (p === '/delivery' && req.method === 'POST') {
            try { saveDelivery(body); } catch (e) { if (e.status) return send(res, e.status, { error: e.message }); throw e; }
            await saveState();
            syncPublic();
            return send(res, 200, deliverySettings());
        }

        return send(res, 404, { error: 'Not found' });
    } catch (e) {
        console.error('[Shop]', req.method, p, e.message);
        return send(res, 502, { error: e.message || 'Shopify request failed' });
    }
}

let started = false;
async function startShop() {
    if (started) return;
    started = true;
    await loadState();
    countdown.setDropsSource(() => state.drops);
    if (isConnected()) {
        syncPublic();
        // Older drops were saved without the sale price; fill it in.
        for (const d of Object.values(state.drops)) if (d.status === 'scheduled' && d.compareAt === undefined) refreshDrop(d).catch(() => {});
    }
    setInterval(() => tick().catch(e => console.error('[Shop] tick:', e.message)), 15 * 1000);
    tick().catch(() => {});
    console.log(`[Shop] ready (${isConnected() ? `connected to ${creds().shop}` : 'not connected'})`);
}

// gql / whoIs / userErrors are shared with supporters.js (supporter discount codes).
module.exports = { isShopPath, handleShopHttp, startShop, gql, whoIs, userErrors, isConnected, scopesGranted: () => token.scopes, deliveryEstimate,
    adminUrl: () => (creds().shop ? `https://admin.shopify.com/store/${creds().shop.replace(/\.myshopify\.com$/, '')}` : null) };
