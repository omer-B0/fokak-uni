import type { CSSProperties, ReactNode } from 'react';
import { TONE_STYLE, type Tone } from '../../lib/bands';
import type { CropHost } from '../../lib/patternCrops';
import type { BandCut } from '../../lib/rhythm';
import type { PatternWindow } from '../../lib/patternWindows';
import PatternWindows from './PatternWindows';
import SectionWave, { mirrorFor, WAVE_HEIGHT } from './SectionWave';

// A full-bleed colour band with a SectionWave along its bottom edge. Only large display
// headings sit directly on it (see lib/bands.ts); small text goes on a plate.
//
// `next` is what lies below: another band's tone, or 'cream' for the page body. Omit it on
// the LAST band — the footer draws that seam itself (see footerSeam.ts).
export default function Band({
  id,
  tone,
  next,
  size = 'section',
  inner = 'max-w-5xl',
  pattern,
  cut,
  decor,
  backdrop,
  seamAbove,
  className = '',
  children,
}: {
  /** Anchor id, so a category chip can scroll to this band and the chips' scrollspy can watch it. */
  id?: string;
  tone: Tone;
  next?: Tone | 'cream';
  size?: 'section' | 'title';
  /** Width of the content column inside the band — match the page's own column. */
  inner?: string;
  /** Windows onto the brand pattern, behind the content (lib/patternWindows.ts). */
  pattern?: PatternWindow[];
  /**
   * The "cut" rhythm (lib/rhythm.ts): a diagonal top edge that overlaps the band above, in place of
   * the wave along the bottom. The next band's diagonal is what draws this band's lower seam, so a
   * cut band never draws a wave of its own; the padding it leaves clears that diagonal.
   */
  cut?: BandCut;
  /** Stickers and doodles positioned against the full-bleed band, not the content column. */
  decor?: ReactNode;
  /**
   * Painted FIRST, beneath the pattern windows and everything else — for faint background marks
   * (the catalog's section icons) that must never sit on top of a window or of any text.
   */
  backdrop?: ReactNode;
  /**
   * The colour of the section ABOVE, when it differs and has no seam of its own (2026-11-28): it hangs down into this
   * band through the one divider shape, flipped, and the band's top padding grows to clear it.
   */
  seamAbove?: Tone | 'cream';
  className?: string;
  children: ReactNode;
}) {
  const waveColour = !cut && (next === 'cream' ? 'text-fokak-cream' : next ? TONE_STYLE[next].wave : null);
  const cutStyle: CSSProperties | undefined = cut
    ? ({
        '--amp': cut.amp,
        '--next-amp': cut.nextAmp,
        '--pad-b': cut.padBottom,
        '--extra-top': cut.extraTop ?? 0,
        '--y0': `${cut.up ? cut.amp : 0}vw`,
        '--y1': `${cut.up ? 0 : cut.amp}vw`,
      } as CSSProperties)
    : undefined;
  return (
    // `overflow-x-clip`, not `hidden`: tile-corner mascots hang past the grid, and `clip`
    // suppresses the resulting horizontal scroll without making a scroll container.
    <section
      id={id}
      // Read by scripts/browser-audit.mjs: a pattern window inside a band only matters to text drawn
      // directly on the band (plates and tiles paint over it).
      data-band={tone}
      // Clears the sticky header (and, on the menu, the category row under it) when a chip scrolls here, so the
      // heading is not hidden under them: `.scroll-mt-header`, built from the header's MEASURED height (2026-10-23;
      // it was a hard-coded `scroll-mt-16`, 64px, under a 68px/80px header).
      className={`relative scroll-mt-header overflow-x-clip ${TONE_STYLE[tone].bg} ${
        cut ? 'band-cut' : size === 'title' ? `pb-20 ${seamAbove ? 'pt-24 sm:pt-28' : 'pt-8 sm:pt-10'} sm:pb-24` : `pb-20 ${seamAbove ? 'pt-24 sm:pt-28' : 'pt-10 sm:pt-14'} sm:pb-24`
      } ${className}`}
      style={cutStyle}
    >
      {/* Clipped to the band. A window hanging below its own band's bottom edge landed on the
          marquee strip's words (the audit caught it); the band itself only clips horizontally,
          because the tile mascots hang past its top and bottom on purpose. */}
      {backdrop}
      {pattern && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <PatternWindows windows={pattern} host={tone as CropHost} />
        </div>
      )}
      {decor}
      {seamAbove && (
        <SectionWave
          flip
          mirror={mirrorFor(seamAbove, tone)}
          className={`pointer-events-none absolute inset-x-0 top-0 w-full ${WAVE_HEIGHT} ${seamAbove === 'cream' ? 'text-fokak-cream' : TONE_STYLE[seamAbove].wave}`}
        />
      )}
      <div className={`relative mx-auto ${inner} px-4`}>{children}</div>
      {waveColour && (
        // THE one divider shape (SectionWave), mirrored or not by the two colours it joins (never random).
        <SectionWave
          mirror={mirrorFor(tone, next ?? 'cream')}
          className={`pointer-events-none absolute inset-x-0 bottom-0 w-full ${WAVE_HEIGHT} ${waveColour}`}
        />
      )}
    </section>
  );
}
