import { useMemo, useState } from 'react';
import { ShoppingBag, Shirt, Lock, Package, Heart } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { SITE_CONFIG } from '@/config';
import { useCart } from '@/contexts/CartContext';
import { DiscordIcon } from '@/components/shared/DiscordIcon';
import { ProductCard, ProductCardSkeleton, useProducts } from '@/components/merch/ProductCard';

const PERKS = [
  { icon: <Shirt className="w-5 h-5 text-amber-400" />, title: 'Made to order', text: 'Every piece is printed fresh for you.' },
  { icon: <Lock className="w-5 h-5 text-amber-400" />, title: 'Secure checkout', text: 'Payments handled safely by Shopify.' },
  { icon: <Package className="w-5 h-5 text-amber-400" />, title: 'Shipped to your door', text: 'Tracking sent once your order ships.' },
  { icon: <Heart className="w-5 h-5 text-amber-400" />, title: 'Supports the channel', text: 'Every order helps keep TrueBeast going.' },
];

function ComingSoon() {
  return (
    <div className="glass-strong rounded-3xl p-10 sm:p-16 text-center relative overflow-hidden">
      <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[32rem] h-[32rem] bg-gradient-to-b from-amber-500/15 to-transparent rounded-full blur-3xl pointer-events-none" />
      <div className="relative">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center mb-6">
          <ShoppingBag className="w-8 h-8 text-amber-400" />
        </div>
        <h2 className="font-display font-bold text-3xl sm:text-4xl mb-4">The first drop is on the way</h2>
        <p className="text-gray-400 max-w-lg mx-auto leading-relaxed">
          TrueBeast merch is being designed right now. Join the Discord to be first in line when the store opens.
        </p>
        <a
          href={SITE_CONFIG.social.discord ?? 'https://discord.gg/Nk8vekY'}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-3 glass rounded-xl px-8 py-4 mt-8 text-white font-semibold transition-all duration-300 hover:scale-105"
        >
          <DiscordIcon size={20} className="text-indigo-400" />
          Get notified on Discord
        </a>
      </div>
    </div>
  );
}

export default function Merch() {
  const { configured, products, loading, error } = useProducts();
  const { count, openCart } = useCart();
  const [activeType, setActiveType] = useState('all');

  const types = useMemo(
    () => Array.from(new Set(products.map((p) => p.productType).filter(Boolean))).sort(),
    [products],
  );
  const shown = activeType === 'all' ? products : products.filter((p) => p.productType === activeType);

  return (
    <PageLayout
      title="Merch | TrueBeast"
      description="Official TrueBeast merch: hoodies, tees and more, made to order and shipped to your door."
      gradientVariant="gold"
    >
      <section className="py-10 sm:py-20 lg:py-24">
        <div className="max-w-[96rem] mx-auto px-4 sm:px-6">
          {/* Hero */}
          <div className="text-center mb-12 space-y-5">
            <div className="inline-flex items-center gap-2 glass rounded-full px-5 py-2.5">
              <ShoppingBag size={16} className="text-amber-400" />
              <span className="text-sm text-gray-300 font-medium">Official Merch</span>
            </div>
            <h1 className="font-display text-5xl sm:text-6xl font-bold">
              Mer<span className="text-gradient">ch</span>
            </h1>
            <p className="text-gray-400 text-lg max-w-xl mx-auto leading-relaxed">
              Rep the squad. Hoodies, tees and more, made to order and shipped straight to you.
            </p>
            {count > 0 && (
              <button
                type="button"
                onClick={openCart}
                className="inline-flex items-center gap-2 bg-amber-400/10 border border-amber-400/30 hover:bg-amber-400/20 text-amber-300 font-semibold rounded-xl px-5 py-2.5 text-sm transition-all"
              >
                <ShoppingBag size={16} />
                View cart ({count})
              </button>
            )}
          </div>

          {!configured ? (
            <ComingSoon />
          ) : (
            <>
              {/* Category filter */}
              {types.length > 1 && (
                <div className="flex flex-wrap gap-2 justify-center mb-10">
                  {['all', ...types].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setActiveType(t)}
                      className={`glass border px-4 py-2 rounded-full text-sm font-medium transition-all ${
                        activeType === t
                          ? 'bg-amber-400/15 text-amber-300 border-amber-400/30'
                          : 'border-white/10 text-gray-400 hover:text-white'
                      }`}
                    >
                      {t === 'all' ? 'All' : t}
                    </button>
                  ))}
                </div>
              )}

              {loading ? (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                  {Array.from({ length: 8 }, (_, i) => <ProductCardSkeleton key={i} />)}
                </div>
              ) : error ? (
                <div className="glass rounded-2xl p-12 text-center">
                  <p className="text-gray-300 font-semibold mb-2">The store couldn't be loaded right now.</p>
                  <p className="text-gray-500 text-sm">Please refresh the page or try again in a minute.</p>
                </div>
              ) : products.length === 0 ? (
                <ComingSoon />
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                  {shown.map((p) => <ProductCard key={p.id} product={p} />)}
                </div>
              )}
            </>
          )}

          {/* Perks */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-16">
            {PERKS.map((perk) => (
              <div key={perk.title} className="glass rounded-xl p-5 flex gap-4 items-start">
                <div className="shrink-0 w-10 h-10 rounded-lg bg-amber-400/10 flex items-center justify-center">{perk.icon}</div>
                <div>
                  <p className="text-white font-semibold text-sm">{perk.title}</p>
                  <p className="text-gray-500 text-xs mt-1 leading-relaxed">{perk.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </PageLayout>
  );
}
