import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Clock, CreditCard, Loader2, Package, Shirt, Receipt, RefreshCw } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import OrderGate from '@/components/orders/OrderGate';
import ShipmentView from '@/components/orders/ShipmentView';
import { ACCOUNT_BASE, ADMIN_BASE, OrderBase, useOrderBase } from '@/components/orders/OrderBase';
import { OrderCard } from '@/pages/account/OrdersPanel';
import { STEPS, day, orderSlug, stage, type Order, type Shipment } from '@/lib/orders';

// /account/orders/:id — "Track this order": status, every parcel with its
// tracking number and carrier updates, all on truebeast.io. Also served at
// /admin/orders/:id (admin = true): any order, as its buyer sees it.
export default function OrderTrack({ admin = false }: { admin?: boolean }) {
  const { id = '' } = useParams();
  const base = admin ? ADMIN_BASE : ACCOUNT_BASE;
  return (
    <OrderBase.Provider value={base}>
    <PageLayout title={`Track order #${id} | TrueBeast`} description="Where your TrueBeast merch order is right now.">
      <section className="max-w-3xl mx-auto px-5 sm:px-8 py-10 sm:py-14">
        <Link to={base.back} className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white mb-6">
          <ArrowLeft className="w-4 h-4" /> {base.backLabel}
        </Link>
        <OrderGate slug={id}>{(o, reload) => <Tracker o={o} reload={reload} />}</OrderGate>
      </section>
    </PageLayout>
    </OrderBase.Provider>
  );
}

function Tracker({ o, reload }: { o: Order; reload: () => Promise<void> }) {
  const s = stage(o);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(() => new Date());
  // Older API answers had tracking but no shipments.
  const shipments: Shipment[] = o.shipments?.length ? o.shipments
    : o.tracking.length ? [{ status: o.delivery || '', createdAt: o.createdAt, inTransitAt: null, deliveredAt: null, estimatedDeliveryAt: null, tracking: o.tracking, events: [] }]
      : [];
  const count = o.items.reduce((n, i) => n + i.quantity, 0);
  const { base, admin } = useOrderBase();

  const refresh = async () => {
    setBusy(true);
    await reload();
    setChecked(new Date());
    setBusy(false);
  };

  return (
    <div className="space-y-5">
      {admin && <>
        <p className="text-xs uppercase tracking-wider text-gray-500 font-semibold -mb-2">Their Account → Orders card</p>
        <OrderCard o={o} />
        <p className="text-xs uppercase tracking-wider text-gray-500 font-semibold -mb-2 pt-3">Their Track this order page</p>
      </>}
      <div className="glass rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-1 min-w-0">
            <h1 className="font-display text-3xl sm:text-4xl font-bold uppercase text-white">Order {o.name}</h1>
            <p className="text-gray-400 text-sm mt-1">Placed {day(o.createdAt)} · {count} {count === 1 ? 'item' : 'items'}</p>
          </div>
          <span className={`text-sm font-semibold px-3 py-1.5 rounded-full border ${
            s.tone === 'ok' ? 'bg-orange-500/15 text-orange-300 border-orange-400/30'
              : s.tone === 'wait' ? 'bg-violet-500/15 text-violet-300 border-violet-400/30'
                : 'bg-white/5 text-gray-400 border-white/10'}`}>{s.label}</span>
        </div>
        {s.step >= 0 && (
          <div className="grid grid-cols-4 gap-2 mt-5">
            {STEPS.map((label, i) => (
              <div key={label}>
                <div className={`h-2 rounded-full ${i <= s.step ? 'bg-orange-400' : 'bg-white/10'}`} />
                <p className={`text-xs mt-2 ${i === s.step ? 'text-white font-semibold' : i < s.step ? 'text-gray-300' : 'text-gray-500'}`}>{label}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {s.step < 0 ? (
        <div className="glass rounded-2xl p-5 sm:p-6">
          <p className="text-white font-semibold">This order was {s.label.toLowerCase()}</p>
          <p className="text-gray-400 text-sm mt-1.5">Nothing will ship. Questions? Open a ticket on Tech Support and we'll sort it out.</p>
        </div>
      ) : shipments.length ? (
        shipments.map((sh, i) => <ShipmentView key={i} s={sh} index={i} total={shipments.length} />)
      ) : (
        <div className="glass rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/5 grid place-items-center">
              {s.step === 0 ? <CreditCard className="w-5 h-5 text-violet-300" /> : <Shirt className="w-5 h-5 text-orange-300" />}
            </div>
            <div>
              <p className="text-white font-semibold text-lg">Not shipped yet</p>
              <p className="text-gray-400 text-sm">
                {s.step === 0 ? 'We\'re waiting for the payment to go through. Then we start making your gear.' : 'Your gear is being made just for you.'}
              </p>
            </div>
          </div>
          <div className="rounded-xl border border-dashed border-white/15 px-4 py-3 flex items-center gap-3">
            <Clock className="w-5 h-5 text-gray-500 shrink-0" />
            <div>
              <p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">Tracking number</p>
              <p className="text-gray-300 text-sm">Not ready yet. It shows up here as soon as your order ships, with live updates from the carrier.</p>
            </div>
          </div>
        </div>
      )}

      <div className="glass rounded-2xl p-5 sm:p-6">
        <p className="text-xs uppercase tracking-wider text-gray-500 font-semibold mb-3">In this order</p>
        <ul className="space-y-3">
          {o.items.map((it, i) => (
            <li key={i} className="flex items-center gap-3">
              {it.image
                ? <img src={it.image} alt="" className="w-12 h-12 rounded-lg object-cover bg-white/5" loading="lazy" />
                : <div className="w-12 h-12 rounded-lg bg-white/5 grid place-items-center"><Package className="w-5 h-5 text-gray-500" /></div>}
              <div className="min-w-0">
                <p className="text-white text-sm font-medium truncate">{it.title}</p>
                <p className="text-gray-400 text-xs">{[it.variant, `Qty ${it.quantity}`].filter(Boolean).join(' · ')}</p>
              </div>
            </li>
          ))}
        </ul>
        {o.shipTo && <p className="text-sm text-gray-400 mt-4">Shipping to <span className="text-gray-200">{o.shipTo}</span>{o.shippingMethod ? ` · ${o.shippingMethod}` : ''}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button onClick={refresh} disabled={busy} className="btn-secondary rounded-xl">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Check for updates
        </button>
        <Link to={`${base}/${orderSlug(o)}/receipt`} className="btn-secondary rounded-xl"><Receipt className="w-4 h-4" /> Receipt</Link>
        <span className="text-xs text-gray-500 ml-1">Checked {checked.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
      </div>
    </div>
  );
}
