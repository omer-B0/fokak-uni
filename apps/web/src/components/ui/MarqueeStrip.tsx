import { useLanguage } from '../../i18n/provider';

// A scrolling strip of words on an ink band, between sections.
//
// REDUCED MOTION IS NOT OPTIONAL HERE, and "off" means static, not paused mid-scroll and not
// removed: the words are the content, and taking them away for one group of people is worse than
// not animating them. The CSS below gives the reduced-motion case a plain centred line.
//
// One copy of the text is REAL and readable; the repeats are aria-hidden, so a screen reader hears
// the sentence once rather than three times. Under Arabic it travels the other way, because a strip
// that scrolls against the reading direction reads as broken rather than decorative.
export default function MarqueeStrip() {
  const { t, language } = useLanguage();
  const text = t('catalog.marquee');
  // Enough repeats to cover a wide viewport twice over, which is what makes the loop seamless.
  const repeats = 4;

  return (
    // A <section>, not a <div>: this IS a colour band, and the browser audit's "no cream gap
    // between bands" check walks `main section`. As a div it read as a gap between Sauces and
    // Drinks, which is exactly the defect that check exists to catch — it was right to complain.
    // No aria-label: the words themselves are read once (the repeats are aria-hidden), and naming
    // the region with the same sentence would announce it twice. A <section> without an accessible
    // name is not exposed as a landmark, which is right — this is a strip of words, not a region.
    <section className="relative overflow-hidden border-y-[3px] border-fokak-navy bg-fokak-navy py-3">
      <div
        className="marquee-track flex w-max items-center gap-8 whitespace-nowrap"
        style={{ ['--marquee-direction' as string]: language === 'ar' ? 'reverse' : 'normal' }}
      >
        {Array.from({ length: repeats }).map((_, index) => (
          <span
            key={index}
            // The FIRST copy is the real one; the rest are decoration and are hidden from assistive
            // technology so the sentence is announced once.
            aria-hidden={index > 0 ? 'true' : undefined}
            // 20px and bold counts as LARGE text (>= 18.66px bold), which is what a colour band is allowed
            // to carry directly. At 14/16px the audit was right to ask for a plate.
            className="font-display text-xl font-extrabold uppercase tracking-[0.18em] text-fokak-yellow sm:text-2xl"
          >
            {text}
          </span>
        ))}
      </div>
    </section>
  );
}
