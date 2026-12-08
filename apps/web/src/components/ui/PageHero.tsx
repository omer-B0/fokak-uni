import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import TeamMascot from '../mascots/TeamMascot';
import PatternWindows from './PatternWindows';
import SectionWave, { mirrorFor, WAVE_HEIGHT } from './SectionWave';
import WobblyUnderline from './WobblyUnderline';
import { ACCENT_CLASS, HEADING_CLASS, PATTERN_TONES, TONE_STYLE, type Tone } from '../../lib/bands';
import { primaryCast } from '../../lib/mascotCast';
import { WINDOW_PRESETS } from '../../lib/patternWindows';
import type { CropHost } from '../../lib/patternCrops';

// BUILD A BOX'S LANGUAGE FOR EVERY OTHER PAGE (owner, 2026-09-27: "it's the best page on the site —
// apply the same language to Sign in, About, Contact, Track Order and the account pages. Not the
// cart, and not checkout: those stay calm"). The cart keeps PageTitle; checkout keeps its plain page.
//
// PageHero — the colour block at the top: the pattern through brand-shaped windows (on the tones the
// artwork suits), the pattern scatter, one blob accent, the page's title set big with the squiggle,
// the page's own mascot standing at the end (wide screens only, never over the title), and a seam
// shaped for the colour below it. The title is the only text on the colour, and it is large.
export default function PageHero({
  tone,
  next,
  title,
  subtitle,
}: {
  tone: Tone;
  /** The colour of the band below, for the seam. */
  next: Tone | 'cream';
  title: ReactNode;
  /** Optional line under the title — large, since it sits on the colour. */
  subtitle?: ReactNode;
}) {
  const { pathname } = useLocation();
  const style = TONE_STYLE[tone];
  const wave = next === 'cream' ? 'text-fokak-cream' : TONE_STYLE[next].wave;
  return (
    <section data-page-hero className={`relative overflow-hidden ${style.bg} pb-20 pt-12 sm:pb-24 sm:pt-16`}>
      {PATTERN_TONES.includes(tone) && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <PatternWindows windows={WINDOW_PRESETS.hero} host={tone as CropHost} />
        </div>
      )}
      {/* No faint scatter here any more (2026-09-29): its 15-25% marks sat crammed against the mascot and the
          window — the decoration-spacing rule the browser audit now enforces. */}
      {/* (The translucent accent blob that sat in this corner is gone, 2026-09-29: it lay over the hero's window.) */}
      <div className="relative mx-auto flex max-w-3xl items-end justify-between gap-6 px-4">
        <div>
          <h1 className={`font-brand text-5xl font-extrabold leading-[0.95] tracking-tight sm:text-6xl ${HEADING_CLASS[style.headingOn]}`}>
            <WobblyUnderline color={ACCENT_CLASS[style.accent]}>{title}</WobblyUnderline>
          </h1>
          {subtitle && (
            <p className={`mt-5 max-w-md text-xl font-bold ${HEADING_CLASS[style.headingOn]}`}>{subtitle}</p>
          )}
        </div>
        <TeamMascot
          team={primaryCast(pathname)}
          pose="celebrating"
          title=""
          data-decor="mascot"
          className="pointer-events-none hidden h-28 w-28 shrink-0 md:block"
        />
      </div>
      <SectionWave
        mirror={mirrorFor(tone, next)}
        className={`pointer-events-none absolute inset-x-0 bottom-0 w-full ${WAVE_HEIGHT} ${wave}`}
      />
    </section>
  );
}

// StickerPanel — the page's content on a cream plate: ink outline, hard shadow, the same object the
// Build-a-Box steps sit on. Everything small goes on it; nothing small sits on the colour.
export function StickerPanel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      data-sticker-panel
      className={`relative rounded-2xl border-[3px] border-fokak-purple bg-fokak-cream p-5 shadow-[6px_6px_0_#241F3A] sm:p-7 ${className}`}
    >
      {children}
    </div>
  );
}

