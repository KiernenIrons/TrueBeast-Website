import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, LogIn, RefreshCw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import VerifyEmailBox from '@/components/auth/VerifyEmailBox';
import AdminOrderPanel from '@/components/orders/AdminOrderPanel';
import { useOrderBase } from '@/components/orders/OrderBase';
import { fetchAsAdmin, fetchMine, type AdminOrderView, type Mine, type Order } from '@/lib/orders';

/**
 * Loads one order by number (the :id in /account/orders/:id and …/receipt) and
 * handles every state before it can be shown: signed out, email not confirmed,
 * loading, error, not found. Under /admin/orders (OrderBase admin) it loads any
 * order through the bot's Store-access check instead, and shows who it belongs
 * to above the buyer's view.
 */
export default function OrderGate({ slug, children }: { slug: string; children: (o: Order, reload: () => Promise<void>, data: Mine) => ReactNode }) {
  const { user, loading, openAuth } = useAuth();
  const { admin, back, backLabel } = useOrderBase();
  const [data, setData] = useState<Mine | null>(null);
  const [view, setView] = useState<AdminOrderView | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async (fresh = false) => {
    if (!user) return;
    setError('');
    try {
      if (admin) {
        const v = await fetchAsAdmin(user, slug);
        setView(v);
        setData({ verified: true, email: v.email, orders: [v.order] });
      } else setData(await fetchMine(user, fresh));
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn\'t load your order.'); }
  }, [user, admin, slug]);

  useEffect(() => { load(); }, [load]);

  const box = (body: ReactNode) => <div className="glass rounded-2xl p-6 sm:p-7 space-y-4">{body}</div>;

  if (loading || (user && !data && !error)) {
    return <div className="glass rounded-2xl p-6 flex items-center gap-3 text-gray-400"><Loader2 className="w-5 h-5 animate-spin" /> Loading {admin ? 'the' : 'your'} order…</div>;
  }
  if (!user) {
    return box(<>
      <div>
        <p className="text-white font-semibold">Sign in to see this order</p>
        <p className="text-gray-400 text-sm mt-1.5">{admin ? 'Use an admin account with Store access.' : 'Use the account with the email you ordered with.'}</p>
      </div>
      <button onClick={() => openAuth('signin')} className="btn-primary rounded-xl"><LogIn className="w-4 h-4" /> Sign in</button>
    </>);
  }
  if (error) {
    return box(<>
      <p className="text-gray-300">{error}</p>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => load(true)} className="btn-secondary rounded-xl"><RefreshCw className="w-4 h-4" /> Try again</button>
        {admin && <Link to={back} className="btn-secondary rounded-xl">{backLabel}</Link>}
      </div>
    </>);
  }
  if (data && !data.verified) {
    return <VerifyEmailBox title="Confirm your email to see this order" blurb={`Orders are matched to ${data.email}. We'll email you a 6-digit code.`} onVerified={() => load(true)} />;
  }
  const order = data?.orders.find((o) => o.name.replace(/^#/, '') === slug);
  if (!order) {
    return box(<>
      <div>
        <p className="text-white font-semibold">We couldn't find order #{slug}</p>
        <p className="text-gray-400 text-sm mt-1.5">It isn't one of the orders placed with {data?.email}. If you ordered with another email, sign in with that one.</p>
      </div>
      <Link to="/account#orders" className="btn-secondary rounded-xl">See my orders</Link>
    </>);
  }
  return <>
    {view && <AdminOrderPanel view={view} onChange={(v) => { setView(v); setData({ verified: true, email: v.email, orders: [v.order] }); }} />}
    {children(order, () => load(true), data!)}
  </>;
}
