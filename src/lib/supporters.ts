import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { useAuth } from '@/contexts/AuthContext';

// Supporter perks (discord-bot/supporters.js): Twitch subs get their own merch codes.
export const SUPPORTERS_API = `${import.meta.env.VITE_RECORDER_API || 'https://truebeast-beast-bot.fly.dev'}/api/supporters`;

export interface TierOffer { t1?: number; t2?: number; t3?: number }
export interface Offers { ready: boolean; offers: Record<string, TierOffer> }
export interface PerkCode { productId: string; title: string; handle: string; image: string | null; pct: number; code: string; price: string; after: string; currency: string }
export interface SupporterMe {
  ready: boolean; email: string; connected: boolean; tag?: string;
  twitchLogin?: string; active?: boolean; tier?: number; checkedAt?: string; codes?: PerkCode[];
}

/** Biggest % any tier gets on an item. */
export const bestPct = (o?: TierOffer) => Math.max(o?.t1 ?? 0, o?.t2 ?? 0, o?.t3 ?? 0);

// Public: which items have supporter discounts (cached per page load).
let offersP: Promise<Offers> | null = null;
export function useSupporterOffers() {
  const [offers, setOffers] = useState<Offers | null>(null);
  useEffect(() => {
    offersP ??= fetch(`${SUPPORTERS_API}/offers`).then((r) => r.json()).catch(() => ({ ready: false, offers: {} }));
    let alive = true;
    offersP.then((o) => { if (alive) setOffers(o); });
    return () => { alive = false; };
  }, []);
  return offers;
}

// The signed-in visitor's supporter status + codes, shared by every component.
let meState: { uid: string; me: SupporterMe | null; p: Promise<void> | null } = { uid: '', me: null, p: null };
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

async function authed<T>(user: User, path: string, body?: unknown): Promise<T> {
  const token = await user.getIdToken();
  const res = await fetch(`${SUPPORTERS_API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json as T;
}

export function refreshSupporterMe(user: User) {
  meState = { uid: user.uid, me: meState.uid === user.uid ? meState.me : null, p: null };
  meState.p = authed<SupporterMe>(user, '/me').then((m) => { if (meState.uid === user.uid) { meState.me = m; notify(); } }).catch(() => {});
  return meState.p;
}

export function useSupporterMe(): SupporterMe | null {
  const { user } = useAuth();
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);
  useEffect(() => {
    if (user && (meState.uid !== user.uid || !meState.p)) refreshSupporterMe(user);
  }, [user]);
  return user && meState.uid === user.uid ? meState.me : null;
}

/** Sends the visitor to Twitch; they come back to `back` (a path on this site). */
export async function connectTwitch(user: User, back: string) {
  const { url } = await authed<{ url: string }>(user, '/connect', { back });
  window.location.href = url;
}
