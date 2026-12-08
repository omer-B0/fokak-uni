import type { SVGProps } from 'react';

// A four-point sparkle — the "sophisticated end" of the brand's pattern
// vocabulary (the project's design notes §1), meant to carry most of the ambient decoration
// that used to fall to the Smiley motif. Single-colour (currentColor), so
// callers set colour via a Tailwind text-* class like every other
// monochrome glyph in this kit. Purely decorative — always aria-hidden at
// the call site.
export default function Sparkle(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false" {...props}>
      <path
        d="M50,2 C53,36 64,47 98,50 C64,53 53,64 50,98 C47,64 36,53 2,50 C36,47 47,36 50,2 Z"
        fill="currentColor"
      />
    </svg>
  );
}
