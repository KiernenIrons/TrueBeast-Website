import { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X, Sun, Moon, ChevronDown, Youtube, Shield, LogOut, LogIn, ShoppingBag, User as UserIcon, Package, LifeBuoy } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import { DiscordIcon } from '@/components/shared/DiscordIcon';
import { useAuth } from '@/contexts/AuthContext';
import { useCart } from '@/contexts/CartContext';
import AuthModal from '@/components/auth/AuthModal';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface NavItem {
  label: string;
  to?: string;
  href?: string;
  color?: string;
  icon?: React.ReactNode;
  dropdown?: DropdownItem[];
}

interface DropdownItem {
  label: string;
  to: string;
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

const DISCORD_URL = 'https://discord.gg/Nk8vekY';
const YOUTUBE_URL = 'https://www.youtube.com/@RealTrueBeast';

const homeDropdownItems: DropdownItem[] = [
  { label: 'Videos', to: '/#content' },
  { label: 'Merch', to: '/#merch' },
  { label: 'Discord', to: '/#discord' },
  { label: 'Connect', to: '/#connect' },
];

const techSupportDropdownItems: DropdownItem[] = [
  { label: 'Submit Ticket', to: '/tech-support' },
  { label: 'My Tickets', to: '/my-tickets' },
];

const navItems: NavItem[] = [
  {
    label: 'Home',
    to: '/',
    dropdown: homeDropdownItems,
  },
  {
    label: 'Merch',
    to: '/merch',
    color: 'text-green-400 hover:text-green-300',
    dropdown: [
      { label: 'Shop', to: '/merch' },
      { label: 'Track Order', to: '/merch/track' },
    ],
  },
  { label: 'Giveaways', to: '/giveaways' },
  { label: 'Toolkit', to: '/tools' },
  {
    label: 'Tech Support',
    to: '/tech-support',
    dropdown: techSupportDropdownItems,
  },
  {
    label: 'Games',
    to: '/games',
    color: 'text-emerald-400 hover:text-emerald-300',
  },
  {
    label: 'Discord',
    href: DISCORD_URL,
    color: 'text-indigo-400 hover:text-indigo-300',
    icon: <DiscordIcon className="w-4 h-4" />,
  },
  {
    label: 'Subscribe',
    href: YOUTUBE_URL,
    color: 'text-red-400 hover:text-red-300',
    icon: <Youtube className="w-4 h-4" />,
  },
];

// ---------------------------------------------------------------------------
// Shared button classes
// ---------------------------------------------------------------------------

const btnBase =
  'border border-white/10 bg-white/5 hover:bg-white/10 hover:border-white/20 px-3.5 py-2 rounded-xl text-sm font-medium text-gray-200 hover:text-white transition-all';

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function Navigation() {
  const { isLight, toggle: toggleTheme } = useTheme();
  const location = useLocation();
  const { user, loading, isAdmin, logout, openAuth } = useAuth();
  const { count: cartCount, openCart } = useCart();

  const cartButton = cartCount > 0 && (
    <button
      type="button"
      onClick={openCart}
      aria-label={`Open cart (${cartCount} items)`}
      className={`${btnBase} p-2 relative text-green-400 hover:text-green-300`}
    >
      <ShoppingBag className="w-4 h-4" />
      <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-green-500 text-green-950 text-[10px] font-bold flex items-center justify-center">
        {cartCount}
      </span>
    </button>
  );

  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);


