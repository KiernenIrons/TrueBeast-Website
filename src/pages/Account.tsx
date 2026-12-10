import { useEffect, useState } from 'react';
import ThemeLogo from '@/components/brand/ThemeLogo';
import { Link, useLocation } from 'react-router-dom';
import {
  Package, LifeBuoy, Shield, LogOut, ArrowRight, ExternalLink, Loader2, MessageSquare, Clock, Truck, Store, UserCog,
} from 'lucide-react';
import ProfileSettings from '@/pages/account/ProfileSettings';
import PageLayout from '@/components/layout/PageLayout';
import { useAuth } from '@/contexts/AuthContext';
import { FirebaseDB, type Ticket } from '@/lib/firebase';
import { SHOPIFY_CONFIG, isShopifyConfigured } from '@/lib/shopify';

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

function SectionTitle({ icon, title, id }: { icon: React.ReactNode; title: string; id: string }) {
  return (
    <h2 id={id} className="scroll-mt-28 flex items-center gap-3 font-display text-2xl text-white mb-4">
      <span className="w-9 h-9 rounded-xl bg-orange-500/15 text-orange-300 flex items-center justify-center">{icon}</span>
      {title}
    </h2>
  );
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

function OrdersPanel({ email }: { email: string | null }) {
  const live = isShopifyConfigured();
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
// Page
// ---------------------------------------------------------------------------

export default function Account() {
  const { user, loading, isAdmin, logout, openAuth, photo, displayName } = useAuth();
  const location = useLocation();

  // Jump to #settings / #orders / #tickets when linked from the header menu.
  useEffect(() => {
    if (!user || !location.hash) return;
    const t = setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 80);
    return () => clearTimeout(t);
  }, [user, location.hash]);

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

  const name = displayName;
  const since = formatDate(user.metadata.creationTime ?? undefined);

  return (
    <PageLayout title="My account | TrueBeast">
      <section className={`${WRAP} pt-8 pb-16 sm:pt-12`}>
        {/* Profile header */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-5 mb-10">
          {photo ? (
            <img src={photo} alt="" referrerPolicy="no-referrer" className="w-16 h-16 rounded-2xl object-cover" />
          ) : (
            <span className="w-16 h-16 rounded-2xl bg-orange-500 text-[#1a0c08] text-2xl font-bold flex items-center justify-center">
              {name.charAt(0).toUpperCase()}
            </span>
          )}
          <div className="flex-1 min-w-0">
            <h1 className="font-display text-4xl sm:text-5xl text-white leading-none">Hey, {name}</h1>
            <p className="text-gray-400 text-sm mt-2 truncate">
              {user.email}{since && <span className="text-gray-500"> · Member since {since}</span>}
            </p>
          </div>
          <div className="flex gap-2">
            {isAdmin && (
              <Link to="/admin" className="btn-primary rounded-xl">
                <Shield className="w-4 h-4" /> Admin panel
              </Link>
            )}
            <button type="button" onClick={logout} className="btn-secondary rounded-xl">
              <LogOut className="w-4 h-4" /> Sign out
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-12">
          <div>
            <SectionTitle id="settings" icon={<UserCog className="w-4.5 h-4.5" />} title="Profile & security" />
            <ProfileSettings />
          </div>
          <div>
            <SectionTitle id="orders" icon={<Package className="w-4.5 h-4.5" />} title="Orders" />
            <OrdersPanel email={user.email} />
          </div>
          <div>
            <SectionTitle id="tickets" icon={<LifeBuoy className="w-4.5 h-4.5" />} title="Support tickets" />
            {!user.emailVerified && (
              <p className="text-sm text-gray-400 mb-4">
                Verify your email (check your inbox for the link) to also see tickets you sent before you made an account.
              </p>
            )}
            <TicketsPanel uid={user.uid} email={user.emailVerified ? user.email : null} />
          </div>
        </div>
      </section>
    </PageLayout>
  );
}
