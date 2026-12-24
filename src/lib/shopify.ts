/**
 * Shopify Storefront API client for the /merch store.
 *
 * Products are designed in TapStitch, which pushes them into the Shopify store.
 * This site reads them live from Shopify and builds the cart there; the
 * "Checkout" button sends the buyer to Shopify's hosted checkout for payment,
 * and TapStitch fulfils the order from Shopify.
 *
 * SETUP happens in Admin → Store (no code changes): the store domain and the
 * Headless channel's public Storefront token are saved by the bot to Firestore
 * siteSettings/shop (see src/lib/shopConfig.ts). The token can only read
 * products and build carts, so it is public by design.
 * Until both are set, /merch shows a "coming soon" state.
 */

import { getShopPublic, shopReady } from '@/lib/shopConfig';
import { convert, getLocale, marketCountry, setMarkets } from '@/lib/locale';

const API_VERSION = '2026-10';

/** Current store settings (live; empty until Admin → Store is set up). */
export const SHOPIFY_CONFIG = {
  get storeDomain() { return getShopPublic().storeDomain; },
  get storefrontToken() { return getShopPublic().storefrontToken; },
  apiVersion: API_VERSION,
};

export const isShopifyConfigured = () =>
  Boolean(SHOPIFY_CONFIG.storeDomain && SHOPIFY_CONFIG.storefrontToken);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Money {
  amount: string;
  currencyCode: string;
}

export interface ShopImage {
  url: string;
  altText: string | null;
}

export interface ProductSummary {
  id: string;
  handle: string;
  title: string;
  productType: string;
  availableForSale: boolean;
  price: Money;
  compareAtPrice: Money | null;
  images: ShopImage[];
}

export interface ProductVariant {
  id: string;
  title: string;
  availableForSale: boolean;
  price: Money;
  compareAtPrice: Money | null;
  selectedOptions: { name: string; value: string }[];
  image: ShopImage | null;
}

export interface Product extends ProductSummary {
  descriptionHtml: string;
  options: { name: string; values: string[] }[];
  variants: ProductVariant[];
}

export interface CartLine {
  id: string;
  quantity: number;
  variantId: string;
  variantTitle: string;
  price: Money;
  /** What this line costs after discounts (supporter codes etc.), from Shopify. */
  total: Money;
  /** Discounts on this line; code is set for discount codes (supporter codes included). */
  discounts: { code: string | null; amount: Money }[];
  image: ShopImage | null;
  productTitle: string;
  productHandle: string;
}

export interface Cart {
  id: string;
  checkoutUrl: string;
  totalQuantity: number;
  subtotal: Money;
  discountCodes: string[];
  /** The same codes with whether Shopify accepted them for anything in the cart. */
  codes: { code: string; applicable: boolean }[];
  /** Email checkout is pre-filled with (a signed-in visitor's), or null. */
  buyerEmail: string | null;
  /** The signed account tag (`_tb_account`) the bot uses to tie the order to a TrueBeast account. */
  accountTag?: string | null;
  lines: CartLine[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Whole-percent saving for a sale price, or 0 if it isn't on sale. */
export function percentOff(price: string | number | null | undefined, was: string | number | null | undefined): number {
  const p = Number(price), w = Number(was);
  return p > 0 && w > p ? Math.round((1 - p / w) * 100) : 0;
}

/** The price exactly as Shopify gives it (what checkout charges). */
export function formatMoneyExact(m: Money): string {
  const n = Number(m.amount);
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: m.currencyCode,
      minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    }).format(n);
  } catch {
    return `${n.toFixed(2)} ${m.currencyCode}`;
  }
}

/** True when a price will be shown converted (an estimate) rather than exact. */
export function isEstimate(m: Money): boolean {
  return m.currencyCode !== getLocale().currency && convert(Number(m.amount), m.currencyCode) !== null;
}

/**
 * The price in the visitor's chosen currency (flag menu). Exact when Shopify
 * already returned that currency (Markets); otherwise converted with the
 * day's exchange rate and marked "≈". Components that show prices call
 * useLocale() so they re-render when the currency changes.
 */
