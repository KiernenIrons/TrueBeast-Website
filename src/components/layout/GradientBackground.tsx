import type { CSSProperties } from 'react';

// ---------------------------------------------------------------------------
// Stream Glow background: deep plum page with Kiernen's stream lighting at
// the top (orange on the left, magenta in the middle, purple on the right),
// copied from the StreamGlow mockup. It is painted as the page container's
// own background (see PageLayout). Don't move it to a negative z-index layer:
// Chrome skipped painting that on first load until something repainted.
// The variant type is kept so pages can still pass one; all look the same.
// ---------------------------------------------------------------------------

export type GradientVariant = 'green' | 'purple' | 'blue' | 'gold';

// Mockup values (designed at 1440px wide, where 70vw = 1000px); widths scale with the screen.
const GLOW_DARK =
  'radial-gradient(70vw 680px at 12% -80px, rgba(222, 92, 40, 0.66), transparent 70%),' +
  'radial-gradient(60vw 660px at 52% -60px, rgba(168, 36, 104, 0.56), transparent 70%),' +
  'radial-gradient(68vw 720px at 92% -80px, rgba(100, 50, 196, 0.64), transparent 70%),' +
  '#1b1019';

const GLOW_LIGHT =
  'radial-gradient(70vw 640px at 12% -80px, rgba(250, 120, 60, 0.30), transparent 70%),' +
  'radial-gradient(60vw 600px at 52% -60px, rgba(214, 60, 138, 0.20), transparent 70%),' +
  'radial-gradient(68vw 680px at 92% -80px, rgba(122, 70, 224, 0.26), transparent 70%),' +
  '#fdfaf8';

export function glowBackground(isLight: boolean): CSSProperties {
  return { background: isLight ? GLOW_LIGHT : GLOW_DARK, backgroundRepeat: 'no-repeat' };
}
