import { useState, useEffect } from 'react';
import ThemeLogo from '@/components/brand/ThemeLogo';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import NewYearCountdown from '@/components/effects/NewYearCountdown';
import { useProducts } from '@/components/merch/ProductCard';
import { DropCountdown, Secret } from '@/components/merch/DropTeaser';
import type { ShopDrop } from '@/lib/shopConfig';
import { SITE_CONFIG } from '@/config';
import { formatMoney, type ProductSummary } from '@/lib/shopify';
import { useLocale } from '@/lib/locale';

// ---------------------------------------------------------------------------
// Home page, built from the "Stream Glow" mockup:
//   title row → latest video + "more to watch" → merch row → Discord banner.
// ---------------------------------------------------------------------------

const WRAP = 'max-w-7xl mx-auto px-5 sm:px-8';
const DISCORD_URL = SITE_CONFIG.social.discord ?? 'https://discord.gg/Nk8vekY';
const YOUTUBE_URL = SITE_CONFIG.social.youtube ?? 'https://www.youtube.com/@RealTrueBeast';

interface Video {
  id: string;
  title: string;
  category: string;
}

const thumb = (id: string, size: 'maxresdefault' | 'mqdefault' = 'maxresdefault') =>
  `https://img.youtube.com/vi/${id}/${size}.jpg`;
const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="text-xs sm:text-[13px] font-semibold uppercase tracking-[0.14em] text-orange-400">{children}</p>;
}

// ---------------------------------------------------------------------------
// YouTube slots (the Discord bot crawls the channel hourly into
// botConfig/youtubeSlots, so the browser never calls the YouTube API)
// ---------------------------------------------------------------------------

interface VideoSlots {
  latest?: Video;
  short?: Video;
  stream?: Video;
  popular?: Video;
}

const YT_CACHE_KEY = 'tb_yt_slots_v11';
const YT_CACHE_TTL = 3600000; // 1 hour

async function fetchYouTubeSlots(): Promise<VideoSlots> {
  try {
    const cached = JSON.parse(localStorage.getItem(YT_CACHE_KEY) || 'null');
    if (cached && Date.now() - cached.ts < YT_CACHE_TTL) return cached.slots;
  } catch { /* */ }

  const fb = SITE_CONFIG.firebase;
  try {
    const d = await fetch(`https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/(default)/documents/botConfig/youtubeSlots?key=${fb.apiKey}`).then((r) => r.json());
    const slots: VideoSlots = JSON.parse(d.fields?.slotsJson?.stringValue || '{}');
    if (Object.values(slots).some(Boolean)) {
      try { localStorage.setItem(YT_CACHE_KEY, JSON.stringify({ ts: Date.now(), slots })); } catch { /* */ }
    }
    return slots;
  } catch (e) {
    console.warn('[TrueBeast YouTube] fetchYouTubeSlots failed:', e);
    return {};
  }
}

function useVideoSlots(): VideoSlots {
  const fb = SITE_CONFIG.videos;
  const [slots, setSlots] = useState<VideoSlots>({
    latest: fb[0] && { ...fb[0], category: 'Latest Video' },
    short: fb[1] && { ...fb[1], category: 'Latest Short' },
    stream: fb[2] && { ...fb[2], category: 'Latest Stream' },
    popular: fb[3] && { ...fb[3], category: 'Most Viewed' },
  });
  useEffect(() => {
    fetchYouTubeSlots().then((s) => setSlots((cur) => ({ ...cur, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v)) })));
  }, []);
  return slots;
}

// ---------------------------------------------------------------------------
// Title row
// ---------------------------------------------------------------------------

