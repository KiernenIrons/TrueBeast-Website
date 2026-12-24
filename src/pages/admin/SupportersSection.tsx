import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, RefreshCw, Heart, Twitch } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

// Admin → Store → Supporters. Talks to discord-bot/supporters.js.
const API = import.meta.env.VITE_RECORDER_API || 'https://truebeast-beast-bot.fly.dev';

type Tier = 't1' | 't2' | 't3';
interface Item {
  productId: string; title: string; handle: string; image: string | null;
  price: string; cost: string | null; costKnown: boolean; maxPct: number; pcts: Partial<Record<Tier, number>>;
  suggest?: Record<Tier, number>; taxed?: boolean; keep?: number;
}
interface Floor { keep: number; feeFixed: number; vat: number; feePct: number; suggestProfit: number }
interface AdminView {
  storeConnected: boolean; error: string;
  twitch: { appSet: boolean; clientId: string; channel: string; connected: boolean; redirectUri: string };
  shipping: string; currency: string; items: Item[]; floor?: Floor;
  supporters: { twitchId: string; twitchLogin: string; active: boolean; tier: number; codes: number; checkedAt?: string }[];
  locked?: { twitchId: string; twitchLogin: string }[];
  alerts?: Alert[];
}
interface Alert {
  id: string; kind: 'missed' | 'shared'; orderId: string; order: string; at: string; url: string | null;
  owner: string; buyerEmail: string; tier?: number; how?: 'account' | 'email'; amount?: string; currency?: string;
  lines?: { title: string; quantity: number; pct: number; amount: string }[]; code?: string; buyerLogin?: string;
}

const TIERS: { k: Tier; label: string }[] = [{ k: 't1', label: 'Tier 1' }, { k: 't2', label: 'Tier 2' }, { k: 't3', label: 'Tier 3' }];
const input = 'w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-orange-400/60';
const label = 'block text-xs font-semibold text-gray-400 mb-1.5';

function money(amount: string | number, currency: string) {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(amount)); }
  catch { return `${Number(amount).toFixed(2)} ${currency}`; }
}

