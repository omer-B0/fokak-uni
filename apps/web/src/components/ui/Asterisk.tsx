import type { SVGProps } from 'react';

// A six-point asterisk — three crossing strokes through the centre,
// completing the brand's pattern vocabulary alongside Sparkle/Squiggle/
// DotCluster/Cross (docs/brand.md lists it as vocabulary with no
// component yet). Distinct from Sparkle's four-point diamond silhouette
// and Cross's simple plus. Stroke-based with a round linecap so it reads
// as hand-drawn, not a typographic glyph. currentColor, purely
// decorative — always aria-hidden at the call site.
export default function Asterisk(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false" {...props}>
      <path
        d="M50,8 L50,92 M14,26 L86,74 M86,26 L14,74"
        fill="none"
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
      />
    </svg>
  );
}
