import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Printer, Truck } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import OrderGate from '@/components/orders/OrderGate';
import { ACCOUNT_BASE, ADMIN_BASE, OrderBase, useOrderBase } from '@/components/orders/OrderBase';
import { day, money, orderSlug, type Mine, type Order } from '@/lib/orders';

// /account/orders/:id/receipt — the receipt on our own site, laid out like
// paper so it prints (or saves as a PDF) cleanly. Fixed colours on purpose:
// it looks the same in dark and light mode, and on paper.
const PRINT_CSS = `
@media print {
  @page { margin: 14mm; }
  html, body { background: #fff !important; }
  body * { visibility: hidden !important; }
  #tb-receipt, #tb-receipt * { visibility: visible !important; }
  #tb-receipt { position: absolute; left: 0; top: 0; width: 100%; box-shadow: none !important; border: 0 !important; padding: 0 !important; }
}`;

const PAYMENT: Record<string, string> = {
  PAID: 'Paid', PARTIALLY_PAID: 'Partly paid', PARTIALLY_REFUNDED: 'Paid, partly refunded', REFUNDED: 'Refunded',
  PENDING: 'Not paid yet', AUTHORIZED: 'Payment authorised', VOIDED: 'Payment cancelled', EXPIRED: 'Payment expired',
};
const GATEWAY: Record<string, string> = { shopify_payments: 'Card', paypal: 'PayPal', 'shop_pay': 'Shop Pay' };
const gateway = (g: string) => GATEWAY[g.toLowerCase()] || g.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export default function OrderReceipt({ admin = false }: { admin?: boolean }) {
  const { id = '' } = useParams();
  return (
    <OrderBase.Provider value={admin ? ADMIN_BASE : ACCOUNT_BASE}>
    <PageLayout title={`Receipt for order #${id} | TrueBeast`} description="Your TrueBeast merch receipt.">
      <style>{PRINT_CSS}</style>
      <section className="max-w-3xl mx-auto px-5 sm:px-8 py-10 sm:py-14">
        <OrderGate slug={id}>{(o, _r, data) => <Receipt o={o} data={data} />}</OrderGate>
      </section>
    </PageLayout>
    </OrderBase.Provider>
  );
}

function Receipt({ o, data }: { o: Order; data: Mine }) {
  const ink = 'text-[#160d18]';
  const soft = 'text-[#6b5866]';
  const line = 'border-[#e8dde3]';
  const { base, back, backLabel } = useOrderBase();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <Link to={back} className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white">
          <ArrowLeft className="w-4 h-4" /> {backLabel}
        </Link>
        <div className="flex flex-wrap gap-2">
          <Link to={`${base}/${orderSlug(o)}`} className="btn-secondary rounded-xl"><Truck className="w-4 h-4" /> Track this order</Link>
          <button onClick={() => window.print()} className="btn-primary rounded-xl"><Printer className="w-4 h-4" /> Print or save as PDF</button>
        </div>
      </div>

      <article id="tb-receipt" className={`rounded-2xl bg-[#ffffff] ${ink} p-6 sm:p-10 shadow-2xl border ${line}`}>
        <header className={`flex flex-wrap items-start justify-between gap-4 pb-6 border-b ${line}`}>
          <div>
            <img src="/assets/logos/wordmark-outline-black.png" alt="TrueBeast" className="h-9 w-auto" />
            <p className={`text-sm ${soft} mt-2`}>truebeast.io</p>
          </div>
          <div className="text-right">
            <p className="font-display text-3xl font-bold uppercase leading-none">Receipt</p>
            <p className={`text-sm ${soft} mt-2`}>Order {o.name}</p>
            <p className={`text-sm ${soft}`}>{day(o.createdAt)}</p>
          </div>
        </header>

        <div className={`grid sm:grid-cols-3 gap-5 py-6 border-b ${line} text-sm`}>
          <div>
            <p className={`text-[11px] uppercase tracking-wider font-semibold ${soft}`}>Customer</p>
            <p className="mt-1 break-all">{data.email}</p>
          </div>
          <div>
            <p className={`text-[11px] uppercase tracking-wider font-semibold ${soft}`}>Shipping to</p>
            <p className="mt-1">{o.shipTo || '—'}</p>
            {o.shippingMethod && <p className={soft}>{o.shippingMethod}</p>}
          </div>
          <div>
            <p className={`text-[11px] uppercase tracking-wider font-semibold ${soft}`}>Payment</p>
            <p className="mt-1">{o.cancelled ? 'Order cancelled' : PAYMENT[o.payment] || o.payment}</p>
            {!!o.paidWith?.length && <p className={soft}>{o.paidWith.map(gateway).join(', ')}</p>}
          </div>
        </div>

        <table className="w-full text-sm mt-2">
          <thead>
            <tr className={`text-left text-[11px] uppercase tracking-wider ${soft}`}>
              <th className="py-3 font-semibold">Item</th>
              <th className="py-3 font-semibold text-center w-16">Qty</th>
              <th className="py-3 font-semibold text-right w-28">Price</th>
            </tr>
          </thead>
          <tbody>
            {o.items.map((it, i) => {
              const full = (it.unitPrice ?? 0) * it.quantity;
              const paid = it.total ?? full;
              return (
                <tr key={i} className={`border-t ${line} align-top`}>
                  <td className="py-3 pr-3">
                    <p className="font-medium">{it.title}</p>
                    {it.variant && <p className={soft}>{it.variant}</p>}
                  </td>
                  <td className="py-3 text-center">{it.quantity}</td>
                  <td className="py-3 text-right">
                    <p>{money(paid, o.currency)}</p>
                    {paid < full - 0.005 && <p className={`${soft} line-through text-xs`}>{money(full, o.currency)}</p>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <dl className={`ml-auto max-w-xs text-sm space-y-1.5 pt-4 mt-1 border-t ${line}`}>
          <div className="flex justify-between"><dt className={soft}>Subtotal</dt><dd>{money(o.subtotal + o.discounts, o.currency)}</dd></div>
          {o.discounts > 0 && <div className="flex justify-between"><dt className={soft}>Discounts</dt><dd>−{money(o.discounts, o.currency)}</dd></div>}
          <div className="flex justify-between"><dt className={soft}>Shipping</dt><dd>{o.shipping > 0 ? money(o.shipping, o.currency) : 'Free'}</dd></div>
          {o.tax > 0 && <div className="flex justify-between"><dt className={soft}>Tax</dt><dd>{money(o.tax, o.currency)}</dd></div>}
          <div className={`flex justify-between font-bold text-base pt-2 border-t ${line}`}><dt>Total</dt><dd>{money(o.total, o.currency)}</dd></div>
          {o.refunded > 0 && <div className="flex justify-between"><dt className={soft}>Refunded</dt><dd>−{money(o.refunded, o.currency)}</dd></div>}
        </dl>

        <footer className={`mt-8 pt-5 border-t ${line} text-xs ${soft} leading-relaxed`}>
          Thanks for repping the Beast! Questions about this order? Open a ticket at truebeast.io/tech-support and mention order {o.name}.
        </footer>
      </article>
    </>
  );
}
