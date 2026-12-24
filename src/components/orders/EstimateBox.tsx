import { CalendarDays } from 'lucide-react';
import { estimateNote, estimateRange, type Estimate } from '@/lib/orders';

/** "Estimated delivery: Jan 6 – Jan 13" box on the order card and the tracking page. */
export default function EstimateBox({ e, big, orderedAt }: { e: Estimate; big?: boolean; orderedAt?: string }) {
  return (
    <div className="rounded-xl bg-white/5 border border-white/10 px-4 py-3 flex items-center gap-3">
      <div className={`${big ? 'w-11 h-11' : 'w-9 h-9'} rounded-lg bg-orange-500/15 grid place-items-center shrink-0`}>
        <CalendarDays className={`${big ? 'w-5 h-5' : 'w-4 h-4'} text-orange-300`} />
      </div>
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">Estimated delivery</p>
        <p className={`text-white font-semibold ${big ? 'text-lg' : 'text-base'}`}>{estimateRange(e)}</p>
        <p className="text-gray-400 text-xs">{estimateNote(e, orderedAt)}</p>
      </div>
    </div>
  );
}
