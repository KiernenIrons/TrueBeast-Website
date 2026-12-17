import { useEffect, useState, type ReactNode } from 'react';
import ThemeLogo from '@/components/brand/ThemeLogo';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Package, LifeBuoy, Shield, LogOut, ArrowRight, ExternalLink, Loader2, MessageSquare, Clock, Truck, Store,
  UserRound, KeyRound, SlidersHorizontal, HelpCircle, PanelLeftClose, PanelLeftOpen, Sun, Moon, Puzzle, Heart,
} from 'lucide-react';
import PuzzlesPanel from '@/pages/account/PuzzlesPanel';
import PerksPanel from '@/pages/account/PerksPanel';
import { ProfileCard, EmailCard, PasswordCard, DeleteAccountCard } from '@/pages/account/ProfileSettings';
import { DiscordIcon } from '@/components/shared/DiscordIcon';
import { useTheme } from '@/hooks/useTheme';
import { usePrefs, setPref } from '@/lib/prefs';
import { useSiteSettings } from '@/lib/siteSettings';
import { SITE_CONFIG } from '@/config';
import PageLayout from '@/components/layout/PageLayout';
import { useAuth } from '@/contexts/AuthContext';
import { FirebaseDB, type Ticket } from '@/lib/firebase';
import { SHOPIFY_CONFIG } from '@/lib/shopify';
import { useShopPublic } from '@/lib/shopConfig';

const WRAP = 'max-w-5xl mx-auto px-5 sm:px-8';
const LOCAL_TICKETS_KEY = 'tb_my_ticket_ids';

const STATUS: Record<string, { label: string; cls: string }> = {
  open: { label: 'Open', cls: 'bg-orange-500/15 text-orange-300 border-orange-400/30' },
  'in-progress': { label: 'In progress', cls: 'bg-violet-500/15 text-violet-300 border-violet-400/30' },
  resolved: { label: 'Resolved', cls: 'bg-white/5 text-gray-300 border-white/15' },
  closed: { label: 'Closed', cls: 'bg-white/5 text-gray-400 border-white/10' },
  urgent: { label: 'Urgent', cls: 'bg-red-500/15 text-red-300 border-red-400/30' },
};

function formatDate(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function localTicketIds(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(LOCAL_TICKETS_KEY) || '[]');
    return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}


// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

