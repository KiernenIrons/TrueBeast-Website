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
const { ordersTaggedFor, orderOwner } = require('./supporters');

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

// Shipment details, shared by the orders list and the public tracking lookup.
const FULFILLMENT_FIELDS = `status displayStatus createdAt estimatedDeliveryAt inTransitAt deliveredAt
      trackingInfo(first: 5) { company number url }
      events(first: 30, sortKey: HAPPENED_AT, reverse: true) { nodes { happenedAt status message city province country } }`;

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
    paymentGatewayNames
    fulfillments(first: 10) { ${FULFILLMENT_FIELDS} }
  } }
}`;

const num = m => Number(m?.shopMoney?.amount ?? 0);

function shipment(f) {
    return {
        status: f.displayStatus || f.status || '', createdAt: f.createdAt, inTransitAt: f.inTransitAt || null,
        deliveredAt: f.deliveredAt || null, estimatedDeliveryAt: f.estimatedDeliveryAt || null,
        tracking: (f.trackingInfo || []).filter(t => t.number || t.url).map(t => ({ company: t.company || '', number: t.number || '', url: t.url || '' })),
        events: (f.events?.nodes || []).map(e => ({
            at: e.happenedAt, status: e.status, message: e.message || '',
            place: [e.city, e.province, e.country].filter(Boolean).join(', '),
        })),
    };
}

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
        shipments: (o.fulfillments || []).filter(f => f.status !== 'CANCELLED').map(shipment),
        paidWith: (o.paymentGatewayNames || []).filter(g => g && g !== 'manual'),
    };
}

// The account's orders: placed with its email, or tagged with the account at checkout (the site
// tags the cart, so an order paid with a different PayPal/checkout email still shows up).
const cache = new Map(); // uid|email -> { at, data }
async function ordersFor(email, uid) {
    const key = `${uid}|${email}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < MIN) return hit.data;
    const tagged = new Set(uid ? ordersTaggedFor(uid).slice(-40) : []);
    const ids = [...tagged].map(id => ` OR id:${id.split('/').pop().replace(/\D/g, '')}`).join('');
    const d = await gql(ORDERS_Q, { q: `email:"${email.replace(/["\\]/g, '')}"${ids}` });
    // Shopify's search is fuzzy; keep only exact email matches (and the tagged orders).
    const data = d.orders.nodes.filter(o => tagged.has(o.id) || (o.email || '').toLowerCase() === email).map(shape);
    if (cache.size > 500) cache.clear();
    cache.set(key, { at: Date.now(), data });
    return data;
}

// Public lookup by tracking number (the /merch/track page). Knowing the
// number is enough, like on a carrier's site, so this only returns what a
// carrier would show plus the items: no prices, email or address.
const TRACK_Q = `query($after: String) {
  orders(first: 50, after: $after, sortKey: CREATED_AT, reverse: true, query: "fulfillment_status:shipped OR fulfillment_status:partial OR fulfillment_status:fulfilled") {
    pageInfo { hasNextPage endCursor }
    nodes {
      name createdAt cancelledAt
      lineItems(first: 20) { nodes { title variantTitle quantity image { url(transform: { maxWidth: 240 }) } } }
      fulfillments(first: 5) { ${FULFILLMENT_FIELDS} }
    }
  }
}`;
const normNum = n => String(n || '').replace(/[\s-]+/g, '').toUpperCase();
let shippedCache = { at: 0, list: [] };
async function shippedOrders() {
    if (Date.now() - shippedCache.at < 2 * MIN) return shippedCache.list;
    const list = [];
    let after = null;
    for (let page = 0; page < 6; page++) { // newest 300 shipped orders
        const d = await gql(TRACK_Q, { after });
        list.push(...d.orders.nodes);
        if (!d.orders.pageInfo.hasNextPage) break;
        after = d.orders.pageInfo.endCursor;
    }
    shippedCache = { at: Date.now(), list };
    return list;
}
async function trackByNumber(raw) {
    const n = normNum(raw);
    if (n.length < 5 || n.length > 40) return null;
    for (const o of await shippedOrders()) {
        for (const f of o.fulfillments || []) {
            if (f.status === 'CANCELLED') continue;
            if ((f.trackingInfo || []).some(t => normNum(t.number) === n)) {
                return {
                    order: o.name, createdAt: o.createdAt, cancelled: !!o.cancelledAt,
                    items: (o.lineItems?.nodes || []).map(l => ({
                        title: l.title, variant: l.variantTitle && l.variantTitle !== 'Default Title' ? l.variantTitle : '',
                        quantity: l.quantity, image: l.image?.url || null,
                    })),
                    shipment: shipment(f),
                };
            }
        }
    }
    return null;
}

// One order exactly as its buyer sees it, for Admin → Store → Orders → Customer view (the shop
// route checks the admin has Store access). Plus who it belongs to, so Kiernen can see whether it
// shows up in anyone's Account → Orders.
async function orderView(num) {
    const n = String(num || "").replace(/\D/g, "").slice(0, 12);
    if (!n) return null;
    const d = await gql(ORDERS_Q, { q: `name:#${n}` });
    const o = d.orders.nodes.find(x => x.name.replace(/^#/, "") === n);
    if (!o) return null;
    const { adminUrl } = require('./shop');
    const base = adminUrl();
    return {
        order: shape(o), email: (o.email || "").toLowerCase(), tagged: orderOwner(o.id),
        shopifyUrl: base ? `${base}/orders/${o.id.split("/").pop()}` : null,
    };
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
            return send(res, 200, { verified: true, email: who.email, orders: await ordersFor(who.email, who.uid) });
        }
        if (p === '/track' && req.method === 'GET') {
            if (tooMany('t:' + ip, 10)) return send(res, 429, { error: 'Too many lookups. Wait a minute and try again.' });
            const found = await trackByNumber(url.searchParams.get('n'));
            return send(res, 200, found ? { found: true, ...found } : { found: false });
        }
        return send(res, 404, { error: 'Not found' });
    } catch (e) {
        console.error('[Orders] failed:', e.message);
        return send(res, 500, { error: 'Couldn\'t load your orders right now. Try again in a minute.' });
    }
}

module.exports = { isOrdersPath, handleOrdersHttp, orderView, forgetCache: () => cache.clear() };
