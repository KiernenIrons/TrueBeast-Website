import { useTheme } from '@/hooks/useTheme';

// ---------------------------------------------------------------------------
// Stream Glow background: deep plum page with Kiernen's stream lighting at
// the top (orange on the left, magenta in the middle, purple on the right),
// plus a faint film grain. The glow scrolls away with the page. The variant
// prop is kept so pages can still pass one, but every variant looks the same.
// ---------------------------------------------------------------------------

export type GradientVariant = 'green' | 'purple' | 'blue' | 'gold';

interface GradientBackgroundProps {
  variant?: GradientVariant;
}

const NOISE_SVG = `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;

const GLOW_DARK =
  'radial-gradient(max(1000px, 42%) 680px at 12% -6%, rgba(226, 96, 42, 0.62), transparent 70%),' +
  'radial-gradient(max(860px, 36%) 660px at 52% -4%, rgba(176, 40, 110, 0.52), transparent 70%),' +
  'radial-gradient(max(980px, 42%) 720px at 92% -6%, rgba(104, 54, 204, 0.62), transparent 70%)';

const GLOW_LIGHT =
  'radial-gradient(1000px 600px at 12% -8%, rgba(251, 124, 55, 0.20), transparent 70%),' +
  'radial-gradient(860px 560px at 52% -6%, rgba(220, 70, 140, 0.12), transparent 70%),' +
  'radial-gradient(980px 640px at 92% -8%, rgba(120, 80, 230, 0.16), transparent 70%)';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function GradientBackground(_props: GradientBackgroundProps) {
  const { isLight } = useTheme();

  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none"
        style={{ position: 'fixed', inset: 0, zIndex: -3, background: isLight ? '#faf6f8' : '#1b1019' }}
      />
      <div
        aria-hidden
        className="pointer-events-none"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 900, zIndex: -2, background: isLight ? GLOW_LIGHT : GLOW_DARK }}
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
