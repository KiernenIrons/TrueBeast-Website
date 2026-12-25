import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  RefreshCw, ExternalLink, Loader2, AlertTriangle, CheckCircle2, Package, Clock, Percent, Receipt, Settings2,
  Plus, Trash2, Power, Rocket, X, Tag, Copy, Megaphone, ChevronDown, ChevronUp, Sparkles, Heart, Eye, Truck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import SupportersSection from './SupportersSection';
import { useAuth } from '@/contexts/AuthContext';
import { FirebaseDB, type OrderAccount } from '@/lib/firebase';
import { useCountdown } from '@/components/merch/DropTeaser';

// Talks to the bot (discord-bot/shop.js), which holds the Shopify admin credentials.
const API = import.meta.env.VITE_RECORDER_API || 'https://truebeast-beast-bot.fly.dev';

// ---------------------------------------------------------------------------
// Types (mirror shop.js responses)
// ---------------------------------------------------------------------------

interface Status {
  connected: boolean; ok?: boolean; error?: string; canConnect: boolean;
  shop: string | null; adminUrl: string | null; name?: string; currency?: string; domain?: string;
  plan?: { publicDisplayName?: string; partnerDevelopment?: boolean } | null;
  storefrontToken: boolean; publicationId: string | null; publications?: { id: string; title: string }[];
  neededScopes: string[]; missingScopes?: string[]; lastError?: string;
  banner: { text: string; endsAt: string | null };
  drops: Drop[]; fromEnv?: boolean;
}
interface Variant { id: string; title: string; price: string; compareAtPrice: string | null; inventoryQuantity: number | null; sku: string | null }
interface Drop { productId: string; handle: string; title: string; image: string | null; price: string | null; currency: string; releaseAt: string | null; status: string }
interface Product {
  id: string; title: string; handle: string; status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED'; productType: string;
  totalInventory: number | null; tracksInventory: boolean; onSite: boolean | null; image: string | null;
  variants: Variant[]; drop: Drop | null;
}
interface Discount {
  id: string; kind: 'code' | 'automatic'; type: string; title: string; status: string; startsAt: string; endsAt: string | null;
  used: number; usageLimit: number | null; code: string | null; percentage: number | null;
  amount: { amount: string; currencyCode: string } | null; appliesTo: string | null;
  minSubtotal: { amount: string; currencyCode: string } | null; oncePerCustomer: boolean;
}
interface Order {
  id: string; name: string; createdAt: string; cancelled: boolean; payment: string; fulfillment: string;
  total: { amount: string; currencyCode: string } | null; items: number; lines: string[]; email?: string;
  tracking?: { company: string; number: string; url: string }[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function money(amount: string | number | null | undefined, currency = 'USD') {
  if (amount === null || amount === undefined || amount === '') return '–';
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(amount)); }
  catch { return `${Number(amount).toFixed(2)} ${currency}`; }
}
function when(iso: string | null) {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
/** ISO → value for <input type="datetime-local"> in the viewer's time zone. */
function toLocalInput(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
const numericId = (gid: string) => gid.split('/').pop() ?? '';

function Card({ title, icon, action, children, className = '' }: { title?: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`glass rounded-2xl p-5 sm:p-6 ${className}`}>
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-3 mb-4">
          {title && <h3 className="flex items-center gap-2 text-white font-semibold">{icon && <span className="text-orange-300">{icon}</span>}{title}</h3>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

function Pill({ tone, children }: { tone: 'good' | 'muted' | 'warn' | 'bad'; children: ReactNode }) {
  const cls = {
    good: 'bg-orange-500/15 text-orange-300 border-orange-400/30',
    muted: 'bg-white/5 text-gray-400 border-white/10',
    warn: 'bg-violet-500/15 text-violet-300 border-violet-400/30',
    bad: 'bg-red-500/15 text-red-300 border-red-400/30',
  }[tone];
  return <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${cls}`}>{children}</span>;
}

function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative shrink-0 w-11 h-6 rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-orange-500' : 'bg-white/15'}`}>
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
    </button>
  );
}

const input = 'w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-orange-400/60';
const label = 'block text-xs font-semibold text-gray-400 mb-1.5';

// ---------------------------------------------------------------------------
// Tab
// ---------------------------------------------------------------------------

const SECTIONS = ['products', 'drops', 'discounts', 'supporters', 'orders', 'setup'] as const;
type Section = typeof SECTIONS[number];

export default function StoreTab() {
  const { user } = useAuth();
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Coming back from connecting Twitch lands on Supporters.
  // ?section=orders opens a section (the customer view pages link back that way).
  const [section, setSection] = useState<Section>(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.has('twitch')) return 'supporters';
    const s = q.get('section') as Section | null;
    return s && SECTIONS.includes(s) ? s : 'products';
  });

  const call = useCallback(async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const token = await user?.getIdToken();
    const res = await fetch(`${API}/api/shop${path}`, {
      ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers || {}) },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json as T;
  }, [user]);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try { setStatus(await call<Status>('/status')); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not reach the bot.'); }
    finally { setLoading(false); }
  }, [call]);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  if (loading && !status) {
    return <div className="glass rounded-2xl p-12 flex items-center justify-center gap-3 text-gray-400 text-sm"><Loader2 className="w-5 h-5 animate-spin text-orange-300" /> Checking the store…</div>;
  }
  if (!status) {
    return (
      <Card>
        <p className="text-red-300 text-sm flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{error || 'Could not reach the bot.'}</p>
        <button type="button" onClick={loadStatus} className="btn-secondary rounded-xl mt-4 !py-2 text-sm"><RefreshCw className="w-4 h-4" /> Try again</button>
      </Card>
    );
  }

  const ready = status.connected && status.ok;
  if (!ready) return <SetupGuide status={status} call={call} onDone={setStatus} />;

  const sections: { id: Section; label: string; icon: ReactNode }[] = [
    { id: 'products', label: 'Products', icon: <Package className="w-4 h-4" /> },
    { id: 'drops', label: 'Drops & banner', icon: <Clock className="w-4 h-4" /> },
    { id: 'discounts', label: 'Discounts', icon: <Percent className="w-4 h-4" /> },
    { id: 'supporters', label: 'Supporters', icon: <Heart className="w-4 h-4" /> },
    { id: 'orders', label: 'Orders', icon: <Receipt className="w-4 h-4" /> },
    { id: 'setup', label: 'Setup', icon: <Settings2 className="w-4 h-4" /> },
  ];
  const warnings: string[] = [];
  if (!status.storefrontToken) warnings.push('The website can\'t show products yet: add the Headless public access token in Setup.');
  if (!status.publicationId) warnings.push('Pick which sales channel is the website in Setup, so the "On website" switches work.');
  if (status.missingScopes?.length) warnings.push(`The app is missing permissions: ${status.missingScopes.join(', ')}. Add them in the Dev Dashboard, release a new version and approve it.`);
  if (status.lastError) warnings.push(status.lastError);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap rounded-xl border border-white/10 p-1 gap-1" role="tablist" aria-label="Store sections">
          {sections.map((s) => (
            <button key={s.id} type="button" role="tab" aria-selected={section === s.id} onClick={() => setSection(s.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors ${section === s.id ? 'bg-orange-500 text-[#1a0c08]' : 'text-gray-400 hover:text-white'}`}>
              {s.icon}{s.label}
            </button>
          ))}
        </div>
        <span className="text-sm text-gray-400 inline-flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-orange-300" /> Connected to <span className="text-white font-semibold">{status.name}</span>
        </span>
        {status.adminUrl && (
          <a href={status.adminUrl} target="_blank" rel="noopener noreferrer" className="ml-auto text-sm font-semibold text-orange-300 hover:text-orange-200 inline-flex items-center gap-1.5">
            Open Shopify <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      {warnings.map((w) => (
        <div key={w} className="glass rounded-2xl p-4 text-sm text-gray-200 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-orange-300" />{w}</div>
      ))}

      {section === 'products' && <ProductsSection call={call} status={status} onChanged={loadStatus} />}
      {section === 'drops' && <DropsSection call={call} status={status} onChanged={loadStatus} goProducts={() => setSection('products')} />}
      {section === 'discounts' && <DiscountsSection call={call} status={status} />}
      {section === 'supporters' && <SupportersSection canConnect={status.canConnect} />}
      {section === 'orders' &&<OrdersSection call={call} status={status} />}
      {section === 'setup' && <SetupSection call={call} status={status} onChanged={setStatus} />}
    </div>
  );
}

type Call = <T>(path: string, init?: RequestInit) => Promise<T>;

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

function ProductsSection({ call, status, onChanged }: { call: Call; status: Status; onChanged: () => void }) {
  const [data, setData] = useState<{ currency: string; products: Product[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try { setData(await call('/products')); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load products.'); }
    finally { setLoading(false); }
  }, [call]);
  useEffect(() => { load(); }, [load]);
  // Pick up edits made in Shopify when you come back to this tab.
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === 'visible') load(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  const patch = async (p: Product, body: Record<string, unknown>) => {
    setBusy(p.id);
    setError('');
    try {
      await call(`/products/${numericId(p.id)}`, { method: 'PATCH', body: JSON.stringify(body) });
      await load();
      if (body.onSite !== undefined) onChanged();
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed.'); }
    finally { setBusy(null); }
  };

  const currency = data?.currency ?? status.currency ?? 'USD';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-gray-400 flex-1 min-w-[16rem]">
          Products and prices are the same ones as in Shopify: a change here updates Shopify straight away, and changes made in Shopify show here when you come back to this tab. Switch <span className="text-white">On website</span> to put a product up for sale on truebeast.io.
        </p>
        <button type="button" onClick={load} disabled={loading} className="btn-secondary !py-2 !px-3.5 rounded-xl text-sm">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>
      {error && <p className="text-sm text-red-300 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{error}</p>}
      {loading && !data && <div className="glass rounded-2xl p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-orange-300" /></div>}
      {data && data.products.length === 0 && (
        <Card><p className="text-sm text-gray-400">No products in Shopify yet. Make one in TapStitch (or in Shopify → Products), then refresh.</p></Card>
      )}
      {data?.products.map((p) => (
        <ProductRow key={p.id} p={p} currency={currency} busy={busy === p.id} open={open === p.id}
          onToggle={() => setOpen(open === p.id ? null : p.id)} patch={(b) => patch(p, b)}
          call={call} reload={async () => { await load(); onChanged(); }} adminUrl={status.adminUrl} />
      ))}
    </div>
  );
}

function priceRange(vs: Variant[], currency: string) {
  const prices = vs.map((v) => Number(v.price));
  const lo = Math.min(...prices), hi = Math.max(...prices);
  return lo === hi ? money(lo, currency) : `${money(lo, currency)} – ${money(hi, currency)}`;
}

function ProductRow({ p, currency, busy, open, onToggle, patch, call, reload, adminUrl }: {
  p: Product; currency: string; busy: boolean; open: boolean; onToggle: () => void;
  patch: (b: Record<string, unknown>) => Promise<void>; call: Call; reload: () => Promise<void>; adminUrl: string | null;
}) {
  const onSale = p.variants.some((v) => v.compareAtPrice && Number(v.compareAtPrice) > Number(v.price));
  const live = p.status === 'ACTIVE' && p.onSite;
  return (
    <div className="glass rounded-2xl overflow-hidden">
      <div className="p-4 sm:p-5 flex flex-wrap items-center gap-4">
        <div className="w-16 h-16 rounded-xl bg-white/5 overflow-hidden shrink-0">
          {p.image ? <img src={p.image} alt="" className="w-full h-full object-cover" /> : <Package className="w-6 h-6 m-5 text-gray-600" />}
        </div>
        <div className="flex-1 min-w-[12rem]">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-white font-semibold">{p.title}</p>
            {p.drop ? <Pill tone="warn"><Clock className="w-3 h-3" /> {p.drop.releaseAt ? `Drops ${when(p.drop.releaseAt)}` : 'Coming soon'}</Pill>
              : live ? <Pill tone="good">For sale</Pill>
              : p.status !== 'ACTIVE' ? <Pill tone="muted">{p.status === 'DRAFT' ? 'Draft' : 'Archived'}</Pill>
              : <Pill tone="muted">Hidden</Pill>}
            {onSale && <Pill tone="good"><Tag className="w-3 h-3" /> On sale</Pill>}
          </div>
          <p className="text-sm text-gray-400 mt-1">
            {priceRange(p.variants, currency)} · {p.variants.length} option{p.variants.length === 1 ? '' : 's'}
            {p.tracksInventory && p.totalInventory !== null ? ` · ${p.totalInventory} in stock` : ''}
          </p>
        </div>
        {p.drop ? (
          // Scheduled releases show a countdown and go on sale by themselves; the switch used to
          // cancel the release (selling early) and switching back hid the product. Manage only.
          <span className="text-sm text-gray-400 flex items-center gap-1.5" title="Change the release from Manage">
            <Clock className="w-4 h-4 text-orange-300" /> Countdown on website
          </span>
        ) : (
          <label className="flex items-center gap-2.5 text-sm text-gray-300">
            On website
            <Switch label={`Show ${p.title} on the website`} on={!!live} disabled={busy || p.onSite === null}
              onChange={(v) => {
                if (!v && !window.confirm(`Hide ${p.title} from the website? Nobody can see or buy it until you switch it back on.`)) return;
                patch(v ? { status: 'ACTIVE', onSite: true } : { onSite: false });
              }} />
          </label>
        )}
        {busy && <Loader2 className="w-4 h-4 animate-spin text-orange-300" />}
        <button type="button" onClick={onToggle} className="btn-secondary !py-2 !px-3 rounded-xl text-sm" aria-expanded={open}>
          Manage {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
      </div>
      {open && <ProductManage p={p} currency={currency} patch={patch} call={call} reload={reload} adminUrl={adminUrl} busy={busy} />}
    </div>
  );
}

function ProductManage({ p, currency, patch, call, reload, adminUrl, busy }: {
  p: Product; currency: string; patch: (b: Record<string, unknown>) => Promise<void>; call: Call; reload: () => Promise<void>; adminUrl: string | null; busy: boolean;
}) {
  const [prices, setPrices] = useState(() => Object.fromEntries(p.variants.map((v) => [v.id, { price: v.price, compareAtPrice: v.compareAtPrice ?? '' }])));
  const [pct, setPct] = useState('20');
  const [releaseAt, setReleaseAt] = useState(() => toLocalInput(p.drop?.releaseAt ?? new Date(Date.now() + 24 * 3600e3).toISOString()));
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [working, setWorking] = useState(false);

  const run = async (fn: () => Promise<string | void>, ok: string) => {
    setWorking(true); setErr(''); setMsg('');
    try { const extra = await fn(); setMsg(extra || ok); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setWorking(false); }
  };

  const [name, setName] = useState(p.title);
  const cleanName = name.replace(/\s+/g, ' ').trim();
  const saveName = () => {
    if (!cleanName) { setErr('The name can\'t be empty.'); return; }
    return run(() => patch({ title: cleanName }), 'Renamed. The website and Shopify both show the new name now.');
  };

  const savePrices = () => run(() => patch({
    variants: p.variants.map((v) => ({ id: v.id, price: prices[v.id].price, compareAtPrice: prices[v.id].compareAtPrice || null })),
  }), 'Saved. Shopify has the new prices.');

  const startSale = () => {
    const n = Number(pct);
    if (!(n > 0 && n < 100)) { setErr('Enter a percentage between 1 and 99.'); return; }
    return run(() => patch({
      variants: p.variants.map((v) => {
        const original = v.compareAtPrice && Number(v.compareAtPrice) > Number(v.price) ? Number(v.compareAtPrice) : Number(v.price);
        return { id: v.id, compareAtPrice: original.toFixed(2), price: (original * (1 - n / 100)).toFixed(2) };
      }),
    }), `${n}% sale is live. The old price shows crossed out on the site.`);
  };
  const endSale = () => run(() => patch({
    variants: p.variants.map((v) => ({ id: v.id, price: v.compareAtPrice && Number(v.compareAtPrice) > Number(v.price) ? v.compareAtPrice : v.price, compareAtPrice: null })),
  }), 'Sale ended, prices are back to normal.');

  const schedule = () => run(async () => {
    const iso = fromLocalInput(releaseAt);
    await call(`/products/${numericId(p.id)}/drop`, { method: 'POST', body: JSON.stringify({ releaseAt: iso }) });
    await reload();
  },'Release scheduled. The site now shows a countdown over a blurred photo, and nobody can buy it until then.');
  const comingSoon = () => run(async () => {
    await call(`/products/${numericId(p.id)}/drop`, { method: 'POST', body: JSON.stringify({ comingSoon: true }) });
    await reload();
  },'Marked as coming soon. The site shows a blurred photo with "Coming soon" and nobody can buy it. Set a date or press Release now when it\'s ready.');
  const cancelDrop = (now: boolean) => run(async () => {
    await call(`/products/${numericId(p.id)}/drop${now ? '?release=now' : ''}`, { method: 'DELETE' });
    await reload();
  }, now ? 'Released! It\'s on sale now.' : 'Release cancelled. The product stays hidden until you switch it on.');

  const onSale = p.variants.some((v) => v.compareAtPrice && Number(v.compareAtPrice) > Number(v.price));

  return (
    <div className="border-t border-white/10 p-4 sm:p-5 grid xl:grid-cols-3 gap-5">
      {/* Name */}
      <div className="xl:col-span-3">
        <label className="text-white font-semibold mb-1 block" htmlFor={`name-${p.id}`}>Name</label>
        <p className="text-xs text-gray-400 mb-3">Changes the name on the website and in Shopify together. The product's link stays the same, so links you've already shared keep working.</p>
        <div className="flex flex-wrap items-center gap-2">
          <input id={`name-${p.id}`} className={`${input} !py-2 flex-1 min-w-[14rem] max-w-xl`} value={name} maxLength={255}
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && cleanName !== p.title) saveName(); }} />
          <button type="button" onClick={saveName} disabled={working || busy || !cleanName || cleanName === p.title} className="btn-primary rounded-xl !py-2 text-sm">Save name</button>
          {cleanName !== p.title && <button type="button" onClick={() => setName(p.title)} className="btn-secondary rounded-xl !py-2 text-sm">Undo</button>}
        </div>
      </div>

      {/* Prices */}
      <div className="xl:col-span-2">
        <p className="text-white font-semibold mb-1">Prices</p>
        <p className="text-xs text-gray-400 mb-3">"Was" is the crossed-out price people see during a sale. Leave it empty when there's no sale.</p>
        <div className="max-h-72 overflow-y-auto pr-1">
          <div className="grid grid-cols-[1fr_7rem_7rem] gap-2 text-xs text-gray-400 mb-1 px-1"><span>Option</span><span>Price ({currency})</span><span>Was</span></div>
          {p.variants.map((v) => (
            <div key={v.id} className="grid grid-cols-[1fr_7rem_7rem] gap-2 items-center py-1">
              <span className="text-sm text-gray-200 truncate" title={v.title}>{v.title === 'Default Title' ? p.title : v.title}</span>
              <input className={`${input} !py-1.5`} inputMode="decimal" value={prices[v.id].price}
                onChange={(e) => setPrices({ ...prices, [v.id]: { ...prices[v.id], price: e.target.value } })} aria-label={`Price for ${v.title}`} />
              <input className={`${input} !py-1.5`} inputMode="decimal" placeholder="—" value={prices[v.id].compareAtPrice}
                onChange={(e) => setPrices({ ...prices, [v.id]: { ...prices[v.id], compareAtPrice: e.target.value } })} aria-label={`Was price for ${v.title}`} />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3 mt-4">
          <button type="button" onClick={savePrices} disabled={working || busy} className="btn-primary rounded-xl !py-2 text-sm">Save prices</button>
          <div className="flex items-end gap-2">
            <div>
              <label className={label} htmlFor={`pct-${p.id}`}>Quick sale</label>
              <div className="flex items-center gap-1.5">
                <input id={`pct-${p.id}`} className={`${input} !py-1.5 w-20`} inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value)} />
                <span className="text-gray-400 text-sm">% off</span>
              </div>
            </div>
            <button type="button" onClick={startSale} disabled={working || busy} className="btn-secondary rounded-xl !py-2 text-sm"><Tag className="w-4 h-4" /> Start sale</button>
            {onSale && <button type="button" onClick={endSale} disabled={working || busy} className="btn-secondary rounded-xl !py-2 text-sm">End sale</button>}
          </div>
        </div>
      </div>

      {/* Release */}
      <div>
        <p className="text-white font-semibold mb-1">Scheduled release</p>
        <p className="text-xs text-gray-400 mb-3">Hides it now and shows a countdown over a blurred photo. It goes on sale by itself at this time (your time zone). No date yet? Use Coming soon and set the date later.</p>
        <input type="datetime-local" className={input} value={releaseAt} onChange={(e) => setReleaseAt(e.target.value)} aria-label="Release date and time" />
        <div className="flex flex-wrap gap-2 mt-3">
          <button type="button" onClick={schedule} disabled={working || busy || !releaseAt} className="btn-primary rounded-xl !py-2 text-sm">
            <Clock className="w-4 h-4" /> {p.drop?.releaseAt ? 'Change time' : p.drop ? 'Set this date' : 'Schedule'}
          </button>
          {!(p.drop && !p.drop.releaseAt) && (
            <button type="button" onClick={comingSoon} disabled={working || busy} className="btn-secondary rounded-xl !py-2 text-sm" title="No date yet: hide it and show a Coming soon teaser">
              <Sparkles className="w-4 h-4" /> Coming soon (no date)
            </button>
          )}
          {p.drop && (
            <>
              <button type="button" title="Puts it on sale now" onClick={() => cancelDrop(true)} disabled={working} className="btn-secondary rounded-xl !py-2 text-sm"><Rocket className="w-4 h-4" /> Release now</button>
              <button type="button" onClick={() => cancelDrop(false)} disabled={working} className="btn-secondary rounded-xl !py-2 text-sm"><X className="w-4 h-4" /> Cancel</button>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2 mt-5 pt-4 border-t border-white/10">
          <select className={`${input} !w-auto !py-1.5`} value={p.status} disabled={working || busy}
            onChange={(e) => run(() => patch({ status: e.target.value }), 'Status saved.')} aria-label="Shopify status">
            <option value="ACTIVE">Active in Shopify</option>
            <option value="DRAFT">Draft</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          {adminUrl && (
            <a href={`${adminUrl}/products/${numericId(p.id)}`} target="_blank" rel="noopener noreferrer" className="btn-secondary rounded-xl !py-2 text-sm">
              Edit photos & details <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <a href={`/merch/${p.handle}`} target="_blank" rel="noopener noreferrer" className="btn-secondary rounded-xl !py-2 text-sm">View on site <ExternalLink className="w-3.5 h-3.5" /></a>
        </div>
      </div>

      {(msg || err || working) && (
        <p className={`xl:col-span-3 text-sm flex items-center gap-2 ${err ? 'text-red-300' : 'text-gray-300'}`}>
          {working ? <Loader2 className="w-4 h-4 animate-spin" /> : err ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4 text-orange-300" />}
          {working ? 'Saving…' : err || msg}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Drops & banner
// ---------------------------------------------------------------------------

function DropLine({ d, onAction, busy }: { d: Drop; onAction: (d: Drop, now: boolean) => void; busy: boolean }) {
  const c = useCountdown(d.releaseAt);
  return (
    <div className="flex flex-wrap items-center gap-4 py-3 border-b border-white/10 last:border-0">
      <div className="w-14 h-14 rounded-xl overflow-hidden bg-white/5 shrink-0">{d.image && <img src={d.image} alt="" className="w-full h-full object-cover blur-[2px]" />}</div>
      <div className="flex-1 min-w-[12rem]">
        <p className="text-white font-semibold">{d.title}</p>
        <p className="text-sm text-gray-400">{d.releaseAt
          ? <>{when(d.releaseAt)} · in <span className="text-white tabular-nums">{c.days ? `${c.days}d ` : ''}{c.hours}h {c.minutes}m {c.seconds}s</span></>
          : 'Coming soon · no date yet (set one under Products → Manage)'}</p>
      </div>
      <button type="button" disabled={busy} onClick={() => onAction(d, true)} className="btn-secondary rounded-xl !py-2 text-sm"><Rocket className="w-4 h-4" /> Release now</button>
      <button type="button" disabled={busy} onClick={() => onAction(d, false)} className="btn-secondary rounded-xl !py-2 text-sm"><X className="w-4 h-4" /> Cancel</button>
    </div>
  );
}

function DropsSection({ call, status, onChanged, goProducts }: { call: Call; status: Status; onChanged: () => void; goProducts: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [banner, setBanner] = useState(status.banner?.text ?? '');
  const [bannerEnds, setBannerEnds] = useState(toLocalInput(status.banner?.endsAt ?? null));
  const [saved, setSaved] = useState('');

  const act = async (d: Drop, now: boolean) => {
    setBusy(true); setErr('');
    try { await call(`/products/${numericId(d.productId)}/drop${now ? '?release=now' : ''}`, { method: 'DELETE' }); onChanged(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Failed.'); }
    finally { setBusy(false); }
  };
  const saveBanner = async (clear = false) => {
    setBusy(true); setErr(''); setSaved('');
    try {
      await call('/settings', { method: 'POST', body: JSON.stringify({ banner: clear ? { text: '' } : { text: banner, endsAt: fromLocalInput(bannerEnds) } }) });
      if (clear) { setBanner(''); setBannerEnds(''); }
      setSaved(clear ? 'Banner removed.' : 'Banner is live on the merch page.');
      onChanged();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid xl:grid-cols-2 gap-5 items-start">
      <Card title="Upcoming drops" icon={<Clock className="w-4 h-4" />}>
        {status.drops.length === 0 ? (
          <p className="text-sm text-gray-400">
            Nothing scheduled. To schedule one, open a product in{' '}
            <button type="button" onClick={goProducts} className="text-orange-300 font-semibold hover:text-orange-200">Products</button>, click Manage and pick a release time.
          </p>
        ) : status.drops.map((d) => <DropLine key={d.productId} d={d} onAction={act} busy={busy} />)}
        {err && <p className="text-sm text-red-300 mt-3">{err}</p>}
      </Card>

      <Card title="Store banner" icon={<Megaphone className="w-4 h-4" />}>
        <p className="text-sm text-gray-400 mb-3">A strip across the top of the merch page, for a sale or a code. Example: "20% off everything this weekend with code BEAST20".</p>
        <label className={label} htmlFor="banner-text">Text</label>
        <input id="banner-text" className={input} maxLength={140} value={banner} onChange={(e) => setBanner(e.target.value)} placeholder="Free shipping on orders over €50" />
        <label className={`${label} mt-3`} htmlFor="banner-ends">Hide it after (optional)</label>
        <input id="banner-ends" type="datetime-local" className={input} value={bannerEnds} onChange={(e) => setBannerEnds(e.target.value)} />
        <div className="flex gap-2 mt-4">
          <button type="button" disabled={busy || !banner.trim()} onClick={() => saveBanner()} className="btn-primary rounded-xl !py-2 text-sm">Save banner</button>
          {status.banner?.text && <button type="button" disabled={busy} onClick={() => saveBanner(true)} className="btn-secondary rounded-xl !py-2 text-sm">Remove</button>}
        </div>
        {saved && <p className="text-sm text-gray-300 mt-3 flex gap-2"><CheckCircle2 className="w-4 h-4 text-orange-300" />{saved}</p>}
      </Card>

      {status.drops.length > 0 && <CountdownCard call={call} drops={status.drops} />}
    </div>
  );
}

// Live countdown card on Discord (discord-bot/drop-countdown.js): one message per drop,
// redrawn every minute, turns into "Out now" at release and DMs everyone who pressed Remind me.
interface Countdown { id: string; productIds: string[]; channelId: string; waiting: number; url: string }
interface CountdownData { online: boolean; channels: { id: string; name: string; category: string }[]; countdowns: Countdown[] }

function CountdownCard({ call, drops }: { call: Call; drops: Drop[] }) {
  const [data, setData] = useState<CountdownData | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [channelId, setChannelId] = useState(() => localStorage.getItem('tb-countdown-channel') || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(() => { call<CountdownData>('/countdowns').then(setData).catch((e) => setErr(e.message)); }, [call]);
  useEffect(() => { load(); }, [load]);
  // Default pick: everything dropping at the earliest time (one drop = one card).
  useEffect(() => {
    const first = drops.map((d) => d.releaseAt).filter(Boolean).sort()[0] ?? null;
    setPicked(drops.filter((d) => d.releaseAt === first).map((d) => d.productId));
  }, [drops]);

  const title = (id: string) => drops.find((d) => d.productId === id)?.title || 'An item that has already dropped';
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true); setErr(''); setMsg('');
    try { await fn(); setMsg(ok); } catch (e) { setErr(e instanceof Error ? e.message : 'Failed.'); } finally { setBusy(false); }
  };
  const post = () => run(async () => {
    localStorage.setItem('tb-countdown-channel', channelId);
    const r = await call<{ countdowns: Countdown[] }>('/countdowns', { method: 'POST', body: JSON.stringify({ productIds: picked, channelId }) });
    setData((d) => (d ? { ...d, countdowns: r.countdowns } : d));
  }, 'Posted. It updates every minute by itself and turns into "Out now" the moment it drops.');
  const remove = (c: Countdown) => {
    if (!window.confirm('Delete this countdown message from Discord? People waiting won\'t get their DM.')) return;
    run(async () => {
      const r = await call<{ countdowns: Countdown[] }>(`/countdowns/${c.id}`, { method: 'DELETE' });
      setData((d) => (d ? { ...d, countdowns: r.countdowns } : d));
    }, 'Countdown deleted.');
  };

  return (
    <Card title="Live countdown on Discord" icon={<Clock className="w-4 h-4" />} className="xl:col-span-2">
      <p className="text-sm text-gray-400 mb-4 max-w-3xl">
        Posts the countdown from the drop page into a Discord channel: the blurred photos and a timer that the bot redraws every minute, plus
        Discord&apos;s own live &quot;in 5 days&quot; time. People press <span className="text-white">🔔 Remind me</span> to get a DM when it drops.
        At release the same message turns into &quot;Out now&quot; with the photos, prices and a shop button. It doesn&apos;t ping anyone.
      </p>

      {data?.countdowns.length ? (
        <div className="mb-5">
          <p className={label}>Live now</p>
          {data.countdowns.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-3 py-2.5 border-b border-white/10 last:border-0 text-sm">
              <span className="text-white flex-1 min-w-[12rem]">{c.productIds.map(title).join(', ')}</span>
              <span className="text-gray-400">#{data.channels.find((ch) => ch.id === c.channelId)?.name ?? 'channel'} · 🔔 {c.waiting} waiting</span>
              {c.url && <a href={c.url} target="_blank" rel="noreferrer" className="btn-secondary rounded-xl !py-1.5 text-sm"><ExternalLink className="w-4 h-4" /> Open</a>}
              <button type="button" disabled={busy} onClick={() => remove(c)} className="btn-secondary rounded-xl !py-1.5 text-sm"><Trash2 className="w-4 h-4" /> Delete</button>
            </div>
          ))}
        </div>
      ) : null}

      {!data ? (
        !err && <p className="text-sm text-gray-400 flex gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</p>
      ) : !data.online ? (
        <p className="text-sm text-orange-200">The Discord bot isn&apos;t online right now. Try again in a minute.</p>
      ) : (
        <div className="grid md:grid-cols-2 gap-5">
          <div>
            <p className={label}>Items in this drop</p>
            <div className="flex flex-col gap-1.5">
              {drops.map((d) => (
                <label key={d.productId} className="flex items-center gap-2.5 text-sm text-gray-200 cursor-pointer">
                  <input type="checkbox" checked={picked.includes(d.productId)} onChange={() => toggle(d.productId)} className="accent-orange-500 w-4 h-4" />
                  <span className="flex-1">{d.title}</span>
                  <span className="text-gray-500 text-xs">{d.releaseAt ? when(d.releaseAt) : 'Coming soon'}</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <label className={label} htmlFor="cd-channel">Channel</label>
            <select id="cd-channel" className={input} value={channelId} onChange={(e) => setChannelId(e.target.value)}>
              <option value="">Pick a channel…</option>
              {data.channels.map((c) => <option key={c.id} value={c.id}>#{c.name}{c.category ? ` (${c.category})` : ''}</option>)}
            </select>
            <button type="button" onClick={post} disabled={busy || !channelId || !picked.length} className="btn-primary rounded-xl !py-2 text-sm mt-3">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />} Post countdown
            </button>
            <p className="text-xs text-gray-500 mt-2">Posting the same items again replaces their old card and keeps everyone who&apos;s waiting.</p>
          </div>
        </div>
      )}
      {msg && <p className="text-sm text-gray-300 mt-3 flex gap-2"><CheckCircle2 className="w-4 h-4 text-orange-300" />{msg}</p>}
      {err && <p className="text-sm text-red-300 mt-3 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{err}</p>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Discounts
// ---------------------------------------------------------------------------

type DiscountForm = {
  mode: 'codePercent' | 'codeAmount' | 'codeShipping' | 'autoPercent' | 'autoAmount' | 'autoShipping';
  code: string; title: string; value: string; productIds: string[]; minSubtotal: string; usageLimit: string;
  oncePerCustomer: boolean; singleUse: boolean; startsAt: string; endsAt: string;
};

// Strong random code: crypto-random, no look-alike characters (0/O, 1/I/L).
// 10 random chars from 31 = ~50 bits, far beyond guessing at checkout.
function randomCode() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return 'BEAST-' + Array.from(bytes, (b) => abc[b % abc.length]).join('');
}
const blankForm = (): DiscountForm => ({
  mode: 'codePercent', code: '', title: '', value: '10', productIds: [], minSubtotal: '', usageLimit: '',
  oncePerCustomer: false, singleUse: false, startsAt: '', endsAt: '',
});
const MODES: { id: DiscountForm['mode']; label: string; hint: string }[] = [
  { id: 'codePercent', label: 'Code · % off', hint: 'Customers type a code at checkout.' },
  { id: 'codeAmount', label: 'Code · amount off', hint: 'A fixed amount off the order with a code.' },
  { id: 'codeShipping', label: 'Code · free shipping', hint: 'Free shipping with a code.' },
  { id: 'autoPercent', label: 'Automatic · % off', hint: 'Applies at checkout by itself, no code.' },
  { id: 'autoAmount', label: 'Automatic · amount off', hint: 'Fixed amount off, no code.' },
  { id: 'autoShipping', label: 'Automatic · free shipping', hint: 'Free shipping for everyone, no code.' },
];

function DiscountsSection({ call, status }: { call: Call; status: Status }) {
  const [list, setList] = useState<Discount[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<DiscountForm>(blankForm);
  const [showForm, setShowForm] = useState(false);
  const [msg, setMsg] = useState('');
  const currency = status.currency ?? 'USD';

  const load = useCallback(async () => {
    setErr('');
    try { setList((await call<{ discounts: Discount[] }>('/discounts')).discounts); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not load discounts.'); setList([]); }
  }, [call]);
  useEffect(() => { load(); call<{ products: Product[] }>('/products').then((d) => setProducts(d.products)).catch(() => {}); }, [load, call]);

  const isCode = form.mode.startsWith('code');
  const isShipping = form.mode.endsWith('Shipping');
  const isPercent = form.mode.endsWith('Percent');

  const create = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      await call('/discounts', {
        method: 'POST', body: JSON.stringify({
          kind: isCode ? 'code' : 'automatic', type: isShipping ? 'freeShipping' : 'basic',
          code: form.code, title: form.title,
          percentage: isPercent ? Number(form.value) : undefined,
          amount: !isPercent && !isShipping ? Number(form.value) : undefined,
          productIds: form.productIds, minSubtotal: form.minSubtotal || undefined,
          usageLimit: form.usageLimit || undefined, oncePerCustomer: form.oncePerCustomer, singleUse: form.singleUse,
          startsAt: fromLocalInput(form.startsAt), endsAt: fromLocalInput(form.endsAt),
        }),
      });
      setMsg(isCode ? `Code ${form.code.toUpperCase()} is ready to share.` : 'Automatic discount created.');
      setForm(blankForm());
      setShowForm(false);
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not create the discount.'); }
    finally { setBusy(false); }
  };

  const action = async (d: Discount, what: 'activate' | 'deactivate' | 'delete') => {
    if (what === 'delete' && !window.confirm(`Delete "${d.title}"? This can't be undone.`)) return;
    setBusy(true); setErr('');
    try {
      const path = `/discounts/${d.id.replace('gid://shopify/', '')}${what === 'delete' ? '' : `/${what}`}`;
      await call(path, { method: what === 'delete' ? 'DELETE' : 'POST' });
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed.'); }
    finally { setBusy(false); }
  };

  const describe = (d: Discount) => {
    const what = d.type === 'freeShipping' ? 'Free shipping'
      : d.percentage !== null ? `${Math.round(d.percentage * 100)}% off`
      : d.amount ? `${money(d.amount.amount, d.amount.currencyCode)} off` : d.type === 'bxgy' ? 'Buy X get Y' : 'Discount';
    const on = d.appliesTo && d.appliesTo !== 'Everything' ? ` ${d.appliesTo}` : d.type === 'freeShipping' ? '' : ' everything';
    const min = d.minSubtotal ? ` · orders over ${money(d.minSubtotal.amount, d.minSubtotal.currencyCode)}` : '';
    return `${what}${on}${min}`;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-gray-400 flex-1 min-w-[16rem]">
          Discount codes and automatic discounts apply at Shopify checkout. For a price cut people see on the site, use <span className="text-white">Quick sale</span> on a product instead.
        </p>
        <button type="button" onClick={() => setShowForm((s) => !s)} className="btn-primary rounded-xl !py-2 text-sm"><Plus className="w-4 h-4" /> New discount</button>
      </div>
      {msg && <p className="text-sm text-gray-300 flex gap-2"><CheckCircle2 className="w-4 h-4 text-orange-300" />{msg}</p>}
      {err && <p className="text-sm text-red-300 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{err}</p>}

      {showForm && (
        <Card title="New discount" icon={<Percent className="w-4 h-4" />}>
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-2 mb-5">
            {MODES.map((m) => (
              <button key={m.id} type="button" onClick={() => setForm({ ...form, mode: m.id })} aria-pressed={form.mode === m.id}
                className={`text-left rounded-xl border p-3 transition-colors ${form.mode === m.id ? 'border-orange-400/60 bg-orange-500/10' : 'border-white/10 hover:border-white/20'}`}>
                <p className="text-sm font-semibold text-white">{m.label}</p>
                <p className="text-xs text-gray-400 mt-0.5">{m.hint}</p>
              </button>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {isCode ? (
              <div>
                <label className={label} htmlFor="d-code">Code</label>
                <div className="flex gap-2">
                  <input id="d-code" className={`${input} uppercase`} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/\s/g, '') })} placeholder="BEAST20" />
                  <button type="button" className="btn-secondary rounded-xl !px-3 text-xs" onClick={() => setForm({ ...form, code: randomCode() })} title="Make a long, unguessable code">Random</button>
                </div>
              </div>
            ) : (
              <div>
                <label className={label} htmlFor="d-title">Name (shown at checkout)</label>
                <input id="d-title" className={input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Launch week sale" />
              </div>
            )}
            {!isShipping && (
              <div>
                <label className={label} htmlFor="d-value">{isPercent ? 'Percent off' : `Amount off (${currency})`}</label>
                <input id="d-value" className={input} inputMode="decimal" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
              </div>
            )}
            <div>
              <label className={label} htmlFor="d-min">Minimum order (optional, {currency})</label>
              <input id="d-min" className={input} inputMode="decimal" value={form.minSubtotal} onChange={(e) => setForm({ ...form, minSubtotal: e.target.value })} placeholder="None" />
            </div>
            {!isShipping && (
              <div className="sm:col-span-2 xl:col-span-3">
                <label className={label}>Applies to</label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setForm({ ...form, productIds: [] })} aria-pressed={form.productIds.length === 0}
                    className={`px-3 py-1.5 rounded-lg text-sm border ${form.productIds.length === 0 ? 'border-orange-400/60 bg-orange-500/10 text-white' : 'border-white/10 text-gray-400'}`}>Everything</button>
                  {products.map((p) => {
                    const on = form.productIds.includes(p.id);
                    return (
                      <button key={p.id} type="button" aria-pressed={on}
                        onClick={() => setForm({ ...form, productIds: on ? form.productIds.filter((x) => x !== p.id) : [...form.productIds, p.id] })}
                        className={`px-3 py-1.5 rounded-lg text-sm border ${on ? 'border-orange-400/60 bg-orange-500/10 text-white' : 'border-white/10 text-gray-400 hover:text-white'}`}>{p.title}</button>
                    );
                  })}
                </div>
              </div>
            )}
            {isCode && (
              <>
                <div>
                  <label className={label} htmlFor="d-limit">Total uses (optional)</label>
                  <input id="d-limit" className={input} inputMode="numeric" value={form.usageLimit} onChange={(e) => setForm({ ...form, usageLimit: e.target.value })} placeholder="Unlimited" />
                </div>
                <label className="flex items-center gap-2.5 text-sm text-gray-300 self-end pb-2.5">
                  <input type="checkbox" className="w-4 h-4 accent-orange-500" checked={form.oncePerCustomer} onChange={(e) => setForm({ ...form, oncePerCustomer: e.target.checked })} />
                  Once per customer
                </label>
                <label className="flex items-start gap-2.5 text-sm text-gray-300 sm:col-span-2 xl:col-span-3">
                  <input type="checkbox" className="w-4 h-4 mt-0.5 accent-orange-500" checked={form.singleUse}
                    onChange={(e) => setForm({ ...form, singleUse: e.target.checked, code: e.target.checked && form.code.length < 10 ? randomCode() : form.code })} />
                  <span>Single use: works for one order only, then it's dead. Good for prizes and giveaways (gets a long random code).</span>
                </label>
              </>
            )}
            <div>
              <label className={label} htmlFor="d-start">Starts (optional, default now)</label>
              <input id="d-start" type="datetime-local" className={input} value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
            </div>
            <div>
              <label className={label} htmlFor="d-end">Ends (optional)</label>
              <input id="d-end" type="datetime-local" className={input} value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} />
            </div>
          </div>
          <div className="flex gap-2 mt-5">
            <button type="button" onClick={create} disabled={busy} className="btn-primary rounded-xl !py-2 text-sm">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Create</button>
            <button type="button" onClick={() => setShowForm(false)} className="btn-secondary rounded-xl !py-2 text-sm">Cancel</button>
          </div>
        </Card>
      )}

      {list === null ? (
        <div className="glass rounded-2xl p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-orange-300" /></div>
      ) : list.length === 0 ? (
        <Card><p className="text-sm text-gray-400">No discounts yet.</p></Card>
      ) : (
        <div className="flex flex-col gap-3">
          {list.map((d) => (
            <div key={d.id} className="glass rounded-2xl p-4 sm:p-5 flex flex-wrap items-center gap-4">
              <div className="flex-1 min-w-[14rem]">
                <div className="flex flex-wrap items-center gap-2">
                  {d.code ? (
                    <button type="button" onClick={() => navigator.clipboard?.writeText(d.code!)} title="Copy code"
                      className="font-mono font-bold text-white bg-white/10 rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5 hover:bg-white/15">
                      {d.code} <Copy className="w-3.5 h-3.5 text-gray-400" />
                    </button>
                  ) : <span className="text-white font-semibold">{d.title}</span>}
                  <Pill tone={d.status === 'ACTIVE' ? 'good' : d.status === 'SCHEDULED' ? 'warn' : 'muted'}>
                    {d.status === 'ACTIVE' ? 'Active' : d.status === 'SCHEDULED' ? 'Scheduled' : 'Ended'}
                  </Pill>
                  <Pill tone="muted">{d.kind === 'code' ? 'Code' : 'Automatic'}</Pill>
                </div>
                <p className="text-sm text-gray-300 mt-1.5">{describe(d)}</p>
                <p className="text-xs text-gray-500 mt-1">
                  Used {d.used}{d.usageLimit ? ` of ${d.usageLimit}` : ''} time{d.used === 1 ? '' : 's'} · from {when(d.startsAt)}{d.endsAt ? ` to ${when(d.endsAt)}` : ''}
                </p>
              </div>
              {d.status === 'ACTIVE' ? (
                <button type="button" disabled={busy} onClick={() => action(d, 'deactivate')} className="btn-secondary rounded-xl !py-2 text-sm"><Power className="w-4 h-4" /> End now</button>
              ) : d.status === 'EXPIRED' ? (
                <button type="button" disabled={busy} onClick={() => action(d, 'activate')} className="btn-secondary rounded-xl !py-2 text-sm"><Power className="w-4 h-4" /> Turn back on</button>
              ) : null}
              <button type="button" disabled={busy} onClick={() => action(d, 'delete')} className="btn-secondary rounded-xl !py-2 !px-3 text-sm" aria-label={`Delete ${d.title}`}><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

const PAYMENT: Record<string, string> = { PAID: 'Paid', PENDING: 'Payment pending', AUTHORIZED: 'Authorised', REFUNDED: 'Refunded', PARTIALLY_REFUNDED: 'Part refunded', VOIDED: 'Voided', PARTIALLY_PAID: 'Part paid', EXPIRED: 'Expired' };
const FULFIL: Record<string, string> = { FULFILLED: 'Shipped', UNFULFILLED: 'Not shipped yet', PARTIALLY_FULFILLED: 'Part shipped', IN_PROGRESS: 'Being made', ON_HOLD: 'On hold', SCHEDULED: 'Scheduled', RESTOCKED: 'Restocked', PENDING_FULFILLMENT: 'Pending', OPEN: 'Open' };

function OrdersSection({ call, status }: { call: Call; status: Status }) {
  const [data, setData] = useState<{ orders: Order[]; last30: { count: number; items: number; revenue: Record<string, number> } } | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    setErr('');
    try { setData(await call('/orders')); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not load orders.'); }
  }, [call]);
  useEffect(() => { load(); }, [load]);

  const revenue = useMemo(() => Object.entries(data?.last30.revenue ?? {}), [data]);
  // Who ordered: the TrueBeast account with that order email, if there is one.
  const [accounts, setAccounts] = useState<Record<string, OrderAccount> | null>(null);
  useEffect(() => {
    const emails = [...new Set((data?.orders ?? []).map((o) => o.email).filter(Boolean) as string[])];
    if (!emails.length) return;
    FirebaseDB.accountsByEmail(emails).then(setAccounts).catch(() => setAccounts({}));
  }, [data]);

  return (
    <div className="flex flex-col gap-4">
      {err && <p className="text-sm text-red-300 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{err}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card><p className="text-sm text-gray-400">Paid orders (30 days)</p><p className="font-display text-4xl text-white mt-1">{data ? data.last30.count : '–'}</p></Card>
        <Card><p className="text-sm text-gray-400">Items sold (30 days)</p><p className="font-display text-4xl text-white mt-1">{data ? data.last30.items : '–'}</p></Card>
        <Card><p className="text-sm text-gray-400">Revenue (30 days)</p><p className="font-display normal-case text-4xl text-white mt-1">{revenue.length ? revenue.map(([c, v]) => money(v, c)).join(' + ') : money(0, status.currency)}</p></Card>
      </div>
      <Card title="Recent orders" icon={<Receipt className="w-4 h-4" />}
        action={status.adminUrl && <a href={`${status.adminUrl}/orders`} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-orange-300 hover:text-orange-200 inline-flex items-center gap-1.5">All orders in Shopify <ExternalLink className="w-3.5 h-3.5" /></a>}>
        {!data ? <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-orange-300" /></div>
          : data.orders.length === 0 ? <p className="text-sm text-gray-400">No orders in the last 30 days yet.</p>
          : (
            <div className="flex flex-col">
              {data.orders.map((o) => (
                <div key={o.id} className="py-3 border-b border-white/10 last:border-0 px-2 -mx-2">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                  <span className="font-mono text-white font-semibold w-16">{o.name}</span>
                  <Buyer email={o.email} account={o.email ? accounts?.[o.email] : undefined} loading={!accounts && !!o.email} />
                  <span className="text-sm text-gray-300 flex-1 min-w-[12rem] truncate">{o.lines.join(', ')}</span>
                  <span className="text-xs text-gray-400">{when(o.createdAt)}</span>
                  <Pill tone={o.cancelled ? 'bad' : o.payment === 'PAID' ? 'good' : 'muted'}>{o.cancelled ? 'Cancelled' : PAYMENT[o.payment] ?? o.payment}</Pill>
                  {!o.cancelled && <Pill tone={o.fulfillment === 'FULFILLED' ? 'good' : 'warn'}>{FULFIL[o.fulfillment] ?? o.fulfillment}</Pill>}
                  <span className="text-white font-semibold tabular-nums w-24 text-right">{o.total ? money(o.total.amount, o.total.currencyCode) : ''}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-2 sm:pl-[5.25rem]">
                  <span className="text-xs text-gray-400 inline-flex items-center gap-1.5 mr-auto min-w-0">
                    <Truck className="w-3.5 h-3.5 shrink-0" />
                    {o.tracking?.length
                      ? o.tracking.map((t, i) => (
                        <span key={i} className="inline-flex items-center gap-1">
                          {t.company && <span className="text-gray-500">{t.company}</span>}
                          <span className="font-mono text-gray-200 select-all">{t.number || 'No number'}</span>
                          {t.number && <button type="button" title="Copy tracking number" onClick={() => navigator.clipboard?.writeText(t.number)} className="text-gray-500 hover:text-white"><Copy className="w-3.5 h-3.5" /></button>}
                        </span>))
                      : o.cancelled ? 'Cancelled' : 'No tracking number yet'}
                  </span>
                  <Link to={`/admin/orders/${o.name.replace(/^#/, '')}`} className="text-xs font-semibold text-violet-200 hover:text-white inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-500/15 border border-violet-400/30">
                    <Eye className="w-3.5 h-3.5" /> Customer view
                  </Link>
                  <Link to={`/admin/orders/${o.name.replace(/^#/, '')}/receipt`} className="text-xs font-semibold text-gray-300 hover:text-white inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10">
                    <Receipt className="w-3.5 h-3.5" /> Receipt
                  </Link>
                  {status.adminUrl && (
                    <a href={`${status.adminUrl}/orders/${numericId(o.id)}`} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-gray-300 hover:text-white inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10">
                      Shopify <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
                </div>
              ))}
            </div>
          )}
      </Card>
    </div>
  );
}

function Buyer({ email, account, loading }: { email?: string; account?: OrderAccount; loading: boolean }) {
  if (!email) return <span className="text-sm text-gray-500 w-56">No email</span>;
  const initial = (account?.name || email).trim().charAt(0).toUpperCase();
  return (
    <span className="flex items-center gap-2.5 w-56 min-w-0" title={email}>
      {account?.photo
        ? <img src={account.photo} alt="" className="w-8 h-8 rounded-full object-cover shrink-0" />
        : <span className={`w-8 h-8 rounded-full grid place-items-center text-xs font-bold shrink-0 ${account ? 'bg-orange-500/20 text-orange-200' : 'bg-white/5 text-gray-500'}`}>{initial}</span>}
      <span className="min-w-0">
        <span className="block text-sm text-white truncate">{account ? (account.name || email.split('@')[0]) : email}</span>
        <span className="block text-xs text-gray-500 truncate">
          {loading ? 'Checking…' : account ? `TrueBeast account${account.verified ? '' : ' (email not confirmed)'} · ${email}` : 'No account (guest checkout)'}
        </span>
      </span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Setup (connected) + first-time guide
// ---------------------------------------------------------------------------

function SetupSection({ call, status, onChanged }: { call: Call; status: Status; onChanged: (s: Status) => void }) {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const save = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true); setErr(''); setMsg('');
    try { onChanged({ ...(await call<Status>('/settings', { method: 'POST', body: JSON.stringify(body) })), canConnect: status.canConnect }); setMsg(ok); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Failed.'); }
    finally { setBusy(false); }
  };
  const disconnect = async () => {
    if (!window.confirm('Disconnect the store? The merch page will show "coming soon" until you connect again.')) return;
    setBusy(true);
    try { onChanged({ ...(await call<Status>('/disconnect', { method: 'POST' })), canConnect: status.canConnect }); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Failed.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid xl:grid-cols-2 gap-5 items-start">
      <Card title="Connection" icon={<Settings2 className="w-4 h-4" />}>
        <dl className="grid grid-cols-[9rem_1fr] gap-y-2 text-sm">
          <dt className="text-gray-400">Store</dt><dd className="text-white">{status.name} <span className="text-gray-500">({status.domain})</span></dd>
          <dt className="text-gray-400">Plan</dt><dd className="text-white">{status.plan?.publicDisplayName ?? 'Unknown'}</dd>
          <dt className="text-gray-400">Currency</dt><dd className="text-white">{status.currency}</dd>
          <dt className="text-gray-400">Website token</dt><dd className="text-white">{status.storefrontToken ? 'Added' : <span className="text-orange-300">Missing</span>}</dd>
        </dl>
        <div className="mt-5">
          <label className={label} htmlFor="pub">Which sales channel is the website?</label>
          <select id="pub" className={input} value={status.publicationId ?? ''} disabled={busy}
            onChange={(e) => save({ publicationId: e.target.value }, 'Saved. The "On website" switches use this channel.')}>
            <option value="">Pick one…</option>
            {status.publications?.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
          <p className="text-xs text-gray-500 mt-1.5">Pick your Headless storefront. Products switched "On website" are published to it.</p>
        </div>
        {status.canConnect && (
          <div className="mt-5">
            <label className={label} htmlFor="sft">{status.storefrontToken ? 'Replace' : 'Add'} the Headless public access token</label>
            <div className="flex gap-2">
              <input id="sft" className={input} value={token} onChange={(e) => setToken(e.target.value)} placeholder="Public access token" />
              <button type="button" disabled={busy || !token.trim()} onClick={() => save({ storefrontToken: token }, 'Token saved. The merch page can load products now.')} className="btn-primary rounded-xl !py-2 text-sm shrink-0">Save</button>
            </div>
          </div>
        )}
        {msg && <p className="text-sm text-gray-300 mt-4 flex gap-2"><CheckCircle2 className="w-4 h-4 text-orange-300" />{msg}</p>}
        {err && <p className="text-sm text-red-300 mt-4">{err}</p>}
        {status.canConnect && !status.fromEnv && (
          <button type="button" onClick={disconnect} disabled={busy} className="text-sm text-gray-500 hover:text-red-300 mt-6">Disconnect the store</button>
        )}
      </Card>
      <Card title="Before you start selling" icon={<CheckCircle2 className="w-4 h-4" />}>
        <ReadyChecklist status={status} />
      </Card>
    </div>
  );
}

function ReadyChecklist({ status }: { status: Status }) {
  const a = status.adminUrl ?? 'https://admin.shopify.com';
  const items: [string, ReactNode][] = [
    ['Pick a Shopify plan', <>Shopify won&apos;t take orders on a trial. <a className="text-orange-300" href={`${a}/settings/plan`} target="_blank" rel="noopener noreferrer">Settings → Plan</a></>],
    ['Turn on payments', <>So you get paid. <a className="text-orange-300" href={`${a}/settings/payments`} target="_blank" rel="noopener noreferrer">Settings → Payments</a></>],
    ['Check shipping rates', <>TapStitch usually sets these up. <a className="text-orange-300" href={`${a}/settings/shipping`} target="_blank" rel="noopener noreferrer">Settings → Shipping</a></>],
    ['Remove the store password', <>If checkout asks for a password, turn it off in <a className="text-orange-300" href={`${a}/online_store/preferences`} target="_blank" rel="noopener noreferrer">Online Store → Preferences</a>.</>],
    ['Switch your products on', <>In the Products section here, flip <span className="text-white">On website</span>.</>],
    ['Test an order', <>Buy something yourself on truebeast.io/merch, then refund it in Shopify.</>],
  ];
  return (
    <ol className="flex flex-col gap-3">
      {items.map(([t, d], i) => (
        <li key={t} className="flex gap-3">
          <span className="w-6 h-6 rounded-full bg-orange-500/15 text-orange-300 text-xs font-bold flex items-center justify-center shrink-0">{i + 1}</span>
          <div><p className="text-white text-sm font-semibold">{t}</p><p className="text-sm text-gray-400">{d}</p></div>
        </li>
      ))}
    </ol>
  );
}

function Step({ n, title, children, done }: { n: number; title: string; children: ReactNode; done?: boolean }) {
  return (
    <li className="flex gap-4">
      <span className={`w-8 h-8 rounded-full text-sm font-bold flex items-center justify-center shrink-0 ${done ? 'bg-orange-500 text-[#1a0c08]' : 'bg-orange-500/15 text-orange-300'}`}>
        {done ? <CheckCircle2 className="w-4 h-4" /> : n}
      </span>
      <div className="flex-1 min-w-0 pb-2">
        <p className="text-white font-semibold">{title}</p>
        <div className="text-sm text-gray-300 mt-1.5 leading-relaxed space-y-2">{children}</div>
      </div>
    </li>
  );
}

function SetupGuide({ status, call, onDone }: { status: Status; call: Call; onDone: (s: Status) => void }) {
  const [shop, setShop] = useState(status.shop ?? 'bxgfwb-4s');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [storefrontToken, setStorefrontToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const scopes = status.neededScopes.join(',');
  const adminUrl = `https://admin.shopify.com/store/${shop || 'bxgfwb-4s'}`;

  const connect = async () => {
    setBusy(true); setErr('');
    try { onDone({ ...(await call<Status>('/connect', { method: 'POST', body: JSON.stringify({ shop, clientId, clientSecret, storefrontToken }) })), canConnect: true }); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not connect.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid xl:grid-cols-[1.4fr_1fr] gap-5 items-start">
      <Card title="Connect your Shopify store" icon={<Settings2 className="w-4 h-4" />}>
        {status.connected && status.error && (
          <p className="text-sm text-red-300 mb-5 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{status.error}</p>
        )}
        <p className="text-sm text-gray-400 mb-6">About 10 minutes, once. Do it on a computer, signed in to Shopify with the account that owns the store.</p>
        <ol className="flex flex-col gap-5">
          <Step n={1} title="Add the Headless channel (lets the website show products)">
            <p>Open <a className="text-orange-300 font-semibold" href="https://apps.shopify.com/headless" target="_blank" rel="noopener noreferrer">Headless on the Shopify App Store <ExternalLink className="w-3 h-3 inline" /></a> and click <b>Install</b>. It&apos;s free and made by Shopify.</p>
            <p>In your Shopify admin, go to <b>Sales channels → Headless</b>, click <b>Create storefront</b>, then open it and go to <b>Storefront API</b>. Copy the <b>Public access token</b> into box C below.</p>
          </Step>
          <Step n={2} title="Make an app so this panel can manage the store">
            <p>Go to the <a className="text-orange-300 font-semibold" href="https://dev.shopify.com/dashboard" target="_blank" rel="noopener noreferrer">Shopify Dev Dashboard <ExternalLink className="w-3 h-3 inline" /></a> (sign in with the same account) and click <b>Create app</b>. Name it <b>TrueBeast Website</b>.</p>
            <p>In the app&apos;s version settings, find <b>Access scopes</b> and paste this list, then click <b>Release</b>:</p>
            <div className="flex gap-2 items-start">
              <code className="flex-1 min-w-0 block bg-black/30 rounded-lg px-3 py-2 text-xs text-gray-200 break-all">{scopes}</code>
              <button type="button" className="btn-secondary rounded-lg !px-2.5 !py-1.5 text-xs shrink-0"
                onClick={() => { navigator.clipboard?.writeText(scopes); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p>Click <b>Install app</b> and pick your store (<b>{shop || 'bxgfwb-4s'}</b>). Then open the app&apos;s <b>Settings</b> and copy the <b>Client ID</b> and <b>Client secret</b> into boxes A and B.</p>
          </Step>
          <Step n={3} title="Paste them here and connect">
            <p>The secret is stored only on the bot server. It&apos;s never shown again or sent to anyone&apos;s browser.</p>
          </Step>
        </ol>
      </Card>

      <Card title="Your details" icon={<Package className="w-4 h-4" />}>
        {!status.canConnect ? (
          <p className="text-sm text-gray-400">Only Kiernen can connect the store. Ask Kiernen to finish this step.</p>
        ) : (
          <div className="flex flex-col gap-4">
            <div>
              <label className={label} htmlFor="s-shop">Store name</label>
              <div className="flex items-center gap-2">
                <input id="s-shop" className={input} value={shop} onChange={(e) => setShop(e.target.value)} />
                <span className="text-sm text-gray-500 shrink-0">.myshopify.com</span>
              </div>
            </div>
            <div>
              <label className={label} htmlFor="s-id">A · Client ID</label>
              <input id="s-id" className={input} value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" />
            </div>
            <div>
              <label className={label} htmlFor="s-secret">B · Client secret</label>
              <input id="s-secret" type="password" className={input} value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="new-password" />
            </div>
            <div>
              <label className={label} htmlFor="s-sft">C · Headless public access token</label>
              <input id="s-sft" className={input} value={storefrontToken} onChange={(e) => setStorefrontToken(e.target.value)} autoComplete="off" />
            </div>
            {err && <p className="text-sm text-red-300 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{err}</p>}
            <button type="button" onClick={connect} disabled={busy || !shop || !clientId || !clientSecret} className="btn-primary rounded-xl">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Connect store
            </button>
            <a href={adminUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-gray-400 hover:text-white inline-flex items-center gap-1.5">Open your Shopify admin <ExternalLink className="w-3.5 h-3.5" /></a>
          </div>
        )}
      </Card>
    </div>
  );
}
