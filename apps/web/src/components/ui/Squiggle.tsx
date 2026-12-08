import type { SVGProps } from 'react';

// A hand-drawn-feeling wavy line — used both as ambient decoration and,
// via WobblyUnderline.tsx, as the "soft flourish against a rigid
// structure" underline beneath otherwise tightly-set type (the project's design notes §1).
// Stroked, not filled, with a round linecap so it reads as drawn rather
// than geometric. currentColor, purely decorative.
export default function Squiggle(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 120 16" aria-hidden="true" focusable="false" {...props}>
      <path
        d="M2,9 C10,2 18,2 26,9 C34,16 42,16 50,9 C58,2 66,2 74,9 C82,16 90,16 98,9 C104,4.5 112,4.5 118,9"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
}
