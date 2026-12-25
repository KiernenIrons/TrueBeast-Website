import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Eye, Loader2, XCircle } from 'lucide-react';
import { FirebaseDB, type OrderAccount } from '@/lib/firebase';
import { money, type AdminOrderView } from '@/lib/orders';

const GATEWAY: Record<string, string> = { shopify_payments: 'Card', paypal: 'PayPal', shop_pay: 'Shop Pay' };
const gateway = (g: string) => GATEWAY[g.toLowerCase()] || g.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Admin → Store → Orders → Customer view: the strip above the buyer's own
 * pages that says whose order it is and whether it shows up in their account,
 * so Kiernen can help someone who asks about their order.
 */
export default function AdminOrderPanel({ view }: { view: AdminOrderView }) {
  const { order: o, email, tagged } = view;
  const [account, setAccount] = useState<OrderAccount | null | undefined>(undefined);
  useEffect(() => {
    if (!email) { setAccount(null); return; }
    FirebaseDB.accountsByEmail([email]).then((r) => setAccount(r[email] ?? null)).catch(() => setAccount(null));
  }, [email]);

  const byEmail = !!account?.verified;
  const shows = byEmail || !!tagged;
  const row = 'flex flex-wrap gap-x-3 gap-y-0.5 py-2 border-b border-white/10 last:border-0';
  const label = 'text-xs uppercase tracking-wider text-gray-500 font-semibold w-44 shrink-0 pt-0.5';

  return (
    <div className="rounded-2xl border border-violet-400/40 bg-violet-500/10 p-5 sm:p-6 mb-5">
      <div className="flex flex-wrap items-start gap-3 mb-3">
        <Eye className="w-5 h-5 text-violet-300 mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-white font-semibold">Customer view of {o.name}</p>
          <p className="text-gray-400 text-sm">Only admins see this box. Everything under it is exactly what the buyer sees.</p>
        </div>
        {view.shopifyUrl && (
          <a href={view.shopifyUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary rounded-xl text-sm">
            Open in Shopify <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      <div className="text-sm">
        <div className={row}>
          <span className={label}>Order email</span>
          <span className="text-gray-200 break-all">{email || 'None'}</span>
        </div>
        <div className={row}>
          <span className={label}>Account with that email</span>
          <span className="text-gray-200 min-w-0">
            {account === undefined ? <Loader2 className="w-4 h-4 animate-spin text-gray-400" />
              : account ? <>{account.name || email.split('@')[0]}{account.verified ? '' : <span className="text-orange-300"> · email not confirmed yet</span>}</>
                : 'None (guest checkout, or they signed up with another email)'}
          </span>
        </div>
        <div className={row}>
          <span className={label}>Signed in at checkout</span>
          <span className="text-gray-200 min-w-0 break-all">
            {tagged ? <>Yes{tagged.email ? `, as ${tagged.email}` : ''}{tagged.twitch ? ` (Twitch ${tagged.twitch})` : ''}</> : 'No, or not checked yet (the bot checks new orders every few minutes)'}
          </span>
        </div>
        <div className={row}>
          <span className={label}>In their Account → Orders</span>
          <span className={`flex items-start gap-1.5 ${shows ? 'text-orange-200' : 'text-gray-200'}`}>
            {shows ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <XCircle className="w-4 h-4 mt-0.5 shrink-0 text-gray-500" />}
            <span>
              {shows ? `Yes${tagged && !byEmail ? ', through the account they were signed in to' : ''}.`
                : account && !account.verified ? 'Not until they confirm their email in Account → Orders.'
                  : 'No. They can still find it at truebeast.io/merch/track with the tracking number once it ships.'}
            </span>
          </span>
        </div>
        <div className={row}>
          <span className={label}>Paid</span>
          <span className="text-gray-200">
            {money(o.total, o.currency)}{o.paidWith?.length ? ` by ${o.paidWith.map(gateway).join(', ')}` : ''}
            {o.discounts > 0 ? ` · ${money(o.discounts, o.currency)} discount` : ''}
            {o.refunded > 0 ? ` · ${money(o.refunded, o.currency)} refunded` : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
