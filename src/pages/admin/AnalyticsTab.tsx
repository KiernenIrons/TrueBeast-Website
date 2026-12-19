import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  RefreshCw, Users, Eye, MousePointerClick, Timer, LogOut as BounceIcon, UserPlus, ShoppingBag, ShoppingCart,
  CreditCard, Activity, AlertTriangle, ArrowUpRight, ArrowDownRight, Loader2, Info,
} from 'lucide-react';
import {
  loadAnalytics, mergeStats, utcDay, addDays, groupPages, FEATURES, type DayStats, type RawEvent, type Counts,
} from '@/lib/analyticsData';
import { isAnalyticsOptedOut, setAnalyticsOptOut } from '@/lib/analytics';

// ---------------------------------------------------------------------------
// Periods
// ---------------------------------------------------------------------------

type PeriodId = 'today' | '7d' | '30d' | '90d' | '365d' | 'all';
const PERIODS: { id: PeriodId; label: string; days: number | null; compare: boolean }[] = [
  { id: 'today', label: 'Today', days: 1, compare: false },
  { id: '7d', label: '7 days', days: 7, compare: true },
  { id: '30d', label: '30 days', days: 30, compare: true },
  { id: '90d', label: '90 days', days: 90, compare: true },
  { id: '365d', label: '12 months', days: 365, compare: false },
  { id: 'all', label: 'All time', days: null, compare: false },
];
const PERIOD_KEY = 'tb_admin_analytics_period';

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const nf = new Intl.NumberFormat();
const fmt = (n: number) => nf.format(Math.round(n));
function fmtDuration(sec: number): string {
  if (!sec || !Number.isFinite(sec)) return '0s';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return m ? `${m}m ${s.toString().padStart(2, '0')}s` : `${s}s`;
}
function pct(a: number, b: number): string {
  return b ? `${Math.round((a / b) * 100)}%` : '–';
}
function money(amount: number, currency: string): string {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount); }
  catch { return `${amount.toFixed(2)} ${currency}`; }
}
const regionNames = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
function countryLabel(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return code;
  const flag = String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  return `${flag}  ${regionNames?.of(code) ?? code}`;
}
function shortDay(day: string, withYear = false): string {
  return new Date(day + 'T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
}
function timeAgo(ts: string): string {
  const mins = Math.floor((Date.now() - new Date(ts).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m ago`;
}
function sorted(map: Counts | undefined): [string, number][] {
  return Object.entries(map || {}).sort((a, b) => b[1] - a[1]);
}

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------

function Panel({ title, icon, children, action, className = '' }: { title: string; icon?: ReactNode; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <section className={`glass rounded-2xl p-5 sm:p-6 flex flex-col min-w-0 ${className}`}>
      <header className="flex items-center justify-between gap-3 mb-4">
        <h3 className="flex items-center gap-2 text-white font-semibold">
          {icon && <span className="text-orange-300">{icon}</span>}
          {title}
        </h3>
        {action}
      </header>
      {children}
    </section>
  );
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex flex-wrap rounded-xl border border-white/10 p-1 gap-1" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${value === o.id ? 'bg-orange-500 text-[#1a0c08]' : 'text-gray-400 hover:text-white'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A ranked list with a proportional bar behind each row. */
function BarList({ rows, empty = 'Nothing yet', format = fmt, extra, max = 8, labelFor }: {
  rows: [string, number][];
  empty?: string;
  format?: (n: number) => string;
  extra?: (key: string) => ReactNode;
  max?: number;
  labelFor?: (key: string) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <p className="text-sm text-gray-500 py-6 text-center">{empty}</p>;
  const top = rows[0][1] || 1;
  const shown = all ? rows : rows.slice(0, max);
  return (
    <div className="flex flex-col gap-1">
      {shown.map(([key, v]) => (
        <div key={key} className="relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm" title={`${key}: ${format(v)}`}>
          <span className="absolute inset-y-0 left-0 rounded-lg bg-orange-500/15" style={{ width: `${Math.max(2, (v / top) * 100)}%` }} aria-hidden />
          <span className="relative flex-1 min-w-0 truncate text-gray-200">{labelFor ? labelFor(key) : key}</span>
          {extra && <span className="relative text-xs text-gray-400 tabular-nums">{extra(key)}</span>}
          <span className="relative font-semibold text-white tabular-nums">{format(v)}</span>
        </div>
      ))}
      {rows.length > max && (
        <button type="button" onClick={() => setAll((a) => !a)} className="self-start mt-1 text-xs font-semibold text-orange-300 hover:text-orange-200">
          {all ? 'Show less' : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
}

function Tabbed({ tabs }: { tabs: { id: string; label: string; content: ReactNode }[] }) {
  const [tab, setTab] = useState(tabs[0].id);
  const current = tabs.find((t) => t.id === tab) ?? tabs[0];
  return (
    <>
      <div className="flex flex-wrap gap-1 mb-3 -mt-1">
        {tabs.map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)} aria-pressed={t.id === current.id}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${t.id === current.id ? 'bg-white/10 text-white' : 'text-gray-400 hover:text-white'}`}>
            {t.label}
          </button>
        ))}
      </div>
      {current.content}
    </>
  );
}

