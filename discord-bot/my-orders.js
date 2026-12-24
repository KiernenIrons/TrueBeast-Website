/**
 * "My orders" for the website's Account → Orders tab.
 *
 * GET /api/orders/mine with the visitor's Firebase ID token. Returns the
 * Shopify orders placed with that account's email, newest first: items,
 * prices, discounts, shipping, payment/delivery status and tracking.
 *
 * Only for verified emails, so nobody can see someone else's orders by signing
 * up with their address. Shopify doesn't let this app read buyer names or
 * street addresses (protected customer data), so only town + country are shown.
 */
const { gql } = require('./shop');

const MIN = 60 * 1000;
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY;

const isOrdersPath = p => p.startsWith('/api/orders/');

function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
}

const hits = new Map();
function tooMany(key, max) {
    const now = Date.now();
    const list = (hits.get(key) || []).filter(t => now - t < MIN);
    list.push(now);
    hits.set(key, list);
    if (hits.size > 5000) hits.clear();
    return list.length > max;
}

// Signed-in site user, with whether their email is verified.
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
    const who = { uid: u.localId, email: u.email.toLowerCase(), verified: u.emailVerified === true, until: Date.now() + 5 * MIN };
    userCache.set(idToken, who);
    return who;
}

const ORDERS_Q = `query($q: String!) {
  orders(first: 50, sortKey: CREATED_AT, reverse: true, query: $q) { nodes {
    id name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus email
    subtotalPriceSet { shopMoney { amount currencyCode } }
    totalDiscountsSet { shopMoney { amount } }
    totalShippingPriceSet { shopMoney { amount } }
    totalTaxSet { shopMoney { amount } }
    totalPriceSet { shopMoney { amount currencyCode } }
    totalRefundedSet { shopMoney { amount } }
    shippingLine { title }
    shippingAddress { city country }
    lineItems(first: 50) { nodes {
      title variantTitle quantity
      image { url(transform: { maxWidth: 240 }) }
      originalUnitPriceSet { shopMoney { amount } }
      discountAllocations { allocatedAmountSet { shopMoney { amount } } }
      product { handle }
    } }
    fulfillments(first: 10) { displayStatus createdAt trackingInfo(first: 5) { company number url } }
  } }
}`;

const num = m => Number(m?.shopMoney?.amount ?? 0);

function shape(o) {
    const currency = o.totalPriceSet?.shopMoney?.currencyCode || 'EUR';
    const tracking = [];
    for (const f of o.fulfillments || []) for (const t of f.trackingInfo || []) {
        if (t.number || t.url) tracking.push({ company: t.company || '', number: t.number || '', url: t.url || '' });
    }
    return {
        id: o.id.split('/').pop(), name: o.name, createdAt: o.createdAt, cancelled: !!o.cancelledAt,
        payment: o.displayFinancialStatus, fulfillment: o.displayFulfillmentStatus,
        delivery: (o.fulfillments || []).map(f => f.displayStatus).filter(Boolean).pop() || null,
        currency,
        subtotal: num(o.subtotalPriceSet), discounts: num(o.totalDiscountsSet), shipping: num(o.totalShippingPriceSet),
        tax: num(o.totalTaxSet), total: num(o.totalPriceSet), refunded: num(o.totalRefundedSet),
        shippingMethod: o.shippingLine?.title || '',
        shipTo: [o.shippingAddress?.city, o.shippingAddress?.country].filter(Boolean).join(', '),
        items: (o.lineItems?.nodes || []).map(l => ({
            title: l.title, variant: l.variantTitle && l.variantTitle !== 'Default Title' ? l.variantTitle : '',
            quantity: l.quantity, image: l.image?.url || null, handle: l.product?.handle || null,
            unitPrice: num(l.originalUnitPriceSet),
            // Discount codes are allocated per line; the item price after them.
            total: Math.max(0, num(l.originalUnitPriceSet) * l.quantity - (l.discountAllocations || []).reduce((n, a) => n + num(a.allocatedAmountSet), 0)),
        })),
        tracking,
    };
}

const cache = new Map(); // email -> { at, data }
async function ordersFor(email) {
    const hit = cache.get(email);
    if (hit && Date.now() - hit.at < MIN) return hit.data;
    const d = await gql(ORDERS_Q, { q: `email:"${email.replace(/["\\]/g, '')}"` });
    // Shopify's search is fuzzy; keep only exact email matches.
    const data = d.orders.nodes.filter(o => (o.email || '').toLowerCase() === email).map(shape);
    if (cache.size > 500) cache.clear();
    cache.set(email, { at: Date.now(), data });
    return data;
}

async function handleOrdersHttp(req, res, url) {
    const ip = req.headers['fly-client-ip'] || req.socket.remoteAddress;
    if (tooMany(ip, 30)) return send(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
    const p = url.pathname.slice('/api/orders'.length);
    try {
        if (p === '/mine' && req.method === 'GET') {
            const who = await siteUser(req);
            if (!who) return send(res, 401, { error: 'Sign in to see your orders.' });
            if (!who.verified) return send(res, 200, { verified: false, email: who.email, orders: [] });
            return send(res, 200, { verified: true, email: who.email, orders: await ordersFor(who.email) });
        }
        return send(res, 404, { error: 'Not found' });
    } catch (e) {
        console.error('[Orders] failed:', e.message);
        return send(res, 500, { error: 'Couldn\'t load your orders right now. Try again in a minute.' });
    }
}

module.exports = { isOrdersPath, handleOrdersHttp };
