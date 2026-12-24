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
  /** Estimated delivery window from the bot (null once delivered or cancelled). */
  estimate?: Estimate | null;
}
export interface Estimate { from: string; to: string; basis: 'carrier' | 'shipped' | 'ordered'; late: boolean }

const short = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
/** "Jan 6 – Jan 13" (one date when the carrier gave one). */
export function estimateRange(e: Estimate) {
  return e.from.slice(0, 10) === e.to.slice(0, 10) ? short(e.to) : `${short(e.from)} – ${short(e.to)}`;
}
export function estimateNote(e: Estimate, orderedAt?: string) {
  if (e.late) return 'Running a little behind, sorry! It should be with you any day now.';
  if (e.basis === 'carrier') return 'From the carrier.';
  if (e.basis === 'shipped') return 'Based on when it shipped.';
  if (orderedAt) {
    const d = (iso: string) => Math.round((new Date(iso).getTime() - new Date(orderedAt).getTime()) / 86_400_000);
    return `${d(e.from)}–${d(e.to)} days from your order, making your gear and shipping it included.`;
  }
  return 'Includes making your gear and shipping it to you.';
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
