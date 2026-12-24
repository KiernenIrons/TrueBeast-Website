import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Loader2, Package, Store, Truck, RefreshCw, MailCheck } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { FirebaseDB } from '@/lib/firebase';
import { SHOPIFY_CONFIG, formatMoneyExact } from '@/lib/shopify';
import { useShopPublic } from '@/lib/shopConfig';

// Account → Orders: the signed-in buyer's own Shopify orders, from the bot
// (discord-bot/my-orders.js), matched by their verified account email.
const ORDERS_API = `${import.meta.env.VITE_RECORDER_API || 'https://truebeast-beast-bot.fly.dev'}/api/orders`;

interface OrderItem { title: string; variant: string; quantity: number; image: string | null; handle: string | null; unitPrice: number; total: number }
interface Order {
  id: string; name: string; createdAt: string; cancelled: boolean;
  payment: string; fulfillment: string; delivery: string | null; currency: string;
  subtotal: number; discounts: number; shipping: number; tax: number; total: number; refunded: number;
  shippingMethod: string; shipTo: string; items: OrderItem[];
  tracking: { company: string; number: string; url: string }[];
}
interface Mine { verified: boolean; email: string; orders: Order[] }

const STEPS = ['Ordered', 'Being made', 'Shipped', 'Delivered'];

function stage(o: Order): { step: number; label: string; tone: 'ok' | 'wait' | 'off' } {
  if (o.cancelled) return { step: -1, label: 'Cancelled', tone: 'off' };
  if (o.payment === 'REFUNDED') return { step: -1, label: 'Refunded', tone: 'off' };
  if (o.payment === 'PENDING' || o.payment === 'AUTHORIZED') return { step: 0, label: 'Waiting for payment', tone: 'wait' };
  if (o.delivery === 'DELIVERED') return { step: 3, label: 'Delivered', tone: 'ok' };
  if (o.tracking.length || o.fulfillment === 'FULFILLED' || ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'ATTEMPTED_DELIVERY', 'READY_FOR_PICKUP'].includes(o.delivery || '')) {
    return { step: 2, label: o.delivery === 'OUT_FOR_DELIVERY' ? 'Out for delivery' : 'Shipped', tone: 'ok' };
  }
  return { step: 1, label: 'Being made', tone: 'ok' };
}

const money = (n: number, c: string) => formatMoneyExact({ amount: n.toFixed(2), currencyCode: c });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

