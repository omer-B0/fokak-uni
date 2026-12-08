import { StickerPanel } from '../../components/ui/PageHero';
import { WINDOW_PRESETS } from '../../lib/patternWindows';
import { useFooterSeam } from '../../components/layout/footerSeam';
import TeamMascot from '../../components/mascots/TeamMascot';
import { primaryCast } from '../../lib/mascotCast';
import Band from '../../components/ui/Band';
import PatternLettering from '../../components/ui/PatternLettering';
import WobblyUnderline from '../../components/ui/WobblyUnderline';
import { useLanguage } from '../../i18n/provider';

// "About FOKAK" — one of the two pages the brand handoff's navigation spec
// calls for (Home | Menu | Build Your Box | About FOKAK | Contact) and the
// site didn't have.
//
// Deliberately short, and deliberately says nothing the handoff hasn't
// approved: no founding story, no ingredient claims, no "since 20XX". The
// handoff is explicit that chef specifications, allergens and construction
// must not be published until verified, and an About page is exactly where
// invented detail tends to creep in.
export default function AboutPage() {
  const { t, language } = useLanguage();
  // The page ends on this band, so the footer's drip is drawn in its colour (no cream strip between).
  useFooterSeam('teal');

  return (
    <>
      {/* The hero moment: the lettering as a window onto the pattern (cream ring, ink shadow) on a yellow band. The
          lettering is the brand name as an image; the page's own h1 sits under it. */}
      <Band tone="yellow" next="teal" size="title" inner="max-w-3xl">
        <PatternLettering
          language={language}
          label={language === 'ar' ? 'فكَّك' : 'FOKAK'}
          className="mx-auto w-full max-w-[36rem]"
        />
        <h1 className="mt-6 text-center font-brand text-4xl font-extrabold leading-[0.95] tracking-tight text-fokak-purple sm:text-5xl">
          <WobblyUnderline color="text-fokak-purple">{t('about.title')}</WobblyUnderline>
        </h1>
      </Band>
      {/* The body on a teal band, on sticker plates — Build a Box's language (2026-09-27). */}
      <Band tone="teal" pattern={WINDOW_PRESETS.cut[0]} inner="max-w-2xl">
      <StickerPanel>
      <p className="text-lg font-semibold latin:font-medium leading-relaxed text-fokak-purple/80">
        {t('about.body')}
      </p>
      </StickerPanel>

      <StickerPanel className="mt-8">
        <div className="flex items-start gap-4">
          {/* Static, as everywhere outside the animated contexts. The character follows the cast
              (lib/mascotCast.ts) — it was always Cookie here, so Brownie never got the About page. */}
          <TeamMascot team={primaryCast('/about')} pose="idle" title="" className="hidden h-24 w-24 shrink-0 sm:block" />
          <div>
            <h2 className="font-display text-xl font-extrabold text-fokak-purple">
              {t('about.namesTitle')}
            </h2>
            <p className="mt-2 font-semibold latin:font-medium leading-relaxed text-fokak-purple/70">
              {t('about.namesBody')}
            </p>
          </div>
        </div>
      </StickerPanel>
      </Band>
    </>
  );
}
