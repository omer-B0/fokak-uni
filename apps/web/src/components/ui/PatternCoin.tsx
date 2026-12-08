import { useId } from 'react';
import { logoFor } from '../../lib/logoArt';
import { ARTWORK, heroCoinCrop } from '../../lib/patternCrops';
import { PATTERN_SRC } from '../../lib/pattern';
import { PALETTE } from '../../lib/palette';

// A coin filled with the brand pattern, with the FOKAK lettering knocked out of it in plain yellow (its own ink
// outline and shadow), on an ink rim with a hard shadow. The home page's hero.
//
// The lettering is the traced stand-in in lib/logoArt.ts. Native SVG throughout (a clip path, strokes and one
// <image>), so it scales with its box and needs no filter or CSS mask.
const R = 48; // the coin's radius in viewBox units; the coin is centred on (50, 50)
// One light direction for the coin and its lettering: a hard shadow straight down-right at 45°. The coin's shadow is
// separated from its ink rim by a thin gap; without it the shadow merged into the rim and read as a lopsided rim
// (thick bottom-right, thin top-left) rather than a shadow (2026-09-22).
//
// The gap is CUT OUT of the shadow (a mask), never painted in the background colour. Painting it meant the component
// had to be told what was behind it, and the hero's coral blob passes behind the coin on a phone — where the painted
// yellow ring ran across the orange as a thin yellow line (2026-09-22). Cut out, the gap simply shows whatever is
// actually there, so it needs no `background` prop and cannot be wrong.
const RIM = 1.5;
const SHADOW = 3.5;
const GAP = 1.4;
const LETTER_SHADOW = 1.6;

export default function PatternCoin({
  language,
  label,
  className = '',
}: {
  language: 'en' | 'ar';
  label: string;
  className?: string;
}) {
  const art = logoFor(language);
  const crop = heroCoinCrop();
  const id = useId().replace(/:/g, '');
  const k = (R * 2) / crop.size;
  // The lettering box: centred on the coin, a little above the middle for the Latin (its smile hangs below).
  const width = language === 'ar' ? 66 : 74;
  const s = width / art.width;
  const height = art.height * s;
  const cy = language === 'ar' ? 52 : 50;
  const place = `translate(${50 - width / 2} ${cy - height / 2}) scale(${s})`;
  // Stroke widths are drawn in the tracing's own space (tenths of its box, times the placement scale).
  const inArt = (units: number) => units / (s * 0.1);
  const letters = (props: object) => (
    <g transform={place}>
      <path d={art.d} transform={art.transform} strokeLinejoin="round" {...props} />
    </g>
  );
  return (
    <svg role="img" aria-label={label} viewBox="-4 -4 112 112" className={className} focusable="false">
      <defs>
        {/* Everything outside the coin-plus-gap keeps the shadow; the disc itself removes it, so the gap is a
            see-through slot rather than a painted ring. */}
        <mask id={`${id}-gap`} maskUnits="userSpaceOnUse" x="-4" y="-4" width="112" height="112">
          {/* The square with the coin-plus-gap CUT OUT (even-odd) — no black "hide" fill (round 8: no black anywhere). */}
          <path
            fill="#fff"
            fillRule="evenodd"
            d={`M-4 -4H108V108H-4Z M${50 - (R + RIM + GAP)} 50a${R + RIM + GAP} ${R + RIM + GAP} 0 1 0 ${2 * (R + RIM + GAP)} 0a${R + RIM + GAP} ${R + RIM + GAP} 0 1 0 ${-2 * (R + RIM + GAP)} 0Z`}
          />
        </mask>
        <clipPath id={`${id}-disc`}>
          <circle cx="50" cy="50" r={R - RIM} />
        </clipPath>
      </defs>
      <circle cx={50 + SHADOW} cy={50 + SHADOW} r={R + RIM} fill={PALETTE.navy} mask={`url(#${id}-gap)`} />
      <circle cx="50" cy="50" r={R + RIM} fill={PALETTE.navy} />
      <image
        href={PATTERN_SRC}
        x={2 - crop.x * k}
        y={2 - crop.y * k}
        width={ARTWORK.width * k}
        height={ARTWORK.height * k}
        preserveAspectRatio="none"
        clipPath={`url(#${id}-disc)`}
      />
      <g transform={`translate(${LETTER_SHADOW} ${LETTER_SHADOW})`}>{letters({ fill: PALETTE.navy, stroke: PALETTE.navy, strokeWidth: inArt(4.4) })}</g>
      {letters({ fill: PALETTE.navy, stroke: PALETTE.navy, strokeWidth: inArt(4.4) })}
      {letters({ fill: PALETTE.yellow })}
    </svg>
  );
}
