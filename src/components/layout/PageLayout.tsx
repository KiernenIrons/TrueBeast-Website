import { ReactNode, useEffect, useLayoutEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { glowBackground, type GradientVariant } from '@/components/layout/GradientBackground';
import { useTheme } from '@/hooks/useTheme';
import SnowLayer from '@/components/effects/SnowLayer';
import { Fireworks, Hearts, Bats } from '@/components/effects/HolidayEffects';
import NewYearCountdown from '@/components/effects/NewYearCountdown';
import { useSiteSettings } from '@/lib/siteSettings';
import { usePrefs } from '@/lib/prefs';
import Footer from '@/components/layout/Footer';
import Navigation from '@/components/layout/Navigation';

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
}: PageLayoutProps) {
  // Big-screen UI scaling (see "Big-screen scaling" in globals.css).
  useLayoutEffect(() => {
    document.documentElement.classList.add('site-scale');
    return () => document.documentElement.classList.remove('site-scale');
  }, []);
  const { isLight } = useTheme();
  const { snow, fireworks, newYearCountdown, hearts, bats } = useSiteSettings();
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
    <div className="relative min-h-screen flex flex-col" style={glowBackground(isLight)}>
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={description} />
      </Helmet>

      {!hideEffects && (
        <>
          {snow && <SnowLayer />}
          {fireworks && <Fireworks />}
          {hearts && <Hearts />}
          {bats && <Bats />}
        </>
      )}

      <Navigation />

      {/* Main content -- pt-16 accounts for the fixed 64px navigation bar */}
      <main className="flex-1 pt-16">
        {newYearCountdown && <NewYearCountdown />}
        {children}
      </main>

      {showFooter && <Footer />}
    </div>
  );
}
