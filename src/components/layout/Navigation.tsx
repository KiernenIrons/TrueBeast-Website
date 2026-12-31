import { useState, useEffect, useRef, useCallback } from 'react';
import ThemeLogo from '@/components/brand/ThemeLogo';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X, Sun, Moon, ChevronDown, Youtube, Shield, LogOut, LogIn, ShoppingBag, User as UserIcon, Package, LifeBuoy, KeyRound } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import { DiscordIcon } from '@/components/shared/DiscordIcon';
import { useAuth } from '@/contexts/AuthContext';
import { useCart } from '@/contexts/CartContext';
import AuthModal from '@/components/auth/AuthModal';
import LocaleMenu from '@/components/layout/LocaleMenu';

// ---------------------------------------------------------------------------
// Flat, full-width header (Stream Glow mockup): wordmark, text links with the
// current page in orange, then cart / theme / account and an orange
// Subscribe button on the right.
// ---------------------------------------------------------------------------

interface NavItem {
  label: string;
  to: string;
  dropdown?: DropdownItem[];
}

interface DropdownItem {
  label: string;
  to: string;
}

const DISCORD_URL = 'https://discord.gg/Nk8vekY';
const YOUTUBE_URL = 'https://www.youtube.com/@RealTrueBeast';

const navItems: NavItem[] = [
  { label: 'Home', to: '/' },
  {
    label: 'Merch',
    to: '/merch',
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
    dropdown: [
      { label: 'Submit Ticket', to: '/tech-support' },
      { label: 'My Tickets', to: '/my-tickets' },
      { label: 'Reviews', to: '/reviews' },
    ],
  },
  { label: 'Games', to: '/games' },
];

const iconBtn =
  'w-9 h-9 rounded-xl flex items-center justify-center text-gray-300 hover:text-white hover:bg-white/10 transition-colors';