function OrderCard({ o }: { o: Order }) {
  const s = stage(o);
  const count = o.items.reduce((n, i) => n + i.quantity, 0);
  return (
    <div className="glass rounded-2xl overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 sm:px-6 py-4 border-b border-white/10">
        <div className="flex-1 min-w-0">
          <p className="text-white font-semibold">Order {o.name}</p>
          <p className="text-gray-400 text-sm">{day(o.createdAt)} · {count} {count === 1 ? 'item' : 'items'}</p>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${
          s.tone === 'ok' ? 'bg-orange-500/15 text-orange-300 border-orange-400/30'
            : s.tone === 'wait' ? 'bg-violet-500/15 text-violet-300 border-violet-400/30'
              : 'bg-white/5 text-gray-400 border-white/10'}`}>
          {s.label}
        </span>
      </div>

      {s.step >= 0 && (
        <div className="px-5 sm:px-6 pt-4">
          <div className="grid grid-cols-4 gap-2">
            {STEPS.map((label, i) => (
              <div key={label}>
                <div className={`h-1.5 rounded-full ${i <= s.step ? 'bg-orange-400' : 'bg-white/10'}`} />
                <p className={`text-[11px] mt-1.5 ${i <= s.step ? 'text-gray-200' : 'text-gray-500'}`}>{label}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <ul className="px-5 sm:px-6 py-3 divide-y divide-white/5">
        {o.items.map((it, i) => {
          const img = it.image
            ? <img src={it.image} alt="" className="w-14 h-14 rounded-lg object-cover bg-white/5 shrink-0" loading="lazy" />
            : <div className="w-14 h-14 rounded-lg bg-white/5 grid place-items-center shrink-0"><Package className="w-5 h-5 text-gray-500" /></div>;
          return (
            <li key={i} className="flex items-center gap-3 py-3">
              {it.handle ? <Link to={`/merch/${it.handle}`}>{img}</Link> : img}
              <div className="flex-1 min-w-0">
                <p className="text-white text-sm font-medium truncate">{it.title}</p>
                <p className="text-gray-400 text-xs">{[it.variant, `Qty ${it.quantity}`].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-white text-sm">{money(it.total, o.currency)}</p>
                {it.total < it.unitPrice * it.quantity - 0.005 && (
                  <p className="text-gray-500 text-xs line-through">{money(it.unitPrice * it.quantity, o.currency)}</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="px-5 sm:px-6 pb-5 grid sm:grid-cols-2 gap-5">
        <div className="text-sm space-y-1.5">
          {o.shipTo && <p className="text-gray-400">Shipping to <span className="text-gray-200">{o.shipTo}</span></p>}
          {o.shippingMethod && <p className="text-gray-400">Delivery <span className="text-gray-200">{o.shippingMethod}</span></p>}
          {o.tracking.map((t, i) => (
            <p key={i} className="text-gray-400">
              Tracking{t.company ? ` (${t.company})` : ''}:{' '}
              {t.url
                ? <a href={t.url} target="_blank" rel="noopener noreferrer" className="text-orange-300 hover:underline">{t.number || 'Track parcel'}</a>
                : <span className="text-gray-200">{t.number}</span>}
            </p>
          ))}
          {!o.tracking.length && s.step === 1 && (
            <p className="text-gray-500 text-xs">Each item is printed for you. You'll get an email with tracking when it ships.</p>
          )}
        </div>
        <dl className="text-sm space-y-1">
          <div className="flex justify-between text-gray-400"><dt>Subtotal</dt><dd>{money(o.subtotal + o.discounts, o.currency)}</dd></div>
          {o.discounts > 0 && <div className="flex justify-between text-gray-400"><dt>Discounts</dt><dd>−{money(o.discounts, o.currency)}</dd></div>}
          <div className="flex justify-between text-gray-400"><dt>Shipping</dt><dd>{o.shipping > 0 ? money(o.shipping, o.currency) : 'Free'}</dd></div>
          {o.tax > 0 && <div className="flex justify-between text-gray-400"><dt>Tax</dt><dd>{money(o.tax, o.currency)}</dd></div>}
          <div className="flex justify-between text-white font-semibold pt-1 border-t border-white/10"><dt>Total</dt><dd>{money(o.total, o.currency)}</dd></div>
          {o.refunded > 0 && <div className="flex justify-between text-gray-400"><dt>Refunded</dt><dd>−{money(o.refunded, o.currency)}</dd></div>}
        </dl>
      </div>
    </div>
  );
}

export default function OrdersPanel() {
  const { user } = useAuth();
  const shop = useShopPublic();
  const live = Boolean(shop.storeDomain && shop.storefrontToken);
  const [data, setData] = useState<Mine | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const load = async () => {
    if (!user) return;
    setBusy(true); setError('');
    try {
      await user.reload().catch(() => {});
      const token = await user.getIdToken(true);
      const r = await fetch(`${ORDERS_API}/mine`, { headers: { Authorization: `Bearer ${token}` } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Couldn\'t load your orders right now.');
      setData(j as Mine);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn\'t load your orders right now.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [user?.uid]);

  const links = (
    <div className="flex flex-wrap gap-2">
      <Link to="/merch/track" className="btn-secondary rounded-xl"><Truck className="w-4 h-4" /> Track a parcel</Link>
      {live && (
        <a href={`https://${SHOPIFY_CONFIG.storeDomain}/account`} target="_blank" rel="noopener noreferrer" className="btn-secondary rounded-xl">
          Receipts on our store <ExternalLink className="w-4 h-4" />
        </a>
      )}
    </div>
  );

  if (!data && !error) {
    return <div className="glass rounded-2xl p-6 flex items-center gap-3 text-gray-400"><Loader2 className="w-5 h-5 animate-spin" /> Loading your orders…</div>;
  }

  if (error) {
    return (
      <div className="glass rounded-2xl p-6 space-y-4">
        <p className="text-gray-300">{error}</p>
        <button onClick={load} disabled={busy} className="btn-secondary rounded-xl">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Try again
        </button>
      </div>
    );
  }

  if (data && !data.verified) {
    return (
      <div className="glass rounded-2xl p-6 sm:p-7 space-y-4">
        <div>
          <p className="text-white font-semibold">Verify your email to see your orders</p>
          <p className="text-gray-400 text-sm mt-1.5 leading-relaxed">
            Orders are matched to <span className="text-gray-200">{data.email}</span>. Click the link we emailed you, then come back here.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={async () => { await FirebaseDB.resendVerification().catch(() => {}); setSent(true); }}
            disabled={sent}
            className="btn-primary rounded-xl"
          >
            <MailCheck className="w-4 h-4" /> {sent ? 'Email sent' : 'Send the link again'}
          </button>
          <button onClick={load} disabled={busy} className="btn-secondary rounded-xl">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} I've verified it
          </button>
        </div>
      </div>
    );
  }

  const orders = data?.orders ?? [];
  if (!orders.length) {
    return (
      <div className="glass rounded-2xl p-6 sm:p-7 space-y-4">
        <div>
          <p className="text-white font-semibold">No orders yet</p>
          <p className="text-gray-400 text-sm mt-1.5 leading-relaxed">
            Orders placed with <span className="text-gray-200">{data?.email}</span> show up here, with what you bought, the total and tracking.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/merch" className="btn-primary rounded-xl"><Store className="w-4 h-4" /> Visit the store</Link>
          {links}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {orders.map((o) => <OrderCard key={o.id} o={o} />)}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-gray-500 text-xs">Showing orders placed with {data?.email}.</p>
        {links}
      </div>
    </div>
  );
}
