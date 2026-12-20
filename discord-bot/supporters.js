/**
 * Supporter perks: Twitch subscribers get their own merch discount codes.
 *
 * Flow: a signed-in truebeast.io account presses "Connect Twitch" (Account →
 * Supporter perks). Twitch sends them back to /api/supporters/twitch/callback
 * here; we learn their Twitch user ID and ask Twitch (with Kiernen's
 * broadcaster token, scope channel:read:subscriptions) whether they're
 * subscribed and at which tier. Subscribers get one Shopify discount code per
 * item Kiernen picked, at the % set for their tier, limited to their own
 * Shopify customer (found or created by their account email), so the code only
 * works when they're signed in at checkout with that email. Unlimited uses
 * while subscribed; codes are deleted when the sub ends (rechecked every 3h,
 * and whenever they open the page).
 *
 * Price floor: a % is never allowed to bring an item below what TapStitch
 * charges (Shopify's "Cost per item", which TapStitch fills in) + the shipping
 * cost Kiernen enters, counted after the card fee (and 23% VAT for options with Charge tax on)
 * come off the discounted price. Checked when saving, and again on every sync
 * (so a sale started later can't push a code under the floor: the code's % drops).
 * Each item also gets suggested %s (tier 3 keeps SUGGEST_PROFIT per sale).
 *
 * State: /data/supporters.json (Twitch app secret + broadcaster refresh token
 * never leave the bot). Paths: /api/supporters/* on the recorder's server.
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { gql, whoIs, userErrors, isConnected, scopesGranted } = require('./shop');

const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY;
const DATA_DIR = process.env.RECORDINGS_DIR || (fs.existsSync('/data') ? '/data' : path.join(__dirname, 'data'));
const FILE = path.join(DATA_DIR, 'supporters.json');
const SITE = 'https://truebeast.io';
// Where Twitch sends a supporter back: a path on the site (default the account page).
const safeBack = (b) => (typeof b === 'string' && /^\/(?!\/)[\w\-./]{0,150}$/.test(b) ? b : '/account');
const SELF =process.env.PUBLIC_URL || 'https://truebeast-beast-bot.fly.dev';
const REDIRECT_URI = `${SELF}/api/supporters/twitch/callback`;
const MIN = 60 * 1000;
const TIERS = ['t1', 't2', 't3'];
// Price floor maths. Kiernen isn't VAT-registered (Dec 2026), so "Charge tax" is off and he keeps the
// whole price; an option with it on is counted as paying 23% Irish VAT. The card fee is a cautious guess at Shopify Payments (it's lower in
// practice), so the floor errs on the safe side.
const VAT_RATE = 0.23;
const CARD_FEE_PCT = 0.029, CARD_FEE_FIXED = 0.30;
// Suggested %: tier 3 keeps at least this much profit per sale, and never goes past SUGGEST_MAX.
const SUGGEST_PROFIT = 2, SUGGEST_MAX = 50;

let st = {
    secret: '',
    twitch: { clientId: '', clientSecret: '', broadcasterId: '', broadcasterLogin: '', refreshToken: '' },
    shipping: '0',
    items: {},  // productId -> { t1, t2, t3 } percentages
    users: {},  // uid -> { email, twitchId, twitchLogin, tier, active, checkedAt, customerId, codes: { productId: { code, id, pct } } }
    // twitchId -> { uid, login }. A Twitch account stays locked to the first TrueBeast account that
    // connected it, even after Disconnect, so one sub can't be passed around several accounts.
    // Only an admin can unlock one (Admin → Store → Supporters).
    claims: {},
};

// ── State ────────────────────────────────────────────────────────────────────
async function load() {
    try { st = { ...st, ...JSON.parse(await fsp.readFile(FILE, 'utf8')) }; } catch { /* first run */ }
    if (!st.secret) { st.secret = crypto.randomBytes(32).toString('hex'); await save(); }
    st.claims = st.claims || {};
    let added = false;
    for (const [uid, u] of Object.entries(st.users)) {
        if (u.twitchId && !st.claims[u.twitchId]) { st.claims[u.twitchId] = { uid, login: u.twitchLogin }; added = true; }
    }
    if (added) await save();
}
let saving = Promise.resolve();
function save() {
    saving = saving.then(async () => {
        await fsp.mkdir(DATA_DIR, { recursive: true });
        await fsp.writeFile(FILE + '.tmp', JSON.stringify(st, null, 1));
        await fsp.rename(FILE + '.tmp', FILE);
    }).catch(e => console.error('[Supporters] save failed:', e.message));
    return saving;
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}
function redirect(res, to) { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' }); res.end(); }
function readBody(req, limit = 50000) {
    return new Promise((resolve, reject) => {
        let data = '';
        req.on('data', c => { data += c; if (data.length > limit) { reject(new Error('too big')); req.destroy(); } });
        req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('bad json')); } });
        req.on('error', reject);
    });
}
const b64u = s => Buffer.from(s).toString('base64url');
const sign = s => crypto.createHmac('sha256', st.secret).update(s).digest('base64url');
function makeState(obj) { const p = b64u(JSON.stringify({ ...obj, e: Date.now() + 15 * MIN })); return `${p}.${sign(p)}`; }
function readState(s) {
    const [p, sig] = String(s || '').split('.');
    if (!p || !sig) return null;
    const a = Buffer.from(sign(p)), b = Buffer.from(sig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try { const o = JSON.parse(Buffer.from(p, 'base64url').toString()); return o.e > Date.now() ? o : null; } catch { return null; }
}
const twitchReady = () => !!(st.twitch.clientId && st.twitch.clientSecret);
const broadcasterReady = () => twitchReady() && !!(st.twitch.refreshToken && st.twitch.broadcasterId);
const money = n => (Math.round(n * 100) / 100).toFixed(2);

// Signed-in site user (any account, not only admins).
const userCache = new Map();
async function siteUser(req) {
    const idToken = /^Bearer (\S{20,4096})$/.exec(req.headers.authorization || '')?.[1];
    if (!idToken) return null;
    const hit = userCache.get(idToken);
    if (hit && hit.until > Date.now()) return hit;
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
    }).catch(() => null);
    if (!r?.ok) return null;
    const u = (await r.json().catch(() => ({}))).users?.[0];
    if (!u?.localId || !u.email) return null;
    if (userCache.size > 500) userCache.clear();
    const who = { uid: u.localId, email: u.email.toLowerCase(), until: Date.now() + 5 * MIN };
    userCache.set(idToken, who);
    return who;
}