export default function SupportersSection({ canConnect }: { canConnect: boolean }) {
  const { user } = useAuth();
  const [view, setView] = useState<AdminView | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [shipping, setShipping] = useState('');
  const [pcts, setPcts] = useState<Record<string, Partial<Record<Tier, string>>>>({});

  const call = useCallback(async <T,>(path: string, body?: unknown): Promise<T> => {
    const token = await user?.getIdToken();
    const res = await fetch(`${API}/api/supporters${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json as T;
  }, [user]);

  const take = (v: AdminView) => {
    setView(v);
    setClientId(v.twitch.clientId);
    setShipping(v.shipping);
    setPcts(Object.fromEntries(v.items.map((i) => [i.productId, Object.fromEntries(TIERS.map(({ k }) => [k, i.pcts[k] ? String(i.pcts[k]) : '']))])));
  };
  const load = useCallback(() => { call<AdminView>('/admin').then(take).catch((e) => setErr(e.message)); }, [call]);
  useEffect(() => {
    load();
    const q = new URLSearchParams(window.location.search).get('twitch');
    if (q === 'channel') setMsg('Your Twitch channel is connected. Supporters can now verify.');
    else if (q) setErr('Connecting your Twitch channel didn\'t work. Try again.');
  }, [load]);

  const run = async (fn: () => Promise<AdminView | void>, ok: string) => {
    setBusy(true); setErr(''); setMsg('');
    try { const v = await fn(); if (v) take(v); setMsg(ok); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  };
  const unlock = (twitchId: string, login: string, connected: boolean) => {
    const q = connected
      ? `Disconnect ${login} and unlock it? Their codes stop working, and any TrueBeast account can connect that Twitch account afterwards.`
      : `Unlock ${login}? Any TrueBeast account can connect it afterwards.`;
    if (window.confirm(q)) run(() => call<AdminView>('/admin/unlock', { twitchId }), `${login} unlocked.`);
  };

  if (!view) {
    return err
      ? <div className="glass rounded-2xl p-5 text-sm text-red-300 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{err}</div>
      : <div className="glass rounded-2xl p-10 flex justify-center gap-3 text-gray-400 text-sm"><Loader2 className="w-5 h-5 animate-spin text-orange-300" /> Loading…</div>;
  }

  const ship = Number(shipping.replace(',', '.')) || 0;
  // Prices include VAT, so VAT and the card fee come off a discounted price before you
  // see any of it. Same maths as the bot (which checks again on save).
  const fl: Floor = view.floor ?? { keep: 1 - 0.029, feeFixed: 0.3, vat: 0.23, feePct: 0.029, suggestProfit: 2 };
  const youKeep = (i: Item, pct: number) => i.cost === null ? 0 : Number(i.price) * (1 - pct / 100) * (i.keep ?? fl.keep) - fl.feeFixed - Number(i.cost) - ship;
  const maxFor = (i: Item) => {
    if (!i.costKnown || i.cost === null) return 0;
    const p = Number(i.price);
    const lowest = (Number(i.cost) + ship + fl.feeFixed) / (i.keep ?? fl.keep);
    return p > 0 ? Math.max(0, Math.floor((1 - lowest / p) * 100 + 1e-9)) : 0;
  };
  const fillSuggested = () => setPcts(Object.fromEntries(view.items.map((i) => [i.productId,
    Object.fromEntries(TIERS.map(({ k }) => { const s = Math.min(i.suggest?.[k] ?? 0, maxFor(i)); return [k, s > 0 ? String(s) : '']; }))])));
  const keepClass = (n: number) => (n < 0 ? 'text-red-300' : n < 1 ? 'text-orange-300' : 'text-gray-500');
  const tooHigh = view.items.some((i) => TIERS.some(({ k }) => Number(pcts[i.productId]?.[k] || 0) > maxFor(i)));

  const saveSettings = () => run(() => call<AdminView>('/admin/settings', {
    shipping,
    items: Object.fromEntries(Object.entries(pcts).map(([pid, t]) => [pid, Object.fromEntries(TIERS.map(({ k }) => [k, Number(t[k] || 0)]))])),
  }), 'Saved. Supporters\' codes update in the next few seconds.');

  return (
    <div className="flex flex-col gap-5">
      <section className="glass rounded-2xl p-5 sm:p-6">
        <h3 className="flex items-center gap-2 text-white font-semibold mb-2"><Heart className="w-4 h-4 text-orange-300" /> Supporter perks</h3>
        <p className="text-sm text-gray-400 max-w-3xl">
          Twitch subscribers connect their Twitch on <span className="text-white">truebeast.io → Account → Supporter perks</span>. While they&apos;re subscribed they
          get their own discount code for each item below, at the % for their tier, as often as they like until their sub ends. The site adds the codes to their cart
          by itself while they&apos;re signed in, so any checkout email or payment works (PayPal or card). Every new order is checked: a sub who paid full price, or
          a code used on someone else&apos;s order, shows up under Orders to check. Subs are rechecked every 3 hours.
        </p>
      </section>

      {!!view.alerts?.length && (
        <section className="glass rounded-2xl p-5 sm:p-6">
          <h3 className="flex items-center gap-2 text-white font-semibold mb-1"><AlertTriangle className="w-4 h-4 text-orange-300" /> Orders to check ({view.alerts.length})</h3>
          <p className="text-sm text-gray-400 mb-3">Found by checking every new order. Refund in Shopify (Refund → type the amount, leave quantities at 0), then press Done.</p>
          <div className="divide-y divide-white/10">
            {view.alerts.map((a) => (
              <div key={a.id} className="py-3 flex flex-wrap items-start gap-3 text-sm">
                <div className="min-w-0 flex-1">
                  {a.kind === 'missed' ? (
                    <>
                      <p className="text-white"><span className="font-semibold">{a.order}</span>: {a.owner} (Tier {a.tier} sub) paid full price. Refund <span className="text-orange-300 font-semibold">{money(a.amount ?? 0, a.currency || view.currency)}</span></p>
                      <p className="text-gray-400">{(a.lines ?? []).map((l) => `${l.quantity} × ${l.title} (${l.pct}% = ${money(l.amount, a.currency || view.currency)})`).join(', ')}</p>
                      <p className="text-gray-500 text-xs">Matched by {a.how === 'account' ? 'their signed-in account' : 'their account email'} · checkout email {a.buyerEmail}</p>
                    </>
                  ) : (
                    <>
                      <p className="text-white"><span className="font-semibold">{a.order}</span>: {a.owner}&apos;s supporter code was used by someone else{a.buyerLogin ? ` (${a.buyerLogin})` : ''}.</p>
                      <p className="text-gray-400">Checkout email {a.buyerEmail || 'unknown'} · code {a.code}. {a.owner} got new codes, so the old ones no longer work. Cancel or keep the order, your call.</p>
                    </>
                  )}
                </div>
                {a.url && <a href={a.url} target="_blank" rel="noreferrer" className="btn-secondary rounded-xl !py-1.5 text-sm">Open in Shopify <ExternalLink className="w-3.5 h-3.5" /></a>}
                <button type="button" disabled={busy} onClick={() => run(() => call<AdminView>('/admin/alert-done', { id: a.id }), 'Done.')} className="btn-secondary rounded-xl !py-1.5 text-sm">Done</button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Twitch */}
      <section className="glass rounded-2xl p-5 sm:p-6">
        <h3 className="flex items-center gap-2 text-white font-semibold mb-4"><Twitch className="w-4 h-4 text-orange-300" /> Twitch</h3>
        {view.twitch.connected ? (
          <p className="text-sm text-gray-300 flex items-center gap-2 mb-4"><CheckCircle2 className="w-4 h-4 text-orange-300" /> Checking subs for <span className="text-white font-semibold">{view.twitch.channel}</span>.</p>
        ) : (
          <ol className="text-sm text-gray-400 list-decimal pl-5 space-y-1.5 mb-4 max-w-3xl">
            <li>Go to <a href="https://dev.twitch.tv/console/apps/create" target="_blank" rel="noopener noreferrer" className="text-orange-300 hover:text-orange-200 inline-flex items-center gap-1">dev.twitch.tv → Register Your Application <ExternalLink className="w-3 h-3" /></a> (sign in with your streaming account).</li>
            <li>Name: <span className="text-white">TrueBeast Supporters</span>. OAuth Redirect URL: <code className="text-orange-200 bg-white/5 px-1.5 py-0.5 rounded select-all">{view.twitch.redirectUri}</code>. Category: Website Integration. Client type: Confidential.</li>
            <li>Create it, open Manage, copy the Client ID, press New Secret and copy that. Paste both below and save.</li>
            <li>Press <span className="text-white">Connect my channel</span> and approve on Twitch.</li>
          </ol>
        )}
        {canConnect ? (
          <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
            <div><label className={label} htmlFor="tw-id">Client ID</label><input id="tw-id" className={input} value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" /></div>
            <div><label className={label} htmlFor="tw-sec">Client Secret</label><input id="tw-sec" type="password" className={input} value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} placeholder={view.twitch.appSet ? 'Saved (paste to replace)' : ''} autoComplete="new-password" /></div>
            <button type="button" disabled={busy || !clientId} className="btn-secondary rounded-xl !py-2.5 text-sm"
              onClick={() => run(async () => { const v = await call<AdminView>('/admin/twitch', { clientId, clientSecret }); setClientSecret(''); return v; }, 'Twitch app saved. Now connect your channel.')}>Save app</button>
          </div>
        ) : <p className="text-sm text-gray-500">Only Kiernen can set up the Twitch connection.</p>}
        {canConnect && view.twitch.appSet && (
          <button type="button" disabled={busy} className="btn-primary rounded-xl !py-2 text-sm mt-4"
            onClick={() => run(async () => { const { url } = await call<{ url: string }>('/admin/twitch-url', {}); window.location.href = url; }, 'Opening Twitch…')}>
            <Twitch className="w-4 h-4" /> {view.twitch.connected ? 'Reconnect my channel' : 'Connect my channel'}
          </button>
        )}
      </section>

      {/* Discounts per item */}
      <section className="glass rounded-2xl p-5 sm:p-6">
        <h3 className="text-white font-semibold mb-1">Discount per item</h3>
        <p className="text-sm text-gray-400 mb-2 max-w-3xl">
          Leave a box empty for no discount at that tier. You&apos;re not VAT-registered, so you keep the whole price. On every sale the card fee comes off
          (counted as {(fl.feePct * 100).toFixed(1)}% + {money(fl.feeFixed, view.currency)} to be safe), then what TapStitch charges you (Shopify&apos;s &quot;Cost per item&quot;) and shipping. A product that still has Shopify&apos;s &quot;Charge tax&quot; ticked (new products usually come with it ticked) is marked
          {' '}<span className="text-orange-300">VAT on</span> and counted as losing {Math.round(fl.vat * 100)}% VAT too: untick it in Shopify (Products → the product → each option → Charge tax) to give it the bigger discount.
          {' '}<span className="text-white">You keep</span> is what&apos;s left for you. A discount is never allowed to make that go below zero: &quot;Max&quot; is the most each item can take,
          and if a sale lowers the price later, supporters&apos; codes drop to the new max by themselves.
        </p>
        <p className="text-sm text-gray-400 mb-4 max-w-3xl">
          <span className="text-white">Use suggested %</span> fills in the biggest discount for Tier 3 that still leaves you about {money(fl.suggestProfit, view.currency)} per sale (50% at most),
          then gives Tier 2 about two-thirds and Tier 1 about half of that, since a Tier 3 sub costs about five times a Tier 1. Press Save discounts after.
        </p>
        <div className="max-w-xs mb-5">
          <label className={label} htmlFor="sup-ship">Shipping cost TapStitch charges you, per item ({view.currency})</label>
          <input id="sup-ship" className={input} inputMode="decimal" value={shipping} onChange={(e) => setShipping(e.target.value)} placeholder="6.50" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[42rem]">
            <thead>
              <tr className="text-left text-xs text-gray-400">
                <th className="font-semibold pb-2 pr-3">Item</th>
                <th className="font-semibold pb-2 pr-3">Price</th>
                <th className="font-semibold pb-2 pr-3">Cost + ship</th>
                <th className="font-semibold pb-2 pr-3">You keep</th>
                <th className="font-semibold pb-2 pr-3">Max</th>
                {TIERS.map((t) => <th key={t.k} className="font-semibold pb-2 pr-3 w-24">{t.label} %</th>)}
              </tr>
            </thead>
            <tbody>
              {view.items.map((i) => {
                const max = maxFor(i);
                return (
                  <tr key={i.productId} className="border-t border-white/10">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg overflow-hidden bg-white/5 shrink-0">{i.image && <img src={i.image} alt="" className="w-full h-full object-cover" />}</div>
                        <span className="text-white font-medium">{i.title}</span>
                        {i.taxed && <span className="text-[11px] font-semibold text-orange-300 border border-orange-400/40 rounded-md px-1.5 py-0.5 whitespace-nowrap" title="Charge tax is ticked in Shopify">VAT on</span>}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-gray-300 whitespace-nowrap">{money(i.price, view.currency)}</td>
                    <td className="py-2.5 pr-3 text-gray-300 whitespace-nowrap">{i.cost === null ? <span className="text-red-300">No cost in Shopify</span> : money(Number(i.cost) + ship, view.currency)}</td>
                    <td className="py-2.5 pr-3 text-gray-300 whitespace-nowrap">{i.cost === null ? '–' : money(youKeep(i, 0), view.currency)}</td>
                    <td className="py-2.5 pr-3 text-gray-300">{max}%</td>
                    {TIERS.map(({ k }) => {
                      const v = pcts[i.productId]?.[k] ?? '';
                      const bad = Number(v || 0) > max;
                      const after = Number(v) > 0 ? Number(i.price) * (1 - Number(v) / 100) : null;
                      return (
                        <td key={k} className="py-2.5 pr-3 align-top">
                          <input className={`${input} !py-1.5 !px-2.5 w-20 ${bad ? '!border-red-400' : ''}`} inputMode="numeric" value={v} disabled={max === 0} placeholder="–"
                            aria-label={`${i.title} ${k} percent`}
                            onChange={(e) => setPcts({ ...pcts, [i.productId]: { ...pcts[i.productId], [k]: e.target.value.replace(/[^0-9]/g, '').slice(0, 3) } })} />
                          {after !== null && (bad
                            ? <div className="text-[11px] mt-1 text-red-300">Max {max}%</div>
                            : <div className="text-[11px] mt-1 leading-tight whitespace-nowrap">
                                <span className="text-gray-400">{money(after, view.currency)}</span><br />
                                <span className={keepClass(youKeep(i, Number(v)))}>you keep {money(youKeep(i, Number(v)), view.currency)}</span>
                              </div>)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-5">
          <button type="button" disabled={busy || tooHigh} onClick={saveSettings} className="btn-primary rounded-xl !py-2 text-sm">Save discounts</button>
          <button type="button" disabled={busy} onClick={fillSuggested} className="btn-secondary rounded-xl !py-2 text-sm">Use suggested %</button>
          {tooHigh && <span className="text-sm text-red-300">Some discounts are above the max.</span>}
        </div>
      </section>

      {/* Supporters */}
      <section className="glass rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h3 className="text-white font-semibold">Verified supporters ({view.supporters.length})</h3>
          <button type="button" disabled={busy || !view.twitch.connected} onClick={() => run(async () => { await call('/admin/recheck', {}); setTimeout(load, 4000); }, 'Rechecking everyone now.')}
            className="btn-secondary rounded-xl !py-1.5 text-sm"><RefreshCw className="w-4 h-4" /> Recheck all</button>
        </div>
        {view.supporters.length === 0 ? <p className="text-sm text-gray-400">Nobody has connected yet.</p> : (
          <div className="divide-y divide-white/10">
            {view.supporters.map((s) => (
              <div key={s.twitchLogin} className="py-2.5 flex flex-wrap items-center gap-3 text-sm">
                <span className="text-white font-medium">{s.twitchLogin}</span>
                <span className={s.active ? 'text-orange-300' : 'text-gray-500'}>{s.active ? `Tier ${s.tier} sub` : 'Not subscribed'}</span>
                <span className="text-gray-500">{s.codes} code{s.codes === 1 ? '' : 's'}</span>
                <button type="button" disabled={busy} onClick={() => unlock(s.twitchId, s.twitchLogin, true)} className="ml-auto text-xs text-gray-400 hover:text-white">Disconnect &amp; unlock</button>
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-gray-500 mt-3">
          Each Twitch account is locked to the first TrueBeast account that connects it, even after it disconnects, so one sub can&apos;t be shared
          between accounts. Unlock one only if someone genuinely moved accounts.
        </p>
        {!!view.locked?.length && (
          <div className="mt-3">
            <p className="text-sm text-gray-300 mb-1">Disconnected but still locked</p>
            <div className="divide-y divide-white/10">
              {view.locked.map((l) => (
                <div key={l.twitchId} className="py-2 flex items-center gap-3 text-sm">
                  <span className="text-white">{l.twitchLogin}</span>
                  <button type="button" disabled={busy} onClick={() => unlock(l.twitchId, l.twitchLogin, false)} className="ml-auto text-xs text-gray-400 hover:text-white">Unlock</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {(msg || err) && (
        <p className={`text-sm flex gap-2 ${err ? 'text-red-300' : 'text-gray-300'}`}>
          {err ? <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> : <CheckCircle2 className="w-4 h-4 text-orange-300" />}{err || msg}
        </p>
      )}
    </div>
  );
}
