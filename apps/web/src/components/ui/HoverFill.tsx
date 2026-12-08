import type { ReactNode } from 'react';

// THE HOVER: A COLOUR SHIFT AND A SMALL SCALE (owner, 2026-11-28). It replaced the pattern-on-hover reveal
// (PatternReveal, 2026-09-27 → 2026-11-28), which thinned a solid colour to let the FOKAK pattern show through.
//
// One component, so every clickable surface reacts the same way: an absolute layer painted in the surface's colour,
// which shifts to a second brand colour on hover (and on keyboard focus), while the host (`.group`) grows a little —
// the `scale` property, not `transform`, so it composes with whatever rotation or offset the host already wears.
// Both live in styles/index.css ("THE HOVER"). The colour shift is not motion, so reduced motion keeps it and drops
// only the scale and the transition.
//
// CONTRAST, AT REST AND HOVERED — every pair is a measurement, and `HoverFill.test.ts` re-derives each one from the
// palette and fails under 4.5:1:
//
//   surface        label    rest    hover → shade    hovered
//   ink            cream    17.29   purple-active     12.47
//   purple         cream    10.03   purple-hover      11.39   (white labels: 11.64 → 13.23)
//   cream          ink      17.29   yellow            14.02
//   yellow         ink      14.02   yellow-deep       11.80
//   yellow-purple  purple    8.13   cream             10.03   (the yellow nav's links)
//   purple-yellow  yellow    8.13   purple-active     10.12   (the purple nav's links)
export type FillSurface = 'ink' | 'purple' | 'cream' | 'yellow' | 'yellow-purple' | 'purple-yellow';

export const HOVER_FILL: Record<FillSurface, { hex: string; label: string; hover: string }> = {
  ink: { hex: '#471E87', label: '#FDEBDB', hover: '#351664' },
  purple: { hex: '#471E87', label: '#FDEBDB', hover: '#3C1A73' },
  cream: { hex: '#FDEBDB', label: '#471E87', hover: '#FFD400' },
  yellow: { hex: '#FFD400', label: '#471E87', hover: '#EBC300' },
  'yellow-purple': { hex: '#FFD400', label: '#471E87', hover: '#FDEBDB' },
  'purple-yellow': { hex: '#471E87', label: '#FFD400', hover: '#351664' },
};

export default function HoverFill({
  surface,
  className = '',
  rounded = 'rounded-full',
  children,
}: {
  surface: FillSurface;
  className?: string;
  /** Match the host's own corner radius. */
  rounded?: string;
  children?: ReactNode;
}) {
  const { hex, hover } = HOVER_FILL[surface];
  return (
    <span
      aria-hidden="true"
      data-hover-fill={surface}
      className={`pointer-events-none absolute inset-0 transition-colors duration-200 motion-reduce:transition-none ${rounded} ${className}`}
      // NO inline background-color: an inline style beats the stylesheet's hover rule (it is how the old reveal never
      // worked for its first months). The two colours are custom properties; the stylesheet picks one.
      style={{ ['--fill-rest' as string]: hex, ['--fill-hover' as string]: hover }}
    >
      {children}
    </span>
  );
}
