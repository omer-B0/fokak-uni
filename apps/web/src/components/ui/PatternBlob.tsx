import { useId } from 'react';
import { PATTERN_SRC } from '../../lib/pattern';

// A BRAND SHAPE FILLED WITH THE FOKAK PATTERN, drawn as a sticker: ink ring, hard offset shadow. Two shapes only —
// the coin (the no-photo stand-in, ProductImagePlaceholder) and the spark (the menu hero). Purely decorative:
// aria-hidden, no pointer events, `data-decor` so the browser audit fails if one ever lands on text.
//
// (The organic BLOB shapes this was named for were removed everywhere on 2026-10-06, owner's instruction; the name
// stays so the audit's `pattern-blob` handling keeps matching.)
//
// The pattern is the same shared file the whole site already fetches (lib/pattern.ts); nothing new is downloaded.
// `crop` picks which part of the artwork shows through, as a background-position.
const SHAPE_PATHS = {
  coin: 'M4 100 A96 96 0 1 0 196 100 A96 96 0 1 0 4 100 Z',
  spark: 'M100 4 C110 68 132 90 196 100 C132 110 110 132 100 196 C90 132 68 110 4 100 C68 90 90 68 100 4Z',
} as const;

// NO BLOB SHAPES (owner, 2026-10-06: "Remove the blob shape, everywhere. No replacement."). The pattern-filled
// organic blobs — over the menu hero, in the page heroes' gutters, on Build a Box — are gone, and so is the option to
// draw one: this draws only the two brand shapes below (the coin on the no-photo stand-in, the spark in the hero).
export default function PatternBlob({
  shape,
  className = '',
  crop = '30% 40%',
  zoom = 260,
  ring = '#241F3A',
  shadow = '#241F3A',
  style,
}: {
  /** Which brand shape the pattern fills. */
  shape: keyof typeof SHAPE_PATHS;
  className?: string;
  /** background-position of the artwork inside the blob. */
  crop?: string;
  /** background-size, in % of the blob — how large the artwork's motifs read inside it. */
  zoom?: number;
  ring?: string;
  /** `null` for no hard shadow. */
  shadow?: string | null;
  style?: React.CSSProperties;
}) {
  // One clip path per instance: two blobs on a page must not share an id.
  const clip = `pblob-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
  const d = SHAPE_PATHS[shape];
  return (
    <svg
      viewBox="-30 -30 260 260"
      data-decor="pattern-blob"
      aria-hidden="true"
      focusable="false"
      className={`pointer-events-none overflow-visible ${className}`}
      style={style}
    >
      <defs>
        <clipPath id={clip}>
          <path d={d} />
        </clipPath>
      </defs>
      {shadow && <path d={d} fill={shadow} transform="translate(9 9)" />}
      <g clipPath={`url(#${clip})`}>
        {/* The artwork as a CSS background inside the clip, so `zoom`/`crop` are plain
            background-size/position — the same model PatternReveal and the windows use. */}
        <foreignObject x="-30" y="-30" width="260" height="260">
          <div
            style={{
              width: '100%',
              height: '100%',
              backgroundImage: `url("${PATTERN_SRC}")`,
              backgroundSize: `${zoom}%`,
              backgroundPosition: crop,
            }}
          />
        </foreignObject>
      </g>
      <path d={d} fill="none" stroke={ring} strokeWidth="7" />
    </svg>
  );
}