  const navRef = useRef<HTMLDivElement>(null);
  const dropdownTimeouts = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // ---- Scroll listener ----
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 50);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // ---- Close mobile menu on route change ----
  useEffect(() => {
    setMobileOpen(false);
    setOpenDropdown(null);
  }, [location.pathname]);

  // ---- Close dropdown on outside click ----
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // ---- Dropdown hover helpers ----
  const openDropdownFor = useCallback((label: string) => {
    const existing = dropdownTimeouts.current.get(label);
    if (existing) clearTimeout(existing);
    setOpenDropdown(label);
  }, []);

  const closeDropdownFor = useCallback((label: string) => {
    const t = setTimeout(() => {
      setOpenDropdown((cur) => (cur === label ? null : cur));
    }, 150);
    dropdownTimeouts.current.set(label, t);
  }, []);

  // ---- Handle anchor links (scroll on homepage, navigate otherwise) ----
  const handleAnchorClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, to: string) => {
      const [path, hash] = to.split('#');
      if (location.pathname === (path || '/') && hash) {
        e.preventDefault();
        const el = document.getElementById(hash);
        el?.scrollIntoView({ behavior: 'smooth' });
        setOpenDropdown(null);
        setMobileOpen(false);
      }
    },
    [location.pathname],
  );

  // ---- Account ----
  const handleLogout = useCallback(async () => {
    setOpenDropdown(null);
    await logout();
  }, [logout]);

  const openLoginModal = useCallback(() => openAuth('signin'), [openAuth]);

  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Account';
  const initial = displayName.charAt(0).toUpperCase();

  const accountLinks = [
    { label: 'My account', to: '/account', icon: <UserIcon className="w-4 h-4" /> },
    { label: 'Orders', to: '/account#orders', icon: <Package className="w-4 h-4" /> },
    { label: 'Support tickets', to: '/account#tickets', icon: <LifeBuoy className="w-4 h-4" /> },
    ...(isAdmin ? [{ label: 'Admin panel', to: '/admin', icon: <Shield className="w-4 h-4" /> }] : []),
  ];

  const avatar = (size: string) =>
    user?.photoURL ? (
      <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className={`${size} rounded-full object-cover`} />
    ) : (
      <span className={`${size} rounded-full bg-orange-500 text-[#1a0c08] text-xs font-bold flex items-center justify-center`}>
        {initial}
      </span>
    );

  // ---- Render a single desktop nav item ----
  const renderNavLink = (item: NavItem) => {
    const colorClass = item.color ?? 'text-gray-200 hover:text-white';
    const classes = `${btnBase} ${colorClass} flex items-center gap-2`;

    if (item.href) {
      return (
        <a
          key={item.label}
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
          className={classes}
        >
          {item.icon}
          {item.label}
        </a>
      );
    }

    if (item.dropdown) {
      const isOpen = openDropdown === item.label;
      return (
        <div
          key={item.label}
          className="relative"
          onMouseEnter={() => openDropdownFor(item.label)}
          onMouseLeave={() => closeDropdownFor(item.label)}
        >
          <Link to={item.to!} className={`${classes} group`}>
            {item.label}
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-300 ${
                isOpen ? 'rotate-180' : ''
              }`}
            />
          </Link>

          <div
            className={`nav-dropdown absolute left-0 top-full mt-2 min-w-[180px] rounded-xl shadow-2xl py-2 z-50 transition-all duration-200 origin-top ${
              isOpen
                ? 'opacity-100 scale-100 pointer-events-auto'
                : 'opacity-0 scale-95 pointer-events-none'
            }`}
          >
            {item.dropdown.map((sub) => (
              <Link
                key={sub.label}
                to={sub.to}
                onClick={(e) => handleAnchorClick(e as unknown as React.MouseEvent<HTMLAnchorElement>, sub.to)}
                className="block px-4 py-2.5 text-sm text-gray-300 hover:text-white hover:bg-white/5 transition-colors"
              >
                {sub.label}
              </Link>
            ))}
          </div>
        </div>
      );
    }

    return (
      <Link key={item.label} to={item.to!} className={classes}>
        {item.icon}
        {item.label}
      </Link>
    );
  };

  // ---- Render a mobile nav item ----
  const renderMobileLink = (item: NavItem) => {
    const colorClass = item.color ?? 'text-gray-200 hover:text-white';
    const classes = `flex items-center gap-3 px-4 py-3 text-sm font-medium ${colorClass} hover:bg-white/5 rounded-xl transition-all`;

    if (item.href) {
      return (
        <a
          key={item.label}
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
          className={classes}
          onClick={() => setMobileOpen(false)}
        >
          {item.icon}
          {item.label}
        </a>
      );
    }

    return (
      <div key={item.label}>
        <Link
          to={item.to!}
          className={classes}
          onClick={() => setMobileOpen(false)}
        >
          {item.icon}
          {item.label}
        </Link>

        {item.dropdown?.map((sub) => (
          <Link
            key={sub.label}
            to={sub.to}
            onClick={(e) => {
              handleAnchorClick(e as unknown as React.MouseEvent<HTMLAnchorElement>, sub.to);
              setMobileOpen(false);
            }}
            className="block pl-10 pr-4 py-2 text-sm text-gray-400 hover:text-white hover:bg-white/5 rounded-xl transition-colors"
          >
            {sub.label}
          </Link>
        ))}
      </div>
    );
  };

  return (
    <>
      <nav
        ref={navRef}
        className={`fixed top-0 inset-x-0 z-50 transition-all duration-500 ${
          scrolled ? 'py-2' : 'py-4'
        }`}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-8">
          <div
            className={`glass rounded-2xl px-6 py-4 transition-all duration-500 ${scrolled ? 'shadow-2xl shadow-black/50' : ''}`}
            style={{ background: isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(30, 17, 28, 0.86)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}
          >
            {/* ---- Main row: Logo | Center nav | Right controls ---- */}
            <div className="grid items-center gap-2" style={{ gridTemplateColumns: 'auto 1fr auto' }}>

              {/* Col 1: Logo */}
              <Link to="/" onClick={() => { if (window.location.pathname === '/') window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="flex items-center group" aria-label="TrueBeast home">
                <img
                  src="/assets/logos/wordmark.png"
                  alt="TrueBeast"
                  width={1000}
                  height={245}
                  className="h-7 sm:h-8 w-auto object-contain transition-transform duration-300 group-hover:scale-105 group-hover:-rotate-1"
                />
              </Link>

              {/* Col 2: Centered desktop nav (collapses to nothing on mobile) */}
              <div className="hidden lg:flex items-center justify-center gap-2">
                {navItems.map(renderNavLink)}
              </div>

              {/* Col 3: Right controls (desktop auth + mobile hamburger) */}
              <div className="flex items-center gap-2 justify-end">
                {/* Desktop theme + auth */}
                <div className="hidden lg:flex items-center gap-2">
                  {cartButton}
                  <button
                    type="button"
                    onClick={toggleTheme}
                    aria-label="Toggle theme"
                    className={`${btnBase} p-2`}
                  >
                    {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                  </button>

                  {!loading && (
                    user ? (
                      <div
                        className="relative"
                        onMouseEnter={() => openDropdownFor('account')}
                        onMouseLeave={() => closeDropdownFor('account')}
                      >
                        <button
                          type="button"
                          onClick={() => setOpenDropdown((cur) => (cur === 'account' ? null : 'account'))}
                          aria-haspopup="menu"
                          aria-expanded={openDropdown === 'account'}
                          className={`${btnBase} flex items-center gap-2 !pl-1.5`}
                        >
                          {avatar('w-6 h-6')}
                          <span className="max-w-[7rem] truncate">{displayName}</span>
                          <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-300 ${openDropdown === 'account' ? 'rotate-180' : ''}`} />
                        </button>
                        <div
                          role="menu"
                          className={`nav-dropdown absolute right-0 top-full mt-2 w-60 rounded-xl shadow-2xl py-2 z-50 transition-all duration-200 origin-top-right ${
                            openDropdown === 'account' ? 'opacity-100 scale-100 pointer-events-auto' : 'opacity-0 scale-95 pointer-events-none'
                          }`}
                        >
                          <div className="px-4 pt-1.5 pb-3 mb-1 border-b border-white/10">
                            <div className="text-sm font-semibold text-white truncate">{displayName}</div>
                            <div className="text-xs text-gray-400 truncate">{user.email}</div>
                          </div>
                          {accountLinks.map((l) => (
                            <Link
                              key={l.label}
                              to={l.to}
                              role="menuitem"
                              onClick={() => setOpenDropdown(null)}
                              className={`flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-white/5 transition-colors ${
                                l.to === '/admin' ? 'text-orange-300 hover:text-orange-200' : 'text-gray-200 hover:text-white'
                              }`}
                            >
                              {l.icon}
                              {l.label}
                            </Link>
                          ))}
                          <button
                            type="button"
                            role="menuitem"
                            onClick={handleLogout}
                            className="w-full flex items-center gap-3 px-4 py-2.5 mt-1 border-t border-white/10 text-sm text-gray-300 hover:text-white hover:bg-white/5 transition-colors"
                          >
                            <LogOut className="w-4 h-4" />
                            Sign out
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={openLoginModal}
                        className={`${btnBase} flex items-center gap-2`}
                      >
                        <LogIn className="w-4 h-4" />
                        Sign in
                      </button>
                    )
                  )}
                </div>

                {/* Mobile theme + hamburger */}
                <div className="flex items-center gap-2 lg:hidden">
                  {cartButton}
                  <button
                    type="button"
                    onClick={toggleTheme}
                    aria-label="Toggle theme"
                    className={`${btnBase} p-2`}
                  >
                    {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileOpen((o) => !o)}
                    aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
                    className={`${btnBase} p-2`}
                  >
                    {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                  </button>
                </div>
              </div>
            </div>

            {/* ---- Mobile menu panel ---- */}
            <div
              className={`lg:hidden overflow-hidden transition-all duration-300 ${
                mobileOpen ? 'max-h-[80vh] opacity-100 mt-4 pt-4 border-t border-white/10' : 'max-h-0 opacity-0'
              }`}
            >
              <div className="flex flex-col gap-1">
                {navItems.map(renderMobileLink)}

                {/* Auth in mobile menu */}
                <div className="border-t border-white/10 mt-2 pt-2">
                  {user ? (
                    <>
                      <div className="flex items-center gap-3 px-4 py-3">
                        {avatar('w-8 h-8')}
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">{displayName}</div>
                          <div className="text-xs text-gray-400 truncate">{user.email}</div>
                        </div>
                      </div>
                      {accountLinks.map((l) => (
                        <Link
                          key={l.label}
                          to={l.to}
                          className={`flex items-center gap-3 px-4 py-3 text-sm font-medium hover:bg-white/5 rounded-xl transition-all ${
                            l.to === '/admin' ? 'text-orange-300 hover:text-orange-200' : 'text-gray-200 hover:text-white'
                          }`}
                          onClick={() => setMobileOpen(false)}
                        >
                          {l.icon}
                          {l.label}
                        </Link>
                      ))}
                      <button
                        type="button"
                        onClick={() => { handleLogout(); setMobileOpen(false); }}
                        className="w-full flex items-center gap-3 px-4 py-3 text-sm font-medium text-gray-200 hover:text-white hover:bg-white/5 rounded-xl transition-all"
                      >
                        <LogOut className="w-4 h-4" />
                        Sign out
                      </button>
                    </>
                  ) : (
                    <div className="flex gap-2 px-2 py-2">
                      <button
                        type="button"
                        onClick={() => { openAuth('signin'); setMobileOpen(false); }}
                        className="btn-secondary flex-1 rounded-xl"
                      >
                        <LogIn className="w-4 h-4" />
                        Sign in
                      </button>
                      <button
                        type="button"
                        onClick={() => { openAuth('register'); setMobileOpen(false); }}
                        className="btn-primary flex-1 rounded-xl"
                      >
                        Create account
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </nav>

      <AuthModal />
    </>
  );
}
