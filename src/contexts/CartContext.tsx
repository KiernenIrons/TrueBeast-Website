import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { X, Minus, Plus, ShoppingBag, Lock, Loader2, ShieldCheck, Twitch, Tag } from 'lucide-react';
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
  setCartAccountTag,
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
  /** Adds a discount code the visitor typed; resolves to an error message, or null when it applied. */
  applyCode: (code: string, lineId?: string) => Promise<string | null>;
  removeCode: (code: string) => Promise<void>;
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
  // the signed-in visitor's email + account tag on it (email pre-fills checkout; the tag ties the order
  // to the account, since the codes work for any checkout email). Other codes the visitor typed at
  // checkout are left alone. Runs in the background and again, awaited, when Checkout is pressed,
  // so a background attempt that failed can't send a supporter to checkout at full price.
  const me = useSupporterMe();
  const syncCart = useCallback(async (c: Cart): Promise<Cart> => {
    let next = c;
    const email = user?.email ?? null;
    if (email && next.buyerEmail?.toLowerCase() !== email.toLowerCase()) next = await setCartBuyerEmail(next.id, email);
    // Ties the order to this account even when they pay with a different email (PayPal, or typed at checkout).
    if (me?.tag && next.accountTag !== me.tag) next = await setCartAccountTag(next.id, me.tag);
    const handles = new Set(next.lines.map((l) => l.productHandle));
    const mine = (me?.active ? me.codes ?? [] : []).filter((x) => handles.has(x.handle)).map((x) => x.code);
    const others = next.discountCodes.filter((x) => !x.startsWith('TB-SUB-'));
    const want = [...others, ...mine];
    const same = want.length === next.discountCodes.length && want.every((x) => next.discountCodes.includes(x));
    if (!same) next = await setCartDiscountCodes(next.id, want);
    return next;
  }, [me, user]);
  const cartKey = cart ? `${cart.id}|${cart.lines.map((l) => l.productHandle).join(',')}|${cart.discountCodes.join(',')}|${cart.buyerEmail ?? ''}|${cart.accountTag ?? ''}` : '';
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

  // Codes typed in the cart. Shopify codes belong to the whole cart, so a code typed on one item
  // also covers any other item it's valid for; it's kept only if Shopify accepts it.
  const applyCode = useCallback(async (raw: string, lineId?: string): Promise<string | null> => {
    const code = raw.trim();
    if (!cart || !code) return 'Enter a code.';
    if (cart.discountCodes.some((x) => x.toLowerCase() === code.toLowerCase())) return 'That code is already added.';
    if (code.toUpperCase().startsWith('TB-SUB-')) return 'Supporter codes are added for you when you\'re signed in with the account that connected Twitch.';
    setBusy(true);
    try {
      const next = await setCartDiscountCodes(cart.id, [...cart.discountCodes, code]);
      const ok = next.codes.find((x) => x.code.toLowerCase() === code.toLowerCase())?.applicable;
      const onLine = !lineId || next.lines.find((l) => l.id === lineId)?.discounts.some((d) => d.code?.toLowerCase() === code.toLowerCase());
      if (!ok) { save(await setCartDiscountCodes(cart.id, cart.discountCodes)); return 'That code isn\'t valid, or doesn\'t work for this item.'; }
      save(next);
      return onLine ? null : 'Added, but it doesn\'t take anything off this item. It applies to other items in your cart.';
    } catch (e) {
      return e instanceof Error ? e.message : 'Couldn\'t add that code.';
    } finally { setBusy(false); }
  }, [cart]);
  const removeCode = useCallback(async (code: string) => {
    if (!cart) return;
    await run(() => setCartDiscountCodes(cart.id, cart.discountCodes.filter((x) => x !== code))).catch(() => {});
  }, [cart, run]);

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
    applyCode,
    removeCode,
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

/** One plain line for Twitch subs who haven't connected yet. Applied codes show on each item. */
function CartSupporterNote({ lines, onNavigate }: { lines: Cart['lines']; onNavigate: () => void }) {
  const { user, openAuth } = useAuth();
  const offers = useSupporterOffers();
  const me = useSupporterMe();
  if (!offers?.ready || me?.active) return null;
  const best = Math.max(0, ...[...new Set(lines.map((l) => l.productHandle))].map((h) => bestPct(offers.offers[h])));
  if (!best) return null;
  const link = 'text-orange-300 hover:text-orange-200 underline underline-offset-2';
  return (
    <p className="text-xs text-gray-400 flex items-start gap-1.5">
      <Twitch className="w-3.5 h-3.5 mt-px shrink-0 text-gray-500" />
      <span>
        Twitch subs get up to {best}% off.{' '}
        {!user ? <button type="button" onClick={() => openAuth('signin')} className={link}>Sign in and connect Twitch</button>
          : me?.connected ? <>No sub found on {me.twitchLogin}. <Link to="/account#perks" onClick={onNavigate} className={link}>Check again</Link></>
          : <Link to="/account#perks" onClick={onNavigate} className={link}>Connect Twitch</Link>}
      </span>
    </p>
  );
}

