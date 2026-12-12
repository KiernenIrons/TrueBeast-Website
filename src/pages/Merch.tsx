import { useMemo, useState } from 'react';
import ThemeLogo from '@/components/brand/ThemeLogo';
import { Link } from 'react-router-dom';
import { ShoppingBag, Shirt, Lock, Package, Heart, Truck } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { SITE_CONFIG } from '@/config';
import { useCart } from '@/contexts/CartContext';
import { DiscordIcon } from '@/components/shared/DiscordIcon';
import { ProductCard, ProductCardSkeleton, useProducts } from '@/components/merch/ProductCard';
import { DropCard, DropCountdown } from '@/components/merch/DropTeaser';

const PERKS = [
  { icon: <Shirt className="w-5 h-5 text-green-400" />, title: 'Made to order', text: 'Every piece is printed fresh for you.' },
  { icon: <Lock className="w-5 h-5 text-green-400" />, title: 'Secure checkout', text: 'Payments handled safely by Shopify.' },
  { icon: <Package className="w-5 h-5 text-green-400" />, title: 'Tracked delivery', text: 'Follow your order from print to doorstep.' },
  { icon: <Heart className="w-5 h-5 text-green-400" />, title: 'Supports the channel', text: 'Every order helps keep TrueBeast going.' },
];

const btnPrimary =
  'inline-flex items-center justify-center gap-2 bg-green-500 hover:bg-green-400 text-green-950 font-bold rounded-xl px-7 py-4 text-[15px] transition-all hover:shadow-lg hover:shadow-green-500/25';
const btnGlass =
  'btn-secondary !px-7 !py-4 !text-[15px]';

function ComingSoon() {
  return (
    <div className="glass rounded-3xl p-10 sm:p-16 text-center relative overflow-hidden border border-white/5">
      <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[32rem] h-[32rem] bg-gradient-to-b from-green-500/15 to-transparent rounded-full blur-3xl pointer-events-none" />
      <div className="relative">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-green-500/10 border border-green-500/25 flex items-center justify-center mb-6">
          <ShoppingBag className="w-8 h-8 text-green-400" />
        </div>
        <h2 className="font-display font-bold text-3xl sm:text-4xl mb-4">The first drop is on the way</h2>
        <p className="text-gray-400 max-w-lg mx-auto leading-relaxed">
          TrueBeast merch is being designed right now. Join the Discord to be first in line when the store opens.
        </p>
        <a
          href={SITE_CONFIG.social.discord ?? 'https://discord.gg/Nk8vekY'}
          target="_blank"
          rel="noopener noreferrer"
          className={`${btnGlass} mt-8`}
        >
          <DiscordIcon size={20} className="text-indigo-400" />
          Get notified on Discord
        </a>
      </div>
    </div>
  );
}

