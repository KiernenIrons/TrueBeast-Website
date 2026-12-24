import { useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, CheckCircle2, Loader2, Plus, Trash2 } from 'lucide-react';

// Admin → Store → Orders → Delivery times. Buyers see "Estimated delivery: Jan 6 – Jan 13" on their
// orders (discord-bot/shop.js deliveryEstimate): order date + the slowest item's making time +
// the shipping method's time. Copy the numbers from TapStitch's order page.

type Call = <T>(path: string, init?: RequestInit) => Promise<T>;
interface Settings { methods: { name: string; min: number; max: number }[]; production: Record<string, [number, number]>; defaultProduction: [number, number] }
interface P { handle: string; title: string; image: string | null }

const box = 'w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-sm text-white text-center focus:outline-none focus:border-orange-400/60';

function Range({ v, onChange, placeholder }: { v: [string, string]; onChange: (v: [string, string]) => void; placeholder?: [string, string] }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-gray-400">
      <input inputMode="numeric" className={box} value={v[0]} placeholder={placeholder?.[0]} onChange={(e) => onChange([e.target.value, v[1]])} aria-label="From days" />
      to
      <input inputMode="numeric" className={box} value={v[1]} placeholder={placeholder?.[1]} onChange={(e) => onChange([v[0], e.target.value])} aria-label="To days" />
      days
    </span>
  );
}

export default function DeliveryTimes({ call }: { call: Call }) {
  const [products, setProducts] = useState<P[] | null>(null);
  const [methods, setMethods] = useState<{ name: string; r: [string, string] }[]>([]);
  const [prod, setProd] = useState<Record<string, [string, string]>>({});
  const [def, setDef] = useState<[string, string]>(['', '']);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [loaded, setLoaded] = useState(false);

  const take = (s: Settings) => {
    setMethods(s.methods.map((m) => ({ name: m.name, r: [String(m.min), String(m.max)] })));
    setProd(Object.fromEntries(Object.entries(s.production).map(([h, a]) => [h, [String(a[0]), String(a[1])]])));
    setDef([String(s.defaultProduction[0]), String(s.defaultProduction[1])]);
    setLoaded(true);
  };
  useEffect(() => {
    call<Settings>('/delivery').then(take).catch((e) => setErr(e.message));
    call<{ products: P[] }>('/products').then((d) => setProducts(d.products)).catch(() => setProducts([]));
  }, [call]);

  const save = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const production: Record<string, [number, number]> = {};
      for (const [h, r] of Object.entries(prod)) if (r[0].trim() || r[1].trim()) production[h] = [Number(r[0]), Number(r[1] || r[0])];
      take(await call<Settings>('/delivery', { method: 'POST', body: JSON.stringify({
        methods: methods.map((m) => ({ name: m.name, min: Number(m.r[0]), max: Number(m.r[1] || m.r[0]) })),
        production, defaultProduction: [Number(def[0]), Number(def[1] || def[0])],
      }) }));
      setMsg('Saved. Buyers see the new dates the next time they open their orders.');
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save.'); }
    finally { setBusy(false); }
  };

  return (
    <section className="glass rounded-2xl p-5 sm:p-6">
      <h3 className="flex items-center gap-2 text-white font-semibold mb-1"><CalendarDays className="w-4 h-4 text-orange-300" /> Delivery times</h3>
      <p className="text-sm text-gray-400 mb-4 max-w-3xl">
        Buyers see an estimated delivery date on each order: the order date, plus the slowest item&apos;s making time, plus the shipping time.
        Once it ships, it counts from the ship date (or uses the carrier&apos;s date). Copy the days from TapStitch&apos;s order page.
      </p>
      {!loaded ? <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-orange-300" /></div> : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <p className="text-xs font-semibold text-gray-400 mb-2">Shipping time</p>
            <div className="space-y-2">
              {methods.map((m, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <input className="flex-1 min-w-[9rem] bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-orange-400/60"
                    value={m.name} onChange={(e) => setMethods(methods.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Shipping method name" />
                  <Range v={m.r} onChange={(r) => setMethods(methods.map((x, j) => (j === i ? { ...x, r } : x)))} />
                  <button type="button" onClick={() => setMethods(methods.filter((_, j) => j !== i))} disabled={methods.length < 2} className="text-gray-500 hover:text-red-300 disabled:opacity-30" aria-label="Remove"><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
            </div>
            <button type="button" onClick={() => setMethods([...methods, { name: '', r: ['', ''] }])} className="mt-2 text-sm text-orange-300 hover:text-orange-200 inline-flex items-center gap-1"><Plus className="w-4 h-4" /> Add a method</button>
            <p className="text-xs text-gray-500 mt-2">Matched by name against the order&apos;s shipping method (&quot;Special Line&quot; matches &quot;Special Line (0.56 kg…)&quot;). Orders that match none use the first one.</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-400 mb-2">Making time</p>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className="flex-1 min-w-[9rem] text-sm text-white">Any item not listed</span>
              <Range v={def} onChange={setDef} />
            </div>
            {products === null ? <Loader2 className="w-4 h-4 animate-spin text-orange-300" /> : (
              <div className="space-y-2">
                {products.map((p) => (
                  <div key={p.handle} className="flex flex-wrap items-center gap-2">
                    {p.image ? <img src={p.image} alt="" className="w-8 h-8 rounded object-cover" /> : <div className="w-8 h-8 rounded bg-white/5" />}
                    <span className="flex-1 min-w-[8rem] text-sm text-gray-200 truncate" title={p.handle}>{p.title}</span>
                    <Range v={prod[p.handle] ?? ['', '']} placeholder={def} onChange={(r) => setProd({ ...prod, [p.handle]: r })} />
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs text-gray-500 mt-2">Leave an item empty to use the default.</p>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 mt-5">
        <button type="button" onClick={save} disabled={busy || !loaded} className="btn-primary rounded-xl">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save delivery times</button>
        {(msg || err) && (
          <span className={`text-sm flex gap-2 ${err ? 'text-red-300' : 'text-gray-300'}`}>
            {err ? <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> : <CheckCircle2 className="w-4 h-4 text-orange-300" />}{err || msg}
          </span>
        )}
      </div>
    </section>
  );
}
