import type { SVGProps } from 'react';

// THE DIVIDER where two colour-blocked sections meet (owner, 2026-11-28).
//
// ONE FIXED, HAND-TUNED SHAPE. It replaced a generator (2026-09-29 → 2026-11-28) that strung dozens of small blob edges
// from the pattern artwork along a 4800-unit run, picked by a seeded PRNG per colour pair: never random per load, but a
// different squiggle at every seam, each full of small-scale detail — it read as a shaky scissor cut, and a shape that
// is generated cannot be judged or approved. This one is written out by hand, below, and nothing computes it.
//
//   - FOUR LARGE, SMOOTH LOBES across the width — the colour below rises in four crests of different widths and
//     heights, like the pattern's blobs, and nothing smaller. Cubic curves with a horizontal tangent at every crest and
//     trough, so the edge has no corner and no wobble anywhere.
//   - STRETCHED TO THE SECTION, never cropped: the box is 1440×100 drawn with `preserveAspectRatio="none"`, so every
//     screen sees all four lobes (four is in the 3–5 range at 390 and at 1920 alike). The height is fixed
//     (WAVE_HEIGHT): crest to trough is 56–72% of it — at least 40px everywhere (72px tall on a phone, 80px from `sm`).
//   - THE BLACK OUTLINE stays (non-scaling, so it is 4px at every width).
//   - REUSED, never re-drawn: a seam may only FLIP (vertically, for the colour above hanging down — the footer) or
//     MIRROR (horizontally, so two seams on one page do not repeat in lockstep). Never a different curve.
//   - Not mirrored by language: a seam draws identically in English and Arabic.
//
// `currentColor` (a `text-fokak-*` class on the caller) is the colour of the section on the OTHER side of the seam;
// the fill is below the edge. Decorative: aria-hidden.
export const WAVE_EDGE =
  'M0,58 C100,58 100,14 200,14 C310,14 310,84 420,84 C515,84 515,22 610,22 C705,22 705,80 800,80 C900,80 900,12 1000,12 C1095,12 1095,82 1190,82 C1260,82 1260,26 1330,26 C1385,26 1385,60 1440,60';

/** Every divider's height: the edge's amplitude is a share of it, so it is fixed here, once. */
export const WAVE_HEIGHT = 'h-[4.5rem] sm:h-20';

/** A deterministic mirror for a seam between two colours — so neighbouring seams alternate, never random. */
export function mirrorFor(from: string, to: string): boolean {
  let h = 0;
  for (const c of `${from}>${to}`) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 2 === 1;
}

export default function SectionWave({
  flip = false,
  mirror = false,
  outline = true,
  className = '',
  ...props
}: { flip?: boolean; mirror?: boolean; outline?: boolean } & SVGProps<SVGSVGElement>) {
  const transform = [flip ? 'scaleY(-1)' : '', mirror ? 'scaleX(-1)' : ''].filter(Boolean).join(' ') || undefined;
  return (
    <svg
      viewBox="0 0 1440 100"
      preserveAspectRatio="none"
      className={className}
      style={transform ? { transform } : undefined}
      aria-hidden="true"
      focusable="false"
      data-seam={flip ? 'flip' : 'rise'}
      {...props}
    >
      <path d={`${WAVE_EDGE} L1440,100 L0,100 Z`} fill="currentColor" />
      {outline && <path d={WAVE_EDGE} fill="none" stroke="#471E87" strokeWidth="4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
    </svg>
  );
}
