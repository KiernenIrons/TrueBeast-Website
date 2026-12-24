import { CalendarDays } from 'lucide-react';
import { useShopPublic, type DeliverySettings } from '@/lib/shopConfig';

// "Arrives in about 10–17 days" before buying, from the same making + shipping days the
// order pages use (discord-bot/shop.js deliveryEstimate). Shipping = the first (standard) method.

const DAY = 86_400_000;
const short = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export function arrival(handles: string[], d: DeliverySettings) {
  const made = (handles.length ? handles : ['']).map((h) => d.production[h] ?? d.defaultProduction);
  const make: [number, number] = [Math.max(...made.map((x) => x[0])), Math.max(...made.map((x) => x[1]))];
  const ship = d.methods[0] ?? { name: '', min: 9, max: 14 };
  const days: [number, number] = [make[0] + ship.min, make[1] + ship.max];
  const now = Date.now();
  return { make, ship, days, from: short(now + days[0] * DAY), to: short(now + days[1] * DAY) };
}

export default function ArrivesBy({ handles, compact }: { handles: string[]; compact?: boolean }) {
  const shop = useShopPublic();
  if (!shop.delivery) return null;
  const a = arrival(handles, shop.delivery);
  if (compact) {
    return (
      <p className="flex items-center gap-2 text-xs text-gray-400">
        <CalendarDays className="w-3.5 h-3.5 text-orange-300 shrink-0" />
        <span>Order today, arrives about <strong className="text-gray-200">{a.from} – {a.to}</strong> ({a.days[0]}–{a.days[1]} days)</span>
      </p>
    );
  }
  return (
    <div className="rounded-xl bg-white/5 border border-white/10 px-4 py-3 flex items-center gap-3">
      <div className="w-9 h-9 rounded-lg bg-orange-500/15 grid place-items-center shrink-0"><CalendarDays className="w-4 h-4 text-orange-300" /></div>
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">Estimated delivery</p>
        <p className="text-white font-semibold">Order today, arrives about {a.from} – {a.to}</p>
        <p className="text-gray-400 text-xs">Made just for you in {a.make[0]}–{a.make[1]} days, then {a.ship.min}–{a.ship.max} days shipping ({a.days[0]}–{a.days[1]} days in all).</p>
      </div>
    </div>
  );
}
