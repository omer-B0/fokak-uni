import type { ProductSummary, SauceArt } from '@fokak/shared';

// WHICH POT A SAUCE IS DRAWN IN — from the sauce's explicit "Pot drawing" field (`sauceArt`), set in the admin.
//
// It used to be keyed on the product SLUG (AddOnScatter's old SWATCH table), which is exactly how the free-sauce
// picker was lost on 2026-09-22: slugs are hand-edited, and a renamed product silently kept, or lost, its drawing.
// The white chocolate → Kinder switch (2026-09-28) is what made that concrete.
//
// A sauce's colour is presentation, not business data, and the brand palette has no brown — so the looks live
// here. `swirl` is a second colour folded through the surface and down one drip (Kinder's milky filling).
export type SaucePot = { colour: string; swirl?: string; flakes?: string };

// Darkened 2026-09-28 (owner: "milk chocolate reads too pale; Nutella should be darker"): milk #9A6235 →
// #7C4722, Nutella #6B4326 → #5A3319 — warmer and redder than the dark chocolate so the two stay apart
// (lightness roughly 16 / 25 / 35 for dark / Nutella / milk). The highlights still mix toward a WARM light in
// SauceCup.tsx; white highlights made dark chocolate look grey and metallic.
export const SAUCE_POT: Record<SauceArt, SaucePot> = {
  DARK_CHOCOLATE: { colour: '#3A2317' },
  MILK_CHOCOLATE: { colour: '#7C4722' },
  HAZELNUT: { colour: '#5A3319' },
  WHITE_CHOCOLATE: { colour: '#E8D3B0' },
  // Milk chocolate (the same base as MILK_CHOCOLATE) with a ribbon of milky cream through it. A generic drawing
  // of the flavour: no logo, no wrapper colours, nothing of the brand itself.
  KINDER: { colour: '#7C4722', swirl: '#FFF4E2' },
  // SALTED CARAMEL (owner, 2026-10-06 — one of the four launch sauces). A golden amber, clearly lighter and more
  // orange than the milk chocolate (#7C4722) and darker than white chocolate, plus a scatter of sea-salt flakes on
  // the dome, so it never reads as "the brown one" at phone size. Generic: no brand, no wrapper.
  SALTED_CARAMEL: { colour: '#C27526', flakes: '#FFFAF2' },
};

// LEGACY, and deliberately small: the drawing for the four sauces that existed before the field did, by slug,
// used ONLY while a sauce's Pot drawing is unset. Once every sauce has one set in the admin, nothing reads this.
// Do not add to it — set the field instead.
const LEGACY_BY_SLUG: Record<string, SauceArt> = {
  ghamma2ha: 'DARK_CHOCOLATE',
  ghara2ha: 'HAZELNUT',
  'ala-hady': 'MILK_CHOCOLATE',
  '3ala-hady': 'MILK_CHOCOLATE',
  nawarha: 'WHITE_CHOCOLATE',
};

// AN UNSET POT DRAWING NEVER RENDERS AS A WRONG FLAVOUR (2026-09-29). Production's four sauces are all unset today and
// all covered by LEGACY_BY_SLUG, so each draws its own flavour. Anything else unset — a new sauce (say, Kinder) before
// its Pot drawing is chosen — used to fall back to the NUTELLA pot, a specific flavour it is not. It now gets a plain,
// neutral chocolate pot, deliberately not equal to any named drawing, until the field is set.
export const GENERIC_POT: SaucePot = { colour: '#6E4A2E' };
const FALLBACK: SaucePot = GENERIC_POT;

export function saucePotFor(product: Pick<ProductSummary, 'sauceArt' | 'slug'>): SaucePot {
  const art = product.sauceArt ?? LEGACY_BY_SLUG[product.slug];
  return art ? SAUCE_POT[art] : FALLBACK;
}
