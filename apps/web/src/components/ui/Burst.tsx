import type { CSSProperties } from 'react';
import { PALETTE } from '../../lib/palette';

// A starburst sticker with a word on it. Decorative and aria-hidden: whatever it says is not
// content. The words come from lib/stickerCopy.ts (approved copy).
const POINTS = (() => {
  const n = 14;
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n;
    const r = i % 2 ? 40 : 50;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
})();

export default function Burst({
  word,
  fill,
  lettering = PALETTE.navy,
  rotate = 0,
  className = '',
  style: position,
}: {
  word: string;
  fill: keyof typeof PALETTE;
  /** The word's colour. Defaults to ink; on a purple burst the caller passes cream (ink on purple is 1.40:1). */
  lettering?: string;
  rotate?: number;
  className?: string;
  /** Placement only (top/bottom); the rotation and shadow are the burst's own. */
  style?: CSSProperties;
}) {
  const style: CSSProperties = {
    ...position,
    transform: `rotate(calc(${rotate}deg * var(--flip)))`,
    filter: `drop-shadow(5px 6px 0 ${PALETTE.navy})`,
  };
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
      data-sticker="burst"
      data-decor="sticker"
      className={`pointer-events-none absolute z-[6] ${className}`}
      style={style}
    >
      <polygon points={POINTS} fill={PALETTE[fill]} stroke={PALETTE.navy} strokeWidth="3" strokeLinejoin="round" />
      <text
        x="50"
        y="57"
        textAnchor="middle"
        fontWeight="800"
        fontSize={word.length > 6 ? 15 : 19}
        fill={lettering}
        // The words are Latin: under RTL the bidi algorithm would otherwise move the "!" to the front.
        style={{ fontFamily: 'var(--font-display)', direction: 'ltr', unicodeBidi: 'isolate' }}
      >
        {word}
      </text>
    </svg>
  );
}