function Kpi({ icon, label, value, delta, invert, hint }: { icon: ReactNode; label: string; value: string; delta?: number | null; invert?: boolean; hint?: string }) {
  const good = delta === null || delta === undefined ? null : invert ? delta < 0 : delta > 0;
  return (
    <div className="glass rounded-2xl p-5 min-w-0" title={hint}>
      <div className="flex items-center gap-2 text-sm text-gray-400">
        <span className="text-orange-300">{icon}</span>
        {label}
      </div>
      <p className="font-display normal-case text-4xl text-white mt-2 leading-none tabular-nums">{value}</p>
      {delta !== null && delta !== undefined && Number.isFinite(delta) && (
        <p className={`mt-2 text-xs font-semibold inline-flex items-center gap-1 ${good ? 'text-orange-300' : 'text-gray-400'}`}>
          {delta >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
          {Math.abs(Math.round(delta))}% vs previous period
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Trend chart (single series: visitors; views + sessions in the tooltip)
// ---------------------------------------------------------------------------

type Bucket = { key: string; label: string; visitors: number; views: number; sessions: number };

function TrendChart({ buckets, unit }: { buckets: Bucket[]; unit: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000, H = 220, PAD_L = 36, PAD_B = 24, PAD_T = 10;
  const maxV = Math.max(1, ...buckets.map((b) => b.visitors));
  const niceMax = (() => { const p = Math.pow(10, Math.floor(Math.log10(maxV))); return Math.ceil(maxV / p) * p; })();
  const n = buckets.length || 1;
  const slot = (W - PAD_L) / n;
  const bw = Math.max(1, Math.min(28, slot - 2));
  const y = (v: number) => PAD_T + (H - PAD_T - PAD_B) * (1 - v / niceMax);
  const ticks = [0, niceMax / 2, niceMax];
  const labelEvery = Math.ceil(n / 10);
  const h = hover !== null ? buckets[hover] : null;

  return (
    <div className="relative text-orange-400">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[220px]" preserveAspectRatio="none" role="img"
        aria-label={`Visitors per ${unit}`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD_L} x2={W} y1={y(t)} y2={y(t)} stroke="currentColor" className="text-white/10" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
        {buckets.map((b, i) => {
          const x = PAD_L + i * slot + (slot - bw) / 2;
          const top = y(b.visitors);
          const height = H - PAD_B - top;
          return (
            <g key={b.key}>
              {height > 0 && (
                <path
                  d={`M${x},${H - PAD_B} V${top + Math.min(4, height)} Q${x},${top} ${x + Math.min(4, bw / 2)},${top} H${x + bw - Math.min(4, bw / 2)} Q${x + bw},${top} ${x + bw},${top + Math.min(4, height)} V${H - PAD_B} Z`}
                  fill="currentColor"
                  opacity={hover === null || hover === i ? 0.9 : 0.35}
                />
              )}
              <rect x={PAD_L + i * slot} y={0} width={slot} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
      </svg>
      {/* Axis labels in HTML so they don't stretch with the SVG */}
      <div className="absolute left-0 top-0 h-[220px] w-8 pointer-events-none text-[10px] text-gray-500">
        {ticks.map((t) => (
          <span key={t} className="absolute right-1 -translate-y-1/2 tabular-nums" style={{ top: `${(y(t) / H) * 100}%` }}>{fmt(t)}</span>
        ))}
      </div>
      <div className="relative h-5 text-[10px] text-gray-500 ml-[3.6%]">
        {buckets.map((b, i) => (i % labelEvery === 0 ? (
          <span key={b.key} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${((i + 0.5) / n) * 100}%` }}>{b.label}</span>
        ) : null))}
      </div>
      {h && hover !== null && (
        <div
          className="absolute top-2 z-10 pointer-events-none glass rounded-xl px-3 py-2 text-xs shadow-xl min-w-[150px]"
          style={{ left: `clamp(0px, calc(${((PAD_L + (hover + 0.5) * slot) / W) * 100}% - 75px), calc(100% - 160px))` }}
        >
          <p className="text-white font-semibold mb-1">{h.label}</p>
          <p className="flex justify-between gap-4 text-gray-300"><span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-current text-orange-400" />Visitors</span><span className="tabular-nums text-white">{fmt(h.visitors)}</span></p>
          <p className="flex justify-between gap-4 text-gray-400"><span>Page views</span><span className="tabular-nums">{fmt(h.views)}</span></p>
          <p className="flex justify-between gap-4 text-gray-400"><span>Visits</span><span className="tabular-nums">{fmt(h.sessions)}</span></p>
        </div>
      )}
      <table className="sr-only">
        <caption>Visitors per {unit}</caption>
        <thead><tr><th>{unit}</th><th>Visitors</th><th>Page views</th><th>Visits</th></tr></thead>
        <tbody>{buckets.map((b) => <tr key={b.key}><td>{b.label}</td><td>{b.visitors}</td><td>{b.views}</td><td>{b.sessions}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function HourChart({ hours }: { hours: number[] }) {
  // Stored in UTC; shift to the viewer's time zone (whole hours).
  const offset = Math.round(-new Date().getTimezoneOffset() / 60);
  const local = Array.from({ length: 24 }, (_, h) => hours[((h - offset) % 24 + 24) % 24] || 0);
  const max = Math.max(1, ...local);
  const peak = local.indexOf(Math.max(...local));
  const lbl = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' });
  return (
    <div>
      <div className="flex items-end gap-[3px] h-28 text-orange-400">
        {local.map((v, h) => (
          <div key={h} className="flex-1 h-full flex items-end" title={`${lbl(h)}: ${fmt(v)} page views`}>
            <div className="w-full rounded-t-[3px] bg-current" style={{ height: `${Math.max(v ? 3 : 0, (v / max) * 100)}%`, opacity: h === peak ? 1 : 0.55 }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-gray-500 mt-1.5">
        <span>{lbl(0)}</span><span>{lbl(6)}</span><span>{lbl(12)}</span><span>{lbl(18)}</span><span>{lbl(23)}</span>
      </div>
      {local.some(Boolean) && <p className="text-xs text-gray-400 mt-3">Busiest around <span className="text-white font-semibold">{lbl(peak)}</span> (your time).</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Live feed wording
// ---------------------------------------------------------------------------

function describe(e: RawEvent): string {
  const where = e.page || '/';
  switch (e.type) {
    case 'page_view': return `Viewed ${where}${e.ref ? ` (from ${e.ref})` : ''}`;
    case 'time_on_page': return `Spent ${fmtDuration(Number(e.seconds) || 0)} on ${where}`;
    case 'click': return `Clicked “${e.label}” on ${where}`;
    case 'outbound': return `Left for ${e.label}`;
    case 'sign_up': return `Created an account (${e.label})`;
    case 'sign_in': return `Signed in (${e.label})`;
    case 'ticket_submit': return `Sent a support ticket${e.label ? ` · ${e.label}` : ''}`;
    case 'ticket_reply': return 'Replied to a support ticket';
    case 'review_submit': return `Left a ${e.value}★ review`;
    case 'merch_view': return `Looked at ${e.title || e.item}`;
    case 'add_to_cart': return `Added ${e.value ?? 1} × ${e.item} to cart`;
    case 'checkout_start': return `Went to checkout (${money(Number(e.value) || 0, e.label || 'USD')})`;
    case 'order_track': return 'Tracked a parcel';
    case 'file_convert': return `Converted a file (${e.label || '?'})`;
    case 'yt_download': return `Downloaded from YouTube (${e.label || '?'})`;
    case 'puzzle_create': return `Made a puzzle (${e.label || '?'})`;
    case 'puzzle_finish': return 'Finished a puzzle';
    case 'meet_create': return 'Made a Meet schedule';
    case 'deck_setup': return 'Set up a Deck on a PC';
    case 'deck_pair': return `Paired a Deck device (${e.label || '?'})`;
    case 'twitch_connect': return `Twitch connect: ${e.label || '?'}`;
    case 'js_error': return `Error: ${e.label}`;
    default: return `${e.type} on ${where}`;
  }
}

const FRIENDLY_EVENTS: Record<string, string> = {
  sign_up: 'New accounts', sign_in: 'Sign-ins', ticket_submit: 'Support tickets sent', ticket_reply: 'Ticket replies from visitors',
  review_submit: 'Reviews left', order_track: 'Parcel tracking lookups', merch_view: 'Product views', add_to_cart: 'Added to cart',
  checkout_start: 'Checkouts started', js_error: 'Errors on the site',
};

// ---------------------------------------------------------------------------
// Tab
// ---------------------------------------------------------------------------

export default function AnalyticsTab() {
  const [period, setPeriod] = useState<PeriodId>(() => (localStorage.getItem(PERIOD_KEY) as PeriodId) || '30d');
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ days: DayStats[]; today: RawEvent[]; saveError?: string; firstDay: string | null } | null>(null);
  const [optedOut, setOptedOut] = useState(isAnalyticsOptedOut);
  const [, setTick] = useState(0);

  const cfg = PERIODS.find((p) => p.id === period) ?? PERIODS[2];

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const today = utcDay();
      const span = cfg.days ? cfg.days * (cfg.compare ? 2 : 1) : null;
      const start = span ? addDays(today, -(span - 1)) : null;
      const r = await loadAnalytics(start, setStatus);
      setResult(r);
    } catch (e) {
      const msg = (e as Error).message || 'Could not load analytics.';
      setError(/permission/i.test(msg) ? 'Firestore refused to share the analytics data. Make sure the latest firestore.rules are published.' : msg);
    } finally {
      setLoading(false);
      setStatus('');
    }
  }, [cfg.days, cfg.compare]);

  useEffect(() => { load(); }, [load]);
  // Keep "x minutes ago" and the live count fresh.
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 30000); return () => clearInterval(t); }, []);

  const view = useMemo(() => {
    if (!result) return null;
    const all = result.days;
    const n = cfg.days ?? all.length;
    const current = all.slice(-n);
    const previous = cfg.compare ? all.slice(-2 * n, -n) : [];
    const cur = mergeStats(current);
    const prev = previous.length === n ? mergeStats(previous) : null;

    // Chart buckets: hours for today, weeks past 120 days, else days.
    let buckets: Bucket[];
    let unit = 'day';
    if (period === 'today') {
      unit = 'hour';
      const byHour = Array.from({ length: 24 }, () => ({ visitors: new Set<string>(), views: 0, sessions: new Set<string>() }));
      for (const e of result.today) {
        if (e.type !== 'page_view') continue;
        const h = new Date(e.ts).getHours();
        byHour[h].views++;
        byHour[h].visitors.add(String(e.vid || e.sid || e.sessionId));
        byHour[h].sessions.add(String(e.sid || e.sessionId));
      }
      const nowH = new Date().getHours();
      buckets = byHour.slice(0, nowH + 1).map((b, h) => ({
        key: String(h), label: new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' }),
        visitors: b.visitors.size, views: b.views, sessions: b.sessions.size,
      }));
    } else if (current.length > 120) {
      unit = 'week';
      buckets = [];
      for (let i = 0; i < current.length; i += 7) {
        const chunk = current.slice(i, i + 7);
        const m = mergeStats(chunk);
        buckets.push({ key: chunk[0].day, label: shortDay(chunk[0].day, true), visitors: m.visitors, views: m.views, sessions: m.sessions });
      }
    } else {
      buckets = current.map((d) => ({ key: d.day, label: shortDay(d.day), visitors: d.visitors, views: d.views, sessions: d.sessions }));
    }

    // Merch: per product views / adds / checkouts.
    const products = new Map<string, { views: number; adds: number; checkouts: number }>();
    for (const [key, v] of Object.entries(cur.items)) {
      const [type, item] = key.split('|');
      const p = products.get(item) ?? { views: 0, adds: 0, checkouts: 0 };
      if (type === 'merch_view') p.views += v; else if (type === 'add_to_cart') p.adds += v; else if (type === 'checkout_start') p.checkouts += v;
      products.set(item, p);
    }

    const fiveMinAgo = new Date(Date.now() - 5 * 60000).toISOString();
    const live = new Set(result.today.filter((e) => e.ts >= fiveMinAgo).map((e) => e.sid || e.sessionId)).size;
    const livePages = sorted(result.today.filter((e) => e.ts >= fiveMinAgo && e.type === 'page_view').reduce<Counts>((m, e) => { m[e.page || '/'] = (m[e.page || '/'] || 0) + 1; return m; }, {}));

    return { cur, prev, buckets, unit, products, live, livePages };
  }, [result, cfg.days, cfg.compare, period]);

  const delta = (a: number, b?: number) => (view?.prev && b ? ((a - b) / b) * 100 : view?.prev && !b && a ? 100 : null);

  const toggleOptOut = () => {
    const next = !optedOut;
    setAnalyticsOptOut(next);
    setOptedOut(next);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Period" value={period} options={PERIODS} onChange={(p) => { setPeriod(p); localStorage.setItem(PERIOD_KEY, p); }} />
        <button type="button" onClick={load} disabled={loading} className="btn-secondary !py-2 !px-3.5 rounded-xl text-sm">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
        {view && (
          <span className="inline-flex items-center gap-2 text-sm text-gray-300 glass rounded-xl px-3.5 py-2">
            <span className="relative flex w-2.5 h-2.5">
              {view.live > 0 && <span className="absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-60 animate-ping" />}
              <span className={`relative inline-flex rounded-full w-2.5 h-2.5 ${view.live ? 'bg-orange-400' : 'bg-gray-500'}`} />
            </span>
            <span><span className="text-white font-semibold">{view.live}</span> on the site now</span>
          </span>
        )}
        <label className="ml-auto inline-flex items-center gap-2.5 text-sm text-gray-400 cursor-pointer select-none">
          <input type="checkbox" checked={!optedOut} onChange={toggleOptOut} className="w-4 h-4 accent-orange-500" />
          Count my visits from this browser
        </label>
      </div>

      {(loading && !result) && (
        <div className="glass rounded-2xl p-12 flex items-center justify-center gap-3 text-gray-400 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-orange-300" /> {status || 'Loading analytics…'}
        </div>
      )}
      {loading && result && status && <p className="text-sm text-gray-400 -mt-2">{status}</p>}
      {error && <div className="glass rounded-2xl p-5 text-sm text-red-300 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{error}</div>}
      {result?.saveError && (
        <div className="glass rounded-2xl p-4 text-sm text-gray-300 flex gap-2">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-orange-300" />
          Daily summaries couldn't be saved, so history is re-read each time (slower). Publish the latest firestore.rules to fix this.
        </div>
      )}

      {view && (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-4">
            <Kpi icon={<Users className="w-4 h-4" />} label="Visitors" value={fmt(view.cur.visitors)} delta={delta(view.cur.visitors, view.prev?.visitors)} hint="Different people (browsers) who visited" />
            <Kpi icon={<Eye className="w-4 h-4" />} label="Page views" value={fmt(view.cur.views)} delta={delta(view.cur.views, view.prev?.views)} />
            <Kpi icon={<MousePointerClick className="w-4 h-4" />} label="Visits" value={fmt(view.cur.sessions)} delta={delta(view.cur.sessions, view.prev?.sessions)} hint="A visit ends after 30 minutes without activity" />
            <Kpi icon={<Timer className="w-4 h-4" />} label="Avg. visit length" value={fmtDuration(view.cur.sessions ? view.cur.engagedSeconds / view.cur.sessions : 0)}
              delta={view.prev ? delta(view.cur.engagedSeconds / (view.cur.sessions || 1), view.prev.engagedSeconds / (view.prev.sessions || 1)) : null} hint="Time the page was actually on screen" />
            <Kpi icon={<BounceIcon className="w-4 h-4" />} label="Left after one page" value={pct(view.cur.bounces, view.cur.sessions)} invert
              delta={view.prev && view.prev.sessions ? delta(view.cur.bounces / (view.cur.sessions || 1), view.prev.bounces / view.prev.sessions) : null} hint="Bounce rate: visits that saw only one page" />
            <Kpi icon={<UserPlus className="w-4 h-4" />} label="New accounts" value={fmt(view.cur.events.sign_up || 0)} delta={delta(view.cur.events.sign_up || 0, view.prev?.events.sign_up)} />
          </div>

          {/* Trend */}
          <Panel title={period === 'today' ? 'Visitors today (by hour)' : `Visitors per ${view.unit}`} icon={<Activity className="w-4 h-4" />}
            action={<span className="text-xs text-gray-500">{view.cur.newVisitors ? `${fmt(view.cur.newVisitors)} first-time visitors` : ''}</span>}>
            {view.cur.views === 0 && !loading
              ? <p className="text-sm text-gray-500 py-10 text-center">No visits recorded in this period yet. New visits show up here within seconds.</p>
              : <TrendChart buckets={view.buckets} unit={view.unit} />}
          </Panel>

          <div className="grid lg:grid-cols-2 2xl:grid-cols-3 gap-5">
            <Panel title="Top pages" icon={<Eye className="w-4 h-4" />}>
              <Tabbed tabs={[
                { id: 'views', label: 'Most viewed', content: (
                  <BarList rows={sorted(groupPages(view.cur.pages))} max={12}
                    extra={(k) => { const v = groupPages(view.cur.pages)[k]; const s = groupPages(view.cur.pageSeconds)[k]; return v && s ? `${fmtDuration(s / v)} avg` : ''; }} />
                ) },
                { id: 'entry', label: 'Landing pages', content: <BarList rows={sorted(groupPages(view.cur.entries))} max={12} empty="No visits yet" /> },
              ]} />
            </Panel>

            <Panel title="Where visitors come from" icon={<ArrowUpRight className="w-4 h-4" />}>
              <Tabbed tabs={[
                { id: 'sources', label: 'Sources', content: <BarList rows={sorted(view.cur.sources)} extra={(k) => pct(view.cur.sources[k], view.cur.sessions)} /> },
                { id: 'refs', label: 'Exact links', content: <BarList rows={sorted(view.cur.referrers)} max={12} empty="No links from other sites yet" /> },
              ]} />
              <p className="text-xs text-gray-500 mt-3">Tip: add <code className="text-gray-300">?ref=tiktok</code> (or any name) to links you share and they show up here as their own source.</p>
            </Panel>

            <Panel title="Countries" icon={<Users className="w-4 h-4" />}>
              <BarList rows={sorted(view.cur.countries)} labelFor={countryLabel} extra={(k) => pct(view.cur.countries[k], view.cur.sessions)} max={10} />
            </Panel>

            <Panel title="Devices" icon={<Users className="w-4 h-4" />}>
              <Tabbed tabs={[
                { id: 'device', label: 'Device', content: <BarList rows={sorted(view.cur.devices)} extra={(k) => pct(view.cur.devices[k], view.cur.sessions)} /> },
                { id: 'browser', label: 'Browser', content: <BarList rows={sorted(view.cur.browsers)} extra={(k) => pct(view.cur.browsers[k], view.cur.sessions)} /> },
                { id: 'os', label: 'System', content: <BarList rows={sorted(view.cur.os)} extra={(k) => pct(view.cur.os[k], view.cur.sessions)} /> },
                { id: 'theme', label: 'Theme', content: <BarList rows={sorted(view.cur.themes)} labelFor={(k) => (k === 'light' ? 'Light mode' : k === 'dark' ? 'Dark mode' : k)} empty="Tracked from now on" /> },
              ]} />
            </Panel>

            <Panel title="Merch" icon={<ShoppingBag className="w-4 h-4" />}>
              {(() => {
                const views = view.cur.events.merch_view || 0;
                const adds = view.cur.events.add_to_cart || 0;
                const checkouts = view.cur.events.checkout_start || 0;
                const steps = [
                  { label: 'Product views', v: views, icon: <Eye className="w-4 h-4" /> },
                  { label: 'Added to cart', v: adds, icon: <ShoppingCart className="w-4 h-4" /> },
                  { label: 'Went to checkout', v: checkouts, icon: <CreditCard className="w-4 h-4" /> },
                ];
                const value = sorted(view.cur.checkoutValue);
                const products = [...view.products.entries()].sort((a, b) => b[1].views - a[1].views);
                return (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      {steps.map((s, i) => (
                        <div key={s.label} className="rounded-xl border border-white/10 p-3">
                          <p className="text-orange-300">{s.icon}</p>
                          <p className="font-display text-3xl text-white mt-1 tabular-nums">{fmt(s.v)}</p>
                          <p className="text-xs text-gray-400">{s.label}</p>
                          {i > 0 && <p className="text-[11px] text-gray-500 mt-1">{pct(s.v, steps[i - 1].v)} of previous</p>}
                        </div>
                      ))}
                    </div>
                    {value.length > 0 && (
                      <p className="text-sm text-gray-300 mt-3">Checkout value: {value.map(([c, v]) => <span key={c} className="text-white font-semibold mr-2">{money(v, c)}</span>)}</p>
                    )}
                    {products.length > 0 ? (
                      <div className="mt-4 text-sm">
                        <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 gap-y-1.5 text-gray-400 text-xs mb-1 px-1">
                          <span>Product</span><span className="text-right">Views</span><span className="text-right">Carts</span><span className="text-right">Checkouts</span>
                        </div>
                        {products.slice(0, 8).map(([h, p]) => (
                          <div key={h} className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 px-1 py-1.5 border-t border-white/10 tabular-nums">
                            <span className="truncate text-gray-200">{h}</span>
                            <span className="text-right text-white">{fmt(p.views)}</span>
                            <span className="text-right text-white">{fmt(p.adds)}</span>
                            <span className="text-right text-white">{fmt(p.checkouts)}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500 mt-4">Product activity shows up here once the store is open.</p>
                    )}
                    <p className="text-xs text-gray-500 mt-auto pt-4">Paid orders and revenue are confirmed in Shopify after checkout. Parcel lookups: {fmt(view.cur.events.order_track || 0)}.</p>
                  </>
                );
              })()}
            </Panel>

            <Panel title="Community and support" icon={<UserPlus className="w-4 h-4" />}>
              <div className="grid grid-cols-2 gap-2">
                {['sign_up', 'sign_in', 'ticket_submit', 'ticket_reply', 'review_submit'].map((k) => (
                  <div key={k} className="rounded-xl border border-white/10 p-3">
                    <p className="font-display text-3xl text-white tabular-nums">{fmt(view.cur.events[k] || 0)}</p>
                    <p className="text-xs text-gray-400">{FRIENDLY_EVENTS[k]}</p>
                  </div>
                ))}
                <div className="rounded-xl border border-white/10 p-3">
                  <p className="font-display text-3xl text-white tabular-nums">{pct(view.cur.signedInViews, view.cur.views)}</p>
                  <p className="text-xs text-gray-400">Page views while signed in</p>
                </div>
              </div>
              {sorted(view.cur.ticketCategories).length > 0 && (
                <div className="mt-4">
                  <p className="text-xs text-gray-400 mb-1.5">Tickets by category</p>
                  <BarList rows={sorted(view.cur.ticketCategories)} max={5} />
                </div>
              )}
            </Panel>

            <Panel title="What people did" icon={<Activity className="w-4 h-4" />}>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(FEATURES).map(([k, name]) => (
                  <div key={k} className="rounded-xl border border-white/10 p-3">
                    <p className="font-display text-3xl text-white tabular-nums">{fmt(view.cur.events[k] || 0)}</p>
                    <p className="text-xs text-gray-400">{name}</p>
                  </div>
                ))}
              </div>
              {(() => {
                const rows = sorted(Object.fromEntries(Object.entries(view.cur.features || {})
                  .filter(([key]) => key.split('|')[1])
                  .map(([key, v]) => { const [t, l] = key.split('|'); return [`${(FEATURES[t] || t).split(' (')[0]}: ${l}`, v]; })));
                return rows.length > 0 && (
                  <div className="mt-4">
                    <p className="text-xs text-gray-400 mb-1.5">Details (conversions, formats, sizes…)</p>
                    <BarList rows={rows} max={10} />
                  </div>
                );
              })()}
            </Panel>

            <Panel title="Clicks" icon={<MousePointerClick className="w-4 h-4" />}>
              <Tabbed tabs={[
                { id: 'out', label: 'Links to other sites', content: <BarList rows={sorted(view.cur.outbound)} max={10} empty="No outgoing clicks yet" /> },
                { id: 'buttons', label: 'Buttons', content: <BarList rows={sorted(view.cur.clicks)} max={10} empty="No tracked button clicks yet" /> },
              ]} />
            </Panel>

            <Panel title="When people visit" icon={<Timer className="w-4 h-4" />}>
              <HourChart hours={view.cur.hours} />
            </Panel>

            <Panel title="Live activity" icon={<Activity className="w-4 h-4" />}>
              {view.livePages.length > 0 && (
                <div className="mb-3">
                  <p className="text-xs text-gray-400 mb-1.5">Pages open in the last 5 minutes</p>
                  <BarList rows={view.livePages} max={4} />
                </div>
              )}
              <div className="flex flex-col gap-1 max-h-80 overflow-y-auto -mx-1 px-1">
                {result!.today.filter((e) => e.type !== 'time_on_page').slice(0, 80).map((e, i) => (
                  <div key={e.id || i} className="flex items-start gap-3 rounded-lg px-2.5 py-1.5 text-sm hover:bg-white/5">
                    <span className="text-xs text-gray-500 tabular-nums w-16 shrink-0 pt-0.5">{timeAgo(e.ts)}</span>
                    <span className="flex-1 min-w-0 text-gray-200 break-words">{describe(e)}</span>
                    {e.country && <span className="text-xs text-gray-500 shrink-0" title={countryLabel(e.country)}>{e.country}</span>}
                  </div>
                ))}
                {result!.today.length === 0 && <p className="text-sm text-gray-500 py-6 text-center">Nothing yet today.</p>}
              </div>
            </Panel>

            {sorted(view.cur.errors).length > 0 && (
              <Panel title="Errors visitors hit" icon={<AlertTriangle className="w-4 h-4" />} className="lg:col-span-2 2xl:col-span-3">
                <BarList rows={sorted(view.cur.errors)} max={6} />
              </Panel>
            )}
          </div>

          <p className="text-xs text-gray-500">
            Days are counted in UTC. Visitors are counted per browser; nobody's name, email or IP address is stored.
            {result?.firstDay && <> Data since {shortDay(result.firstDay, true)}.</>}
          </p>
        </>
      )}
    </div>
  );
}
