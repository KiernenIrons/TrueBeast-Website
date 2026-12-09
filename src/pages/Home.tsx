import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Youtube,
  Play,
  Calendar,
  Film,
  Mic,
  UserPlus,
  MessageCircle,
  Wrench,
  Gift,
  ArrowRight,
  ShoppingBag,
} from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { ProductCard, useProducts } from '@/components/merch/ProductCard';
import { SITE_CONFIG } from '@/config';
import { useScrollReveal } from '@/hooks/useScrollReveal';
import { DiscordIcon } from '@/components/shared/DiscordIcon';
import { FirebaseDB } from '@/lib/firebase';

// ---------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------

const TwitterIcon = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const InstagramIcon = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
  </svg>
);

const TikTokIcon = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.88-2.88 2.89 2.89 0 0 1 2.88-2.88c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.69a8.22 8.22 0 0 0 4.76 1.51v-3.5a4.83 4.83 0 0 1-1-.01z" />
  </svg>
);

const TwitchIcon = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0 1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z" />
  </svg>
);

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

const WRAP = 'max-w-7xl mx-auto px-5 sm:px-8';

interface Video {
  id: string;
  title: string;
  category: string;
}

function SectionHeader({ eyebrow, title, action }: { eyebrow: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gray-400 mb-2">{eyebrow}</p>
        <h2 className="font-display text-3xl sm:text-4xl text-white leading-none">{title}</h2>
      </div>
      {action}
    </div>
  );
}

function TextLink({ href, to, children }: { href?: string; to?: string; children: React.ReactNode }) {
  const cls = 'group inline-flex items-center gap-1.5 text-sm font-semibold text-gray-300 hover:text-white transition-colors';
  const inner = (
    <>
      {children}
      <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
    </>
  );
  return to ? (
    <Link to={to} className={cls}>{inner}</Link>
  ) : (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{inner}</a>
  );
}

