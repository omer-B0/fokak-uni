// WHAT THE SMILEY SAYS (owner — Omar, 2026-11-29). A plain data file: add a line by adding a string.
//
// STATUS: PLACEHOLDER, pending Omar's final approval. The Arabic is OMAR'S OWN WORDING, not a translation of the
// English — never machine-translate any of it, in either direction. `smileyLines.test.ts` pins every line word for word,
// so a change here is a deliberate edit (update the test in the same commit, with the owner's say-so).
//
// `hover`: what it says when a category in the ring is hovered (selected, on a touch screen), keyed by category slug.
// `returning`: what it says ONCE on load, on a second or later visit.
export const SMILEY_LINES_STATUS = 'placeholder' as const;

export type SmileyLine = { en: string; ar: string };

export const SMILEY_LINES: { hover: Record<string, SmileyLine[]>; returning: SmileyLine[] } = {
  hover: {
    cookies: [
      { en: 'Good choice.', ar: 'اختيار صح' },
      { en: 'Obviously.', ar: 'أكيد طبعًا' },
      { en: 'The classic.', ar: 'الكلاسيك' },
      { en: 'Never wrong.', ar: 'مش بيغلط' },
    ],
    brownies: [
      { en: 'Craving chocolate?', ar: 'نفسك في شوكولاتة؟' },
      { en: 'Deep and dark.', ar: 'غامقة وتقيلة' },
      { en: 'Chocolate, then.', ar: 'يبقى شوكولاتة' },
    ],
    bites: [
      { en: 'Movie night?', ar: 'هتتفرج على فيلم؟' },
      { en: 'Got company?', ar: 'عندك ضيوف؟' },
      { en: 'Small. They disappear.', ar: 'صغير بس يحيّر' },
    ],
    'cookie-fries': [
      { en: 'Dip required.', ar: 'لازم تغمّس' },
      { en: 'Sharing? Sure you are.', ar: 'هتقسّم؟ أكيد' },
      { en: "Don't forget the sauce.", ar: 'متنساش الصوص' },
      { en: 'Bored?', ar: 'زهقان؟' },
    ],
    sauces: [
      { en: 'Extra sauce?', ar: 'صوص زيادة؟' },
      { en: 'Go on then.', ar: 'يلا بقى' },
      { en: "Don't be shy.", ar: 'متكسفش' },
      { en: 'Judgment free.', ar: 'محدش هيحاسبك' },
    ],
    drinks: [
      { en: 'Wash it all down.', ar: 'نزّلها بحاجة ساقعة' },
      { en: 'Thirsty?', ar: 'عطشان؟' },
      { en: 'Something cold?', ar: 'حاجة ساقعة؟' },
    ],
  },
  returning: [
    { en: 'Miss us already?', ar: 'وحشناك بالسرعة دي؟' },
    { en: 'Back so soon?', ar: 'رجعت بسرعة؟' },
  ],
};

/**
 * A line, chosen at random — but NEVER the same line twice running (per list). `previous` is the index shown last time
 * for this list (or null); `random` is injectable for the tests.
 */
export function pickLine(lines: readonly SmileyLine[], previous: number | null, random: () => number = Math.random): number {
  if (lines.length <= 1) return 0;
  const candidates = lines.map((_, index) => index).filter((index) => index !== previous);
  return candidates[Math.floor(random() * candidates.length) % candidates.length]!;
}