export default function Navigation() {
  const { isLight, toggle: toggleTheme } = useTheme();
  const location = useLocation();
  const { user, loading, isAdmin, logout, openAuth, photo, displayName } = useAuth();
  const { count: cartCount, openCart } = useCart();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const dropdownTimeouts = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // ---- Close menus on route change ----
  useEffect(() => {
    setMobileOpen(false);
    setOpenDropdown(null);
  }, [location.pathname]);

  // ---- Close dropdown on outside click ----
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) setOpenDropdown(null);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const openDropdownFor = useCallback((label: string) => {
    const existing = dropdownTimeouts.current.get(label);
    if (existing) clearTimeout(existing);
    setOpenDropdown(label);
  }, []);

  const closeDropdownFor = useCallback((label: string) => {
    const t = setTimeout(() => setOpenDropdown((cur) => (cur === label ? null : cur)), 150);
    dropdownTimeouts.current.set(label, t);
  }, []);

  const isActive = (to: string) =>
    to === '/' ? location.pathname === '/' : location.pathname === to || location.pathname.startsWith(`${to}/`)
      || (to === '/tech-support' && ['/my-tickets', '/ticket', '/reviews'].includes(location.pathname));

  // ---- Account ----
  const handleLogout = useCallback(async () => {
    setOpenDropdown(null);
    await logout();
  }, [logout]);

  const initial = displayName.charAt(0).toUpperCase();

  const accountLinks = [
    { label: 'My account', to: '/account', icon: <UserIcon className="w-4 h-4" /> },
    { label: 'Security', to: '/account#security', icon: <KeyRound className="w-4 h-4" /> },
    { label: 'Orders', to: '/account#orders', icon: <Package className="w-4 h-4" /> },
    { label: 'Support tickets', to: '/account#tickets', icon: <LifeBuoy className="w-4 h-4" /> },
    ...(isAdmin ? [{ label: 'Admin panel', to: '/admin', icon: <Shield className="w-4 h-4" /> }] : []),
  ];

  const avatar = (size: string) =>
    photo ? (
      <img src={photo} alt="" referrerPolicy="no-referrer" className={`${size} rounded-full object-cover`} />
    ) : (
      <span className={`${size} rounded-full bg-orange-500 text-[#1a0c08] text-xs font-bold flex items-center justify-center`}>
        {initial}
      </span>
    );

  const cartButton = cartCount > 0 && (
    <button type="button" onClick={openCart} aria-label={`Open cart (${cartCount} items)`} className={`${iconBtn} relative`}>
      <ShoppingBag className="w-4 h-4" />
      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-500 text-[#1a0c08] text-[10px] font-bold flex items-center justify-center">
        {cartCount}
      </span>
    </button>
  );

  const themeButton = (
    <button type="button" onClick={toggleTheme} aria-label="Toggle theme" className={iconBtn}>
      {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
    </button>
  );

  // ---- Desktop link ----
  const renderNavLink = (item: NavItem) => {
    const cls = `flex items-center gap-1 px-3 py-2 text-sm font-medium transition-colors ${
      isActive(item.to) ? 'text-orange-400' : 'text-gray-200 hover:text-white'
    }`;

    if (!item.dropdown) {
      return <Link key={item.label} to={item.to} className={cls}>{item.label}</Link>;
    }

    const isOpen = openDropdown === item.label;
    const menuId = `nav-menu-${item.label.toLowerCase().replace(/\W+/g, '-')}`;
    return (
      <div
        key={item.label}
        className="relative"
        onMouseEnter={() => openDropdownFor(item.label)}
        onMouseLeave={() => closeDropdownFor(item.label)}
        // Keyboard: Escape closes and goes back to the toggle; tabbing out closes.
        onKeyDown={(e) => {
          if (e.key === 'Escape' && isOpen) {
            setOpenDropdown(null);
            (e.currentTarget.querySelector('[data-menu-toggle]') as HTMLElement | null)?.focus();
          }
        }}
        onBlur={(e) => {
          if (isOpen && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpenDropdown(null);
        }}
      >
        <div className="flex items-center">
          <Link to={item.to} className={`${cls} pr-1`}>{item.label}</Link>
          <button
            type="button"
            data-menu-toggle
            aria-label={`${item.label} menu`}
            aria-expanded={isOpen}
            aria-controls={menuId}
            onClick={() => setOpenDropdown((cur) => (cur === item.label ? null : item.label))}
            className={`-ml-0.5 mr-1 py-2 pl-0.5 pr-1 rounded-md transition-colors ${isActive(item.to) ? 'text-orange-400' : 'text-gray-200 hover:text-white'}`}
          >
            <ChevronDown className={`w-3.5 h-3.5 opacity-60 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
        <div
          id={menuId}
          inert={!isOpen}
          aria-hidden={!isOpen}
          className={`nav-dropdown absolute left-0 top-full mt-1 min-w-[180px] rounded-xl py-2 z-50 transition-all duration-200 origin-top ${
            isOpen ? 'opacity-100 scale-100 pointer-events-auto' : 'opacity-0 scale-95 pointer-events-none'
          }`}
        >
          {item.dropdown.map((sub) => (
            <Link key={sub.label} to={sub.to} className="block px-4 py-2.5 text-sm text-gray-300 hover:text-white hover:bg-white/5 transition-colors">
              {sub.label}
            </Link>
          ))}
        </div>
      </div>
    );
  };

  return (
    <>
      <nav
        ref={navRef}
        className="fixed top-0 inset-x-0 z-50 border-b border-white/[0.08]"
        style={{
          background: isLight ? 'rgba(255, 255, 255, 0.78)' : 'rgba(27, 16, 25, 0.62)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
        }}
      >
        <div data-fx-nav className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center gap-6">
          <Link
            to="/"
            onClick={() => { if (window.location.pathname === '/') window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            className="shrink-0"
            aria-label="TrueBeast home"
          >
            <ThemeLogo kind="wordmark" alt="TrueBeast" className="h-6 sm:h-7 w-auto object-contain" />
          </Link>

          <div className="hidden lg:flex items-center gap-1 flex-1">{navItems.map(renderNavLink)}</div>

          <div className="flex items-center gap-1.5 ml-auto">
            {cartButton}
            {themeButton}

            {/* Desktop account */}
            <div className="hidden lg:flex items-center gap-2">
              {!loading && (
                user ? (
                  <div
                    className="relative"
                    onMouseEnter={() => openDropdownFor('account')}
                    onMouseLeave={() => closeDropdownFor('account')}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && openDropdown === 'account') {
                        setOpenDropdown(null);
                        (e.currentTarget.querySelector('button') as HTMLElement | null)?.focus();
                      }
                    }}
                    onBlur={(e) => {
                      if (openDropdown === 'account' && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpenDropdown(null);
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenDropdown((cur) => (cur === 'account' ? null : 'account'))}
                      aria-haspopup="menu"
                      aria-expanded={openDropdown === 'account'}
                      className="flex items-center gap-2 rounded-xl pl-1.5 pr-2.5 py-1.5 text-sm font-medium text-gray-200 hover:text-white hover:bg-white/10 transition-colors"
                    >
                      {avatar('w-7 h-7')}
                      <span className="max-w-[7rem] truncate">{displayName}</span>
                      <ChevronDown className={`w-3.5 h-3.5 opacity-60 transition-transform duration-300 ${openDropdown === 'account' ? 'rotate-180' : ''}`} />
                    </button>
                    <div
                      role="menu"
                      inert={openDropdown !== 'account'}
                      aria-hidden={openDropdown !== 'account'}
                      className={`nav-dropdown absolute right-0 top-full mt-1 w-60 rounded-xl py-2 z-50 transition-all duration-200 origin-top-right ${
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
                    onClick={() => openAuth('signin')}
                    className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-gray-200 hover:text-white hover:bg-white/10 transition-colors"
                  >
                    <LogIn className="w-4 h-4" />
                    Sign in
                  </button>
                )
              )}
              <a href={YOUTUBE_URL} target="_blank" rel="noopener noreferrer" className="btn-primary !py-2 !px-4 !text-sm">
                Subscribe
              </a>
            </div>

            {/* Language + currency (all screen sizes) */}
            <LocaleMenu />

            {/* Mobile hamburger */}
            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileOpen}
              className={`${iconBtn} lg:hidden`}
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* ---- Mobile menu panel ---- */}
        <div
          inert={!mobileOpen}
          aria-hidden={!mobileOpen}
          className={`lg:hidden overflow-y-auto transition-all duration-300 ${
            mobileOpen ? 'max-h-[80vh] opacity-100 border-t border-white/10' : 'max-h-0 opacity-0'
          }`}
        >
          <div className="max-w-7xl mx-auto px-5 py-3 flex flex-col gap-1">
            {navItems.map((item) => (
              <div key={item.label}>
                <Link
                  to={item.to}
                  className={`block px-3 py-3 rounded-xl text-sm font-medium hover:bg-white/5 ${isActive(item.to) ? 'text-orange-400' : 'text-gray-200'}`}
                >
                  {item.label}
                </Link>
                {item.dropdown?.filter((s) => s.to !== item.to).map((sub) => (
                  <Link key={sub.label} to={sub.to} className="block pl-7 pr-3 py-2 rounded-xl text-sm text-gray-400 hover:text-white hover:bg-white/5">
                    {sub.label}
                  </Link>
                ))}
              </div>
            ))}
            <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 px-3 py-3 rounded-xl text-sm font-medium text-gray-200 hover:bg-white/5">
              <DiscordIcon className="w-4 h-4" /> Discord
            </a>
            <a href={YOUTUBE_URL} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 px-3 py-3 rounded-xl text-sm font-medium text-gray-200 hover:bg-white/5">
              <Youtube className="w-4 h-4" /> YouTube
            </a>

            <div className="border-t border-white/10 mt-2 pt-2">
              {user ? (
                <>
                  <div className="flex items-center gap-3 px-3 py-3">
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
                      className={`flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium hover:bg-white/5 ${
                        l.to === '/admin' ? 'text-orange-300' : 'text-gray-200'
                      }`}
                    >
                      {l.icon}
                      {l.label}
                    </Link>
                  ))}
                  <button
                    type="button"
                    onClick={() => { handleLogout(); setMobileOpen(false); }}
                    className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium text-gray-200 hover:bg-white/5"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign out
                  </button>
                </>
              ) : (
                <div className="flex gap-2 py-2">
                  <button type="button" onClick={() => { openAuth('signin'); setMobileOpen(false); }} className="btn-secondary flex-1">
                    <LogIn className="w-4 h-4" />
                    Sign in
                  </button>
                  <button type="button" onClick={() => { openAuth('register'); setMobileOpen(false); }} className="btn-primary flex-1">
                    Create account
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </nav>

      <AuthModal />
    </>
  );
}
