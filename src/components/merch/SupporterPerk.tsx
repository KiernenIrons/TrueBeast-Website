import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Twitch, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useSupporterOffers, useSupporterMe, connectTwitch, bestPct } from '@/lib/supporters';
import { track } from '@/lib/analytics';

const BACK_MSG: Record<string, [boolean, string]> = {
  ok: [true, 'Twitch connected and your sub is verified. Your supporter discount is applied in your cart.'],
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
export default function SupporterPerk({ handle }: { handle: string }) {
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

  return (
    <div className="rounded-2xl border border-violet-400/30 bg-violet-500/10 p-4 -mt-1">
      {myCode ? (
        <>
          <p className="text-sm text-white font-semibold flex items-center gap-2">
            <Twitch className="w-4 h-4 text-violet-300" /> Your supporter price: {myCode.pct}% off
          </p>
          <p className="text-sm text-gray-300 mt-1">
            Thanks for subscribing, {me?.twitchLogin}! It&apos;s applied in your cart automatically. Sign in at checkout with <span className="text-white">{me?.email}</span> so
            it counts. Your code: <span className="font-mono text-violet-200">{myCode.code}</span>
          </p>
        </>
      ) : (
        <>
          <p className="text-sm text-white font-semibold flex items-center gap-2">
            <Twitch className="w-4 h-4 text-violet-300" /> Subscribed to TrueBeast on Twitch? Get up to {best}% off this.
          </p>
          <p className="text-xs text-gray-400 mt-1">{tiers}</p>
          {!user ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => openAuth('signin')} className="btn-secondary rounded-xl !py-2 text-sm">Sign in to connect Twitch</button>
              <span className="text-xs text-gray-500">Free account, takes a few seconds.</span>
            </div>
          ) : !me ? (
            <p className="text-xs text-gray-400 mt-3 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking…</p>
          ) : !me.connected ? (
            <button type="button" onClick={connect} disabled={busy} className="btn-secondary rounded-xl !py-2 text-sm mt-3">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Twitch className="w-4 h-4" />} Connect Twitch
            </button>
          ) : !me.active ? (
            <p className="text-sm text-gray-300 mt-2">
              We couldn&apos;t find a sub on <span className="text-white">{me.twitchLogin}</span>. Subscribe on Twitch, then check again in{' '}
              <Link to="/account#perks" className="text-violet-200 hover:text-white underline">Account → Supporter perks</Link>.
            </p>
          ) : (
            <p className="text-sm text-gray-300 mt-2">Your tier (Tier {me.tier}) doesn&apos;t have a discount on this item.</p>
          )}
        </>
      )}
      {note && <div className="mt-3"><Note note={note} /></div>}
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