export function formatMoney(m: Money): string {
  const to = getLocale().currency;
  if (m.currencyCode === to) return formatMoneyExact(m);
  const v = convert(Number(m.amount), m.currencyCode, to);
  if (v === null) return formatMoneyExact(m);
  const big = v >= 1000 || ['JPY', 'KRW', 'HUF', 'INR', 'PHP'].includes(to);
  const amount = big ? String(Math.round(v)) : v.toFixed(2);
  return `≈ ${formatMoneyExact({ amount, currencyCode: to })}`;
}

// Which countries the store sells to (Shopify → Settings → Markets). Asked
// once per page load; locale.ts uses it to pick a real local-currency market.
let marketsAsked = false;
async function loadMarkets() {
  if (marketsAsked) return;
  marketsAsked = true;
  try {
    const { storeDomain, storefrontToken, apiVersion } = SHOPIFY_CONFIG;
    const res = await fetch(`https://${storeDomain}/api/${apiVersion}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Storefront-Access-Token': storefrontToken },
      body: JSON.stringify({ query: '{ localization { availableCountries { isoCode currency { isoCode } } } }' }),
    });
    const json = await res.json();
    const m: Record<string, string> = {};
    for (const c of json.data?.localization?.availableCountries ?? []) m[c.isoCode] = c.currency.isoCode;
    setMarkets(m);
  } catch { /* stay on the store currency */ }
}

/** Adds @inContext(country) to a named query/mutation so prices come back in that market. */
function withCountry(query: string): string {
  return query.replace(/^\s*(query|mutation)\s+(\w+)\s*(?:\(([^)]*)\))?/, (_m, kind, name, vars) =>
    `${kind} ${name}(${vars ? vars + ', ' : ''}$country: CountryCode) @inContext(country: $country)`);
}

async function storefront<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  await shopReady();
  if (!isShopifyConfigured()) throw new Error('Shopify is not configured');
  await loadMarkets();
  const country = marketCountry();
  if (country && /^\s*(query|mutation)\s+\w+/.test(query)) {
    query = withCountry(query);
    variables = { ...variables, country };
  }
  const { storeDomain, storefrontToken, apiVersion } = SHOPIFY_CONFIG;
  const res = await fetch(`https://${storeDomain}/api/${apiVersion}/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Storefront-Access-Token': storefrontToken,
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Shopify request failed (${res.status})`);
  const json = await res.json();
  if (json.errors?.length) throw new Error(json.errors[0].message ?? 'Shopify error');
  return json.data as T;
}

function firstUserError(errors: { message: string }[] | undefined) {
  if (errors?.length) throw new Error(errors[0].message);
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

const SUMMARY_FIELDS = `
  id handle title productType availableForSale
  priceRange { minVariantPrice { amount currencyCode } }
  compareAtPriceRange { minVariantPrice { amount currencyCode } }
  images(first: 2) { nodes { url altText } }
`;

/* eslint-disable @typescript-eslint/no-explicit-any */
function toSummary(p: any): ProductSummary {
  const price: Money = p.priceRange.minVariantPrice;
  const cmp: Money | undefined = p.compareAtPriceRange?.minVariantPrice;
  return {
    id: p.id,
    handle: p.handle,
    title: p.title,
    productType: p.productType ?? '',
    availableForSale: p.availableForSale,
    price,
    compareAtPrice: cmp && Number(cmp.amount) > Number(price.amount) ? cmp : null,
    images: p.images.nodes,
  };
}

export async function getProducts(first = 50): Promise<ProductSummary[]> {
  const data = await storefront<any>(
    `query Products($first: Int!) {
      products(first: $first, sortKey: BEST_SELLING) { nodes { ${SUMMARY_FIELDS} } }
    }`,
    { first },
  );
  return data.products.nodes.map(toSummary);
}

export async function getProduct(handle: string): Promise<Product | null> {
  const data = await storefront<any>(
    `query Product($handle: String!) {
      product(handle: $handle) {
        ${SUMMARY_FIELDS}
        descriptionHtml
        options { name optionValues { name } }
        gallery: images(first: 20) { nodes { url altText } }
        variants(first: 100) {
          nodes {
            id title availableForSale
            price { amount currencyCode }
            compareAtPrice { amount currencyCode }
            selectedOptions { name value }
            image { url altText }
          }
        }
      }
    }`,
    { handle },
  );
  const p = data.product;
  if (!p) return null;
  return {
    ...toSummary(p),
    images: p.gallery?.nodes?.length ? p.gallery.nodes : p.images.nodes,
    descriptionHtml: p.descriptionHtml ?? '',
    options: p.options.map((o: any) => ({ name: o.name, values: sortSizes(o.optionValues.map((v: any) => v.name)) })),
    variants: p.variants.nodes,
  };
}

// ---------------------------------------------------------------------------
// Cart
// ---------------------------------------------------------------------------

const CART_FIELDS = `
  id checkoutUrl totalQuantity
  cost { subtotalAmount { amount currencyCode } }
  discountCodes { code applicable }
  buyerIdentity { email }
  attributes { key value }
  lines(first: 100) {
    nodes {
      id quantity
      cost { totalAmount { amount currencyCode } }
      discountAllocations { discountedAmount { amount currencyCode } ... on CartCodeDiscountAllocation { code } }
      merchandise {
        ... on ProductVariant {
          id title
          price { amount currencyCode }
          image { url altText }
          product { title handle }
        }
      }
    }
  }
`;

// Cart attribute the bot reads on the order (leading _ = hidden at checkout). discord-bot/supporters.js ACCOUNT_KEY.
const ACCOUNT_KEY = '_tb_account';

function toCart(c: any): Cart {
  return {
    id: c.id,
    checkoutUrl: c.checkoutUrl,
    totalQuantity: c.totalQuantity,
    subtotal: c.cost.subtotalAmount,
    discountCodes: (c.discountCodes ?? []).map((d: any) => d.code as string),
    buyerEmail: c.buyerIdentity?.email ?? null,
    accountTag: (c.attributes ?? []).find((a: any) => a.key === ACCOUNT_KEY)?.value ?? null,
    codes: (c.discountCodes ?? []).map((d: any) => ({ code: d.code as string, applicable: !!d.applicable })),
    lines: c.lines.nodes.map((l: any) => ({
      id: l.id,
      quantity: l.quantity,
      variantId: l.merchandise.id,
      variantTitle: l.merchandise.title,
      price: l.merchandise.price,
      discounts: (l.discountAllocations ?? []).map((a: any) => ({ code: a.code ?? null, amount: a.discountedAmount })),
      total: l.cost?.totalAmount ?? { amount: String(Number(l.merchandise.price.amount) * l.quantity), currencyCode: l.merchandise.price.currencyCode },
      image: l.merchandise.image,
      productTitle: l.merchandise.product.title,
      productHandle: l.merchandise.product.handle,
    })),
  };
}

export async function fetchCart(cartId: string): Promise<Cart | null> {
  const data = await storefront<any>(`query Cart($id: ID!) { cart(id: $id) { ${CART_FIELDS} } }`, { id: cartId });
  return data.cart ? toCart(data.cart) : null;
}

/** buyerEmail (a signed-in visitor's) pre-fills checkout, so the order is filed under their email. */
export async function createCart(variantId: string, quantity: number, buyerEmail?: string | null): Promise<Cart> {
  const data = await storefront<any>(
    `mutation Create($input: CartInput!) {
      cartCreate(input: $input) { cart { ${CART_FIELDS} } userErrors { message } }
    }`,
    {
      input: {
        lines: [{ merchandiseId: variantId, quantity }],
        buyerIdentity: { ...(buyerEmail ? { email: buyerEmail } : {}), ...(marketCountry() ? { countryCode: marketCountry() } : {}) },
      },
    },
  );
  firstUserError(data.cartCreate.userErrors);
  return toCart(data.cartCreate.cart);
}

export async function addCartLine(cartId: string, variantId: string, quantity: number): Promise<Cart> {
  const data = await storefront<any>(
    `mutation Add($cartId: ID!, $lines: [CartLineInput!]!) {
      cartLinesAdd(cartId: $cartId, lines: $lines) { cart { ${CART_FIELDS} } userErrors { message } }
    }`,
    { cartId, lines: [{ merchandiseId: variantId, quantity }] },
  );
  firstUserError(data.cartLinesAdd.userErrors);
  return toCart(data.cartLinesAdd.cart);
}

export async function updateCartLine(cartId: string, lineId: string, quantity: number): Promise<Cart> {
  if (quantity <= 0) {
    const data = await storefront<any>(
      `mutation Remove($cartId: ID!, $lineIds: [ID!]!) {
        cartLinesRemove(cartId: $cartId, lineIds: $lineIds) { cart { ${CART_FIELDS} } userErrors { message } }
      }`,
      { cartId, lineIds: [lineId] },
    );
    firstUserError(data.cartLinesRemove.userErrors);
    return toCart(data.cartLinesRemove.cart);
  }
  const data = await storefront<any>(
    `mutation Update($cartId: ID!, $lines: [CartLineUpdateInput!]!) {
      cartLinesUpdate(cartId: $cartId, lines: $lines) { cart { ${CART_FIELDS} } userErrors { message } }
    }`,
    { cartId, lines: [{ id: lineId, quantity }] },
  );
  firstUserError(data.cartLinesUpdate.userErrors);
  return toCart(data.cartLinesUpdate.cart);
}
/** Replaces the cart's discount codes (supporter codes are applied this way). */
export async function setCartDiscountCodes(cartId: string, codes: string[]): Promise<Cart> {
  const data = await storefront<any>(
    `mutation Codes($cartId: ID!, $codes: [String!]!) {
      cartDiscountCodesUpdate(cartId: $cartId, discountCodes: $codes) { cart { ${CART_FIELDS} } userErrors { message } }
    }`,
    { cartId, codes },
  );
  firstUserError(data.cartDiscountCodesUpdate.userErrors);
  return toCart(data.cartDiscountCodesUpdate.cart);
}
/** Pre-fills checkout with a signed-in visitor's email (carts made before signing in don't have it). */
export async function setCartBuyerEmail(cartId: string, email: string): Promise<Cart> {
  const data = await storefront<any>(
    `mutation Buyer($cartId: ID!, $buyerIdentity: CartBuyerIdentityInput!) {
      cartBuyerIdentityUpdate(cartId: $cartId, buyerIdentity: $buyerIdentity) { cart { ${CART_FIELDS} } userErrors { message } }
    }`,
    { cartId, buyerIdentity: { email, ...(marketCountry() ? { countryCode: marketCountry() } : {}) } },
  );
  firstUserError(data.cartBuyerIdentityUpdate.userErrors);
  return toCart(data.cartBuyerIdentityUpdate.cart);
}
/** Tags the cart with the signed-in visitor's account, so the order is theirs (and their supporter codes count as theirs)
 *  whatever email they check out with (PayPal fills in the PayPal one). */
export async function setCartAccountTag(cartId: string, tag: string): Promise<Cart> {
  const data = await storefront<any>(
    `mutation Attrs($cartId: ID!, $attributes: [AttributeInput!]!) {
      cartAttributesUpdate(cartId: $cartId, attributes: $attributes) { cart { ${CART_FIELDS} } userErrors { message } }
    }`,
    { cartId, attributes: [{ key: ACCOUNT_KEY, value: tag }] },
  );
  firstUserError(data.cartAttributesUpdate.userErrors);
  return toCart(data.cartAttributesUpdate.cart);
}
/** Moves the cart to the visitor's market (currency) so checkout charges in it. */
export async function updateCartCountry(cartId: string): Promise<Cart | null> {
  const countryCode = marketCountry() ?? 'IE';
  const data = await storefront<any>(
    `mutation Buyer($cartId: ID!, $buyerIdentity: CartBuyerIdentityInput!) {
      cartBuyerIdentityUpdate(cartId: $cartId, buyerIdentity: $buyerIdentity) { cart { ${CART_FIELDS} } userErrors { message } }
    }`,
    { cartId, buyerIdentity: { countryCode } },
  );
  return data.cartBuyerIdentityUpdate?.cart ? toCart(data.cartBuyerIdentityUpdate.cart) : null;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// Shopify keeps option values in the order they were added (S added last ends up
// after 2XL). Put clothing sizes in size order; anything else keeps its order.
const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', 'XXL', '3XL', 'XXXL', '4XL', '5XL'];
function sortSizes(values: string[]): string[] {
  const rank = (v: string) => SIZE_ORDER.indexOf(v.trim().toUpperCase());
  if (!values.length || !values.every((v) => rank(v) >= 0)) return values;
  return [...values].sort((a, b) => rank(a) - rank(b));
}