function TitleRow() {
  return (
    <section className={`${WRAP} pt-10 sm:pt-12 pb-6 flex flex-wrap items-end justify-between gap-6`}>
      <div>
        <NewYearCountdown />
        <Eyebrow>Kiernen Irons</Eyebrow>
        <h1 className="font-display font-extrabold text-5xl sm:text-6xl lg:text-[76px] leading-[0.95] text-white mt-3">
          Introducing TrueBeast
        </h1>
        <div className="w-24 h-[5px] rounded-full mt-4 bg-gradient-to-r from-[#fb7c37] to-[#e2508f]" aria-hidden />
      </div>
      <div className="flex flex-wrap gap-3">
        <a href={YOUTUBE_URL} target="_blank" rel="noopener noreferrer" className="btn-primary !px-6 !py-3.5 !text-[15px]" data-track="hero_watch_latest">
          Watch on YouTube
        </a>
        <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer" className="btn-secondary !px-6 !py-3.5 !text-[15px]" data-track="hero_join_discord">
          Join the Discord
        </a>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Videos: big latest video + "More to watch"
// ---------------------------------------------------------------------------

const SHORT_LABEL: Record<string, string> = {
  'Latest Short': 'Short',
  'Latest Stream': 'Stream',
  'Most Viewed': 'Popular',
};

function LatestVideo({ video }: { video: Video }) {
  return (
    <a href={watchUrl(video.id)} target="_blank" rel="noopener noreferrer" className="group block" data-track="video_latest">
      <div className="relative aspect-video rounded-[18px] overflow-hidden tb-media">
        <img
          src={thumb(video.id)}
          alt=""
          loading="eager"
          className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
        <span className="absolute top-3.5 left-3.5 rounded-full bg-orange-500 text-[#1a0c08] text-xs font-extrabold tracking-[0.06em] px-2.5 py-1">
          NEW
        </span>
        <span className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-orange-500 text-[#1a0c08] flex items-center justify-center shadow-[0_0_40px_rgba(251,124,55,0.45)] opacity-90 transition-transform group-hover:scale-110">
          <Play className="w-6 h-6 ml-1" fill="currentColor" />
        </span>
      </div>
      <h2 className="text-white text-lg sm:text-[22px] font-bold leading-snug mt-3.5 line-clamp-2 group-hover:text-orange-200 transition-colors">
        {video.title}
      </h2>
    </a>
  );
}

function MoreVideo({ video }: { video: Video }) {
  return (
    <a
      href={watchUrl(video.id)}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex gap-3.5 rounded-[14px] p-2.5 tb-row"
      data-track={`video_${video.category.toLowerCase().replace(/\s+/g, '_')}`}
    >
      <div className="relative w-[140px] shrink-0 aspect-video rounded-[9px] overflow-hidden tb-thumb">
        <img src={thumb(video.id, 'mqdefault')} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
      </div>
      <div className="flex flex-col justify-center gap-1.5 min-w-0">
        <span className="text-[11px] font-bold uppercase text-orange-400">{SHORT_LABEL[video.category] ?? video.category}</span>
        <span className="text-white text-[15px] font-semibold leading-snug line-clamp-2">{video.title}</span>
      </div>
    </a>
  );
}

function VideosSection({ slots }: { slots: VideoSlots }) {
  const more = [slots.short, slots.stream, slots.popular].filter(Boolean) as Video[];
  if (!slots.latest && more.length === 0) return null;
  return (
    <section id="content" className={`${WRAP} pt-4 pb-14 flex flex-wrap gap-6 scroll-mt-20`}>
      {slots.latest && (
        <div className="flex-[999_1_560px] min-w-0">
          <LatestVideo video={slots.latest} />
        </div>
      )}
      {more.length > 0 && (
        <div className="flex-[1_1_320px] flex flex-col gap-3">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-300">More to watch</p>
          {more.map((v) => <MoreVideo key={v.id + v.category} video={v} />)}
          <a href={`${YOUTUBE_URL}/videos`} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-orange-400 hover:text-orange-300">
            All videos →
          </a>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Merch row
// ---------------------------------------------------------------------------

function MerchTile({ product }: { product: ProductSummary }) {
  useLocale(); // re-render when the visitor changes currency
  const img = product.images[0];
  return (
    <Link to={`/merch/${product.handle}`} className="group flex flex-col gap-2.5 tb-tile" data-track={`merch_${product.handle}`}>
      <div className="relative aspect-[4/5] rounded-2xl overflow-hidden tb-thumb">
        {img && (
          <img
            src={img.url}
            alt={img.altText ?? product.title}
            loading="lazy"
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        )}
      </div>
      <div className="flex justify-between gap-3 font-semibold">
        <span className="text-white truncate group-hover:text-orange-200 transition-colors">{product.title}</span>
        <span className="shrink-0 flex items-baseline gap-2">
          {product.compareAtPrice && <span className="text-gray-500 text-sm font-normal line-through">{formatMoney(product.compareAtPrice)}</span>}
          <span className="text-orange-400">{formatMoney(product.price)}</span>
        </span>
      </div>
    </Link>
  );
}

function DropTile({ drop, onReleased }: { drop: ShopDrop; onReleased: () => void }) {
  return (
    <Link to={`/merch/${drop.handle}`} className="group flex flex-col gap-2.5 tb-tile" data-track={`drop_${drop.hidden ? 'secret' : drop.handle}`}>
      <DropCountdown drop={drop} onReleased={onReleased} shape="rounded-2xl aspect-[4/5]" />
      <div className="flex justify-between gap-3 font-semibold">
        {drop.hidden
          ? <span className="text-white truncate"><span className="sr-only">Secret drop</span><Secret text="Beast Drop" /></span>
          : <span className="text-white truncate">{drop.title}</span>}
        <span className="text-orange-400 shrink-0">Soon</span>
      </div>
    </Link>
  );
}

/** Placeholder while the products load, so "Coming soon" never flashes first. */
function SkeletonTile() {
  return (
    <div className="flex flex-col gap-2.5" aria-hidden="true">
      <div className="aspect-[4/5] rounded-2xl tb-thumb animate-pulse" />
      <div className="flex justify-between gap-3">
        <span className="h-5 w-2/3 rounded-md tb-thumb animate-pulse" />
        <span className="h-5 w-12 rounded-md tb-thumb animate-pulse" />
      </div>
    </div>
  );
}

function ComingSoonTile() {
  return (
    <Link to="/merch" className="group flex flex-col gap-2.5 tb-tile">
      <div className="relative aspect-[4/5] rounded-2xl overflow-hidden tb-thumb flex items-center justify-center">
        <ThemeLogo kind="tb" alt="" className="w-16 h-16 opacity-25 transition-opacity group-hover:opacity-40" />
      </div>
      <div className="flex justify-between gap-3 font-semibold">
        <span className="text-white">Coming soon</span>
        <span className="text-orange-400">Soon</span>
      </div>
    </Link>
  );
}

function MerchSection() {
  const { products, drops, loading, reload } = useProducts();
  const upcoming = drops.slice(0, 4);
  const featured = products.filter((p) => p.availableForSale).slice(0, 4 - upcoming.length);

  return (
    <section id="merch" className="section-band scroll-mt-20">
      <div className={`${WRAP} py-14`}>
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <Eyebrow>Merch</Eyebrow>
            <h2 className="font-display font-extrabold text-4xl text-white mt-1.5">Rep the Beast</h2>
          </div>
          <Link to="/merch" className="text-sm font-semibold text-gray-200 hover:text-white">Shop all →</Link>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-[18px]" aria-busy={loading}>
          {loading && !featured.length
            ? [...upcoming.map((d) => <DropTile key={d.handle} drop={d} onReleased={reload} />),
               ...Array.from({ length: 4 - upcoming.length }, (_, i) => <SkeletonTile key={`sk${i}`} />)]
            : featured.length + upcoming.length > 0
              ? [...upcoming.map((d) => <DropTile key={d.handle} drop={d} onReleased={reload} />), ...featured.map((p) => <MerchTile key={p.id} product={p} />)]
              : Array.from({ length: 4 }, (_, i) => <ComingSoonTile key={i} />)}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Discord banner
// ---------------------------------------------------------------------------

function DiscordBanner() {
  return (
    <section id="discord" className={`${WRAP} py-14 scroll-mt-20`}>
      <div
        className="tb-discord rounded-[22px] px-6 py-8 sm:px-10 sm:py-9 flex flex-wrap items-center gap-6 sm:gap-8"
      >
        <ThemeLogo kind="tb" alt="" className="w-[72px] h-[72px] object-contain" />
        <div className="flex-[1_1_360px]">
          <h2 className="font-display font-extrabold text-3xl sm:text-[32px] text-white">Come hang out on Discord</h2>
          <p className="text-gray-200/90 mt-2">Game nights, giveaways, tech help and voice rooms you can make your own.</p>
        </div>
        <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer" className="btn-primary !px-6 !py-3.5 !text-[15px]" data-track="discord_banner">
          Join the Discord
        </a>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function Home() {
  const slots = useVideoSlots();
  return (
    <PageLayout title="TrueBeast | Kiernen Irons" description="Gaming, community, and good vibes. TrueBeast by Kiernen Irons.">
      <TitleRow />
      <VideosSection slots={slots} />
      <MerchSection />
      <DiscordBanner />
    </PageLayout>
  );
}