export default function Merch() {
  const { configured, products, drops, banner, loading, error, reload } = useProducts();
  const { count, openCart } = useCart();
  const [activeType, setActiveType] = useState('all');

  const types = useMemo(
    () => Array.from(new Set(products.map((p) => p.productType).filter(Boolean))).sort(),
    [products],
  );
  const shown = activeType === 'all' ? products : products.filter((p) => p.productType === activeType);
  const featured = products.find((p) => p.availableForSale && p.images.length > 0);
  const nextDrop = [...drops].sort((a, b) => (a.releaseAt ?? '9999').localeCompare(b.releaseAt ?? '9999'))[0];

  const scrollToShop = () => document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' });

  return (
    <PageLayout
      title="Merch | TrueBeast"
      description="Official TrueBeast merch: hoodies, tees and more, made to order and shipped to your door."
      gradientVariant="green"
    >
      {banner?.text && (
        <div className="max-w-[80rem] mx-auto px-4 sm:px-6 pt-6">
          <div className="rounded-2xl bg-orange-500 text-[#1a0c08] px-5 py-3 text-center font-semibold">{banner.text}</div>
        </div>
      )}

      {/* Hero */}
      <section className="max-w-[80rem] mx-auto px-4 sm:px-6 pt-10 sm:pt-16 pb-12 grid lg:grid-cols-2 gap-10 lg:gap-14 items-center">
        <div>
          <div className="inline-flex items-center gap-2 glass rounded-full px-4 py-2 mb-6">
            <span className="w-2 h-2 rounded-full bg-green-500" />
            <span className="text-sm text-gray-300">Official Merch</span>
          </div>
          <h1 className="font-display text-5xl sm:text-6xl lg:text-7xl font-extrabold leading-none tracking-tight text-white">
            Rep the <span className="text-green-500">Beast.</span>
          </h1>
          <p className="text-gray-400 text-lg leading-relaxed max-w-md mt-5">
            Official TrueBeast hoodies, tees and more. Made to order and shipped straight to your door.
          </p>
          <div className="flex flex-wrap gap-3 mt-8">
            <button type="button" onClick={scrollToShop} className={btnPrimary}>
              Shop all merch
            </button>
            {count > 0 ? (
              <button type="button" onClick={openCart} className={btnGlass}>
                <ShoppingBag className="w-4 h-4 text-green-400" />
                View cart ({count})
              </button>
            ) : (
              <Link to="/merch/track" className={btnGlass}>
                <Truck className="w-4 h-4 text-green-400" />
                Track my order
              </Link>
            )}
          </div>
        </div>

        <div className="glass p-3.5 border border-white/5">
          {nextDrop ? (
            <Link to={`/merch/${nextDrop.handle}`} className="block">
              <DropCountdown drop={nextDrop} size="big" onReleased={reload} />
            </Link>
          ) : featured ? (
            <Link to={`/merch/${featured.handle}`} className="group block relative overflow-hidden rounded-xl aspect-[5/4] bg-white/[0.03]">
              <img
                src={featured.images[0].url}
                alt={featured.images[0].altText ?? featured.title}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute left-4 bottom-4 glass rounded-xl px-4 py-2.5 text-sm">
                <span className="text-gray-400">Featured · </span>
                <span className="text-white font-semibold">{featured.title}</span>
              </div>
            </Link>
          ) : (
            <div className="aspect-[5/4] rounded-xl bg-white/[0.03] flex items-center justify-center">
              <ThemeLogo kind="tb" alt="" className="w-40 h-40 object-contain animate-float" />
            </div>
          )}
        </div>
      </section>

      {/* Shop */}
      <section id="shop" className="max-w-[80rem] mx-auto px-4 sm:px-6 pt-6 pb-20 scroll-mt-28">
        {!configured && !loading ? (
          <ComingSoon />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4 mb-7">
              <h2 className="font-display text-3xl font-bold text-white">Shop the collection</h2>
              {types.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {['all', ...types].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setActiveType(t)}
                      className={`border px-4 py-2 rounded-full text-sm font-medium transition-all ${
                        activeType === t
                          ? 'bg-green-500/12 text-green-400 border-green-500/40'
                          : 'border-white/10 text-gray-400 hover:text-white hover:border-white/20'
                      }`}
                    >
                      {t === 'all' ? 'All' : t}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {loading ? (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
                {Array.from({ length: 8 }, (_, i) => <ProductCardSkeleton key={i} />)}
              </div>
            ) : error && drops.length === 0 ? (
              <div className="glass rounded-2xl p-12 text-center">
                <p className="text-gray-300 font-semibold mb-2">The store couldn't be loaded right now.</p>
                <p className="text-gray-500 text-sm">Please refresh the page or try again in a minute.</p>
              </div>
            ) : products.length === 0 && drops.length === 0 ? (
              <ComingSoon />
            ) : (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
                {activeType === 'all' && drops.map((d) => <DropCard key={d.handle} drop={d} onReleased={reload} />)}
                {shown.map((p) => <ProductCard key={p.id} product={p} />)}
              </div>
            )}
          </>
        )}

        {/* Perks */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-16">
          {PERKS.map((perk) => (
            <div key={perk.title} className="glass rounded-xl p-5 flex gap-4 items-start border border-white/5">
              <div className="shrink-0 w-10 h-10 rounded-lg bg-green-500/10 flex items-center justify-center">{perk.icon}</div>
              <div>
                <p className="text-white font-semibold text-sm">{perk.title}</p>
                <p className="text-gray-500 text-xs mt-1 leading-relaxed">{perk.text}</p>
              </div>
            </div>
          ))}
        </div>

        <p className="text-center text-sm text-gray-500 mt-10">
          Already ordered?{' '}
          <Link to="/merch/track" className="text-green-400 hover:text-green-300 font-medium">
            Track your order
          </Link>
        </p>
      </section>
    </PageLayout>
  );
}
