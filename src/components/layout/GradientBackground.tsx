import { useTheme } from '@/hooks/useTheme';

// ---------------------------------------------------------------------------
// Blackout theme background: flat black (white in light mode) with a faint
// film-grain texture. The variant prop is kept so pages can still pass one,
// but every variant looks the same now.
// ---------------------------------------------------------------------------

export type GradientVariant = 'green' | 'purple' | 'blue' | 'gold';

interface GradientBackgroundProps {
  variant?: GradientVariant;
}

const NOISE_SVG = `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function GradientBackground(_props: GradientBackgroundProps) {
  const { isLight } = useTheme();

  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none"
        style={{ position: 'fixed', inset: 0, zIndex: -2, background: isLight ? '#fafafa' : '#141415' }}
      />
      <div
        aria-hidden
        className="pointer-events-none"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: -1,
          opacity: isLight ? 0.035 : 0.05,
          mixBlendMode: isLight ? 'multiply' : 'overlay',
          backgroundImage: NOISE_SVG,
          backgroundRepeat: 'repeat',
        }}
      />
    </>
  );
}
