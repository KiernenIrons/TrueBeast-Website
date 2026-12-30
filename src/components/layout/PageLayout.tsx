import { lazy, ReactNode, Suspense, useEffect, useLayoutEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { glowBackground, type GradientVariant } from '@/components/layout/GradientBackground';
import { useTheme } from '@/hooks/useTheme';
import SnowLayer from '@/components/effects/SnowLayer';
import { Hearts, Bats } from '@/components/effects/HolidayEffects';
import { useSeason } from '@/hooks/useSeason';
import { useSiteSettings } from '@/lib/siteSettings';
import { usePrefs } from '@/lib/prefs';
import Footer from '@/components/layout/Footer';
import Navigation from '@/components/layout/Navigation';
import { useLocation } from 'react-router-dom';
import SeoFaq from '@/components/seo/SeoFaq';
import { seoFor, isNoindex, SITE_URL } from '@/lib/seo';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface PageLayoutProps {
  children: ReactNode;
  gradientVariant?: GradientVariant;
  title?: string;
  description?: string;
  /** Set to false to hide the footer (e.g. on full-screen tool pages). */
  showFooter?: boolean;
  /** Set to false when the page shows its own questions list (src/data/seo.json `faq`). */
  faq?: boolean;
}

// Only downloaded while New Year is on. If it can't load, the page just goes without.
const NewYearEffects = lazy(() => import('@/components/effects/newyear/NewYearEffects').catch(() => ({ default: () => null })));

/** How many PageLayouts are mounted (see the site-scale effect below). */
let openLayouts = 0;

/** Sets <link rel=canonical> and <meta name=robots> on the tags the prebuilt HTML already has (or adds them), so there's never two. */
function useSearchTags(pathname: string) {
  useEffect(() => {
    const path = pathname.replace(/\/+$/, '');
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.appendChild(link); }
    link.href = `${SITE_URL}${path}/`;
    // Drop only the prebuilt HTML's description (marked data-prebuilt by scripts/og-routes.mjs).
    // Never touch other <meta> tags: on React 19, Helmet's tags are owned by React, and removing
    // one makes React crash ("reading 'removeChild'") when the page closes.
    document.head.querySelectorAll('meta[name="description"][data-prebuilt]').forEach((m) => m.remove());
    let robots = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (isNoindex(pathname)) {
      if (!robots) { robots = document.createElement('meta'); robots.name = 'robots'; document.head.appendChild(robots); }
      robots.content = 'noindex';
    } else robots?.remove();
  }, [pathname]);
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function PageLayout({
  children,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  gradientVariant: _gradientVariant = 'green',
  title = 'TrueBeast',
  description = 'Gaming, content creation, and community - TrueBeast by Kiernen Irons.',
  showFooter = true,
  faq = true,
}: PageLayoutProps) {
  // Search text from src/data/seo.json wins over the page's own title/description.
  const { pathname } = useLocation();
  const seo = seoFor(pathname);
  if (seo) { title = seo.title; description = seo.description; }
  useSearchTags(pathname);

  // Big-screen UI scaling (see "Big-screen scaling" in globals.css).
  useLayoutEffect(() => {
    // Counted, not plain add/remove: when a lazy page (e.g. /admin) finishes loading, React can
    // run the old page's cleanup AFTER the new page added the class, which used to strip the
    // theme (old green look) until a reload.
    openLayouts++;
    document.documentElement.classList.add('site-scale');
    return () => {
      openLayouts = Math.max(0, openLayouts - 1);
      if (!openLayouts) document.documentElement.classList.remove('site-scale');
    };
  }, []);
  const { isLight } = useTheme();
  // One holiday at a time, by date (src/lib/seasons.ts).
  const season = useSeason();
  const { snow, hearts, bats } = useSiteSettings();
  // "Hide seasonal effects" in Account → Preferences turns all of these off.
  const { hideSnow: hideEffects } = usePrefs();

  // Links like /tech-support#faq: scroll to the element once the page has
  // rendered (the router doesn't do this by itself).
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    const t = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 350);
    return () => window.clearTimeout(t);
  }, []);

  return (
    // isolate: gives the fireworks canvas (z-index -1) a place between this background and the content.
    <div className="relative isolate min-h-screen flex flex-col" style={glowBackground(isLight)}>
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={description} />
      </Helmet>

      {!hideEffects && (
        <>
          {season === 'christmas' && snow && <SnowLayer />}
          {season === 'newyear' && <Suspense fallback={null}><NewYearEffects /></Suspense>}
          {season === 'valentine' && hearts && <Hearts />}
          {season === 'halloween' && bats && <Bats />}
        </>
      )}

      <Navigation />

      {/* Main content -- pt-16 accounts for the fixed 64px navigation bar */}
      <main className="flex-1 pt-16">
        {children}
        {faq && seo?.faq && <SeoFaq items={seo.faq} />}
      </main>

      {showFooter && <Footer />}
    </div>
  );
}
