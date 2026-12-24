import { useState } from 'react';
import { Check, Copy, ExternalLink, MapPin, PackageCheck, Truck } from 'lucide-react';
import { EVENT_LABEL, day, shipmentStatus, trackingLinks, when, type Shipment, type Tracking } from '@/lib/orders';

/** A tracking number you can't miss, with a copy button. */
export function TrackingNumber({ t, big }: { t: Tracking; big?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(t.number); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
  };
  return (
    <div className="rounded-xl border border-orange-400/30 bg-orange-500/10 px-4 py-3 flex items-center gap-3">
      <Truck className="w-5 h-5 text-orange-300 shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-[11px] uppercase tracking-wider text-orange-200/80 font-semibold">
          Tracking number{t.company ? ` · ${t.company}` : ''}
        </p>
        <p className={`font-mono font-semibold text-white break-all select-all ${big ? 'text-lg sm:text-xl' : 'text-base'}`}>{t.number || 'No number, use the carrier link'}</p>
      </div>
      {t.number && (
        <button type="button" onClick={copy} className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2 text-xs font-semibold text-white">
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
        </button>
      )}
    </div>
  );
}

/** One parcel: where it is, the number, every update, and links to the carrier. */
export default function ShipmentView({ s, index, total }: { s: Shipment; index?: number; total?: number }) {
  const status = shipmentStatus(s);
  // Shopify's own events, or the milestones we know if the carrier sent none.
  const events = s.events.length ? s.events : [
    ...(s.deliveredAt ? [{ at: s.deliveredAt, status: 'DELIVERED', message: '', place: '' }] : []),
    ...(s.inTransitAt ? [{ at: s.inTransitAt, status: 'IN_TRANSIT', message: '', place: '' }] : []),
    { at: s.createdAt, status: 'CONFIRMED', message: 'Your order was shipped.', place: '' },
  ];
  const delivered = status === 'Delivered';

  return (
    <div className="glass rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className={`w-11 h-11 rounded-xl grid place-items-center ${delivered ? 'bg-orange-500/20' : 'bg-white/5'}`}>
          {delivered ? <PackageCheck className="w-5 h-5 text-orange-300" /> : <Truck className="w-5 h-5 text-orange-300" />}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-white font-semibold text-lg">{status}</p>
          <p className="text-gray-400 text-sm">
            {total && total > 1 ? `Parcel ${(index ?? 0) + 1} of ${total} · ` : ''}
            {delivered && s.deliveredAt ? `Delivered ${day(s.deliveredAt)}`
              : s.estimatedDeliveryAt ? `Expected by ${day(s.estimatedDeliveryAt)}`
                : `Shipped ${day(s.createdAt)}`}
          </p>
        </div>
      </div>

      {s.tracking.map((t, i) => (
        <div key={i} className="space-y-2.5">
          <TrackingNumber t={t} big />
          <div className="flex flex-wrap gap-2">
            {trackingLinks(t).map((l, j) => (
              <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer"
                className={`${j === 0 ? 'btn-primary' : 'btn-secondary'} rounded-xl text-sm`}>
                {l.label} <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ))}
          </div>
        </div>
      ))}
      {!s.tracking.length && (
        <p className="text-sm text-gray-400">This parcel has no tracking number. It's on its way and the updates below come straight from the carrier.</p>
      )}

      <div>
        <p className="text-xs uppercase tracking-wider text-gray-500 font-semibold mb-3">Updates</p>
        <ol className="relative border-l border-white/10 ml-2 space-y-4">
          {events.map((e, i) => (
            <li key={i} className="pl-5 relative">
              <span className={`absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full ${i === 0 ? 'bg-orange-400 ring-4 ring-orange-400/20' : 'bg-white/25'}`} />
              <p className={`text-sm font-medium ${i === 0 ? 'text-white' : 'text-gray-300'}`}>{EVENT_LABEL[e.status] || 'Update'}</p>
              {e.message && <p className="text-sm text-gray-400">{e.message}</p>}
              <p className="text-xs text-gray-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                <span>{when(e.at)}</span>
                {e.place && <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" /> {e.place}</span>}
              </p>
            </li>
          ))}
        </ol>
        <p className="text-xs text-gray-500 mt-4">The carrier's own page sometimes has newer updates than we do.</p>
      </div>
    </div>
  );
}
