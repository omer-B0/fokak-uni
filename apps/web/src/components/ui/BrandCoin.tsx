import { BADGE_ARABIC, BADGE_LATIN, type BadgeArt } from '../../lib/logoArt';
import type { NavTone } from '../../lib/navTone';

// THE HEADER COIN (owner, 2026-11-28): the designer's badge, the SAME lockup in both languages — one coin, nothing beside
// it (the Arabic site used to show the old coin AND the فكَّك wordmark).
//
//   - ENGLISH: the coin FLIPS between the Latin badge and the Arabic badge (the bilingual flourish of the old coin), and
//     rests on the Latin face.
//   - ARABIC: the Arabic badge ONLY, and it does not flip. The Arabic site must NEVER show Latin lettering in the badge
//     (owner) — the old coin's front face was always Latin, so its resting state and its reduced-motion state showed
//     "FOKAK" on the Arabic site.
//   - IT INVERTS WITH THE BAR, from the SAME per-page rule (lib/navTone.ts) passed in as `tone`, so a new page cannot get
//     it wrong: on the yellow bar a PURPLE coin with yellow lettering; on the purple bar a YELLOW coin with purple
//     lettering (it used to sit purple-on-purple on About and nearly vanish). Purple on yellow is 8.1:1 either way round.
//   - Reduced motion: no flip (styles/index.css disables `animate-fokak-coin-flip`); the face shown is the site's language.
//   - Inline SVG from traced path data (lib/logoArt.ts), never a raster. Decorative: the home link carries the name.
const TONE_FILL: Record<NavTone, { disc: string; letters: string }> = {
  yellow: { disc: 'fill-fokak-purple', letters: 'fill-fokak-yellow' },
  purple: { disc: 'fill-fokak-yellow', letters: 'fill-fokak-purple' },
};

function Face({ art, tone, face, className = '' }: { art: BadgeArt; tone: NavTone; face: 'latin' | 'arabic'; className?: string }) {
  const fill = TONE_FILL[tone];
  return (
    <svg
      viewBox={`0 0 ${art.width} ${art.height}`}
      className={`absolute inset-0 h-full w-full [backface-visibility:hidden] ${className}`}
      aria-hidden="true"
      focusable="false"
      data-coin-face={face}
    >
      <circle cx={art.disc.cx} cy={art.disc.cy} r={art.disc.r} className={fill.disc} />
      <g transform={art.transform}>
        <path d={art.d} className={fill.letters} />
      </g>
    </svg>
  );
}

export default function BrandCoin({ language, tone, className = 'h-14 w-14' }: { language: 'en' | 'ar'; tone: NavTone; className?: string }) {
  const flips = language === 'en';
  return (
    <span className={`relative inline-block shrink-0 [perspective:600px] ${className}`} data-brand-coin={tone} aria-hidden="true">
      <span className={`relative block h-full w-full [transform-style:preserve-3d] ${flips ? 'animate-fokak-coin-flip' : ''}`}>
        {flips ? (
          <>
            <Face art={BADGE_LATIN} tone={tone} face="latin" />
            <Face art={BADGE_ARABIC} tone={tone} face="arabic" className="[transform:rotateY(180deg)]" />
          </>
        ) : (
          <Face art={BADGE_ARABIC} tone={tone} face="arabic" />
        )}
      </span>
    </span>
  );
}
