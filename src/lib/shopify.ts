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
  image: ShopImage | null;
  productTitle: string;
  productHandle: string;
}

export interface Cart {
  id: string;
  checkoutUrl: string;
  totalQuantity: number;
  subtotal: Money;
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

export function formatMoney(m: Money): string {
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

async function storefront<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  await shopReady();
  if (!isShopifyConfigured()) throw new Error('Shopify is not configured');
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
  lines(first: 100) {
    nodes {
      id quantity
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

function toCart(c: any): Cart {
  return {
    id: c.id,
    checkoutUrl: c.checkoutUrl,
    totalQuantity: c.totalQuantity,
    subtotal: c.cost.subtotalAmount,
    lines: c.lines.nodes.map((l: any) => ({
      id: l.id,
      quantity: l.quantity,
      variantId: l.merchandise.id,
      variantTitle: l.merchandise.title,
      price: l.merchandise.price,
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
        ...(buyerEmail ? { buyerIdentity: { email: buyerEmail } } : {}),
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
/* eslint-enable @typescript-eslint/no-explicit-any */

// Shopify keeps option values in the order they were added (S added last ends up
// after 2XL). Put clothing sizes in size order; anything else keeps its order.
const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', 'XXL', '3XL', 'XXXL', '4XL', '5XL'];
function sortSizes(values: string[]): string[] {
  const rank = (v: string) => SIZE_ORDER.indexOf(v.trim().toUpperCase());
  if (!values.length || !values.every((v) => rank(v) >= 0)) return values;
  return [...values].sort((a, b) => rank(a) - rank(b));
}
