import type { SVGProps } from 'react';

// Line drawings of the THINGS FOKAK SELLS, for backgrounds and for the add-on shelf.
//
// Deliberately generic: a bottle is a bottle, a can is a can — never a real brand's shape or
// lettering (a background that could be read as a Coca-Cola can is not ours to draw). All are drawn in
// one 100×100 box with round-capped strokes in `currentColor`, so a caller sets colour and opacity with
// a text-* class, exactly like Sparkle and Asterisk. Purely decorative: aria-hidden, never focusable.
//
// The product outlines (cookie, brownie, bites, fries) live in ProductOutlines.tsx, because those are
// traced from our own photographs rather than drawn freehand.
export type SubjectIcon = 'bottle' | 'can' | 'cup' | 'sauceCup' | 'lid' | 'drip' | 'spoon';

const PATHS: Record<SubjectIcon, string> = {
  // A plain water bottle: cap, shoulder, a label band, a flat base.
  bottle:
    'M42 8 H58 V17 H42 Z M44 17 V25 C44 30 34 33 34 42 V88 C34 92 37 94 41 94 H59 C63 94 66 92 66 88 V42 C66 33 56 30 56 25 V17 M34 54 H66 M34 72 H66',
  // A drinks can: top ellipse, pull tab, straight sides, a rolled base.
  can: 'M30 16 C30 10 70 10 70 16 V86 C70 92 30 92 30 86 Z M30 16 C30 22 70 22 70 16 M46 13 C46 10 56 10 56 13 M30 30 H70 M30 78 H70',
  // A takeaway cup with a domed lid and a straw.
  cup: 'M26 30 H74 L68 92 H32 Z M22 30 C22 20 78 20 78 30 M58 22 L66 4 M40 52 H60',
  // A dip pot, from the side: the sauce's surface, the rim, a tapered pot.
  sauceCup: 'M20 40 C20 30 80 30 80 40 C80 50 20 50 20 40 Z M20 40 L28 82 C29 88 71 88 72 82 L80 40 M36 40 C44 36 56 36 64 40',
  // The pot's lid, a little tilted: rim and a tab.
  lid: 'M14 58 C14 44 86 44 86 58 C86 66 14 66 14 58 Z M24 52 C34 40 66 40 76 52 M78 48 L92 40',
  // One drip of sauce.
  drip: 'M50 10 C58 34 74 48 74 64 C74 80 62 90 50 90 C38 90 26 80 26 64 C26 48 42 34 50 10 Z M40 66 C40 74 44 78 50 80',
  // A spoon for the dip.
  spoon: 'M30 14 C44 6 58 18 50 34 C46 42 38 44 34 42 L20 90 M30 14 C18 20 20 38 34 42',
};

export default function SubjectIconSvg({ icon, ...props }: { icon: SubjectIcon } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false" {...props}>
      <path d={PATHS[icon]} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