function VideoCard({ video, featured = false }: { video: Video; featured?: boolean }) {
  return (
    <a
      href={`https://www.youtube.com/watch?v=${video.id}`}
      target="_blank"
      rel="noopener noreferrer"
      className="group block card-lift"
      data-track={`video_${video.category.toLowerCase().replace(/\s+/g, '_')}`}
    >
      <div className="glass overflow-hidden h-full flex flex-col">
        <div className="relative aspect-video overflow-hidden bg-black">
          <img
            src={`https://img.youtube.com/vi/${video.id}/maxresdefault.jpg`}
            alt={video.title}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            loading={featured ? 'eager' : 'lazy'}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
          <span className="absolute top-3 left-3 bg-black/75 text-[#fff] text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-md">
            {video.category}
          </span>
          <div
            className={`absolute inset-0 flex items-center justify-center transition-opacity duration-300 ${
              featured ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            <span className={`${featured ? 'w-16 h-16' : 'w-12 h-12'} rounded-full bg-white text-neutral-950 flex items-center justify-center shadow-[0_0_30px_rgba(255,255,255,0.35)] transition-transform group-hover:scale-110`}>
              <Play className={featured ? 'w-6 h-6 ml-1' : 'w-5 h-5 ml-0.5'} fill="currentColor" />
            </span>
          </div>
        </div>
        <div className={featured ? 'p-5' : 'p-4'}>
          <h3 className={`text-white font-semibold leading-snug line-clamp-2 ${featured ? 'text-base' : 'text-sm'}`}>
            {video.title}
          </h3>
          <p className="text-gray-500 text-xs mt-1.5 flex items-center gap-1.5">
            <Youtube className="w-3.5 h-3.5" />
            Watch on YouTube
          </p>
        </div>
      </div>
    </a>
  );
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
// Hero
// ---------------------------------------------------------------------------

function HeroSection({ latest }: { latest?: Video }) {
  const { social } = SITE_CONFIG;
  const socials = [
    social.youtube && { label: 'YouTube', url: social.youtube, icon: <Youtube className="w-5 h-5" /> },
    social.twitch && { label: 'Twitch', url: social.twitch, icon: <TwitchIcon /> },
    social.tiktok && { label: 'TikTok', url: social.tiktok, icon: <TikTokIcon /> },
    social.twitter && { label: 'Twitter / X', url: social.twitter, icon: <TwitterIcon /> },
    social.instagram && { label: 'Instagram', url: social.instagram, icon: <InstagramIcon /> },
  ].filter(Boolean) as { label: string; url: string; icon: React.ReactNode }[];

  return (
    <section className="relative">
      {/* soft spotlight from the top */}
      <div className="hero-spotlight" aria-hidden />
      <div className={`${WRAP} relative pt-10 pb-10 lg:pt-14 lg:pb-12 grid lg:grid-cols-[1.05fr_1fr] gap-10 lg:gap-14 items-center`}>
        <div>
          <div className="inline-flex items-center gap-2.5 glass rounded-full pl-1.5 pr-4 py-1.5 mb-6">
            <img src="/assets/images/about-photo.jpg" alt="" className="w-7 h-7 rounded-full object-cover object-top" />
            <span className="text-sm text-gray-300">Kiernen Irons</span>
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-500 opacity-60" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
            </span>
          </div>

          <h1 className="font-display text-5xl lg:text-6xl text-white leading-[0.95]">
            Hey, I'm Kiernen.
            <span className="block text-gradient pb-1">Gaming &amp; good vibes.</span>
          </h1>

          <p className="text-gray-400 text-lg leading-relaxed mt-6 max-w-xl">
            I'm TrueBeast. I stream and make videos about the games I'm into, build free tools for creators,
            help out with tech support, and run a Discord where people actually hang out.
          </p>

          <div className="flex flex-wrap gap-3 mt-8">
            <a href={social.youtube ?? '#'} target="_blank" rel="noopener noreferrer" className="btn-primary" data-track="hero_watch_latest">
              <Youtube className="w-5 h-5" />
              Watch on YouTube
            </a>
            <a href={social.discord ?? 'https://discord.gg/Nk8vekY'} target="_blank" rel="noopener noreferrer" className="btn-secondary" data-track="hero_join_discord">
              <DiscordIcon size={18} className="text-indigo-400" />
              Join the Discord
            </a>
          </div>

          {socials.length > 0 && (
            <div className="flex items-center gap-2 mt-8">
              <span className="text-xs uppercase tracking-[0.2em] text-gray-500 mr-2">Follow</span>
              {socials.map((s) => (
                <a
                  key={s.label}
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={s.label}
                  className="w-10 h-10 rounded-xl flex items-center justify-center border border-white/10 text-gray-400 hover:text-white hover:border-white/30 hover:bg-white/5 transition-all"
                >
                  {s.icon}
                </a>
              ))}
            </div>
          )}
        </div>

        {latest && (
          <div className="relative">
            <div className="absolute -inset-6 bg-orange-500/[0.10] blur-3xl rounded-full pointer-events-none" aria-hidden />
            <div className="relative">
              <VideoCard video={latest} featured />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Videos
// ---------------------------------------------------------------------------

function ContentSection({ videos }: { videos: Video[] }) {
  if (videos.length === 0) return null;
  return (
    <section id="content" className="py-14 lg:py-16 scroll-mt-24">
      <div className={WRAP}>
        <SectionHeader
          eyebrow="Content"
          title="Latest Creations"
          action={
            <TextLink href={`${SITE_CONFIG.social.youtube ?? 'https://www.youtube.com/@RealTrueBeast'}/videos`}>
              All videos
            </TextLink>
          }
        />
        <div className="reveal grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {videos.map((v) => (
            <VideoCard key={v.id + v.category} video={v} />
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Merch
// ---------------------------------------------------------------------------

function MerchSection() {
  const { products, loading } = useProducts();
  const featured = products.filter((p) => p.availableForSale).slice(0, 4);
  const hasProducts = !loading && featured.length > 0;

  return (
    <section id="merch" className="section-band py-14 lg:py-16 scroll-mt-24">
      <div className={WRAP}>
        <SectionHeader eyebrow="Merch" title="Rep the Squad" action={<TextLink to="/merch">Shop all merch</TextLink>} />
        {hasProducts ? (
          <div className="reveal grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
            {featured.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        ) : (
          <div className="reveal glass p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center gap-6">
            <img src="/assets/logos/tb.png" alt="" className="w-16 h-16 object-contain shrink-0" />
            <div className="flex-1">
              <p className="font-display text-2xl text-white">The first drop is on the way</p>
              <p className="text-gray-400 mt-1">Official TrueBeast hoodies, tees and more, made to order and shipped to your door.</p>
            </div>
            <Link to="/merch" className="btn-secondary shrink-0">
              <ShoppingBag className="w-4 h-4" />
              Visit the store
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Discord / community
// ---------------------------------------------------------------------------

interface ReviewData {
  name: string;
  text: string;
}

const FALLBACK_REVIEWS: ReviewData[] = [
  { name: 'CanlPetThatDawg', text: 'Love this server! Game nights are so much fun and the movie nights are perfect for chilling with everyone. Really friendly community, always a good time!' },
  { name: 'Iron Lady', text: '10/10 review for TB. Always get a good laugh when he streams a scary game and he screams like a girl when he gets a fright. Highly recommend his tech support, quality service and definitely a tenacious problem solver.' },
  { name: "Ammar | Nuttin' hips", text: "Great people, great community, and it's chill, u can get a free tech support also 10/10 the guy beast is a BEAST go check it there" },
  { name: 'TrueBeast', text: 'Best server ever! (Definitely unbiased)' },
];

function CommunitySection() {
  const [reviews, setReviews] = useState<ReviewData[]>(FALLBACK_REVIEWS);

  useEffect(() => {
    FirebaseDB.getAllReviews()
      .then((all: { status?: string; text?: string; name?: string }[]) => {
        const approved = all
          .filter((r) => r.status === 'approved' && r.text)
          .slice(0, 4)
          .map((r) => ({ name: r.name || 'Anonymous', text: r.text as string }));
        if (approved.length > 0) setReviews(approved);
      })
      .catch(() => {});
  }, []);

  const features = [
    { icon: <Calendar className="w-4 h-4" />, text: 'Game nights every Friday' },
    { icon: <Film className="w-4 h-4" />, text: 'Movie nights every Saturday' },
    { icon: <Mic className="w-4 h-4" />, text: 'Voice chats that go way too late' },
    { icon: <UserPlus className="w-4 h-4" />, text: 'Friends who actually get you' },
  ];

  return (
    <section id="discord" className="py-14 lg:py-16 scroll-mt-24">
      <div className={WRAP}>
        <div className="reveal glass relative overflow-hidden p-6 sm:p-10 grid lg:grid-cols-[1fr_1.15fr] gap-10 items-start">
          <div className="absolute -top-32 -right-32 w-80 h-80 bg-indigo-500/10 blur-3xl rounded-full pointer-events-none" aria-hidden />
          <div className="relative">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gray-400 mb-2">Community</p>
            <h2 className="font-display text-3xl sm:text-4xl text-white leading-none">Join the Discord</h2>
            <p className="text-gray-400 leading-relaxed mt-4 max-w-md">
              Not just a server, a family. We game together, hang out and look out for each other. Come meet the squad.
            </p>
            <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-3 mt-6">
              {features.map((f) => (
                <li key={f.text} className="flex items-center gap-3 text-sm text-gray-300">
                  <span className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center bg-white/5 border border-white/10 text-gray-200">{f.icon}</span>
                  {f.text}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-3 mt-8">
              <a href={SITE_CONFIG.social.discord ?? 'https://discord.gg/Nk8vekY'} target="_blank" rel="noopener noreferrer" className="btn-primary">
                <DiscordIcon size={18} />
                Join the Discord
              </a>
              <Link to="/submit-review" className="btn-secondary" data-track="review_cta">
                <MessageCircle className="w-4 h-4" />
                Leave a review
              </Link>
            </div>
          </div>

          <div className="relative grid sm:grid-cols-2 gap-3">
            {reviews.map((r) => (
              <figure key={r.name} className="bg-white/[0.03] border border-white/10 rounded-xl p-4">
                <div className="flex items-center gap-2.5 mb-2.5">
                  <span className="w-8 h-8 shrink-0 rounded-full bg-neutral-200 text-neutral-900 flex items-center justify-center text-xs font-bold">
                    {r.name.charAt(0).toUpperCase()}
                  </span>
                  <figcaption className="text-sm font-semibold text-white truncate">{r.name}</figcaption>
                </div>
                <blockquote className="text-gray-400 text-sm leading-relaxed line-clamp-4">"{r.text}"</blockquote>
              </figure>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Connect
// ---------------------------------------------------------------------------

function ConnectSection() {
  const { social } = SITE_CONFIG;
  const socials = [
    social.youtube && { key: 'youtube', label: 'YouTube', handle: '@RealTrueBeast', url: social.youtube, icon: <Youtube className="w-6 h-6" />, hover: 'group-hover:text-red-500' },
    social.discord && { key: 'discord', label: 'Discord', handle: 'Join the server', url: social.discord, icon: <DiscordIcon size={24} />, hover: 'group-hover:text-indigo-400' },
    social.twitch && { key: 'twitch', label: 'Twitch', handle: 'realtruebeast', url: social.twitch, icon: <TwitchIcon size={24} />, hover: 'group-hover:text-white' },
    social.tiktok && { key: 'tiktok', label: 'TikTok', handle: '@realtruebeast', url: social.tiktok, icon: <TikTokIcon size={24} />, hover: 'group-hover:text-white' },
    social.twitter && { key: 'twitter', label: 'Twitter / X', handle: '@TrueBeast_YT', url: social.twitter, icon: <TwitterIcon size={24} />, hover: 'group-hover:text-white' },
    social.instagram && { key: 'instagram', label: 'Instagram', handle: '@truebeasttv', url: social.instagram, icon: <InstagramIcon size={24} />, hover: 'group-hover:text-white' },
  ].filter(Boolean) as { key: string; label: string; handle: string; url: string; icon: React.ReactNode; hover: string }[];

  return (
    <section id="connect" className="section-band py-14 lg:py-16 scroll-mt-24">
      <div className={WRAP}>
        <SectionHeader eyebrow="Connect" title="Let's Link Up" />
        <div className="reveal grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {socials.map((s) => (
            <a
              key={s.key}
              href={s.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group glass card-lift p-4 flex flex-col items-center text-center"
              data-track={`social_${s.key}`}
            >
              <span className={`text-gray-300 transition-colors ${s.hover}`}>{s.icon}</span>
              <span className="text-white text-sm font-semibold mt-3">{s.label}</span>
              <span className="text-gray-500 text-xs mt-0.5 truncate max-w-full">{s.handle}</span>
            </a>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 mt-8">
          <Link to="/tech-support" className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors" data-track="tech_support_cta">
            <Wrench className="w-4 h-4" />
            Need tech help? Submit a ticket
          </Link>
          {SITE_CONFIG.donationUrl && (
            <a
              href={SITE_CONFIG.donationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors"
              data-track="donation_link"
            >
              <Gift className="w-4 h-4" />
              Support the channel
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function Home() {
  useScrollReveal();
  const slots = useVideoSlots();
  const more = [slots.short, slots.stream, slots.popular].filter(Boolean) as Video[];

  return (
    <PageLayout title="TrueBeast | Kiernen Irons" description="Gaming, community, and good vibes. TrueBeast by Kiernen Irons.">
      <HeroSection latest={slots.latest} />
      <ContentSection videos={more} />
      <MerchSection />
      <CommunitySection />
      <ConnectSection />
    </PageLayout>
  );
}
