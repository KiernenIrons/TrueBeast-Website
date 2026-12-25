import type { User } from 'firebase/auth';
import { formatMoneyExact } from '@/lib/shopify';

/**
 * Merch orders for the signed-in buyer (Account → Orders, the order tracking
 * page and the receipt page) and the public lookup by tracking number
 * (/merch/track). Data comes from the bot (discord-bot/my-orders.js), which
 * reads Shopify. Everything stays on truebeast.io; the only links out are to
 * the carrier's own tracking pages.
 */
export const ORDERS_API = `${import.meta.env.VITE_RECORDER_API || 'https://truebeast-beast-bot.fly.dev'}/api/orders`;

export interface OrderItem { title: string; variant: string; quantity: number; image: string | null; handle?: string | null; unitPrice?: number; total?: number }
export interface Tracking { company: string; number: string; url: string }
export interface ShipEvent { at: string; status: string; message: string; place: string }
export interface Shipment {
  status: string; createdAt: string; inTransitAt: string | null; deliveredAt: string | null; estimatedDeliveryAt: string | null;
  tracking: Tracking[]; events: ShipEvent[];
}
export interface Order {
  id: string; name: string; createdAt: string; cancelled: boolean;
  payment: string; fulfillment: string; delivery: string | null; currency: string;
  subtotal: number; discounts: number; shipping: number; tax: number; total: number; refunded: number;
  shippingMethod: string; shipTo: string; items: OrderItem[];
  tracking: Tracking[]; shipments?: Shipment[]; paidWith?: string[];
}
export interface Mine { verified: boolean; email: string; orders: Order[] }

export interface TrackResult { found: boolean; order?: string; createdAt?: string; items?: OrderItem[]; shipment?: Shipment }

let cached: { uid: string; at: number; data: Mine } | null = null;

/** The signed-in account's orders. Cached for 30s so moving between pages is instant. */
export async function fetchMine(user: User, fresh = false): Promise<Mine> {
  if (!fresh && cached && cached.uid === user.uid && Date.now() - cached.at < 30_000) return cached.data;
  await user.reload().catch(() => {});
  const token = await user.getIdToken(true);
  const r = await fetch(`${ORDERS_API}/mine`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Couldn\'t load your orders right now.');
  cached = { uid: user.uid, at: Date.now(), data: j as Mine };
  return j as Mine;
}

/** What Admin → Store → Orders → Customer view gets: the order as its buyer sees it, plus who it belongs to. */
export interface AdminOrderView {
  order: Order; email: string; shopifyUrl: string | null;
  /** The TrueBeast account the cart was tagged with at checkout (signed in), if any. */
  tagged: { uid: string; email: string; twitch: string; manual?: boolean } | null;
}
const SHOP_API = ORDERS_API.replace(/\/api\/orders$/, '/api/shop');

/** Any order by number, for admins with Store access (the bot checks). */
export async function fetchAsAdmin(user: User, slug: string): Promise<AdminOrderView> {
  const token = await user.getIdToken();
  const r = await fetch(`${SHOP_API}/orders/view?n=${encodeURIComponent(slug)}`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Couldn\'t load that order right now.');
  return j as AdminOrderView;
}

/** Put an order in an account's Account → Orders (uid), or take a hand-made link off (null). */
export async function linkOrder(user: User, slug: string, uid: string | null, email = ''): Promise<AdminOrderView> {
  const token = await user.getIdToken();
  const r = await fetch(`${SHOP_API}/orders/link`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ n: slug, uid, email }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Couldn\'t change that right now.');
  cached = null;
  return j as AdminOrderView;
}

export async function trackNumber(n: string): Promise<TrackResult> {
  const r = await fetch(`${ORDERS_API}/track?n=${encodeURIComponent(n)}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Couldn\'t look that up right now.');
  return j as TrackResult;
}

export const STEPS = ['Ordered', 'Being made', 'Shipped', 'Delivered'];

const SHIPPED = ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'ATTEMPTED_DELIVERY', 'READY_FOR_PICKUP', 'CARRIER_PICKED_UP', 'PICKED_UP', 'CONFIRMED', 'LABEL_PRINTED', 'LABEL_PURCHASED', 'DELAYED', 'FAILURE'];

export function stage(o: Order): { step: number; label: string; tone: 'ok' | 'wait' | 'off' } {
  if (o.cancelled) return { step: -1, label: 'Cancelled', tone: 'off' };
  if (o.payment === 'REFUNDED') return { step: -1, label: 'Refunded', tone: 'off' };
  if (o.payment === 'PENDING' || o.payment === 'AUTHORIZED') return { step: 0, label: 'Waiting for payment', tone: 'wait' };
  if (o.delivery === 'DELIVERED') return { step: 3, label: 'Delivered', tone: 'ok' };
  if (o.tracking.length || o.fulfillment === 'FULFILLED' || SHIPPED.includes(o.delivery || '')) {
    return { step: 2, label: o.delivery === 'OUT_FOR_DELIVERY' ? 'Out for delivery' : 'Shipped', tone: 'ok' };
  }
  return { step: 1, label: 'Being made', tone: 'ok' };
}

/** Where one shipment is, in words. */
export function shipmentStatus(s: Shipment): string {
  if (s.deliveredAt || s.status === 'DELIVERED') return 'Delivered';
  return EVENT_LABEL[s.events[0]?.status || s.status] || (s.inTransitAt ? 'On its way' : 'Shipped');
}

export const EVENT_LABEL: Record<string, string> = {
  LABEL_PURCHASED: 'Shipping label made',
  LABEL_PRINTED: 'Shipping label made',
  CONFIRMED: 'Shipped',
  READY_FOR_PICKUP: 'Ready for pickup',
  CARRIER_PICKED_UP: 'Picked up by the carrier',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'On its way',
  OUT_FOR_DELIVERY: 'Out for delivery',
  ATTEMPTED_DELIVERY: 'Delivery attempted',
  DELAYED: 'Delayed',
  DELIVERED: 'Delivered',
  FAILURE: 'Problem with delivery',
  SUCCESS: 'Shipped',
  FULFILLED: 'Shipped',
  IN_PROGRESS: 'Shipped',
};

/** The carrier's own page first (from Shopify), then two trackers that know every carrier. */
export function trackingLinks(t: Tracking): { label: string; href: string }[] {
  const n = encodeURIComponent(t.number.replace(/\s+/g, ''));
  const out: { label: string; href: string }[] = [];
  if (t.url) out.push({ label: t.company ? `${t.company} tracking page` : 'Carrier tracking page', href: t.url });
  if (t.number) {
    out.push({ label: '17TRACK', href: `https://t.17track.net/en#nums=${n}` });
    out.push({ label: 'Parcels', href: `https://parcelsapp.com/en/tracking/${n}` });
  }
  return out;
}

export const money = (n: number, c: string) => formatMoneyExact({ amount: n.toFixed(2), currencyCode: c });
export const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
/** "#1001" → "1001" for URLs. */
export const orderSlug = (o: Order) => o.name.replace(/^#/, '');
