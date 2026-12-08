import { contrastRatio, PALETTE, WHITE } from './palette';

// Colour-blocking: full-bleed section backgrounds meeting each other through SectionWave.
// Everything that can go wrong with it — text contrast, and two neighbouring bands that
// blur into one — is decided here, in one place, and asserted in lib/__tests__/bands.test.ts.
//
// The rules (docs/brand.md, "Colour blocking"):
//   - A bold colour is a BACKGROUND. Only large display headings sit directly on one;
//     anything small (hints, prices, body copy) sits on a white or cream plate.
//   - Neighbouring bands must stay visibly apart: a seam ratio of at least MIN_SEAM,
//     because luminance-identical pairs (coral/teal 1.05, yellow/orange 1.31, and since the
//     palette change purple/ink 1.75) can only be told apart by hue, which colour-blind
//     visitors may not be able to do.

export type Tone = 'yellow' | 'orange' | 'teal' | 'purple' | 'ink';

/** What a heading on this band is drawn in. */
export type HeadingOn = 'ink' | 'white' | 'cream' | 'purple' | 'yellow';

interface ToneStyle {
  bg: string;
  wave: string; // `currentColor` for the SectionWave this band's colour bleeds through
  headingOn: HeadingOn;
  accent: 'purple' | 'yellow'; // the WobblyUnderline squiggle colour
}

// Tailwind only generates classes it can see written out, so every class is a literal here.
//
// DISPLAY COLOUR = OPTION B (owner, 2026-09-28; docs/display-colour-options.md): purple wherever it passes,
// warm (yellow) on the dark bands, cream on teal. Every value is a LARGE-text pairing (3:1) — these colours
// are for headings and large supporting lines only; body text stays ink. Measured:
//   yellow → purple 5.27 · orange → purple 4.06 · teal → cream 3.13 (thin: a lighter or thinner display face
//   could tip it) · purple → yellow 5.27 · ink → yellow 9.25 ·
//   CORAL STAYS INK (4.86): cream on coral is 2.997:1, under 3:1 — the options doc's "3.00" was rounded — and
//   the owner ruled out white. The accent squiggle moves off the heading's own colour where they would match.
//
// RE-MEASURED 2026-11-26 (palette: purple #471E87, yellow #FFD400, cream #FDEBDB): yellow → purple 7.27 ·
//   orange → purple 5.08 · purple → yellow 7.27 · ink → yellow 10.21 · coral → ink 4.86. TEAL MOVED TO PURPLE:
//   cream on teal fell to 2.93:1 (under 3:1). The owner's rule: yellow if it clears 3:1 and beats purple, else
//   purple — yellow on teal is 2.20:1, purple 3.31:1, so purple.
export const TONE_STYLE: Record<Tone, ToneStyle> = {
  // INK IS OUT (owner, 2026-11-30): headings and squiggles that were ink are PURPLE (large text: coral 3.86, teal 3.46,
  // yellow 8.13), and the `ink` tone paints purple — ink is no longer a surface.
  yellow: { bg: 'bg-fokak-yellow', wave: 'text-fokak-yellow', headingOn: 'purple', accent: 'purple' },
  orange: { bg: 'bg-fokak-orange', wave: 'text-fokak-orange', headingOn: 'purple', accent: 'purple' },
  teal: { bg: 'bg-fokak-teal', wave: 'text-fokak-teal', headingOn: 'purple', accent: 'purple' },
  purple: { bg: 'bg-fokak-purple', wave: 'text-fokak-purple', headingOn: 'yellow', accent: 'yellow' },
  // The DARK band is NAVY (2026-11-30) — the footer's seam and every former ink band.
  ink: { bg: 'bg-fokak-navy', wave: 'text-fokak-navy', headingOn: 'yellow', accent: 'yellow' },
};

export const HEADING_CLASS: Record<HeadingOn, string> = {
  ink: 'text-fokak-purple',
  white: 'text-white',
  cream: 'text-fokak-cream',
  purple: 'text-fokak-purple',
  yellow: 'text-fokak-yellow',
};

export const ACCENT_CLASS: Record<ToneStyle['accent'], string> = {
  purple: 'text-fokak-purple',
  yellow: 'text-fokak-yellow',
};

