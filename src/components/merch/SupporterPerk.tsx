import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Twitch, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useSupporterOffers, useSupporterMe, connectTwitch, bestPct } from '@/lib/supporters';
import { track } from '@/lib/analytics';
import { formatMoney, type Money } from '@/lib/shopify';

const BACK_MSG: Record<string, [boolean, string]> = {
  ok: [true, 'Twitch connected and your sub is verified. Your supporter discount comes off in your cart.'],
  notsub: [false, 'Twitch connected, but we couldn\'t find a sub to TrueBeast on that account.'],
  taken: [false, 'That Twitch account belongs to a different TrueBeast account. Each Twitch account can only be used on one.'],
  cancelled: [false, 'Twitch connection cancelled.'],
  expired: [false, 'That took too long. Try connecting again.'],
  error: [false, 'Something went wrong connecting Twitch. Try again.'],
};

/**
 * "Twitch subs get X% off" on a product page, with the step that's missing:
 * sign in → connect Twitch → (subscribed) your price, applied in the cart automatically.
 */
export default function SupporterPerk({ handle, price }: { handle: string; price?: Money }) {
  const { user, openAuth } = useAuth();
  const offers = useSupporterOffers();
  const me = useSupporterMe();
  const { pathname } = useLocation();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<[boolean, string] | null>(null);

  // Back from Twitch: show how it went once, then tidy the URL.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('twitch');
    if (!q || !BACK_MSG[q]) return;
    setNote(BACK_MSG[q]);
    track('twitch_connect', { label: q });
    const u = new URL(window.location.href); u.searchParams.delete('twitch'); window.history.replaceState(null, '', u.toString());
  }, []);

  const offer = offers?.offers[handle];
  if (!offers?.ready || !offer) return note ? <Note note={note} /> : null;
  const best = bestPct(offer);
  const tiers = (['t1', 't2', 't3'] as const).filter((k) => offer[k]).map((k) => `Tier ${k[1]}: ${offer[k]}%`).join(' · ');
  const myCode = me?.codes?.find((c) => c.handle === handle);

  const connect = async () => {
    if (!user) return;
    setBusy(true);
    try { await connectTwitch(user, pathname); } catch (e) { setNote([false, e instanceof Error ? e.message : 'Couldn\'t open Twitch.']); setBusy(false); }
  };

  const link = 'text-orange-300 hover:text-orange-200 underline underline-offset-2 font-medium';
  const priceAfter = myCode && price ? formatMoney({ amount: String(Number(price.amount) * (1 - myCode.pct / 100)), currencyCode: price.currencyCode }) : null;

  // Plain text on purpose (Kiernen found the boxed version too much).
  return (
    <div className="-mt-2 text-sm text-gray-400 flex flex-col gap-1.5">
      {myCode ? (
        <p className="flex items-start gap-2">
          <Twitch className="w-4 h-4 mt-0.5 shrink-0 text-gray-500" />
          <span>
            <span className="text-white font-semibold">Your supporter price{priceAfter ? `: ${priceAfter}` : ''}</span> ({myCode.pct}% off). Taken off in your cart automatically.
          </span>
        </p>
      ) : (
        <p className="flex items-start gap-2">
          <Twitch className="w-4 h-4 mt-0.5 shrink-0 text-gray-500" />
          <span>
            Twitch subs get up to {best}% off this <span className="text-gray-500">({tiers})</span>.{' '}
            {!user ? (
              <button type="button" onClick={() => openAuth('signin')} className={link}>Sign in to connect Twitch</button>
            ) : !me ? (
              <Loader2 className="inline w-3.5 h-3.5 animate-spin" />
            ) : !me.connected ? (
              <button type="button" onClick={connect} disabled={busy} className={link}>{busy ? 'Opening Twitch…' : 'Connect Twitch'}</button>
            ) : !me.active ? (
              <>No sub found on {me.twitchLogin}. <Link to="/account#perks" className={link}>Check again</Link></>
            ) : (
              <>Your tier (Tier {me.tier}) has no discount on this item.</>
            )}
          </span>
        </p>
      )}
      {note && <Note note={note} />}
    </div>
  );
}

function Note({ note }: { note: [boolean, string] }) {
  return (
    <p className={`text-sm flex gap-2 ${note[0] ? 'text-gray-200' : 'text-orange-200'}`}>
      {note[0] ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-orange-300" /> : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />}{note[1]}
    </p>
  );
}
