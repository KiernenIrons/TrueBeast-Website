import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Minus, Plus, ShoppingBag, Loader2, Shirt, Lock } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { useCart } from '@/contexts/CartContext';
import { track } from '@/lib/analytics';
import { type Product, type ProductVariant, formatMoney, getProduct, percentOff } from '@/lib/shopify';
import { useShopPublic, dropFor } from '@/lib/shopConfig';
import { DropHero } from '@/components/merch/DropTeaser';
import SupporterPerk from '@/components/merch/SupporterPerk';
import ProductDescription from '@/components/merch/ProductDescription';
import { useLocale } from '@/lib/locale';

function findVariant(product: Product, selected: Record<string, string>): ProductVariant | undefined {
  return product.variants.find((v) => v.selectedOptions.every((o) => selected[o.name] === o.value));
}

export default function MerchProduct() {
  const { market } = useLocale(); // currency/market changes re-render (and refetch)
  const { handle = '' } = useParams();
  const { addToCart, busy } = useCart();

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [activeImage, setActiveImage] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [addError, setAddError] = useState('');
  const shop = useShopPublic();
  const configured = Boolean(shop.storeDomain && shop.storefrontToken);
  const drop = dropFor(handle, shop);
  const [reloadKey, setReloadKey] = useState(0);
  // Which product the picks below belong to. A refetch of the same product (the
  // visitor switched currency, or a drop went live) keeps size, colour, quantity
  // and photo; only a different product starts fresh.
  const loadedHandle = useRef<string | null>(null);

  useEffect(() => {
    if (!shop.ready) return;
    if (!configured) { setLoading(false); return; }
    let alive = true;
    const same = loadedHandle.current === handle;
    if (!same) setLoading(true);
    getProduct(handle)
      .then((p) => {
        if (!alive) return;
        setProduct(p);
        if (!p) { loadedHandle.current = null; return; }
        if (same) {
          // Keep the picks if that option value still exists.
          setSelected((cur) => {
            const ok = p.options.every((o) => !cur[o.name] || o.values.includes(cur[o.name]));
            if (ok && Object.keys(cur).length) return cur;
            const start = p.variants.find((v) => v.availableForSale) ?? p.variants[0];
            return Object.fromEntries((start?.selectedOptions ?? []).map((o) => [o.name, o.value]));
          });
          setActiveImage((i) => (i < p.images.length ? i : 0));
          return;
        }
        loadedHandle.current = handle;
        track('merch_view', { item: p.handle, title: p.title });
        setActiveImage(0);
        setQuantity(1);
        const start = p.variants.find((v) => v.availableForSale) ?? p.variants[0];
        setSelected(Object.fromEntries((start?.selectedOptions ?? []).map((o) => [o.name, o.value])));
      })
      .catch(() => { if (alive) setProduct(null); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [handle, shop.ready, configured, reloadKey, drop?.released, market]);

  const variant = product ? findVariant(product, selected) : undefined;

  // Jump the gallery to the chosen variant's photo (e.g. picking a colour).
  // Keyed on the variant's photo, not the objects: a currency refetch makes new
  // objects and must not move the photo the visitor picked.
  const variantImage = variant?.image?.url;
  useEffect(() => {
    if (!product || !variantImage) return;
    const i = product.images.findIndex((img) => img.url === variantImage);
    if (i >= 0) setActiveImage(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variantImage]);

  const visibleOptions = useMemo(
    () => (product?.options ?? []).filter((o) => !(o.values.length === 1 && o.values[0] === 'Default Title')),
    [product],
  );

  const isValueAvailable = (optionName: string, value: string) =>
    !!product?.variants.some(
      (v) =>
        v.availableForSale &&
        v.selectedOptions.every((o) => (o.name === optionName ? o.value === value : selected[o.name] === o.value)),
    );

  const handleAdd = async () => {
    if (!variant) return;
    setAddError('');
    try {
      await addToCart(variant.id, quantity);
      track('add_to_cart', { item: product?.handle ?? handle, value: quantity, label: variant.title });
    } catch (e) {
      setAddError(e instanceof Error ? e.message : 'Could not add to cart. Please try again.');
    }
  };

  // ---- States ----
  if (loading) {
    return (
      <PageLayout title="Merch | TrueBeast" gradientVariant="green">
        <div className="min-h-[60vh] flex items-center justify-center">
          <Loader2 className="w-8 h-8 text-gray-500 animate-spin" />
        </div>
      </PageLayout>
    );
  }

  if (!product && drop && !drop.released) {
    return (
      <PageLayout title={`${drop.hidden ? 'Coming soon' : drop.title} | TrueBeast Merch`} gradientVariant="green">
        <section className="max-w-[80rem] mx-auto px-4 sm:px-6 py-8 sm:py-14">
          <Link to="/merch" className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors mb-8">
            <ArrowLeft className="w-4 h-4" />
            All merch
          </Link>
          <DropHero drop={drop} onReleased={() => setReloadKey((k) => k + 1)} />
        </section>
      </PageLayout>
    );
  }

  if (!product) {
    return (
      <PageLayout title="Merch | TrueBeast" gradientVariant="green">
        <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-6 gap-4">
          <Shirt className="w-12 h-12 text-gray-700" />
          <h1 className="font-display font-bold text-2xl text-gray-300">This item isn't available</h1>
          <p className="text-gray-500">It may have sold out or been removed from the store.</p>
          <Link to="/merch" className="glass rounded-xl px-6 py-3 text-sm font-semibold text-white hover:bg-white/10 transition-colors">
            Back to merch
          </Link>
        </div>
      </PageLayout>
    );
  }

  const price = variant?.price ?? product.price;
  const compareAt = variant ? variant.compareAtPrice : product.compareAtPrice;
  const onSale = compareAt && Number(compareAt.amount) > Number(price.amount);
  const canBuy = !!variant?.availableForSale;
  const image = product.images[activeImage];
  const colours = product.options.find((o) => /colou?r/i.test(o.name))?.values ?? [];

  return (
    // Colours in the title: colour versions are separate products with the same name, and Google took them
    // for copies (keep in step with merchPages in scripts/og-routes.mjs).
    <PageLayout title={`${product.title}${colours.length ? ` (${colours.join(', ')})` : ''} | TrueBeast Merch`} gradientVariant="green">
      <section className="py-8 sm:py-14">
        <div className="max-w-[80rem] mx-auto px-4 sm:px-6">
          <Link to="/merch" className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors mb-8">
            <ArrowLeft className="w-4 h-4" />
            All merch
          </Link>

          <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-start">
            {/* Gallery */}
            <div className="lg:sticky lg:top-28">
              <div className="glass rounded-3xl overflow-hidden aspect-square bg-white/[0.03]">
                {image ? (
                  <img src={image.url} alt={image.altText ?? product.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Shirt className="w-16 h-16 text-gray-700" />
                  </div>
                )}
              </div>
              {product.images.length > 1 && (
                <div className="flex gap-3 mt-4 overflow-x-auto pb-1">
                  {product.images.map((img, i) => (
                    <button
                      key={img.url}
                      type="button"
                      onClick={() => setActiveImage(i)}
                      aria-label={`Show image ${i + 1}`}
                      className={`shrink-0 w-20 h-20 rounded-xl overflow-hidden border-2 transition-all ${
                        i === activeImage ? 'border-green-400' : 'border-transparent opacity-60 hover:opacity-100'
                      }`}
                    >
                      <img src={img.url} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Details */}
            <div className="flex flex-col gap-6">
              <div>
                {product.productType && (
                  <p className="text-xs uppercase tracking-widest text-green-400 font-semibold mb-2">{product.productType}</p>
                )}
                <h1 className="font-display font-bold text-3xl sm:text-4xl leading-tight">{product.title}</h1>
                <div className="flex items-baseline gap-3 mt-4">
                  <span className="text-2xl font-bold text-green-400">{formatMoney(price)}</span>
                  {onSale && compareAt && <span className="text-gray-500 line-through">{formatMoney(compareAt)}</span>}
                  {onSale && compareAt && percentOff(price.amount, compareAt.amount) > 0 && (
                    <span className="self-center rounded-md bg-pink-500/15 text-pink-300 text-xs font-bold uppercase tracking-wide px-2 py-1">{percentOff(price.amount, compareAt.amount)}% off</span>
                  )}
                </div>
              </div>

              {/* Options (size, colour…) */}
              {visibleOptions.map((opt) => (
                <div key={opt.name}>
                  <p className="text-sm text-gray-400 mb-2">
                    {opt.name}: <span className="text-white font-medium">{selected[opt.name]}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {opt.values.map((value) => {
                      const active = selected[opt.name] === value;
                      const available = isValueAvailable(opt.name, value);
                      return (
                        <button
                          key={value}
                          type="button"
                          onClick={() => setSelected((s) => ({ ...s, [opt.name]: value }))}
                          className={`min-w-[3rem] px-4 py-2.5 rounded-xl border text-sm font-medium transition-all ${
                            active
                              ? 'border-green-400 bg-green-400/10 text-green-300'
                              : 'border-white/10 bg-white/[0.03] text-gray-300 hover:border-white/25 hover:text-white'
                          } ${available ? '' : 'opacity-40 line-through'}`}
                        >
                          {value}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Quantity + add */}
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] sm:w-36">
                  <button type="button" onClick={() => setQuantity((q) => Math.max(1, q - 1))} aria-label="Decrease quantity" className="p-3.5 text-gray-400 hover:text-white">
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="text-white font-semibold tabular-nums">{quantity}</span>
                  <button type="button" onClick={() => setQuantity((q) => Math.min(20, q + 1))} aria-label="Increase quantity" className="p-3.5 text-gray-400 hover:text-white">
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleAdd}
                  disabled={!canBuy || busy}
                  className="flex-1 inline-flex items-center justify-center gap-2 bg-green-500 hover:bg-green-400 text-green-950 font-bold rounded-xl py-4 px-8 transition-all hover:shadow-lg hover:shadow-green-500/25 disabled:bg-white/10 disabled:text-gray-500 disabled:shadow-none disabled:cursor-not-allowed"
                >
                  {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <ShoppingBag className="w-5 h-5" />}
                  {!variant ? 'Unavailable' : canBuy ? 'Add to cart' : 'Sold out'}
                </button>
              </div>
              {addError && <p className="text-red-400 text-sm -mt-3">{addError}</p>}

              <SupporterPerk handle={product.handle} price={variant?.price} />

              <p className="flex items-center gap-2 text-xs text-gray-500 -mt-2">
                <Lock className="w-3.5 h-3.5" />
                Secure, encrypted checkout run by Shopify. We never see your card details. Made to order, so allow a few extra days.
              </p>

              {/* Description from Shopify (written by the store owner) */}
              {product.descriptionHtml && (
                <ProductDescription html={product.descriptionHtml}
                  selectedSize={Object.entries(selected).find(([k]) => /size/i.test(k))?.[1]} />
              )}
            </div>
          </div>
        </div>
      </section>
    </PageLayout>
  );
}