// THE LAST WORD OF A SECTION HEADING (MixedHeading.tsx) — its own table, apart from the squiggle `accent` above
// (owner, 2026-10-23). Since the italic went, colour is all that marks the word, and on coral, purple and ink the
// squiggle colour equals the heading colour, so "Cookie Fries" read as one flat word. Every entry must differ from
// its band's heading colour AND clear 3:1 on its band (large text) — `bands.test.ts` checks both. Measured:
//   yellow → ink 9.25 (heading purple) · orange → ink 7.12 (purple) · teal → ink 4.65 (cream) ·
//   purple → CREAM 8.30 (heading yellow) · ink → CORAL 4.86 (heading yellow) ·
//   coral → a CREAM PLATE: no palette colour but ink clears 3:1 on coral (cream 2.997, purple 2.77, yellow 1.90,
//   orange 1.47, teal 1.05) and ink is the heading's colour, so the word stays ink and sits on a cream plate with
//   an ink border and hard shadow, like the chips — ink on cream 14.57. Owner's choice of the three offered.
// INK IS OUT (2026-11-30): the word was ink on yellow, teal and coral — the one colour that differed from the purple
// heading. Without ink, no palette colour both differs from purple and clears 3:1 on those bands, so the word sits on a
// PLATE everywhere it used to be ink: a cream plate with the purple word on teal and coral (10.03:1; the plate stands
// out from teal 2.90, coral 2.60), a PURPLE plate with a yellow word on yellow (8.13:1; a cream plate would vanish on
// yellow, 1.23).
export type WordAccent =
  | { kind: 'colour'; colour: 'cream' | 'orange' }
  | { kind: 'plate'; colour: 'purple' | 'yellow'; plate: 'cream' | 'purple' };
export const WORD_ACCENT: Record<Tone, WordAccent> = {
  yellow: { kind: 'plate', colour: 'yellow', plate: 'purple' },
  teal: { kind: 'plate', colour: 'purple', plate: 'cream' },
  purple: { kind: 'colour', colour: 'cream' },
  ink: { kind: 'colour', colour: 'orange' },
  orange: { kind: 'plate', colour: 'purple', plate: 'cream' },
};
// Literal classes, so Tailwind emits them. The plate cancels the heading's text-shadow (it is cream on coral and
// would vanish into the plate anyway) and is sized in em so it scales with the clamp()ed heading.
export const WORD_ACCENT_CLASS: Record<Tone, string> = {
  yellow:
    'inline-block -rotate-2 rounded-[0.08em] bg-fokak-purple px-[0.12em] pb-[0.02em] pt-[0.08em] text-fokak-yellow shadow-[0.05em_0.05em_0_#241F3A] [text-shadow:none]',
  teal:
    'inline-block -rotate-2 rounded-[0.08em] border-[0.035em] border-fokak-purple bg-fokak-cream px-[0.12em] pb-[0.02em] pt-[0.08em] text-fokak-purple shadow-[0.05em_0.05em_0_#241F3A] [text-shadow:none]',
  purple: 'text-fokak-cream',
  ink: 'text-fokak-orange',
  orange:
    'inline-block -rotate-2 rounded-[0.08em] border-[0.035em] border-fokak-purple bg-fokak-cream px-[0.12em] pb-[0.02em] pt-[0.08em] text-fokak-purple shadow-[0.05em_0.05em_0_#241F3A] [text-shadow:none]',
};

export const HEADING_HEX: Record<HeadingOn, string> = {
  ink: PALETTE.purple, // the `ink` heading colour paints purple (HEADING_CLASS); the `ink` BAND is navy
  white: WHITE,
  cream: PALETTE.cream,
  purple: PALETTE.purple,
  yellow: PALETTE.yellow,
};

export function toneHex(tone: Tone): string {
  // The dark band paints NAVY (2026-11-30), so its maths use navy, not the retired ink.
  return tone === 'ink' ? PALETTE.navy : PALETTE[tone];
}

/**
 * The bands the pattern may be windowed onto. The artwork's own colours vanish into a same-coloured
 * band, so the share of the picture that disappears decides suitability: teal 11.9%, purple 11.8% and
 * coral 13.0% are fine; ink (22.4%) dissolves its navy blobs, yellow (36.8%) loses over a third of the
 * picture, and orange is barely distinguishable from the artwork's yellow field. Cream (0%) is best
 * and is handled separately (page gutters). Keyed on the TONE, not the section, so it holds after
 * assignTones() has repaired the order.
 */
