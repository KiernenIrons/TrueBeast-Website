import { createContext, useContext } from 'react';

/**
 * Where the order pages live: /account/orders for buyers, /admin/orders when
 * an admin opens an order's customer view (Admin → Store → Orders). The order
 * card, tracking page and receipt link to each other through this, so an
 * admin stays in the admin copy of the pages.
 */
export interface OrderBaseValue { base: string; back: string; backLabel: string; admin: boolean }

export const ACCOUNT_BASE: OrderBaseValue = { base: '/account/orders', back: '/account#orders', backLabel: 'My orders', admin: false };
export const ADMIN_BASE: OrderBaseValue = { base: '/admin/orders', back: '/admin?section=orders#store', backLabel: 'Store orders', admin: true };

export const OrderBase = createContext<OrderBaseValue>(ACCOUNT_BASE);
export const useOrderBase = () => useContext(OrderBase);
