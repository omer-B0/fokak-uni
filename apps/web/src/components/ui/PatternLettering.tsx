import { useId } from 'react';
import { logoFor } from '../../lib/logoArt';
import { ARTWORK, heroLogoCrop } from '../../lib/patternCrops';
import { PATTERN_SRC } from '../../lib/pattern';
import { PALETTE } from '../../lib/palette';

// The FOKAK lettering as a window onto the brand pattern: the pattern is visible only inside the letters, with a
// cream ring and an ink shadow around them. Used as the About page's hero moment.
//
// The lettering is the traced stand-in in lib/logoArt.ts (Latin, or the Arabic wordmark under Arabic). Drawn as
// native SVG (a clip path and strokes, no filter or CSS mask), so it scales with its box and renders the same
// everywhere. Decorative-but-meaningful: it is the brand name, so it is an image with a label.
const RING = 12; // svg units
const INK = 24;
const SHADOW = { x: 10, y: 11 };
const PAD = 40;

export default function PatternLettering({
  language,
  label,
  className = '',
}: {
  language: 'en' | 'ar';
  label: string;
  className?: string;
}) {
  const art = logoFor(language);
  const crop = heroLogoCrop(language);
  const id = useId().replace(/:/g, '');
  const k = art.width / crop.size; // svg units per artwork unit
  // Strokes are drawn inside the tracing's own tenths-scale group, so they are ten times their svg size.
  const inArt = (units: number) => units * 10;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${-PAD} ${-PAD} ${art.width + PAD * 2} ${art.height + PAD * 2}`}
      className={className}
      focusable="false"
    >
      <defs>
        <clipPath id={`${id}-clip`}>
          <path d={art.d} transform={art.transform} />
        </clipPath>
      </defs>
      <g transform={`translate(${SHADOW.x} ${SHADOW.y})`}>
        <path d={art.d} transform={art.transform} fill={PALETTE.navy} stroke={PALETTE.navy} strokeWidth={inArt(INK)} strokeLinejoin="round" />
      </g>
      <path d={art.d} transform={art.transform} fill={PALETTE.navy} stroke={PALETTE.navy} strokeWidth={inArt(INK)} strokeLinejoin="round" />
      <path d={art.d} transform={art.transform} fill={PALETTE.cream} stroke={PALETTE.cream} strokeWidth={inArt(RING)} strokeLinejoin="round" />
      <image
        href={PATTERN_SRC}
        x={-crop.x * k}
        y={-crop.y * k}
        width={ARTWORK.width * k}
        height={ARTWORK.height * k}
        preserveAspectRatio="none"
        clipPath={`url(#${id}-clip)`}
      />
    </svg>
  );
}
