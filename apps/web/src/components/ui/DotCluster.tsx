import type { SVGProps } from 'react';

// A hand-placed cluster of dots — part of the brand's "sophisticated end"
// pattern vocabulary (the project's design notes §1), alongside Sparkle/Squiggle/Cross.
// Deliberately irregular spacing/sizing rather than a grid, so it reads as
// scattered rather than mechanical. currentColor, purely decorative.
export default function DotCluster(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false" {...props}>
      <circle cx="20" cy="24" r="9" fill="currentColor" />
      <circle cx="52" cy="14" r="6" fill="currentColor" />
      <circle cx="76" cy="34" r="11" fill="currentColor" />
      <circle cx="30" cy="58" r="7" fill="currentColor" />
      <circle cx="64" cy="66" r="9" fill="currentColor" />
      <circle cx="16" cy="86" r="5" fill="currentColor" />
    </svg>
  );
}
