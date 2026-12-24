import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Truck, Search, Mail, Receipt, ExternalLink, PackageCheck, Printer, Home, Loader2, Package } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { SITE_CONFIG } from '@/config';
import { DiscordIcon } from '@/components/shared/DiscordIcon';
import { track } from '@/lib/analytics';
import { useAuth } from '@/contexts/AuthContext';
import ShipmentView from '@/components/orders/ShipmentView';
import { day, trackNumber, trackingLinks, type TrackResult } from '@/lib/orders';

const STEPS = [
  { icon: <Receipt className="w-5 h-5 text-green-400" />, title: 'Order placed', text: 'Your receipt is in your TrueBeast account.' },
  { icon: <Printer className="w-5 h-5 text-green-400" />, title: 'Printing', text: 'Your gear is made to order. This takes a few days.' },
  { icon: <Truck className="w-5 h-5 text-green-400" />, title: 'Shipped', text: 'Your tracking number shows up in your account and by email.' },
  { icon: <Home className="w-5 h-5 text-green-400" />, title: 'Delivered', text: 'Time to rep the Beast.' },
];

export default function MerchTrack() {
  const [params, setParams] = useSearchParams();
  const [trackingNumber, setTrackingNumber] = useState(params.get('n') || '');
  const [result, setResult] = useState<(TrackResult & { n: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { user, openAuth } = useAuth();

  // Looks the number up on our own site; the carrier links come with the result.
  const lookUp = async (raw: string) => {
    const n = raw.replace(/\s+/g, '');
    if (!n) return;
    track('order_track');
    setBusy(true); setError(''); setResult(null);
    try { setResult({ ...(await trackNumber(n)), n }); } catch (e) { setError(e instanceof Error ? e.message : 'Couldn\'t look that up.'); }
    finally { setBusy(false); }
  };
  const trackParcel = (e: React.FormEvent) => {
    e.preventDefault();
    const n = trackingNumber.replace(/\s+/g, '');
    if (!n) return;
    setParams({ n }, { replace: true });
    lookUp(n);
  };
  useEffect(() => { const n = params.get('n'); if (n) lookUp(n); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  return (
    <PageLayout
      title="Track Your Order | TrueBeast Merch"
      description="Track your TrueBeast merch order, find your receipt and check delivery status."
      gradientVariant="green"
    >
      <section className="max-w-[64rem] mx-auto px-4 sm:px-6 py-10 sm:py-16">
        <Link to="/merch" className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors mb-8">
          <ArrowLeft className="w-4 h-4" />
          Back to merch
        </Link>

        <div className="mb-10">
          <div className="inline-flex items-center gap-2 glass rounded-full px-4 py-2 mb-5">
            <Truck className="w-4 h-4 text-green-400" />
            <span className="text-sm text-gray-300">Order tracking</span>
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
            Where's my <span className="text-green-500">gear?</span>
          </h1>
          <p className="text-gray-400 text-lg mt-4 max-w-xl leading-relaxed">
            Put in your tracking number to see where your parcel is, or see all your orders, tracking and receipts in your
            TrueBeast account.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-5">
          {/* Tracking number */}
          <div className="glass rounded-2xl p-6 sm:p-7 border border-white/5 flex flex-col">
            <div className="w-11 h-11 rounded-xl bg-green-500/10 flex items-center justify-center mb-4">
              <PackageCheck className="w-5 h-5 text-green-400" />
            </div>
            <h2 className="text-white font-semibold text-lg">Track a parcel</h2>
            <p className="text-gray-400 text-sm mt-1.5 leading-relaxed">
              It's on your order in your account and in your shipping email. No account needed for this.
            </p>
            <form onSubmit={trackParcel} className="flex flex-col sm:flex-row gap-3 mt-auto pt-5">
              <label htmlFor="tracking" className="sr-only">Tracking number</label>
              <input
                id="tracking"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="Tracking number"
                autoComplete="off"
                className="flex-1 min-w-0 bg-white/5 border border-white/10 rounded-xl px-4 py-3.5 text-white text-sm placeholder:text-gray-600 focus:outline-none focus:border-green-500/50 transition-colors"
              />
              <button
                type="submit"
                disabled={!trackingNumber.trim()}
                className="inline-flex items-center justify-center gap-2 bg-green-500 hover:bg-green-400 text-green-950 font-bold rounded-xl px-6 py-3.5 text-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Track
              </button>
            </form>
          </div>

          {/* Order lookup */}
          <div className="glass rounded-2xl p-6 sm:p-7 border border-white/5 flex flex-col">
            <div className="w-11 h-11 rounded-xl bg-green-500/10 flex items-center justify-center mb-4">
              <Mail className="w-5 h-5 text-green-400" />
            </div>
            <h2 className="text-white font-semibold text-lg">Your orders &amp; receipts</h2>
            <p className="text-gray-400 text-sm mt-1.5 leading-relaxed">
              Sign in with the email you ordered with. You'll see every order, what's in it, where it is and its receipt.
            </p>
            <div className="mt-auto pt-5">
              {user ? (
                <Link to="/account#orders" className="inline-flex w-full items-center justify-center gap-2 border border-white/15 bg-white/5 hover:bg-white/10 text-white font-semibold rounded-xl px-6 py-3.5 text-sm transition-all">
                  See my orders
                </Link>
              ) : (
                <button onClick={() => openAuth('signin')} className="inline-flex w-full items-center justify-center gap-2 border border-white/15 bg-white/5 hover:bg-white/10 text-white font-semibold rounded-xl px-6 py-3.5 text-sm transition-all">
                  Sign in to see my orders
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Result of a tracking number lookup */}
        {error && <div className="glass rounded-2xl p-5 mt-5 text-gray-300 text-sm">{error}</div>}
        {result && (result.found && result.shipment ? (
          <div className="mt-5 space-y-4">
            <div className="glass rounded-2xl p-5 sm:p-6">
              <p className="text-white font-semibold">Order {result.order}</p>
              <p className="text-gray-400 text-sm">Placed {day(result.createdAt || '')}</p>
              <ul className="flex flex-wrap gap-3 mt-4">
                {(result.items || []).map((it, i) => (
                  <li key={i} className="flex items-center gap-2.5 pr-2">
                    {it.image
                      ? <img src={it.image} alt="" className="w-10 h-10 rounded-lg object-cover bg-white/5" loading="lazy" />
                      : <div className="w-10 h-10 rounded-lg bg-white/5 grid place-items-center"><Package className="w-4 h-4 text-gray-500" /></div>}
                    <div className="min-w-0">
                      <p className="text-white text-sm truncate max-w-[14rem]">{it.title}</p>
                      <p className="text-gray-500 text-xs">{[it.variant, `Qty ${it.quantity}`].filter(Boolean).join(' · ')}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <ShipmentView s={result.shipment} />
          </div>
        ) : (
          <div className="glass rounded-2xl p-5 sm:p-6 mt-5 space-y-3">
            <p className="text-white font-semibold">We don't have updates for {result.n} yet</p>
            <p className="text-gray-400 text-sm leading-relaxed">
              If your order hasn't shipped yet, there's no tracking number for it. Check your order in your account: it says
              "Not shipped yet" until it's on its way. If it just shipped, the carrier may not have scanned it yet. You can
              also check with the carrier directly:
            </p>
            <div className="flex flex-wrap gap-2">
              {trackingLinks({ company: '', number: result.n, url: '' }).map((l) => (
                <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="btn-secondary rounded-xl text-sm">
                  {l.label} <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ))}
            </div>
          </div>
        ))}

        {/* What happens after you order */}
        <h2 className="font-display text-2xl font-bold text-white mt-14 mb-5">What happens after you order</h2>
        <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="glass rounded-xl p-5 border border-white/5">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-lg bg-green-500/10 flex items-center justify-center">{s.icon}</div>
                <span className="text-xs font-semibold text-gray-500">STEP {i + 1}</span>
              </div>
              <p className="text-white font-semibold text-sm">{s.title}</p>
              <p className="text-gray-500 text-xs mt-1 leading-relaxed">{s.text}</p>
            </li>
          ))}
        </ol>

        {/* Help */}
        <div className="glass rounded-2xl p-6 sm:p-7 border border-white/5 mt-10 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div>
            <p className="text-white font-semibold">Something wrong with your order?</p>
            <p className="text-gray-400 text-sm mt-1">Can't find your emails, or your parcel is stuck? Message us on Discord.</p>
          </div>
          <a
            href={SITE_CONFIG.social.discord ?? 'https://discord.gg/Nk8vekY'}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 inline-flex items-center justify-center gap-2 border border-white/15 bg-white/5 hover:bg-white/10 text-white font-semibold rounded-xl px-6 py-3.5 text-sm transition-all"
          >
            <DiscordIcon size={18} className="text-indigo-400" />
            Get help on Discord
          </a>
        </div>
      </section>
    </PageLayout>
  );
}
