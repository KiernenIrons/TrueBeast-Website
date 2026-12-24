import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Twitch, Loader2, AlertTriangle, CheckCircle2, Copy, Check, RefreshCw, Heart, ExternalLink } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { refreshSupporterMe } from '@/lib/supporters';
import { track } from '@/lib/analytics';

// Account → Supporter perks. Talks to discord-bot/supporters.js.
const API = import.meta.env.VITE_RECORDER_API || 'https://truebeast-beast-bot.fly.dev';

interface PerkCode { productId: string; title: string; handle: string; image: string | null; pct: number; code: string; price: string; after: string; currency: string }
interface Me {
  ready: boolean; canConnect?: boolean; email: string; connected: boolean;
  twitchLogin?: string; active?: boolean; tier?: number; checkedAt?: string; codes?: PerkCode[];
}

const BACK_MSG: Record<string, [boolean, string]> = {
  ok: [true, 'Twitch connected and your sub is verified. Your codes are below.'],
  notsub: [false, 'Twitch connected, but we couldn\'t find a sub to TrueBeast on that account. Subscribe on Twitch, then press Check again.'],
  linked: [true, 'Twitch connected. Supporter discounts aren\'t switched on yet; your sub gets checked automatically as soon as they are.'],
  taken: [false, 'That Twitch account belongs to a different TrueBeast account. Each Twitch account can only be used on one TrueBeast account. If you moved accounts, open a support ticket.'],
  cancelled: [false, 'Twitch connection cancelled.'],
  expired: [false, 'That took too long. Press Connect Twitch again.'],
  error: [false, 'Something went wrong connecting Twitch. Try again.'],
};

function money(amount: string, currency: string) {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(amount)); }
  catch { return `${amount} ${currency}`; }
}