// Not orange (2026-11-30): the artwork's own oranges and coral blobs would dissolve into an orange host — the same reason
// the old orange was never a host.
export const PATTERN_TONES: readonly Tone[] = ['teal', 'purple'];

/** Large display headings need 3:1 (WCAG 1.4.3); small text needs 4.5:1. */
export const MIN_LARGE_TEXT = 3;

/**
 * Two neighbouring bands must contrast at least this much.
 *
 * THE RULE (this is what is fixed; the number is not): **yellow/teal is the only near pair allowed to touch.** The
 * approved order needs yellow next to teal, and it is also the best minimum any order using all six colours can
 * reach, so the floor sits JUST UNDER yellow/teal and ABOVE the next-closest pair. The number is whatever expresses
 * that against the current palette — when the palette moves, re-measure both pairs and move the number; never move
 * the rule. `bands.test.ts` ("the seam floor admits yellow/teal … and no other near pair") checks both halves.
 *
 * Derivation, 2026-11-28 (the brand book: yellow #FFD400, teal #009D92, coral #FF851A): yellow/teal 2.3517,
 * next-closest yellow/coral 2.1068 → 2.35.
 * History: 2.19 on 2026-11-26 (yellow #FFC700, teal #009B93, coral #FE4F38: yellow/teal 2.1967, yellow/coral 2.1005);
 * 1.99 while yellow/teal measured 1.996; 1.98 when the artwork's true values put it at 1.98999.
 */
export const MIN_SEAM = 2.35;

export function seamRatio(a: Tone, b: Tone): number {
  return contrastRatio(toneHex(a), toneHex(b));
}

export type SectionKey = 'cookies' | 'box' | 'brownies' | 'bites' | 'cookie-fries' | 'sauces' | 'drinks' | 'other';

// (The landing's band ORDER — PREFERRED_TONE and assignTones() — went with the menu's bands, when the landing became a
// category selector and a grid. Nothing called them; they were deleted on 2026-11-28 with the orange token.)

/**
 * The band a product's detail page puts behind its image, by category slug (also its "More from" band, the footer drip
 * after it, and the no-photo placeholder). BROWNIES ARE CORAL since 2026-11-28 (owner: orange is not one of the brand
 * book's six), the same as Cookie Fries — checked first: each of these surfaces shows ONE product's category, and
 * neither category's products lack photos in production, so the two never sit side by side.
 */
export const CATEGORY_TONE: Record<string, Tone> = {
  cookies: 'teal',
  brownies: 'orange',
  bites: 'purple',
  'cookie-fries': 'orange',
  sauces: 'purple', // was ink until 2026-11-29 (owner: less black — ink is a TEXT colour, not a surface)
  drinks: 'yellow',
};

// (The seam ribbon and the burst stickers, with their surface rule `decorSurfaceOn`, went with the menu's bands —
// owner, 2026-11-27: the landing page's per-category bands became one selector and one grid.)

// --- A heading's OUTLINE (its hard offset shadow) is derived from its FILL and its BAND (2026-09-29) --------------
//
// It used to be chosen by band alone. Display option B then changed the fills, and on three bands the shadow became
// the SAME colour as the letters — cream on cream on teal ("COOKIES" read flat and blobby), yellow on yellow on
// purple and on ink. The rule now: of the brand colours, take those that contrast with the fill by at least
// MIN_OUTLINE_CONTRAST (so the outline always separates from the letters), and of those the one that stands out
// most against the band. Tested for every band.
export const MIN_OUTLINE_CONTRAST = 3;
const OUTLINE_CANDIDATES = ['navy', 'purple', 'cream', 'yellow', 'orange', 'teal'] as const;

export function headingOutlineHex(tone: Tone): string {
  const fill = HEADING_HEX[TONE_STYLE[tone].headingOn];
  const band = toneHex(tone);
  let best: { hex: string; vsBand: number } | null = null;
  for (const name of OUTLINE_CANDIDATES) {
    const hex = PALETTE[name];
    if (contrastRatio(hex, fill) < MIN_OUTLINE_CONTRAST) continue;
    const vsBand = contrastRatio(hex, band);
    if (!best || vsBand > best.vsBand) best = { hex, vsBand };
  }
  if (!best) throw new Error(`No brand colour outlines a ${TONE_STYLE[tone].headingOn} heading on ${tone}`);
  return best.hex;
}