function OrdersPanel({ email }: { email: string | null }) {
  const shop = useShopPublic();
  const live = Boolean(shop.storeDomain && shop.storefrontToken);
  return (
    <div className="glass rounded-2xl p-6 sm:p-7">
      {live ? (
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <div className="flex-1">
            <p className="text-white font-semibold">Your orders, receipts and tracking</p>
            <p className="text-gray-400 text-sm mt-1.5 leading-relaxed">
              Orders are processed securely by our store. Open your order history and sign in with{' '}
              <span className="text-gray-200">{email ?? 'the email you ordered with'}</span>. You'll get a one-time code by
              email, so there's no extra password to remember.
            </p>
          </div>
          <div className="flex flex-col gap-2 shrink-0">
            <a
              href={`https://${SHOPIFY_CONFIG.storeDomain}/account`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary rounded-xl"
            >
              View my orders <ExternalLink className="w-4 h-4" />
            </a>
            <Link to="/merch/track" className="btn-secondary rounded-xl">
              <Truck className="w-4 h-4" /> Track a parcel
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <div className="flex-1">
            <p className="text-white font-semibold">No orders yet</p>
            <p className="text-gray-400 text-sm mt-1.5 leading-relaxed">
              The TrueBeast store is opening soon. When you order, your receipts and tracking will be one click away from here.
            </p>
          </div>
          <Link to="/merch" className="btn-secondary rounded-xl shrink-0">
            <Store className="w-4 h-4" /> Visit the store
          </Link>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------------

function TicketsPanel({ uid, email }: { uid: string; email: string | null }) {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const mine = await FirebaseDB.getTicketsForUser(uid, email);
      const have = new Set(mine.map((t) => t.id));
      // Tickets sent from this browser before signing in.
      const extra = await Promise.all(
        localTicketIds().filter((id) => !have.has(id)).map((id) => FirebaseDB.getTicket(id).catch(() => null)),
      );
      const all = [...mine, ...extra.filter((t): t is Ticket => !!t)];
      all.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      if (!cancelled) setTickets(all);
    })().catch(() => { if (!cancelled) setTickets([]); });
    return () => { cancelled = true; };
  }, [uid, email]);

  if (tickets === null) {
    return (
      <div className="glass rounded-2xl p-10 flex items-center justify-center gap-3 text-gray-400 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-orange-300" /> Loading your tickets…
      </div>
    );
  }

  if (tickets.length === 0) {
    return (
      <div className="glass rounded-2xl p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center gap-5">
        <div className="flex-1">
          <p className="text-white font-semibold">No support tickets</p>
          <p className="text-gray-400 text-sm mt-1.5">PC acting up? Send a ticket and the replies will show up here.</p>
        </div>
        <Link to="/tech-support" className="btn-secondary rounded-xl shrink-0">
          Submit a ticket <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {tickets.map((t) => {
        const s = STATUS[String(t.status)] ?? STATUS.open;
        const replies = Array.isArray(t.responses) ? t.responses.length : 0;
        return (
          <Link
            key={t.id}
            to={`/ticket?id=${encodeURIComponent(t.id)}`}
            className="glass card-lift rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6"
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 mb-1.5">
                <span className="font-mono text-xs text-gray-400">{t.id}</span>
                <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${s.cls}`}>{s.label}</span>
              </div>
              <p className="text-white font-semibold truncate">{String(t.subject || 'Support request')}</p>
            </div>
            <div className="flex items-center gap-5 text-sm text-gray-400 shrink-0">
              <span className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" />{formatDate(t.createdAt)}</span>
              <span className="flex items-center gap-1.5"><MessageSquare className="w-3.5 h-3.5" />{replies}</span>
              <ArrowRight className="w-4 h-4 text-orange-300" />
            </div>
          </Link>
        );
      })}
      <Link to="/tech-support" className="text-sm font-semibold text-orange-300 hover:text-orange-200 self-start mt-1">
        Submit another ticket →
      </Link>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

function Switch({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <div className="flex items-start justify-between gap-6 py-4 first:pt-0 last:pb-0 border-b border-white/10 last:border-0">
      <div>
        <p className="text-white font-medium">{label}</p>
        <p className="text-sm text-gray-400 mt-1">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on)}
        className={`relative shrink-0 w-12 h-7 rounded-full transition-colors ${on ? 'bg-orange-500' : 'bg-white/15'}`}
      >
        <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  );
}

function PreferencesPanel() {
  const { isLight, toggle } = useTheme();
  const prefs = usePrefs();
  const { snow } = useSiteSettings();
  return (
    <div className="glass rounded-2xl p-6 sm:p-7">
      <div className="flex items-start justify-between gap-6 pb-4 border-b border-white/10">
        <div>
          <p className="text-white font-medium">Theme</p>
          <p className="text-sm text-gray-400 mt-1">Pick how the site looks on this device.</p>
        </div>
        <div className="flex shrink-0 rounded-xl border border-white/10 p-1 gap-1" role="group" aria-label="Theme">
          {[{ light: false, label: 'Dark', icon: <Moon className="w-4 h-4" /> }, { light: true, label: 'Light', icon: <Sun className="w-4 h-4" /> }].map((o) => (
            <button
              key={o.label}
              type="button"
              aria-pressed={isLight === o.light}
              onClick={() => { if (isLight !== o.light) toggle(); }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
                isLight === o.light ? 'bg-orange-500 text-[#1a0c08]' : 'text-gray-400 hover:text-white'
              }`}
            >
              {o.icon}{o.label}
            </button>
          ))}
        </div>
      </div>
      <div className="pt-4">
        <Switch
          on={prefs.reduceEffects}
          onChange={(v) => setPref('reduceEffects', v)}
          label="Reduce effects"
          hint="Turns off blur and most animation. Handy on older computers or if motion bothers you."
        />
        <Switch
          on={prefs.hideSnow}
          onChange={(v) => setPref('hideSnow', v)}
          label="Hide seasonal effects"
          hint={snow ? "Snow is falling on the site right now. Switch this on to hide it, and other holiday effects like fireworks, just for you." : 'Hides holiday effects like snow, fireworks and hearts just for you.'}
        />
      </div>
      <p className="text-xs text-gray-500 mt-5">These settings are saved in this browser.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Help
// ---------------------------------------------------------------------------

const DISCORD_URL = SITE_CONFIG.social.discord ?? 'https://discord.gg/Nk8vekY';

function HelpPanel() {
  const items = [
    { icon: <LifeBuoy className="w-5 h-5" />, title: 'Get tech support', text: 'PC, network or streaming trouble? Send a ticket and get a reply within 24 to 48 hours.', to: '/tech-support', cta: 'Submit a ticket' },
    { icon: <DiscordIcon size={20} />, title: 'Ask on Discord', text: 'Quick questions, giveaways and hanging out. The community and mods are around most days.', href: DISCORD_URL, cta: 'Open Discord' },
    { icon: <Truck className="w-5 h-5" />, title: 'Where is my order?', text: 'Track a merch parcel with your order number and email.', to: '/merch/track', cta: 'Track an order' },
    { icon: <HelpCircle className="w-5 h-5" />, title: 'Common questions', text: 'Answers about tickets, what info to include and how replies reach you.', to: '/tech-support#faq', cta: 'Read the FAQ' },
  ];
  return (
    <div className="grid sm:grid-cols-2 gap-4">
      {items.map((it) => {
        const inner = (
          <>
            <span className="w-10 h-10 rounded-xl bg-orange-500/15 text-orange-300 flex items-center justify-center">{it.icon}</span>
            <p className="text-white font-semibold mt-4">{it.title}</p>
            <p className="text-sm text-gray-400 mt-1.5 leading-relaxed flex-1">{it.text}</p>
            <span className="text-sm font-semibold text-orange-300 mt-4 inline-flex items-center gap-1.5">
              {it.cta} {it.href ? <ExternalLink className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
            </span>
          </>
        );
        const cls = 'glass card-lift rounded-2xl p-6 flex flex-col';
        return it.href ? (
          <a key={it.title} href={it.href} target="_blank" rel="noopener noreferrer" className={cls}>{inner}</a>
        ) : (
          <Link key={it.title} to={it.to!} className={cls}>{inner}</Link>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page: sidebar + one section at a time (#general, #security, ...)
// ---------------------------------------------------------------------------

type SectionId = 'general' | 'security' | 'orders' | 'perks' | 'tickets' | 'puzzles' | 'preferences' | 'help';

const SECTIONS: { id: SectionId; label: string; icon: ReactNode; blurb: string }[] = [
  { id: 'general', label: 'General', icon: <UserRound className="w-[18px] h-[18px]" />, blurb: 'Your profile photo and username.' },
  { id: 'security', label: 'Security', icon: <KeyRound className="w-[18px] h-[18px]" />, blurb: 'Your sign-in email, password, and deleting your account.' },
  { id: 'orders', label: 'Orders', icon: <Package className="w-[18px] h-[18px]" />, blurb: 'Merch orders, receipts and tracking.' },
  { id: 'perks', label: 'Supporter perks', icon: <Heart className="w-[18px] h-[18px]" />, blurb: 'Twitch subscribers get their own merch discounts.' },
  { id: 'tickets', label: 'Support tickets', icon: <MessageSquare className="w-[18px] h-[18px]" />, blurb: 'Tech support requests and replies.' },
  { id: 'puzzles', label: 'Puzzles', icon: <Puzzle className="w-[18px] h-[18px]" />, blurb: 'Jigsaw puzzles you took part in, and your stats.' },
  { id: 'preferences', label: 'Preferences', icon: <SlidersHorizontal className="w-[18px] h-[18px]" />, blurb: 'Theme and effects on this device.' },
  { id: 'help', label: 'Help', icon: <HelpCircle className="w-[18px] h-[18px]" />, blurb: 'Ways to get help from TrueBeast.' },
];
const ALIASES: Record<string, SectionId> = { settings: 'general', profile: 'general', password: 'security', email: 'security', delete: 'security' };
const COLLAPSE_KEY = 'tb-account-sidebar';

function sectionFromHash(hash: string): SectionId {
  const h = hash.replace('#', '');
  if (SECTIONS.some((s) => s.id === h)) return h as SectionId;
  return ALIASES[h] ?? 'general';
}

export default function Account() {
  const { user, loading, isAdmin, logout, openAuth, photo, displayName } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const section = sectionFromHash(location.hash);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      return !c;
    });
  };

  // New section: back to the top of the page content.
  useEffect(() => {
    if (window.scrollY > 120) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [section]);

  if (loading) {
    return (
      <PageLayout title="My account | TrueBeast">
        <div className="min-h-[60vh] flex items-center justify-center">
          <Loader2 className="w-7 h-7 animate-spin text-orange-300" />
        </div>
      </PageLayout>
    );
  }

  if (!user) {
    return (
      <PageLayout title="My account | TrueBeast">
        <section className={`${WRAP} py-16 sm:py-24`}>
          <div className="glass rounded-3xl p-8 sm:p-12 max-w-xl mx-auto text-center">
            <ThemeLogo kind="tb" alt="" className="w-14 h-14 mx-auto mb-5" />
            <h1 className="font-display text-4xl text-white">Your TrueBeast account</h1>
            <p className="text-gray-400 mt-3 leading-relaxed">
              Sign in to see your merch orders and support tickets in one place.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center mt-8">
              <button type="button" onClick={() => openAuth('register')} className="btn-primary rounded-xl">Create account</button>
              <button type="button" onClick={() => openAuth('signin')} className="btn-secondary rounded-xl">Sign in</button>
            </div>
          </div>
        </section>
      </PageLayout>
    );
  }

  const since = formatDate(user.metadata.creationTime ?? undefined);
  const current = SECTIONS.find((s) => s.id === section)!;
  const go = (id: SectionId) => navigate({ hash: id }, { replace: false });

  const avatarEl = (cls: string, text: string) =>
    photo ? (
      <img src={photo} alt="" referrerPolicy="no-referrer" className={`${cls} rounded-xl object-cover shrink-0`} />
    ) : (
      <span className={`${cls} ${text} rounded-xl bg-orange-500 text-[#1a0c08] font-bold flex items-center justify-center shrink-0`}>
        {displayName.charAt(0).toUpperCase()}
      </span>
    );

  const navBtn = (s: (typeof SECTIONS)[number]) => {
    const active = s.id === section;
    return (
      <button
        key={s.id}
        type="button"
        onClick={() => go(s.id)}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? s.label : undefined}
        className={`group flex items-center gap-3 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap ${
          collapsed ? 'lg:justify-center lg:px-0 lg:w-11 lg:h-11' : ''
        } px-3.5 py-2.5 ${
          active ? 'bg-orange-500/15 text-orange-300' : 'text-gray-300 hover:text-white hover:bg-white/10'
        }`}
      >
        <span className="shrink-0">{s.icon}</span>
        <span className={collapsed ? 'lg:sr-only' : ''}>{s.label}</span>
      </button>
    );
  };

  return (
    <PageLayout title={`${current.label} · My account | TrueBeast`}>
      <section className="max-w-7xl mx-auto px-5 sm:px-8 pt-6 pb-16 sm:pt-10">
        <div className="flex flex-col lg:flex-row gap-6 lg:gap-8 items-start">
          {/* Sidebar: a column on desktop (collapsible), a scrolling tab row on phones */}
          <aside
            className={`w-full lg:sticky lg:top-24 shrink-0 transition-[width] duration-300 ${collapsed ? 'lg:w-[76px]' : 'lg:w-64'}`}
            aria-label="Account sections"
          >
            <div className={`glass rounded-2xl p-3 ${collapsed ? 'lg:px-2' : ''}`}>
              <div className={`hidden lg:flex items-center gap-3 p-2 pb-4 mb-2 border-b border-white/10 ${collapsed ? 'justify-center' : ''}`}>
                {avatarEl('w-10 h-10', 'text-base')}
                {!collapsed && (
                  <div className="min-w-0">
                    <p className="text-white font-semibold truncate">{displayName}</p>
                    <p className="text-xs text-gray-400 truncate">{user.email}</p>
                  </div>
                )}
              </div>
              <nav className={`flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible -mx-1 px-1 ${collapsed ? 'lg:items-center' : ''}`}>
                {SECTIONS.map(navBtn)}
              </nav>
              <div className={`hidden lg:flex flex-col gap-1 mt-2 pt-2 border-t border-white/10 ${collapsed ? 'items-center' : ''}`}>
                {isAdmin && (
                  <Link
                    to="/admin"
                    title={collapsed ? 'Admin panel' : undefined}
                    className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-gray-300 hover:text-white hover:bg-white/10 ${collapsed ? 'justify-center !px-0 w-11 h-11' : ''}`}
                  >
                    <Shield className="w-[18px] h-[18px] shrink-0" />
                    <span className={collapsed ? 'sr-only' : ''}>Admin panel</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={logout}
                  title={collapsed ? 'Sign out' : undefined}
                  className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-gray-300 hover:text-white hover:bg-white/10 ${collapsed ? 'justify-center !px-0 w-11 h-11' : ''}`}
                >
                  <LogOut className="w-[18px] h-[18px] shrink-0" />
                  <span className={collapsed ? 'sr-only' : ''}>Sign out</span>
                </button>
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                  aria-expanded={!collapsed}
                  className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm text-gray-400 hover:text-white hover:bg-white/10 ${collapsed ? 'justify-center !px-0 w-11 h-11' : ''}`}
                >
                  {collapsed ? <PanelLeftOpen className="w-[18px] h-[18px]" /> : <PanelLeftClose className="w-[18px] h-[18px]" />}
                  {!collapsed && 'Collapse'}
                </button>
              </div>
            </div>
          </aside>

          {/* Section content */}
          <div className="flex-1 min-w-0 w-full">
            <header className="flex flex-wrap items-end justify-between gap-4 mb-6">
              <div>
                <h1 className="font-display text-4xl sm:text-5xl text-white leading-none">{current.label}</h1>
                <p className="text-gray-400 mt-2">{current.blurb}</p>
              </div>
              <div className="flex gap-2 lg:hidden">
                {isAdmin && (
                  <Link to="/admin" className="btn-secondary !py-2 !px-3.5 rounded-xl"><Shield className="w-4 h-4" /> Admin</Link>
                )}
                <button type="button" onClick={logout} className="btn-secondary !py-2 !px-3.5 rounded-xl"><LogOut className="w-4 h-4" /> Sign out</button>
              </div>
            </header>

            {section === 'general' && (
              <div className="flex flex-col gap-5">
                <ProfileCard />
                <div className="glass rounded-2xl p-6 sm:p-7 grid sm:grid-cols-3 gap-5 text-sm">
                  <div><p className="text-gray-500">Signed in as</p><p className="text-white font-medium mt-1 break-all">{user.email}</p></div>
                  <div><p className="text-gray-500">Member since</p><p className="text-white font-medium mt-1">{since || '—'}</p></div>
                  <div><p className="text-gray-500">Sign-in method</p><p className="text-white font-medium mt-1">{FirebaseDB.hasPassword(user) ? 'Email and password' : 'Google'}</p></div>
                </div>
              </div>
            )}

            {section === 'security' && (
              <div className="flex flex-col gap-5">
                <div className="grid xl:grid-cols-2 gap-5 items-start">
                  <EmailCard />
                  <PasswordCard />
                </div>
                <DeleteAccountCard />
              </div>
            )}

            {section === 'orders' && <OrdersPanel email={user.email} />}

            {section === 'tickets' && (
              <>
                {!user.emailVerified && (
                  <p className="text-sm text-gray-400 mb-4">
                    Verify your email (check your inbox for the link) to also see tickets you sent before you made an account.
                  </p>
                )}
                <TicketsPanel uid={user.uid} email={user.emailVerified ? user.email : null} />
              </>
            )}

            {section === 'puzzles' && <PuzzlesPanel />}
            {section === 'perks' && <PerksPanel />}

            {section === 'preferences' && <PreferencesPanel />}

            {section === 'help' && <HelpPanel />}
          </div>
        </div>
      </section>
    </PageLayout>
  );
}
