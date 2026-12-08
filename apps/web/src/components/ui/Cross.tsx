import type { SVGProps } from 'react';

// A thin plus-mark — part of the brand's "sophisticated end" pattern
// vocabulary (the project's design notes §1), alongside Sparkle/Squiggle/DotCluster.
// Stroke-based with a round linecap so it reads as a deliberate mark, not
// a fat medical cross. currentColor, purely decorative.
export default function Cross(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false" {...props}>
      <path
        d="M50,12 L50,88 M12,50 L88,50"
        fill="none"
        stroke="currentColor"
        strokeWidth="10"
        strokeLinecap="round"
      />
    </svg>
  );
}
