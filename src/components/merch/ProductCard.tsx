import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Shirt } from 'lucide-react';
import { type ProductSummary, formatMoney, getProducts, percentOff } from '@/lib/shopify';
import { useShopPublic, type ShopDrop } from '@/lib/shopConfig';
import { useLocale } from '@/lib/locale';

// ---------------------------------------------------------------------------
// useProducts: loads the store's products once per page view
// ---------------------------------------------------------------------------

let productsPromise: Promise<ProductSummary[]> | null = null;

export function useProducts() {
  const { market } = useLocale(); // currency/market changes re-render (and refetch)
  const shop = useShopPublic();
  const configured = Boolean(shop.storeDomain && shop.storefrontToken);
  const [products, setProducts] = useState<ProductSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!shop.ready) return;
    if (!configured) { setLoading(false); return; }
    let alive = true;
    setLoading(true);
    productsPromise ??= getProducts();
    productsPromise
      .then((p) => { if (alive) { setProducts(p); setError(''); } })
      .catch((e) => {
        productsPromise = null; // allow a retry on the next visit
        if (alive) setError(e instanceof Error ? e.message : 'Could not load products');
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [configured, shop.ready, reloadKey, market]);

  // Upcoming drops (not yet in the product list: they're unpublished until release).
  const live = new Set(products.map((p) => p.handle));
  const drops: ShopDrop[] = shop.drops.filter((d) => !d.released && !live.has(d.handle));

  const reload = () => { productsPromise = null; setReloadKey((k) => k + 1); };

  return { configured, products, drops, banner: shop.banner, loading: loading || !shop.ready, error, reload };
}

// ---------------------------------------------------------------------------
// ProductCard
// ---------------------------------------------------------------------------

export function ProductCard({ product }: { product: ProductSummary }) {
  useLocale(); // re-render when the visitor changes currency
  const [main, alt] = product.images;

  return (
    <Link to={`/merch/${product.handle}`} className="group block" data-track={`merch_${product.handle}`}>
      <div className="glass rounded-2xl overflow-hidden border border-white/5 transition-all duration-300 group-hover:-translate-y-1 group-hover:border-green-500/30 group-hover:shadow-[0_10px_40px_rgba(34,197,94,0.08)]">
        <div className="relative aspect-square rounded-xl bg-white/[0.03] overflow-hidden">
          {main ? (
            <>
              <img
                src={main.url}
                alt={main.altText ?? product.title}
                loading="lazy"
                className={`absolute inset-0 w-full h-full object-cover transition-all duration-500 group-hover:scale-105 ${alt ? 'group-hover:opacity-0' : ''}`}
              />
              {alt && (
                <img
                  src={alt.url}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 w-full h-full object-cover opacity-0 transition-all duration-500 group-hover:opacity-100 group-hover:scale-105"
                />
              )}
            </>
          ) : (
            <div className="absolute inset-0 flex items-center justify-center">
              <Shirt className="w-12 h-12 text-gray-700" />
            </div>
          )}

          {!product.availableForSale ? (
            <span className="absolute top-3 left-3 glass rounded-lg px-2.5 py-1 text-xs font-medium text-gray-300">Sold out</span>
          ) : product.compareAtPrice ? (
            <span className="absolute top-3 left-3 rounded-lg px-2.5 py-1 text-xs font-bold bg-green-500 text-green-950">{percentOff(product.price.amount, product.compareAtPrice.amount) ? `-${percentOff(product.price.amount, product.compareAtPrice.amount)}%` : 'Sale'}</span>
          ) : null}
        </div>

        <div className="p-4">
          {product.productType && (
            <p className="text-[11px] uppercase tracking-wider text-gray-500 mb-1">{product.productType}</p>
          )}
          <h3 className="text-white font-semibold text-sm leading-snug line-clamp-2 group-hover:text-green-300 transition-colors">
            {product.title}
          </h3>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="text-green-400 font-bold">{formatMoney(product.price)}</span>
            {product.compareAtPrice && (
              <span className="text-gray-500 text-sm line-through">{formatMoney(product.compareAtPrice)}</span>
            )}
          </div>
        </div>
      </div>
    </Link>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="glass rounded-2xl overflow-hidden border border-white/5 animate-pulse">
      <div className="aspect-square rounded-xl bg-white/[0.04]" />
      <div className="p-4 space-y-2">
        <div className="h-3 w-1/3 rounded bg-white/[0.06]" />
        <div className="h-4 w-3/4 rounded bg-white/[0.08]" />
        <div className="h-4 w-1/4 rounded bg-white/[0.08]" />
      </div>
    </div>
  );
}
