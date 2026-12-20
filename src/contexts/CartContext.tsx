import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { X, Minus, Plus, ShoppingBag, Lock, Loader2, ShieldCheck, Twitch } from 'lucide-react';
import {
  type Cart,
  isShopifyConfigured,
  fetchCart,
  createCart,
  addCartLine,
  updateCartLine,
  formatMoney,
  formatMoneyExact,
  isEstimate,
  updateCartCountry,
  setCartDiscountCodes,
  setCartBuyerEmail,
} from '@/lib/shopify';
import { useSupporterMe, useSupporterOffers, bestPct } from '@/lib/supporters';
import { useAuth } from '@/contexts/AuthContext';
import { track } from '@/lib/analytics';
import { useLocale } from '@/lib/locale';

const CART_KEY = 'tb_shop_cart_id';

interface CartContextValue {
  cart: Cart | null;
  count: number;
  isOpen: boolean;
  busy: boolean;
  error: string;
  openCart: () => void;
  closeCart: () => void;
  addToCart: (variantId: string, quantity: number) => Promise<void>;
  setLineQuantity: (lineId: string, quantity: number) => Promise<void>;
  checkout: () => Promise<void>;
}

const CartContext = createContext<CartContextValue | null>(null);

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { user } = useAuth();

  const save = (c: Cart | null) => {
    setCart(c);
    try {
      if (c) localStorage.setItem(CART_KEY, c.id);
      else localStorage.removeItem(CART_KEY);
    } catch { /* */ }
  };

  // Restore the visitor's cart. Shopify returns null once a cart has been
  // checked out or has expired, which clears it here too.
  useEffect(() => {
    let id: string | null = null;
    try { id = localStorage.getItem(CART_KEY); } catch { /* */ }
    if (!id) return;
    fetchCart(id).then(save).catch(() => {});
  }, []);

  // Visitor picked a currency the store sells in (Shopify Markets): move the
  // cart to that market so its prices and checkout use it.
  const { market } = useLocale();
  const cartId = cart?.id;
  useEffect(() => {
    if (!cartId) return;
    updateCartCountry(cartId).then((c) => { if (c) save(c); }).catch(() => {});
  }, [market, cartId]);

  // Lock page scroll while the drawer is open, close it on Escape.
  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  const run = useCallback(async (fn: () => Promise<Cart>) => {
    setBusy(true);
    setError('');
    try {
      save(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
      throw e;
    } finally {
      setBusy(false);
    }
  }, []);

  const addToCart = useCallback(
    async (variantId: string, quantity: number) => {
      await run(async () => {
        if (cart) {
          try {
            return await addCartLine(cart.id, variantId, quantity);
          } catch {
            // The stored cart may have expired: start a fresh one.
          }
        }
        return createCart(variantId, quantity, user?.email);
      });
      setIsOpen(true);
    },
    [cart, run, user],
  );

  const setLineQuantity = useCallback(
    async (lineId: string, quantity: number) => {
      if (!cart) return;
      await run(() => updateCartLine(cart.id, lineId, quantity)).catch(() => {});
    },
    [cart, run],
  );

  // Supporter codes (Twitch subs): keep one in the cart for each item they have a code for, and
  // the signed-in visitor's email on it (pre-fills checkout). Other codes the visitor typed at
  // checkout are left alone. Runs in the background and again, awaited, when Checkout is pressed,
  // so a background attempt that failed can't send a supporter to checkout at full price.
  const me = useSupporterMe();
  const syncCart = useCallback(async (c: Cart): Promise<Cart> => {
    let next = c;
    const email = user?.email ?? null;
    if (email && next.buyerEmail?.toLowerCase() !== email.toLowerCase()) next = await setCartBuyerEmail(next.id, email);
    const handles = new Set(next.lines.map((l) => l.productHandle));
    const mine = (me?.active ? me.codes ?? [] : []).filter((x) => handles.has(x.handle)).map((x) => x.code);
    const others = next.discountCodes.filter((x) => !x.startsWith('TB-SUB-'));
    const want = [...others, ...mine];
    const same = want.length === next.discountCodes.length && want.every((x) => next.discountCodes.includes(x));
    if (!same) next = await setCartDiscountCodes(next.id, want);
    return next;
  }, [me, user]);
  const cartKey = cart ? `${cart.id}|${cart.lines.map((l) => l.productHandle).join(',')}|${cart.discountCodes.join(',')}|${cart.buyerEmail ?? ''}` : '';
  useEffect(() => {
    if (!cart) return;
    syncCart(cart).then((c) => { if (c !== cart) save(c); }).catch((e) => console.warn('[Cart] supporter code/email sync failed:', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey, syncCart]);

  // Checkout: make sure the codes + email are really on the cart first, then leave for Shopify.
  const checkout = useCallback(async () => {
    if (!cart) return;
    setBusy(true);
    let url = cart.checkoutUrl;
    try { const c = await syncCart(cart); save(c); url = c.checkoutUrl; }
    catch (e) { console.warn('[Cart] sync before checkout failed:', e); }
    window.location.href = url;
  }, [cart, syncCart]);

  const value: CartContextValue = {
    cart,
    count: cart?.totalQuantity ?? 0,
    isOpen,
    busy,
    error,
    openCart: () => setIsOpen(true),
    closeCart: () => setIsOpen(false),
    addToCart,
    setLineQuantity,
    checkout,
  };

  return (
    <CartContext.Provider value={value}>
      {children}
      <CartDrawer />
    </CartContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Drawer
// ---------------------------------------------------------------------------

/** Supporter discounts in the cart: "applied" for subs, or a nudge to connect Twitch. */
function CartSupporterNote({ lines, onNavigate }: { lines: Cart['lines']; onNavigate: () => void }) {
  const { user, openAuth } = useAuth();
  const offers = useSupporterOffers();
  const me = useSupporterMe();
  if (!offers?.ready) return null;
  const handles = [...new Set(lines.map((l) => l.productHandle))];
  const mine = (me?.active ? me.codes ?? [] : []).filter((c) => handles.includes(c.handle));
  if (mine.length) {
    return (
      <div className="rounded-xl border border-violet-400/30 bg-violet-500/10 px-3.5 py-3 text-xs text-gray-300">
        <p className="flex items-center gap-1.5 text-white font-semibold mb-1"><Twitch className="w-3.5 h-3.5 text-violet-300" /> Supporter discount added</p>
        {mine.map((c) => <span key={c.code} className="block">{c.pct}% off {c.title}</span>)}
        <span className="block mt-1 text-gray-400">{lines.some((l) => Number(l.total.amount) < Number(l.price.amount) * l.quantity - 0.005) ? 'Already taken off the prices above.' : 'Being added to your cart now.'} Keep <span className="text-gray-200">{me?.email}</span> as the email at checkout, as the discount only works with your account.</span>
      </div>
    );
  }
  const best = Math.max(0, ...handles.map((h) => bestPct(offers.offers[h])));
  if (!best || (me?.connected && me.active)) return null;
  return (
    <div className="rounded-xl border border-violet-400/30 bg-violet-500/10 px-3.5 py-3 text-xs text-gray-300">
      <p className="flex items-center gap-1.5 text-white font-semibold mb-1"><Twitch className="w-3.5 h-3.5 text-violet-300" /> Twitch subscriber? Get up to {best}% off</p>
      {!user ? (
        <button type="button" onClick={() => openAuth('signin')} className="text-violet-200 hover:text-white font-semibold underline">Sign in, then connect Twitch</button>
      ) : me?.connected ? (
        <span>No sub found on {me.twitchLogin}. <Link to="/account#perks" onClick={onNavigate} className="text-violet-200 hover:text-white underline">Check again</Link></span>
      ) : (
        <Link to="/account#perks" onClick={onNavigate} className="text-violet-200 hover:text-white font-semibold underline">Connect Twitch in your account</Link>
      )}
    </div>
  );
}

function CartDrawer() {
  useLocale(); // re-render when the visitor changes currency
  const { cart, isOpen, busy, error, closeCart, setLineQuantity, checkout } = useCart();
  const lines = cart?.lines ?? [];
  // Full price before discounts, to show crossed out when a supporter code takes money off.
  const fullOf = (l: Cart['lines'][number]) => Number(l.price.amount) * l.quantity;
  const fullSubtotal = lines.reduce((n, l) => n + fullOf(l), 0);

  return (
    <div
      className={`fixed inset-0 z-[90] transition-[opacity,visibility] duration-300 ${isOpen ? 'visible opacity-100 pointer-events-auto' : 'invisible opacity-0 pointer-events-none'}`}
      inert={!isOpen}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={closeCart} />

      <aside
        role="dialog"
        aria-label="Your cart"
        className={`absolute right-0 top-0 h-full w-full max-w-md flex flex-col border-l border-white/10 shadow-2xl transition-transform duration-300 ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}
        style={{ background: 'rgba(12, 12, 18, 0.96)', backdropFilter: 'blur(32px)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-green-400" />
            <h2 className="font-display font-bold text-lg text-white">Your Cart</h2>
            {busy && <Loader2 className="w-4 h-4 text-gray-500 animate-spin" />}
          </div>
          <button type="button" onClick={closeCart} aria-label="Close cart" className="text-gray-500 hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Lines */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {lines.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-4">
              <ShoppingBag className="w-12 h-12 text-gray-700" />
              <p className="text-gray-400">Your cart is empty.</p>
              <Link to="/merch" onClick={closeCart} className="glass rounded-xl px-6 py-3 text-sm font-semibold text-white hover:bg-white/10 transition-colors">
                Browse merch
              </Link>
            </div>
          ) : (
            <ul className="flex flex-col gap-4">
              {lines.map((line) => (
                <li key={line.id} className="flex gap-4">
                  <Link to={`/merch/${line.productHandle}`} onClick={closeCart} className="shrink-0">
                    {line.image ? (
                      <img src={line.image.url} alt={line.image.altText ?? line.productTitle} className="w-20 h-20 rounded-xl object-cover bg-white/5" />
                    ) : (
                      <div className="w-20 h-20 rounded-xl bg-white/5" />
                    )}
                  </Link>
                  <div className="flex-1 min-w-0">
                    <Link to={`/merch/${line.productHandle}`} onClick={closeCart} className="text-white text-sm font-semibold hover:text-green-300 transition-colors line-clamp-2">
                      {line.productTitle}
                    </Link>
                    {line.variantTitle !== 'Default Title' && (
                      <p className="text-gray-500 text-xs mt-0.5">{line.variantTitle}</p>
                    )}
                    <div className="flex items-center justify-between mt-3">
                      <div className="flex items-center rounded-lg border border-white/10">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setLineQuantity(line.id, line.quantity - 1)}
                          aria-label="Decrease quantity"
                          className="p-1.5 text-gray-400 hover:text-white disabled:opacity-40"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center text-sm text-white tabular-nums">{line.quantity}</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setLineQuantity(line.id, line.quantity + 1)}
                          aria-label="Increase quantity"
                          className="p-1.5 text-gray-400 hover:text-white disabled:opacity-40"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {Number(line.total.amount) < fullOf(line) - 0.005 ? (
                        <span className="text-right leading-tight">
                          <span className="block text-gray-500 text-xs line-through">{formatMoney({ amount: String(fullOf(line)), currencyCode: line.price.currencyCode })}</span>
                          <span className="block text-violet-200 text-sm font-semibold">{formatMoney(line.total)}</span>
                        </span>
                      ) : (
                        <span className="text-white text-sm font-semibold">
                          {formatMoney({ amount: String(fullOf(line)), currencyCode: line.price.currencyCode })}
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Footer */}
        {lines.length > 0 && cart && (
          <div className="px-6 py-5 border-t border-white/10 flex flex-col gap-3">
            {error && <p className="text-red-400 text-sm">{error}</p>}
            <div className="flex items-center justify-between">
              <span className="text-gray-400">Subtotal</span>
              <span className="text-right">
                {Number(cart.subtotal.amount) < fullSubtotal - 0.005 && (
                  <span className="text-gray-500 text-sm line-through mr-2">{formatMoney({ amount: String(fullSubtotal), currencyCode: cart.subtotal.currencyCode })}</span>
                )}
                <span className="text-white font-bold text-lg">{formatMoney(cart.subtotal)}</span>
              </span>
            </div>
            {isEstimate(cart.subtotal) && (
              <p className="text-gray-400 text-xs notranslate" translate="no">
                Prices marked ≈ are converted for you. You&apos;ll pay <strong className="text-gray-200">{formatMoneyExact(cart.subtotal)}</strong> ({cart.subtotal.currencyCode}) at checkout; your bank converts it.
              </p>
            )}
            <p className="text-gray-500 text-xs">Shipping and taxes are calculated at checkout.</p>
            <CartSupporterNote lines={lines} onNavigate={closeCart} />
            <a
              href={cart.checkoutUrl}
              onClick={(e) => {
                e.preventDefault();
                track('checkout_start', { value: Number(cart.subtotal.amount) || 0, label: cart.subtotal.currencyCode, item: lines.map((l) => l.productHandle).join(',') });
                checkout();
              }}
              className={`inline-flex items-center justify-center gap-2 bg-green-500 hover:bg-green-400 text-green-950 font-bold rounded-xl py-4 transition-all hover:shadow-lg hover:shadow-green-500/25 ${busy ? 'pointer-events-none opacity-60' : ''}`}
            >
              <Lock className="w-4 h-4" />
              Checkout
            </a>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-[11px] leading-relaxed text-gray-400">
              <p className="flex items-center gap-1.5 text-gray-200 font-semibold text-xs mb-1">
                <ShieldCheck className="w-3.5 h-3.5 text-green-400" /> Safe, encrypted checkout
              </p>
              You&apos;ll pay on the TrueBeast checkout, run by Shopify, the platform behind millions of online stores.
              Your card details go straight to the payment provider over an encrypted connection and are never seen or stored by us.
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
