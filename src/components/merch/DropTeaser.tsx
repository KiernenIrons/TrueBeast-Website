import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Lock } from 'lucide-react';
import { type ShopDrop, useShopPublic } from '@/lib/shopConfig';
import { formatMoney, percentOff } from '@/lib/shopify';
import { SITE_CONFIG } from '@/config';
import { DiscordIcon } from '@/components/shared/DiscordIcon';
import { useLocale } from '@/lib/locale';

// ---------------------------------------------------------------------------
// Scheduled drops (Admin → Store → Schedule release): the product's photo,
// blurred, with a live countdown over it. When the clock hits zero the bot
// publishes the product; `onReleased` lets the page reload the store.
// ---------------------------------------------------------------------------

export function useCountdown(target: string | null) {
  const end = target ? new Date(target).getTime() : Infinity;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Number.isFinite(end) ? Math.max(0, end - now) : 0;
  return {
    done: Number.isFinite(end) && left === 0,
    days: Math.floor(left / 86400000),
    hours: Math.floor((left / 3600000) % 24),
    minutes: Math.floor((left / 60000) % 60),
    seconds: Math.floor((left / 1000) % 60),
  };
}

function releaseLabel(iso: string | null) {
  if (!iso) return 'Release date coming soon';
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function Unit({ value, label, big }: { value: number; label: string; big?: boolean }) {
  return (
    <div className="flex flex-col items-center">
      <span className={`font-display tabular-nums text-[#ffffff] leading-none ${big ? 'text-5xl sm:text-7xl' : 'text-3xl sm:text-4xl'}`}>
        {String(value).padStart(2, '0')}
      </span>
      <span className={`uppercase tracking-widest text-[#ffffffb3] mt-1.5 ${big ? 'text-xs' : 'text-[10px]'}`}>{label}</span>
    </div>
  );
}

/** Blurred photo + countdown. `size` big = product page hero, card = grid tile. */
export function DropCountdown({ drop, size = 'card', onReleased, shape }: { drop: ShopDrop; size?: 'card' | 'big'; onReleased?: () => void; shape?: string }) {
  const c = useCountdown(drop.releaseAt);
  const big = size === 'big';
  const soon = !drop.releaseAt;

  useEffect(() => {
    if (!c.done || !onReleased) return;
    // Give the bot a few seconds to publish, then reload.
    const t = setTimeout(onReleased, 6000);
    return () => clearTimeout(t);
  }, [c.done, onReleased]);

  return (
    <div className={`relative overflow-hidden bg-[#140b12] ${shape ?? (big ? 'rounded-3xl aspect-[4/5] sm:aspect-[16/10]' : 'rounded-xl aspect-square')}`}>
      {drop.image && (
        <img
          src={drop.image}
          alt=""
          className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl"
          aria-hidden
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/35 to-black/65" />
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4">
        <span className={`inline-flex items-center gap-1.5 rounded-full bg-orange-500 text-[#1a0c08] font-bold uppercase tracking-wider ${big ? 'px-4 py-1.5 text-xs mb-6' : 'px-2.5 py-1 text-[10px] mb-3'}`}>
          <Lock className={big ? 'w-3.5 h-3.5' : 'w-3 h-3'} /> {soon ? 'Coming soon' : c.done ? 'Dropping now' : 'Drops in'}
        </span>
        {soon ? (
          <p className={`font-display uppercase text-[#ffffff] leading-none ${big ? 'text-6xl sm:text-8xl' : 'text-3xl sm:text-4xl'}`}>Soon</p>
        ) : c.done ? (
          <p className={`font-display text-[#ffffff] ${big ? 'text-5xl' : 'text-2xl'}`}>Unlocking…</p>
        ) : (
          <div className={`flex items-start ${big ? 'gap-5 sm:gap-8' : 'gap-3'}`} role="timer" aria-live="off"
            aria-label={`${c.days} days ${c.hours} hours ${c.minutes} minutes ${c.seconds} seconds until release`}>
            {c.days > 0 && <Unit value={c.days} label="days" big={big} />}
            <Unit value={c.hours} label="hrs" big={big} />
            <Unit value={c.minutes} label="min" big={big} />
            <Unit value={c.seconds} label="sec" big={big} />
          </div>
        )}
        <p className={`text-[#ffffffcc] ${big ? 'mt-6 text-sm' : 'mt-3 text-[11px]'}`}>{releaseLabel(drop.releaseAt)}</p>
      </div>
    </div>
  );
}

/**
 * Blurred stand-in text for a secret "coming soon" drop. The real name and
 * price never reach the browser (the bot leaves them out), so this is only
 * filler that looks like text under frosted glass.
 */
export function Secret({ text, className = '' }: { text: string; className?: string }) {
  return (
    <span className={`inline-block blur-[6px] select-none pointer-events-none ${className}`} aria-hidden>
      {text}
    </span>
  );
}

/** Grid tile for an upcoming drop (same footprint as ProductCard). */
export function DropCard({ drop, onReleased }: { drop: ShopDrop; onReleased?: () => void }) {
  return (
    <Link to={`/merch/${drop.handle}`} className="group block" data-track={`drop_${drop.hidden ? 'secret' : drop.handle}`}>
      <div className="glass rounded-2xl overflow-hidden border border-white/5 transition-all duration-300 group-hover:-translate-y-1">
        <DropCountdown drop={drop} onReleased={onReleased} />
        <div className="p-4">
          <p className="text-[11px] uppercase tracking-wider text-orange-300 mb-1">Coming soon</p>
          {drop.hidden ? (
            <>
              <h3 className="text-white font-semibold text-sm leading-snug"><span className="sr-only">Secret drop</span><Secret text="Beast Secret Drop" /></h3>
              <p className="mt-2 text-gray-300 text-sm font-semibold"><Secret text="€00.00" /></p>
            </>
          ) : (
            <>
              <h3 className="text-white font-semibold text-sm leading-snug line-clamp-2">{drop.title}</h3>
              {drop.price && <DropPrice drop={drop} />}
            </>
          )}
        </div>
      </div>
    </Link>
  );
}

/** Price line: sale price, the crossed-out "was" price and the % off. */
function DropPrice({ drop, big }: { drop: ShopDrop; big?: boolean }) {
  useLocale(); // re-render when the visitor changes currency
  const off = percentOff(drop.price, drop.compareAt);
  return (
    <p className={`flex flex-wrap items-baseline ${big ? 'gap-3 mt-5' : 'gap-2 mt-2'}`}>
      <span className={big ? 'text-2xl text-white font-semibold' : 'text-gray-300 text-sm font-semibold'}>{formatMoney({ amount: drop.price!, currencyCode: drop.currency })}</span>
      {off > 0 && drop.compareAt && (
        <>
          <span className={`text-gray-500 line-through ${big ? '' : 'text-xs'}`}>{formatMoney({ amount: drop.compareAt, currencyCode: drop.currency })}</span>
          <span className={`self-center rounded-md bg-pink-500/15 text-pink-300 font-bold uppercase tracking-wide ${big ? 'text-xs px-2 py-1' : 'text-[10px] px-1.5 py-0.5'}`}>{off}% off</span>
        </>
      )}
    </p>
  );
}

/** Full product-page teaser for /merch/:handle before release. */
export function DropHero({ drop, onReleased }: { drop: ShopDrop; onReleased?: () => void }) {
  const optIn = useShopPublic().discordOptInUrl;
  return (
    <div className="grid lg:grid-cols-[1.3fr_1fr] gap-8 lg:gap-12 items-center">
      <DropCountdown drop={drop} size="big" onReleased={onReleased} />
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-orange-300">New drop</p>
        {drop.hidden ? (
          <>
            <h1 className="font-display text-5xl sm:text-6xl text-white mt-2 leading-none">
              <span className="sr-only">Secret drop</span><Secret text="Beast Drop" />
            </h1>
            <p className="mt-5 text-2xl text-white font-semibold"><Secret text="€00.00" /></p>
            <div className="mt-5 space-y-2 max-w-md" aria-hidden>
              <div><Secret className="text-gray-400" text="Something new is on the way and it looks good." /></div>
              <div><Secret className="text-gray-400" text="Details unlock when it drops, stay tuned." /></div>
            </div>
          </>
        ) : (
          <>
            <h1 className="font-display text-5xl sm:text-6xl text-white mt-2 leading-none">{drop.title}</h1>
            {drop.price && <DropPrice drop={drop} big />}
          </>
        )}
        <p className="text-gray-400 mt-5 leading-relaxed max-w-md">
          {drop.hidden ? (
            <>Name, price and details are under wraps until it drops. Join the Discord to hear the moment it&apos;s out.</>
          ) : drop.releaseAt ? (
            <>This one isn&apos;t out yet. It unlocks on {releaseLabel(drop.releaseAt)} (your time). Keep this page open and it&apos;ll
            switch over the moment it drops.</>
          ) : (
            <>This one isn&apos;t out yet and there&apos;s no release date so far. Join the Discord to hear the moment it drops.</>
          )}
        </p>
        <div className="flex flex-wrap gap-3 mt-7">
          <a href={optIn || (SITE_CONFIG.social.discord ?? 'https://discord.gg/Nk8vekY')} target="_blank" rel="noopener noreferrer" className="btn-primary rounded-xl">
            <DiscordIcon size={18} /> Get pinged on Discord
          </a>
          <Link to="/merch" className="btn-secondary rounded-xl"><Bell className="w-4 h-4" /> See the rest</Link>
        </div>
      </div>
    </div>
  );
}
