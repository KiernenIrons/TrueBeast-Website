import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Truck, Search, Mail, Receipt, ExternalLink, PackageCheck, Printer, Home } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { SITE_CONFIG } from '@/config';
import { DiscordIcon } from '@/components/shared/DiscordIcon';
import { SHOPIFY_CONFIG } from '@/lib/shopify';
import { useShopPublic } from '@/lib/shopConfig';
import { track } from '@/lib/analytics';

const STEPS = [
  { icon: <Receipt className="w-5 h-5 text-green-400" />, title: 'Order placed', text: 'Your receipt is emailed straight away.' },
  { icon: <Printer className="w-5 h-5 text-green-400" />, title: 'Printing', text: 'Your gear is made to order. This takes a few days.' },
  { icon: <Truck className="w-5 h-5 text-green-400" />, title: 'Shipped', text: 'You get a shipping email with your tracking number.' },
  { icon: <Home className="w-5 h-5 text-green-400" />, title: 'Delivered', text: 'Time to rep the Beast.' },
];

export default function MerchTrack() {
  const [trackingNumber, setTrackingNumber] = useState('');
  const shop = useShopPublic();
  const configured = Boolean(shop.storeDomain && shop.storefrontToken);

  const trackParcel = (e: React.FormEvent) => {
    e.preventDefault();
    const n = trackingNumber.replace(/\s+/g, '');
    if (!n) return;
    track('order_track');
    window.open(`https://parcelsapp.com/en/tracking/${encodeURIComponent(n)}`, '_blank', 'noopener,noreferrer');
  };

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
            No account needed. Use the tracking number from your shipping email, or look up your order with the email you
            checked out with.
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
              Paste the tracking number from your shipping email to see where your parcel is right now.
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
                <Search className="w-4 h-4" />
                Track
              </button>
            </form>
          </div>

          {/* Order lookup */}
          <div className="glass rounded-2xl p-6 sm:p-7 border border-white/5 flex flex-col">
            <div className="w-11 h-11 rounded-xl bg-green-500/10 flex items-center justify-center mb-4">
              <Mail className="w-5 h-5 text-green-400" />
            </div>
            <h2 className="text-white font-semibold text-lg">Find your order &amp; receipt</h2>
            <p className="text-gray-400 text-sm mt-1.5 leading-relaxed">
              Enter the email you ordered with and we'll send you a one-time code. No password. You'll see every order,
              its status, tracking and receipt.
            </p>
            <div className="mt-auto pt-5">
              {configured ? (
                <a
                  href={`https://${SHOPIFY_CONFIG.storeDomain}/account`}
                  className="inline-flex w-full items-center justify-center gap-2 border border-white/15 bg-white/5 hover:bg-white/10 text-white font-semibold rounded-xl px-6 py-3.5 text-sm transition-all"
                >
                  Look up my order
                  <ExternalLink className="w-4 h-4 text-gray-400" />
                </a>
              ) : (
                <div className="w-full text-center border border-white/10 rounded-xl px-6 py-3.5 text-sm text-gray-500">
                  Available when the store opens
                </div>
              )}
            </div>
          </div>
        </div>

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
