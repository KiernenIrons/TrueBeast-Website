import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, Loader2, Package, Receipt, Store, Truck, RefreshCw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import VerifyEmailBox from '@/components/auth/VerifyEmailBox';
import { TrackingNumber } from '@/components/orders/ShipmentView';
import EstimateBox from '@/components/orders/EstimateBox';
import { STEPS, day, fetchMine, money, orderSlug, stage, type Mine, type Order } from '@/lib/orders';

// Account → Orders: the signed-in buyer's own Shopify orders, from the bot
// (discord-bot/my-orders.js), matched by their verified account email. Each
// order links to its tracking page and receipt, both on truebeast.io.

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

      {s.step >= 0 && (
        <div className="px-5 sm:px-6 pt-4 space-y-2">
          {o.estimate && <EstimateBox e={o.estimate} orderedAt={o.createdAt} />}
          {o.tracking.length ? o.tracking.map((t, i) => <TrackingNumber key={i} t={t} />) : (
            <div className="rounded-xl border border-dashed border-white/15 px-4 py-3 flex items-center gap-3">
              <Clock className="w-5 h-5 text-gray-500 shrink-0" />
              <div>
                <p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">Tracking number</p>
                <p className="text-gray-300 text-sm">Not ready yet. {s.step === 0 ? 'We start making your gear once the payment is through.' : 'Your gear is being made just for you. The number shows up here when it ships.'}</p>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="px-5 sm:px-6 pt-4 flex flex-wrap gap-2">
        {s.step >= 0 && <Link to={`/account/orders/${orderSlug(o)}`} className="btn-primary rounded-xl"><Truck className="w-4 h-4" /> Track this order</Link>}
        <Link to={`/account/orders/${orderSlug(o)}/receipt`} className="btn-secondary rounded-xl"><Receipt className="w-4 h-4" /> Receipt</Link>
      </div>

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
                <p className="text-white text-sm">{money(it.total ?? 0, o.currency)}</p>
                {(it.total ?? 0) < (it.unitPrice ?? 0) * it.quantity - 0.005 && (
                  <p className="text-gray-500 text-xs line-through">{money((it.unitPrice ?? 0) * it.quantity, o.currency)}</p>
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
  const [data, setData] = useState<Mine | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!user) return;
    setBusy(true); setError('');
    try {
      setData(await fetchMine(user, true));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn\'t load your orders right now.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [user?.uid]);

  const links = (
    <div className="flex flex-wrap gap-2">
      <Link to="/merch/track" className="btn-secondary rounded-xl"><Truck className="w-4 h-4" /> Track by number</Link>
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
      <VerifyEmailBox
        title="Confirm your email to see your orders"
        blurb={`Orders are matched to ${data.email}. We'll email you a 6-digit code, so we know the orders are really yours.`}
        onVerified={load}
      />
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