// ── Twitch ───────────────────────────────────────────────────────────────────
async function twitchTokenExchange(params) {
    const r = await fetch('https://id.twitch.tv/oauth2/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: st.twitch.clientId, client_secret: st.twitch.clientSecret, ...params }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.access_token) throw new Error(d.message || `Twitch said ${r.status}`);
    return d;
}
async function twitchMe(accessToken) {
    const r = await fetch('https://api.twitch.tv/helix/users', { headers: { Authorization: `Bearer ${accessToken}`, 'Client-Id': st.twitch.clientId } });
    const u = (await r.json().catch(() => ({}))).data?.[0];
    if (!u?.id) throw new Error('Twitch didn\'t say who you are.');
    return { id: u.id, login: u.login, name: u.display_name || u.login };
}
let bToken = { value: '', until: 0 };
async function broadcasterToken(force) {
    if (!force && bToken.value && bToken.until > Date.now()) return bToken.value;
    const d = await twitchTokenExchange({ grant_type: 'refresh_token', refresh_token: st.twitch.refreshToken });
    if (d.refresh_token && d.refresh_token !== st.twitch.refreshToken) { st.twitch.refreshToken = d.refresh_token; await save(); }
    bToken = { value: d.access_token, until: Date.now() + Math.max(60, (d.expires_in || 3600) - 120) * 1000 };
    return bToken.value;
}
/** { active, tier } for a Twitch user ID. Throws if Twitch can't be asked. */
async function checkSub(twitchId) {
    if (!broadcasterReady()) throw new Error('Supporter checks aren\'t set up yet.');
    const ask = async force => fetch(`https://api.twitch.tv/helix/subscriptions?broadcaster_id=${st.twitch.broadcasterId}&user_id=${encodeURIComponent(twitchId)}`, {
        headers: { Authorization: `Bearer ${await broadcasterToken(force)}`, 'Client-Id': st.twitch.clientId },
    });
    let r = await ask(false);
    if (r.status === 401) r = await ask(true);
    if (!r.ok) throw new Error(`Twitch subscription check failed (${r.status}).`);
    const sub = (await r.json()).data?.[0];
    if (!sub) return { active: false, tier: 0 };
    return { active: true, tier: Math.min(3, Math.max(1, Math.round(Number(sub.tier || 1000) / 1000))) };
}

// ── Shopify: products, price floor, customers, codes ─────────────────────────
let infoCache = { at: 0, data: null };
async function productsInfo(force) {
    if (!force && infoCache.data && Date.now() - infoCache.at < 2 * MIN) return infoCache.data;
    const d = await gql(`{ products(first: 100, query: "status:active") { nodes {
        id title handle featuredMedia { preview { image { url } } }
        variants(first: 100) { nodes { price taxable inventoryItem { unitCost { amount } } } }
    } } shop { currencyCode taxesIncluded } }`);
    const ship = Number(st.shipping) || 0;
    // Kiernen isn't VAT-registered, so his products have "Charge tax" off and he keeps the whole
    // price. An option that still has it on (TapStitch ticks it on new products) is counted as
    // paying 23% VAT out of its VAT-inclusive price, to be safe. `keep` = share of a price left
    // after VAT (if charged) and the card fee's %.
    const keepOf = v => (v.taxable ? (d.shop.taxesIncluded ? 1 / (1 + VAT_RATE) : 1) : 1) - CARD_FEE_PCT;
    // The biggest % that keeps every option at or above cost + shipping + `profit`.
    const maxPctAt = (vs, profit) => Math.max(0, Math.min(...vs.map(v => {
        if (!(v.price > 0)) return 0;
        const lowest = (v.cost + ship + profit + CARD_FEE_FIXED) / v.keep; // lowest price that still covers it
        return Math.floor((1 - lowest / v.price) * 100 + 1e-9);
    })));
    const items = d.products.nodes.map(p => {
        const vs = p.variants.nodes.map(v => ({ price: Number(v.price), keep: keepOf(v), taxed: !!v.taxable, cost: v.inventoryItem?.unitCost ? Number(v.inventoryItem.unitCost.amount) : null }));
        const costKnown = vs.length > 0 && vs.every(v => v.cost !== null);
        const maxPct = costKnown ? maxPctAt(vs, 0) : 0;
        // Suggested %: tier 3 gets the most while still leaving SUGGEST_PROFIT per sale (capped
        // at SUGGEST_MAX); tiers 1 and 2 get a share of that, scaled to what each sub costs.
        const t3 = costKnown ? Math.min(SUGGEST_MAX, maxPctAt(vs, SUGGEST_PROFIT)) : 0;
        const suggest = { t1: Math.floor(t3 * 0.45), t2: Math.floor(t3 * 0.65), t3 };
        // What Kiernen keeps per sale at full price and at each suggested % (cheapest-margin option).
        const keepAt = pct => costKnown ? Math.min(...vs.map(v => v.price * (1 - pct / 100) * v.keep - CARD_FEE_FIXED - v.cost - ship)) : null;
        return {
            productId: p.id, title: p.title, handle: p.handle, image: p.featuredMedia?.preview?.image?.url || null,
            price: Math.min(...vs.map(v => v.price)), cost: costKnown ? Math.max(...vs.map(v => v.cost)) : null, costKnown, maxPct,
            taxed: vs.some(v => v.taxed), keep: vs.length ? Math.min(...vs.map(v => v.keep)) : 1 - CARD_FEE_PCT,
            suggest, profit: costKnown ? { full: keepAt(0), t1: keepAt(suggest.t1), t2: keepAt(suggest.t2), t3: keepAt(suggest.t3) } : null,
        };
    });
    infoCache = { at: Date.now(), data: { currency: d.shop.currencyCode, keep: 1 - CARD_FEE_PCT, items, byId: Object.fromEntries(items.map(i => [i.productId, i])) } };
    return infoCache.data;
}

async function customerId(u) {
    if (u.customerId) return u.customerId;
    const q = await gql('query($q: String!) { customers(first: 1, query: $q) { nodes { id } } }', { q: `email:"${u.email.replace(/"/g, '')}"` });
    let id = q.customers.nodes[0]?.id;
    if (!id) {
        const c = await gql('mutation($i: CustomerInput!) { customerCreate(input: $i) { customer { id } userErrors { field message } } }', { i: { email: u.email } });
        userErrors(c.customerCreate.userErrors);
        id = c.customerCreate.customer.id;
    }
    u.customerId = id;
    await save();
    return id;
}

function newCode() {
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let s = '';
    for (const b of crypto.randomBytes(10)) s += abc[b % abc.length];
    return `TB-SUB-${s}`;
}

async function createCode(u, item, pct, cust) {
    const code = newCode();
    const base = {
        title: `Supporter T${u.tier} · ${item.title} · ${u.twitchLogin}`.slice(0, 120), code, startsAt: new Date().toISOString(),
        customerGets: { value: { percentage: pct / 100 }, items: { products: { productsToAdd: [item.productId] } } },
        // Supporter codes each cover one item, so they can stack with each other (one per item in
        // the cart). Store-tab codes and automatic discounts don't combine with product discounts,
        // so they can't stack on top and push an item under the floor.
        combinesWith: { orderDiscounts: false, productDiscounts: true, shippingDiscounts: true },
        appliesOncePerCustomer: false, usageLimit: null,
    };
    const run = async input => {
        const d = await gql('mutation($d: DiscountCodeBasicInput!) { discountCodeBasicCreate(basicCodeDiscount: $d) { codeDiscountNode { id } userErrors { field message } } }', { d: input });
        userErrors(d.discountCodeBasicCreate.userErrors);
        return d.discountCodeBasicCreate.codeDiscountNode.id;
    };
    let id;
    try { id = await run({ ...base, context: { customers: { add: [cust] } } }); }
    catch (e) {
        if (!/context|customerSelection|InputObject|argument|field/i.test(e.message)) throw e;
        id = await run({ ...base, customerSelection: { customers: { add: [cust] } } });
    }
    return { code, id, pct };
}
async function updateCodePct(c, item, pct) {
    const d = await gql('mutation($id: ID!, $d: DiscountCodeBasicInput!) { discountCodeBasicUpdate(id: $id, basicCodeDiscount: $d) { codeDiscountNode { id } userErrors { field message } } }',
        { id: c.id, d: { customerGets: { value: { percentage: pct / 100 }, items: { products: { productsToAdd: [item.productId] } } } } });
    userErrors(d.discountCodeBasicUpdate.userErrors);
    c.pct = pct;
}
async function deleteCode(c) {
    const d = await gql('mutation($id: ID!) { discountCodeDelete(id: $id) { userErrors { field message } } }', { id: c.id });
    const errs = d.discountCodeDelete.userErrors || [];
    if (errs.length && !/not exist|not found/i.test(errs.map(e => e.message).join(' '))) userErrors(errs);
}

/** The % this user's tier gets on an item, after the price floor. */
function pctFor(u, item) {
    const set = Number(st.items[item.productId]?.[`t${u.tier}`]) || 0;
    return Math.max(0, Math.min(Math.floor(set), item.maxPct));
}

// Makes the user's Shopify codes match their tier and the current settings.
const syncing = new Map();
function syncUser(uid) {
    if (syncing.has(uid)) return syncing.get(uid);
    const p = (async () => {
        const u = st.users[uid];
        if (!u || !isConnected()) return;
        u.codes = u.codes || {};
        const info = await productsInfo();
        const want = {};
        if (u.active && u.tier) for (const pid of Object.keys(st.items)) {
            const item = info.byId[pid];
            if (!item) continue;
            const pct = pctFor(u, item);
            if (pct >= 1) want[pid] = pct;
        }
        for (const [pid, c] of Object.entries(u.codes)) {
            if (want[pid]) continue;
            try { await deleteCode(c); delete u.codes[pid]; }
            catch (e) { console.error('[Supporters] delete code failed:', e.message); }
        }
        const cust = Object.keys(want).length ? await customerId(u) : null;
        for (const [pid, pct] of Object.entries(want)) {
            const item = info.byId[pid];
            const have = u.codes[pid];
            try {
                if (!have) u.codes[pid] = await createCode(u, item, pct, cust);
                else if (have.pct !== pct) {
                    try { await updateCodePct(have, item, pct); }
                    catch { u.codes[pid] = await createCode(u, item, pct, cust); } // deleted in Shopify by hand
                }
            } catch (e) { console.error(`[Supporters] code for ${item.title} failed:`, e.message); u.lastError = e.message; }
        }
        await save();
    })().finally(() => syncing.delete(uid));
    syncing.set(uid, p);
    return p;
}

async function recheck(uid) {
    const u = st.users[uid];
    if (!u?.twitchId) return;
    const r = await checkSub(u.twitchId);
    u.active = r.active; u.tier = r.tier; u.checkedAt = new Date().toISOString();
    await save();
    await syncUser(uid);
}

async function syncEveryone(alsoRecheck) {
    for (const uid of Object.keys(st.users)) {
        try { alsoRecheck ? await recheck(uid) : await syncUser(uid); }
        catch (e) { console.error('[Supporters] sync', uid, e.message); }
    }
}

// ── What each side sees ──────────────────────────────────────────────────────
async function meView(who) {
    const u = st.users[who.uid];
    const base = { ready: broadcasterReady() && isConnected(), canConnect: twitchReady(), email: who.email };
    if (!u) return { ...base, connected: false };
    let codes = [];
    try {
        const info = await productsInfo();
        codes = Object.entries(u.codes || {}).map(([pid, c]) => {
            const item = info.byId[pid];
            if (!item) return null;
            return { productId: pid, title: item.title, handle: item.handle, image: item.image, pct: c.pct, code: c.code, price: money(item.price), after: money(item.price * (1 - c.pct / 100)), currency: info.currency };
        }).filter(Boolean);
    } catch { /* Shopify hiccup: show status without codes */ }
    return { ...base, connected: true, twitchLogin: u.twitchLogin, active: !!u.active, tier: u.tier || 0, checkedAt: u.checkedAt, codes };
}

async function adminView() {
    const granted = scopesGranted() || [];
    let info = null, err = '';
    if (isConnected()) { try { info = await productsInfo(true); } catch (e) { err = e.message; } }
    return {
        storeConnected: isConnected(), error: err,
        missingScopes: ['read_customers', 'write_customers'].filter(s => granted.length && !granted.includes(s) && !granted.includes(s.replace('read_', 'write_'))),
        twitch: { appSet: twitchReady(), clientId: st.twitch.clientId, channel: st.twitch.broadcasterLogin || '', connected: broadcasterReady(), redirectUri: REDIRECT_URI },
        shipping: st.shipping, currency: info?.currency || 'EUR',
        // For the tab's live maths while typing: share of a price left after VAT and the card fee's %.
        floor: { keep: info?.keep ?? (1 / (1 + VAT_RATE) - CARD_FEE_PCT), feeFixed: CARD_FEE_FIXED, vat: VAT_RATE, feePct: CARD_FEE_PCT, suggestProfit: SUGGEST_PROFIT },
        items: (info?.items || []).map(i => ({ ...i, price: money(i.price), cost: i.cost === null ? null : money(i.cost), pcts: st.items[i.productId] || {} })),
        supporters: Object.values(st.users).map(u => ({ twitchId: u.twitchId, twitchLogin: u.twitchLogin, active: !!u.active, tier: u.tier || 0, codes: Object.keys(u.codes || {}).length, checkedAt: u.checkedAt })),
        // Locked to an account that has since disconnected them.
        locked: Object.entries(st.claims).filter(([tid, c]) => st.users[c.uid]?.twitchId !== tid).map(([tid, c]) => ({ twitchId: tid, twitchLogin: c.login })),
    };
}

// ── HTTP ─────────────────────────────────────────────────────────────────────
const isSupportersPath = p => p.startsWith('/api/supporters/');
const pendingEmail = new Map(); // uid -> account email, between Connect and Twitch's callback
const hits = new Map();
function tooMany(key, max) {
    const now = Date.now();
    const list = (hits.get(key) || []).filter(t => now - t < MIN);
    list.push(now);
    hits.set(key, list);
    if (hits.size > 5000) hits.clear();
    return list.length > max;
}

async function handleSupportersHttp(req, res, url) {
    const ip = req.headers['fly-client-ip'] || req.socket.remoteAddress;
    if (tooMany(ip, 60)) return send(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
    const p = url.pathname.slice('/api/supporters'.length);
    const isWrite = ['POST', 'PUT', 'PATCH'].includes(req.method);
    const body = isWrite ? await readBody(req).catch(() => null) : null;
    if (isWrite && body === null) return send(res, 400, { error: 'Bad request' });

    try {
        // Twitch sends the browser back here (no Firebase token on a redirect).
        if (p === '/twitch/callback' && req.method === 'GET') {
            const s = readState(url.searchParams.get('state'));
            const back = (q) => {
                if (s?.k === 'b') return redirect(res, `${SITE}/admin?twitch=${encodeURIComponent(q)}#store`);
                const to = safeBack(s?.r);
                return redirect(res, `${SITE}${to}?twitch=${encodeURIComponent(q)}${to === '/account' ? '#perks' : ''}`);
            };
            if (!s) return back('expired');
            if (url.searchParams.get('error')) return back('cancelled');
            const tok = await twitchTokenExchange({ grant_type: 'authorization_code', code: url.searchParams.get('code') || '', redirect_uri: REDIRECT_URI });
            const me = await twitchMe(tok.access_token);
            if (s.k === 'b') {
                if (!tok.refresh_token) return back('error');
                st.twitch.refreshToken = tok.refresh_token; st.twitch.broadcasterId = me.id; st.twitch.broadcasterLogin = me.login;
                bToken = { value: '', until: 0 };
                await save();
                syncEveryone(true).catch(() => {});
                return back('channel');
            }
            // One Twitch account per TrueBeast account, for good (see st.claims).
            const claim = st.claims[me.id];
            const usedNow = Object.entries(st.users).find(([uid, u]) => u.twitchId === me.id && uid !== s.u);
            if ((claim && claim.uid !== s.u) || usedNow) return back('taken');
            const prev = st.users[s.u];
            const email = pendingEmail.get(s.u) || prev?.email;
            if (!email) return back('expired');
            pendingEmail.delete(s.u);
            // Switching to a different Twitch account: drop the old one's codes first.
            if (prev?.twitchId && prev.twitchId !== me.id) {
                for (const c of Object.values(prev.codes || {})) await deleteCode(c).catch(() => {});
                prev.codes = {}; prev.active = false; prev.tier = 0;
            }
            st.claims[me.id] = { uid: s.u, login: me.name };
            st.users[s.u] = { ...(prev || {}), email, twitchId: me.id, twitchLogin: me.name, codes: prev?.codes || {} };
            await save();
            if (!broadcasterReady()) return back('linked'); // checked automatically once Kiernen connects the channel
            try { await recheck(s.u); } catch (e) { console.error('[Supporters] first check failed:', e.message); }
            return back(st.users[s.u].active ? 'ok' : 'notsub');
        }

        // Public: which items have supporter discounts (for "Twitch subs get X% off" on product pages).
        if (p === '/offers' && req.method === 'GET') {
            const offers = {};
            if (broadcasterReady() && isConnected()) {
                try {
                    const info = await productsInfo();
                    for (const [pid, t] of Object.entries(st.items)) {
                        const item = info.byId[pid];
                        if (!item) continue;
                        const row = {};
                        for (const k of TIERS) { const v = Math.min(Number(t[k]) || 0, item.maxPct); if (v >= 1) row[k] = v; }
                        if (Object.keys(row).length) offers[item.handle] = row;
                    }
                } catch { /* Shopify hiccup: no offers shown */ }
            }
            res.setHeader('Cache-Control', 'public, max-age=60');
            return send(res, 200, { ready: broadcasterReady() && isConnected(), offers });
        }

        // ── Admin ──
        if (p.startsWith('/admin')) {
            const who = await whoIs(req);
            if (!who?.allowed) return send(res, 401, { error: 'Sign in with an admin account that has Store access.' });
            if (p === '/admin' && req.method === 'GET') return send(res, 200, await adminView());
            if (p === '/admin/settings' && req.method === 'POST') {
                const ship = Number(String(body.shipping ?? st.shipping).replace(',', '.'));
                if (!Number.isFinite(ship) || ship < 0 || ship > 1000) return send(res, 400, { error: 'Enter the shipping cost as a number, like 6.50.' });
                st.shipping = ship.toFixed(2);
                infoCache = { at: 0, data: null };
                const info = await productsInfo(true);
                if (body.items && typeof body.items === 'object') {
                    const next = {}, problems = [];
                    for (const [pid, t] of Object.entries(body.items)) {
                        const item = info.byId[pid];
                        if (!item) continue;
                        const row = {};
                        for (const k of TIERS) {
                            const v = Math.floor(Number(t?.[k]) || 0);
                            if (v < 0 || v > 100) problems.push(`${item.title}: percentages go from 0 to 100.`);
                            else if (v > item.maxPct) problems.push(item.costKnown
                                ? `${item.title}: ${v}% would sell it at a loss (under TapStitch's cost + shipping once VAT and card fees come off). ${item.maxPct}% is the most it can take.`
                                : `${item.title}: Shopify has no cost for it, so it can't get a discount until the cost is filled in.`);
                            else if (v > 0) row[k] = v;
                        }
                        if (Object.keys(row).length) next[pid] = row;
                    }
                    if (problems.length) return send(res, 400, { error: [...new Set(problems)].join(' ') });
                    st.items = next;
                }
                await save();
                syncEveryone(false).catch(() => {});
                return send(res, 200, await adminView());
            }
            if (p === '/admin/twitch' && req.method === 'POST') {
                if (!who.super) return send(res, 403, { error: 'Only Kiernen can change the Twitch app.' });
                const id = String(body.clientId || '').trim(), sec = String(body.clientSecret || '').trim();
                if (!/^[a-z0-9]{20,40}$/i.test(id)) return send(res, 400, { error: 'That doesn\'t look like a Twitch Client ID.' });
                if (sec && !/^[a-z0-9]{20,40}$/i.test(sec)) return send(res, 400, { error: 'That doesn\'t look like a Twitch Client Secret.' });
                if (id !== st.twitch.clientId) { st.twitch.refreshToken = ''; st.twitch.broadcasterId = ''; st.twitch.broadcasterLogin = ''; }
                st.twitch.clientId = id;
                if (sec) st.twitch.clientSecret = sec;
                if (!st.twitch.clientSecret) return send(res, 400, { error: 'Paste the Client Secret too.' });
                await save();
                return send(res, 200, await adminView());
            }
            if (p === '/admin/twitch-url' && req.method === 'POST') {
                if (!who.super) return send(res, 403, { error: 'Only Kiernen can connect the channel.' });
                if (!twitchReady()) return send(res, 400, { error: 'Save the Twitch app first.' });
                const q = new URLSearchParams({ client_id: st.twitch.clientId, redirect_uri: REDIRECT_URI, response_type: 'code', scope: 'channel:read:subscriptions', state: makeState({ k: 'b' }), force_verify: 'true' });
                return send(res, 200, { url: `https://id.twitch.tv/oauth2/authorize?${q}` });
            }
            if (p === '/admin/unlock' && req.method === 'POST') {
                // Frees a Twitch account so a different TrueBeast account can connect it (disconnects it if connected).
                const tid = String(body.twitchId || '');
                if (!st.claims[tid]) return send(res, 404, { error: 'That Twitch account isn\'t locked.' });
                for (const [uid, u] of Object.entries(st.users)) {
                    if (u.twitchId !== tid) continue;
                    for (const c of Object.values(u.codes || {})) await deleteCode(c).catch(() => {});
                    delete st.users[uid];
                }
                delete st.claims[tid];
                await save();
                return send(res, 200, await adminView());
            }
            if (p === '/admin/recheck' && req.method === 'POST') {
                syncEveryone(true).catch(() => {});
                return send(res, 200, { ok: true });
            }
            return send(res, 404, { error: 'Not found' });
        }

        // ── Signed-in supporters ──
        const who = await siteUser(req);
        if (!who) return send(res, 401, { error: 'Sign in first.' });
        if (p === '/me' && req.method === 'GET') {
            const u = st.users[who.uid];
            if (u && u.email !== who.email) { u.email = who.email; u.customerId = ''; } // account email changed
            if (u?.twitchId && broadcasterReady() && (!u.checkedAt || Date.now() - new Date(u.checkedAt).getTime() > 30 * MIN)) {
                await recheck(who.uid).catch(e => console.error('[Supporters] recheck:', e.message));
            }
            return send(res, 200, await meView(who));
        }
        if (p === '/connect' && req.method === 'POST') {
            if (!twitchReady()) return send(res, 400, { error: 'Twitch connecting isn\'t switched on yet. Check back soon!' });
            // The email stays here (not in the state Twitch sees).
            pendingEmail.set(who.uid, who.email);
            if (pendingEmail.size > 2000) pendingEmail.clear();
            const q = new URLSearchParams({ client_id: st.twitch.clientId, redirect_uri: REDIRECT_URI, response_type: 'code', scope: '', state: makeState({ k: 'u', u: who.uid, r: safeBack(body.back) }), force_verify: 'true' });
            return send(res, 200, { url: `https://id.twitch.tv/oauth2/authorize?${q}` });
        }
        if (p === '/recheck' && req.method === 'POST') {
            if (tooMany(`re:${who.uid}`, 3)) return send(res, 429, { error: 'Give it a minute before checking again.' });
            await recheck(who.uid);
            return send(res, 200, await meView(who));
        }
        if (p === '/disconnect' && req.method === 'POST') {
            const u = st.users[who.uid];
            if (u) {
                for (const c of Object.values(u.codes || {})) await deleteCode(c).catch(() => {});
                delete st.users[who.uid];
                await save();
            }
            return send(res, 200, await meView(who));
        }
        return send(res, 404, { error: 'Not found' });
    } catch (e) {
        console.error('[Supporters]', req.method, p, e.message);
        if (p === '/twitch/callback') {
            const s = readState(url.searchParams.get('state'));
            const to = safeBack(s?.r);
            return redirect(res, `${SITE}${to}?twitch=error${to === '/account' ? '#perks' : ''}`);
        }
        return send(res, 502, { error: e.message || 'Something went wrong.' });
    }
}

let started = false;
async function startSupporters() {
    if (started) return;
    started = true;
    await load();
    // Subs end and sales start: recheck everyone every 3 hours.
    setInterval(() => { if (broadcasterReady() && isConnected()) syncEveryone(true).catch(() => {}); }, 3 * 60 * MIN);
    // And once soon after boot, so settings changed while the bot was down apply straight away.
    setTimeout(() => { if (broadcasterReady() && isConnected()) syncEveryone(false).catch(() => {}); }, MIN);
    console.log(`[Supporters] ready (${broadcasterReady() ? `Twitch channel ${st.twitch.broadcasterLogin}` : 'Twitch not connected'}, ${Object.keys(st.users).length} supporters)`);
}

module.exports = { isSupportersPath, handleSupportersHttp, startSupporters };
