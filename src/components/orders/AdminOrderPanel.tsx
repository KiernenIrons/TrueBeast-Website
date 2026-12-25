import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, ExternalLink, Eye, Link2, Loader2, Search, Unlink, XCircle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { FirebaseDB, type OrderAccount } from '@/lib/firebase';
import { linkOrder, money, orderSlug, type AdminOrderView } from '@/lib/orders';

const GATEWAY: Record<string, string> = { shopify_payments: 'Card', paypal: 'PayPal', shop_pay: 'Shop Pay' };
const gateway = (g: string) => GATEWAY[g.toLowerCase()] || g.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Admin → Store → Orders → Customer view: the strip above the buyer's own
 * pages that says whose order it is and whether it shows up in their account,
 * so Kiernen can help someone who asks about their order. "Link to an
 * account" puts an order paid with another email into the right account's
 * Account → Orders.
 */
export default function AdminOrderPanel({ view, onChange }: { view: AdminOrderView; onChange: (v: AdminOrderView) => void }) {
  const { user } = useAuth();
  const { order: o, email, tagged } = view;
  const [account, setAccount] = useState<OrderAccount | null | undefined>(undefined);
  useEffect(() => {
    if (!email) { setAccount(null); return; }
    FirebaseDB.accountsByEmail([email]).then((r) => setAccount(r[email] ?? null)).catch(() => setAccount(null));
  }, [email]);

  const byEmail = !!account?.verified;
  const shows = byEmail || !!tagged;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const unlink = async () => {
    if (!user || !window.confirm(`Take ${o.name} out of ${tagged?.email || 'that account'}'s orders?`)) return;
    setBusy(true); setErr('');
    try { onChange(await linkOrder(user, orderSlug(o), null)); } catch (e) { setErr(e instanceof Error ? e.message : 'Failed.'); }
    finally { setBusy(false); }
  };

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
          <span className={label}>Linked account</span>
          <span className="text-gray-200 min-w-0 flex-1 break-all">
            {tagged ? (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  {tagged.manual ? 'Linked by hand to ' : 'Signed in at checkout as '}
                  {tagged.email || 'a TrueBeast account'}{tagged.twitch ? ` (Twitch ${tagged.twitch})` : ''}
                </span>
                {tagged.manual && (
                  <button onClick={unlink} disabled={busy} className="text-xs font-semibold text-gray-300 hover:text-white inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10">
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Unlink className="w-3.5 h-3.5" />} Unlink
                  </button>
                )}
              </span>
            ) : <>
              <span className="text-gray-400">None. Not signed in at checkout (or the bot hasn&apos;t checked this order yet; it looks at new orders every few minutes).</span>
              <LinkBox view={view} onChange={onChange} />
            </>}
            {err && <span className="block text-red-300 mt-1">{err}</span>}
          </span>
        </div>
        <div className={row}>
          <span className={label}>In their Account → Orders</span>
          <span className={`flex items-start gap-1.5 ${shows ? 'text-orange-200' : 'text-gray-200'}`}>
            {shows ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <XCircle className="w-4 h-4 mt-0.5 shrink-0 text-gray-500" />}
            <span>
              {shows ? `Yes${tagged && !byEmail ? `, in ${tagged.email || 'the linked account'}` : ''}.`
                : account && !account.verified ? 'Not until they confirm their email in Account → Orders, or you link it to their account above.'
                  : 'No. Link it to their account above, or they can find it at truebeast.io/merch/track with the tracking number once it ships.'}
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

/** Find a TrueBeast account by its email, then link the order to it. */
function LinkBox({ view, onChange }: { view: AdminOrderView; onChange: (v: AdminOrderView) => void }) {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ email: string; account: OrderAccount } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const find = async (e: FormEvent) => {
    e.preventDefault();
    const em = q.trim().toLowerCase();
    if (!em.includes('@')) { setErr('Type the email they use on truebeast.io.'); return; }
    setBusy(true); setErr(''); setFound(null);
    try {
      const r = await FirebaseDB.accountsByEmail([em]);
      if (r[em]) setFound({ email: em, account: r[em] });
      else setErr('No TrueBeast account uses that email.');
    } catch (e2) { setErr(e2 instanceof Error ? e2.message : 'Couldn\'t look that up.'); }
    finally { setBusy(false); }
  };

  const link = async () => {
    if (!user || !found) return;
    setBusy(true); setErr('');
    try { onChange(await linkOrder(user, orderSlug(view.order), found.account.uid, found.email)); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Failed.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="mt-2 space-y-2">
      <form onSubmit={find} className="flex flex-wrap gap-2">
        <input type="email" value={q} onChange={(e) => { setQ(e.target.value); setFound(null); }} placeholder="Their truebeast.io account email"
          className="flex-1 min-w-[14rem] rounded-lg bg-black/30 border border-white/15 px-3 py-1.5 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-violet-400" />
        <button type="submit" disabled={busy || !q.trim()} className="text-xs font-semibold text-gray-200 hover:text-white inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10">
          {busy && !found ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />} Find account
        </button>
      </form>
      {found && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-black/20 border border-white/10 px-3 py-2">
          {found.account.photo
            ? <img src={found.account.photo} alt="" className="w-8 h-8 rounded-full object-cover" />
            : <span className="w-8 h-8 rounded-full grid place-items-center text-xs font-bold bg-orange-500/20 text-orange-200">{(found.account.name || found.email).charAt(0).toUpperCase()}</span>}
          <span className="flex-1 min-w-0">
            <span className="block text-white">{found.account.name || found.email.split('@')[0]}</span>
            <span className="block text-xs text-gray-400 truncate">{found.email}</span>
          </span>
          <button onClick={link} disabled={busy} className="btn-primary rounded-xl text-sm">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} Link {view.order.name} to this account
          </button>
        </div>
      )}
      {err && <p className="text-red-300 text-sm">{err}</p>}
    </div>
  );
}