function CodeRow({ c }: { c: PerkCode }) {
  const [copied, setCopied] = useState(false);
  const copy = () => { navigator.clipboard.writeText(c.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); };
  return (
    <div className="glass rounded-2xl p-3.5 flex flex-wrap items-center gap-4">
      <Link to={`/merch/${c.handle}`} className="w-16 h-16 rounded-xl overflow-hidden bg-white/5 shrink-0">{c.image && <img src={c.image} alt="" className="w-full h-full object-cover" />}</Link>
      <div className="flex-1 min-w-[10rem]">
        <Link to={`/merch/${c.handle}`} className="text-white font-semibold hover:text-orange-300">{c.title}</Link>
        <p className="text-sm text-gray-400 mt-0.5">
          <span className="text-orange-300 font-semibold">{c.pct}% off</span> · <span className="line-through">{money(c.price, c.currency)}</span> <span className="text-white">{money(c.after, c.currency)}</span>
        </p>
      </div>
      <button type="button" onClick={copy} className="btn-secondary rounded-xl !py-2 text-sm font-mono" title="Copy code">
        {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {c.code}
      </button>
    </div>
  );
}

export default function PerksPanel() {
  const { user, isAdmin } = useAuth();
  const [me, setMe] = useState<Me | null>(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState<[boolean, string] | null>(null);
  const [busy, setBusy] = useState(false);

  const call = useCallback(async <T,>(path: string, post = false): Promise<T> => {
    const token = await user?.getIdToken();
    const res = await fetch(`${API}/api/supporters${path}`, {
      method: post ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      ...(post ? { body: '{}' } : {}),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json as T;
  }, [user]);

  useEffect(() => {
    if (!user) return;
    call<Me>('/me').then(setMe).catch((e) => setErr(e.message));
    const q = new URLSearchParams(window.location.search).get('twitch');
    if (q && BACK_MSG[q]) {
      setNote(BACK_MSG[q]);
      track('twitch_connect', { label: q });
      const u = new URL(window.location.href); u.searchParams.delete('twitch'); window.history.replaceState(null, '', u.toString());
    }
  }, [user, call]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(''); setNote(null);
    try { await fn(); if (user) refreshSupporterMe(user); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(false); }
  };
  const connect = () => act(async () => { const { url } = await call<{ url: string }>('/connect', true); window.location.href = url; });
  const recheck = () => act(async () => { const m = await call<Me>('/recheck', true); setMe(m); setNote(m.active ? [true, 'Sub verified.'] : [false, 'Still no sub found on that Twitch account.']); });
  const disconnect = () => { if (window.confirm('Disconnect Twitch? Your supporter codes stop working. That Twitch account stays tied to this TrueBeast account, so you can reconnect it here later but not on another account.')) act(async () => setMe(await call<Me>('/disconnect', true))); };

  if (!user) return <p className="text-sm text-gray-400">Sign in to see your supporter perks.</p>;

  return (
    <div className="flex flex-col gap-5">
      <div className="glass rounded-2xl p-5 sm:p-6">
        <h3 className="flex items-center gap-2 text-white font-semibold"><Heart className="w-4 h-4 text-orange-400" /> Thanks for supporting</h3>
        <p className="text-sm text-gray-400 mt-2 max-w-2xl">
          Subscribed to TrueBeast on Twitch? Connect your Twitch account and you get your own discount codes on merch, bigger for higher tiers.
          They&apos;re yours alone and work as often as you like while you&apos;re subscribed.
        </p>
      </div>

      {note && (
        <p className={`text-sm flex gap-2 ${note[0] ? 'text-gray-200' : 'text-orange-200'}`}>
          {note[0] ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-orange-300" /> : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />}{note[1]}
        </p>
      )}
      {err && <p className="text-sm text-red-300 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{err}</p>}

      {!me ? (
        !err && <p className="text-sm text-gray-400 flex gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</p>
      ) : !me.connected ? (
        <div>
          <button type="button" onClick={connect} disabled={busy || !me.canConnect} className="btn-primary rounded-xl disabled:opacity-50"><Twitch className="w-4 h-4" /> Connect Twitch</button>
          <p className="text-xs text-gray-500 mt-2">
            {me.canConnect
              ? <>We only see your Twitch name and whether you&apos;re subscribed to TrueBeast. A Twitch account can only be connected to one TrueBeast account.</>
              : <>Connecting Twitch opens soon. Check back shortly!</>}
          </p>
          {!me.canConnect && isAdmin && (
            <p className="text-xs text-orange-200 mt-2">Admin: this turns on once the Twitch app is saved in <Link to="/admin#store" className="underline">Admin → Store → Supporters</Link>.</p>
          )}
        </div>
      ) : (
        <>
          <div className="glass rounded-2xl p-4 flex flex-wrap items-center gap-3 text-sm">
            <Twitch className="w-4 h-4 text-violet-300" />
            <span className="text-white font-semibold">{me.twitchLogin}</span>
            <span className={me.active ? 'text-orange-300' : 'text-gray-400'}>{!me.ready ? 'Connected' : me.active ? `Tier ${me.tier} subscriber` : 'Not subscribed right now'}</span>
            <div className="ml-auto flex gap-2">
              {me.ready && <button type="button" onClick={recheck} disabled={busy} className="btn-secondary rounded-xl !py-1.5 text-sm"><RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} /> Check again</button>}
              <button type="button" onClick={disconnect} disabled={busy} className="btn-secondary rounded-xl !py-1.5 text-sm">Disconnect</button>
            </div>
          </div>

          {!me.ready && <p className="text-sm text-gray-400">Supporter discounts aren&apos;t switched on yet. Your sub gets checked automatically as soon as they are, and your codes show up here.</p>}
          {me.ready && me.active && (me.codes?.length ? (
            <>
              <div className="flex flex-col gap-3">{me.codes.map((c) => <CodeRow key={c.productId} c={c} />)}</div>
              <div className="glass rounded-2xl p-4 text-sm text-gray-300">
                <p className="font-semibold text-white mb-1">How to use them</p>
                Stay signed in here and add the items to your cart: your codes go on by themselves, whatever email or payment you use at checkout
                (PayPal or card). They&apos;re just for you, so please don&apos;t share them: a code used on someone else&apos;s order gets replaced. <Link to="/merch" className="text-orange-300 hover:text-orange-200 inline-flex items-center gap-1">Go to merch <ExternalLink className="w-3 h-3" /></Link>
              </div>
            </>
          ) : <p className="text-sm text-gray-400">No supporter discounts on merch right now. Check back soon!</p>)}
          {me.ready && !me.active && <p className="text-sm text-gray-400">Subscribe to TrueBeast on Twitch, then press Check again to get your codes.</p>}
        </>
      )}
    </div>
  );
}