/** Under each cart item: the codes taking money off it, and a box to add one. */
function LineCodes({ line }: { line: Cart['lines'][number] }) {
  const { busy, applyCode, removeCode } = useCart();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const applied = line.discounts.filter((d) => d.code);
  const submit = async () => {
    const err = await applyCode(code, line.id);
    if (err && !err.startsWith('Added')) { setMsg({ ok: false, text: err }); return; }
    setMsg(err ? { ok: true, text: err } : null);
    setCode(''); setOpen(false);
  };
  return (
    <div className="mt-2 text-xs">
      {applied.map((d) => (
        <p key={d.code} className="flex items-center gap-1.5 text-gray-400">
          <Tag className="w-3 h-3 shrink-0 text-gray-500" />
          <span className="truncate">{d.code!.startsWith('TB-SUB-') ? 'Supporter discount' : d.code}</span>
          <span className="text-gray-300 whitespace-nowrap">−{formatMoney(d.amount)}</span>
          {!d.code!.startsWith('TB-SUB-') && (
            <button type="button" disabled={busy} onClick={() => removeCode(d.code!)} aria-label={`Remove code ${d.code}`} className="text-gray-500 hover:text-white"><X className="w-3 h-3" /></button>
          )}
        </p>
      ))}
      {open ? (
        <form className="flex items-center gap-1.5 mt-1.5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <input autoFocus value={code} onChange={(e) => { setCode(e.target.value); setMsg(null); }} placeholder="Discount code" aria-label="Discount code"
            className="flex-1 min-w-0 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:border-orange-400/60" />
          <button type="submit" disabled={busy || !code.trim()} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-gray-200 hover:text-white hover:bg-white/5 disabled:opacity-40">Apply</button>
          <button type="button" onClick={() => { setOpen(false); setMsg(null); }} aria-label="Cancel" className="text-gray-500 hover:text-white"><X className="w-3.5 h-3.5" /></button>
        </form>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="mt-1 text-gray-500 hover:text-gray-200 underline underline-offset-2">Add discount code</button>
      )}
      {msg && <p className={`mt-1 ${msg.ok ? 'text-gray-400' : 'text-red-300'}`}>{msg.text}</p>}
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
  const panelRef = useRef<HTMLElement>(null);

  // Keyboard: while open, Tab stays inside the cart; on close, focus goes back to
  // whatever opened it (the cart button, or Add to cart).
  // The last thing focused outside the cart. Read at close time rather than at
  // open time: Add to cart is disabled while it works, so at open the focus has
  // already dropped to <body>; by close it's enabled again.
  const lastOutside = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLElement && !panelRef.current?.contains(t)) lastOutside.current = t;
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const panel = panelRef.current;
    const focusables = () => Array.from(panel?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
    ) ?? []).filter((el) => el.offsetParent !== null || el === document.activeElement);
    // Wait a frame: `inert` comes off in the same render.
    const raf = requestAnimationFrame(() => {
      panel?.querySelector<HTMLElement>('[data-cart-close]')?.focus({ preventScroll: true });
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !panel) return;
      const els = focusables();
      if (!els.length) { e.preventDefault(); panel.focus(); return; }
      const first = els[0], last = els[els.length - 1];
      const inside = panel.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey);
      // After the close render, so the drawer is inert and the opener enabled again.
      setTimeout(() => {
        const el = lastOutside.current;
        const a = document.activeElement;
        const lost = !a || a === document.body || !!panel?.contains(a);
        if (lost && el?.isConnected) el.focus({ preventScroll: true });
      }, 0);
    };
  }, [isOpen]);

  return (
    <div
      className={`fixed inset-0 z-[90] transition-[opacity,visibility] duration-300 ${isOpen ? 'visible opacity-100 pointer-events-auto' : 'invisible opacity-0 pointer-events-none'}`}
      inert={!isOpen}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={closeCart} />

      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Your cart"
        tabIndex={-1}
        className={`cart-drawer absolute right-0 top-0 h-full w-full max-w-md flex flex-col border-l border-white/10 shadow-2xl outline-none transition-transform duration-300 ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-green-400" />
            <h2 className="font-display font-bold text-lg text-white">Your Cart</h2>
            {busy && <Loader2 className="w-4 h-4 text-gray-500 animate-spin" />}
          </div>
          <button type="button" onClick={closeCart} aria-label="Close cart" data-cart-close className="text-gray-500 hover:text-white transition-colors">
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
                          <span className="block text-white text-sm font-semibold">{formatMoney(line.total)}</span>
                        </span>
                      ) : (
                        <span className="text-white text-sm font-semibold">
                          {formatMoney({ amount: String(fullOf(line)), currencyCode: line.price.currencyCode })}
                        </span>
                      )}
                    </div>
                    <LineCodes line={line} />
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
