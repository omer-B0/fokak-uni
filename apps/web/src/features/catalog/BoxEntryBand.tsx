import Band from '../../components/ui/Band';
import { ButtonLink } from '../../components/ui/Button';
import type { Tone } from '../../lib/bands';
import { formatSizeList } from '../../lib/boxSizes';
import { useLanguage } from '../../i18n/provider';
import { usePopIn } from '../../lib/usePopIn';
import { PATTERN_SRC } from '../../lib/pattern';
import type { BandCut } from '../../lib/rhythm';

// The catalog's entry point to Build-a-Box, between Cookies and Brownies. "Build a Box" is a name
// the brand handoff fixes and means nothing to a first-time visitor, so the nav label stays and
// this says what it actually is. Copy is the approved "option B" (pinned in
// i18n/__tests__/approvedCopy.test.ts); the sizes are real data, not written into the sentence.
//
// THE BAND OWNS THE PATTERN (owner, 2026-11-28: "pattern belongs to a whole surface, not a wash" — this is the ONE
// section that carries it; every other background is clean). The artwork covers the whole band once (it is one
// composition, not a seamless tile), at full strength. EVERY WORD sits on ONE solid CREAM panel over it (ink until 2026-11-28), never on the
// pattern itself (its colours run from near-black to yellow and would put any text colour below AA somewhere): the
// heading, the sentence and the size digits all purple.
export default function BoxEntryBand({ sizes, band }: { sizes: number[]; band: { tone: Tone; next?: Tone; cut?: BandCut } }) {
  const { t, language } = useLanguage();
  const popHeading = usePopIn<HTMLHeadingElement>();
  return (
    <Band
      tone={band.tone}
      next={band.next}
      cut={band.cut}
      // The grid above is cream: it hangs into the band through the one divider shape (owner, 2026-11-28).
      seamAbove="cream"
      backdrop={
        <div
          aria-hidden="true"
          data-band-pattern
          className="pointer-events-none absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url('${PATTERN_SRC}')` }}
        />
      }
    >
      {/* ONE CREAM PANEL (owner, 2026-11-28). It was an ink panel, and over the artwork's own ink blob the two dark
          shapes read as a hole punched in the pattern. Now one clean cream panel holds everything, in purple (purple on
          cream 10.0:1); no border, no blob — the pattern is the band's background and nothing else. */}
      <div
        data-box-panel
        className="relative flex flex-col gap-5 rounded-[24px] bg-fokak-cream p-5 text-fokak-purple sm:gap-8 sm:rounded-[28px] shadow-[8px_8px_0_rgba(36, 31, 58,0.28)] sm:flex-row sm:items-center sm:justify-between sm:p-10"
      >
        <div className="max-w-xl">
          <h2 ref={popHeading} className="mb-2 font-display text-2xl font-extrabold sm:mb-3 sm:text-3xl text-fokak-purple sm:text-4xl">{t('catalog.boxCta.title')}</h2>
          <p className="mb-5 text-sm font-medium text-fokak-purple sm:text-base">
            {t('catalog.boxCta.body').replace('{sizes}', formatSizeList(sizes, language))}
          </p>
          <div>
            <ButtonLink to="/build-a-box" variant="teal" sharp>
              {t('catalog.boxCta.button')}
            </ButtonLink>
          </div>
        </div>
        {/* Decorative: the sentence already states the sizes, so a screen reader shouldn't hear them twice.
            Yellow tiles, purple digits (8.2:1). */}
        {/* justify-center (owner, 2026-11-30): four sizes wrapped three-then-one with the last hanging at the start edge;
            a wrapped last row now sits centred under the others. */}
        <ul aria-hidden="true" data-box-sizes className="flex flex-wrap justify-center gap-3">
          {sizes.map((size) => (
            <li
              key={size}
              className="flex h-14 w-14 items-center justify-center rounded-md bg-fokak-yellow font-display text-2xl font-extrabold text-fokak-purple shadow-[4px_4px_0_0_#241F3A] sm:h-24 sm:w-24 sm:text-5xl"
            >
              {formatSizeList([size], language)}
            </li>
          ))}
        </ul>
      </div>
    </Band>
  );
}
