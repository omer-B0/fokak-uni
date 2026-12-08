import { contrastRatio, DERIVED, PALETTE } from './palette';

// EVERY FLAVOUR HAS A COLOUR (owner — Omar, 2026-11-29; was explored only on 2026-11-28). A product card's colour is
// DERIVED FROM ITS ID, like its tilt (lib/cardTilt.ts): the same product is the same colour on every load, forever.
//
// INK IS OUT (owner, 2026-11-30, round 4): purple replaces ink as the text colour. Each card colour, with its words:
//   purple → title yellow 8.13 · body cream 10.03                              (no plate)
//   yellow → title purple 8.13 · body purple 8.13                              (no plate)
//   teal   → title purple 3.46 (LARGE text only) · body purple ON A CREAM PLATE 10.03
//   coral  → title purple 3.86 (LARGE text only) · body purple ON A CREAM PLATE 10.03
// THE TEAL RULE (owner, 2026-11-30): teal never carries body text — on teal, text is a large purple heading or sits on a
// cream or white plate. Purple on coral (3.86) fails body text the same way, so coral follows the same rule. The name is
// large (≥ 18.66px bold at every width), the subtitle, tagline and weight sit on the plate (`plate`).
// The name's HOVER colour: purple → cream 10.03 · teal → deep purple 4.30 · coral → deep purple 4.80 · yellow → deep
// purple 10.12.
export type CardTone = 'purple' | 'teal' | 'orange' | 'yellow';
export const CARD_TONES: readonly CardTone[] = ['purple', 'teal', 'orange', 'yellow'];

type ToneHex = { bg: string; title: string; body: string; titleHover: string; plate: string | null };
export const CARD_TONE_HEX: Record<CardTone, ToneHex> = {
  purple: { bg: PALETTE.purple, title: PALETTE.yellow, body: PALETTE.cream, titleHover: PALETTE.cream, plate: null },
  // NAVY CARRIES THE WORDS ON TEAL AND CORAL (owner, 2026-11-30): navy on teal 4.68, on coral 5.23 — body text at last,
  // so the cream plates are gone. The name's hover is purple (large text: 3.46 / 3.86).
  teal: { bg: PALETTE.teal, title: PALETTE.navy, body: PALETTE.navy, titleHover: PALETTE.purple, plate: null },
  orange: { bg: PALETTE.orange, title: PALETTE.navy, body: PALETTE.navy, titleHover: PALETTE.purple, plate: null },
  yellow: { bg: PALETTE.yellow, title: PALETTE.purple, body: PALETTE.purple, titleHover: DERIVED.purpleActive, plate: null },
};

// Literal classes, so Tailwind emits them. `plate`: the classes for the cream plate the body text sits on ('' = none).
export const CARD_TONE_CLASS: Record<CardTone, { bg: string; title: string; body: string; titleHover: string; plate: string }> = {
  purple: { bg: 'bg-fokak-purple', title: 'text-fokak-yellow', body: 'text-fokak-cream', titleHover: '[--link-hover:#FDEBDB]', plate: '' },
  teal: { bg: 'bg-fokak-teal', title: 'text-fokak-navy', body: 'text-fokak-navy', titleHover: '[--link-hover:#471E87]', plate: '' },
  orange: { bg: 'bg-fokak-orange', title: 'text-fokak-navy', body: 'text-fokak-navy', titleHover: '[--link-hover:#471E87]', plate: '' },
  yellow: { bg: 'bg-fokak-yellow', title: 'text-fokak-purple', body: 'text-fokak-purple', titleHover: '[--link-hover:#351664]', plate: '' },
};

/**
 * THE CARD'S BUTTONS, STATE BY STATE (owner, 2026-11-30: on a purple card "Add to cart" was yellow and its hover turned it
 * yellow too, so hovering did nothing). Each card colour gets each button's REST, HOVER and PRESS colours from one table,
 * and lib/__tests__/cardTone.test.ts holds every row to the rule: each state's words ≥ 4.5:1 on it, each state LOOKS
 * different (ΔE ≥ 20) from the state before it AND from the card it sits on. The card sets them as CSS variables
 * (ProductCard), the buttons read them (PILL_ACTION_CLASS, SECOND_ACTION_CLASS).
 */
export type ButtonState = { bg: string; fg: string };
export type ButtonStates = { rest: ButtonState; hover: ButtonState; press: ButtonState };
const P = PALETTE.purple, Y = PALETTE.yellow, C = PALETTE.cream, N = PALETTE.navy, T = PALETTE.teal;
export const CART_BUTTON: Record<CardTone, ButtonStates> = {
  // On a purple card navy would vanish (1.35:1 against purple), so the purple card presses TEAL with navy words (4.68).
  purple: { rest: { bg: Y, fg: P }, hover: { bg: C, fg: P }, press: { bg: T, fg: N } },
  yellow: { rest: { bg: P, fg: C }, hover: { bg: C, fg: P }, press: { bg: N, fg: Y } },
  teal: { rest: { bg: P, fg: C }, hover: { bg: Y, fg: P }, press: { bg: N, fg: Y } },
  orange: { rest: { bg: P, fg: C }, hover: { bg: Y, fg: P }, press: { bg: N, fg: Y } },
};
export const BOX_BUTTON: Record<CardTone, ButtonStates> = {
  purple: { rest: { bg: C, fg: P }, hover: { bg: Y, fg: P }, press: { bg: T, fg: N } },
  yellow: { rest: { bg: C, fg: P }, hover: { bg: P, fg: C }, press: { bg: N, fg: Y } },
  teal: { rest: { bg: C, fg: P }, hover: { bg: Y, fg: P }, press: { bg: N, fg: Y } },
  orange: { rest: { bg: C, fg: P }, hover: { bg: Y, fg: P }, press: { bg: N, fg: Y } },
};
/** The CSS variables a card sets for its two buttons. */
export function buttonVars(tone: CardTone): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [prefix, table] of [['cart', CART_BUTTON], ['box', BOX_BUTTON]] as const) {
    for (const state of ['rest', 'hover', 'press'] as const) {
      vars[`--${prefix}-${state}-bg`] = table[tone][state].bg;
      vars[`--${prefix}-${state}-fg`] = table[tone][state].fg;
    }
  }
  return vars;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/** A product's own order of preference over the four colours — a permutation fixed by its id alone. */
export function tonePreference(id: string): CardTone[] {
  const h = hash(`tone:${id}`);
  const first = h % 4;
  const step = [1, 3][(h >>> 2) % 2]!; // 1 or 3 are coprime with 4, so every colour appears once
  return [0, 1, 2, 3].map((k) => CARD_TONES[(first + k * step) % 4]!);
}

/**
 * The colours of a grid's cards, in menu order. Each card takes its FIRST preference unless that matches one of the
 * THREE cards before it — then its next. Three, because those are every card that can sit beside or above it in any
 * layout the grid has: one column (the card before), two (before, and two back = above), three (before, three back =
 * above). With four colours one is always free. So neighbours never match, a card's colour depends only on its own id and
 * the three before it, and a product added at the END never changes any other card. (A product inserted in the middle
 * can move a later card to its next preference — the price of "neighbours never match"; it never reshuffles the rest.)
 */
/**
 * A CARD'S COLOUR MUST CONTRAST WITH ITS PHOTO (owner, 2026-11-30, round 8): a photo dominated by a WARM colour takes a
 * COOL card (teal first); a photo dominated by PURPLE never takes a purple card. Measured on the live photos (share of
 * pixels): cookie.webp coral 28% + yellow 9% on warm cream → warm; cookie_bites.webp coral 43% → warm; brownies,
 * fries and brownie_bites sit on purple backdrops (26–33%) → purple. A photo not listed sets no constraint.
 * REVISIT these when cut-outs replace the baked-in backgrounds: a cut-out's background is the card's own colour.
 */
export type PhotoCast = 'warm' | 'purple';
export const PHOTO_CAST: Record<string, PhotoCast> = {
  '/products/cookie.webp': 'warm',
  '/products/cookie_bites.webp': 'warm',
  '/products/brownies.webp': 'purple',
  '/products/fries.webp': 'purple',
  '/products/brownie_bites.webp': 'purple',
};
const CLASHES_WITH: Record<PhotoCast, readonly CardTone[]> = { warm: ['orange', 'yellow'], purple: ['purple'] };
/** The colours a card may take for its photo, in that card's own order — a warm photo's TEAL first (owner: Bel Wa7da). */
export function tonesForPhoto(id: string, photo: string | null | undefined): CardTone[] {
  const cast = photo ? PHOTO_CAST[photo] : undefined;
  const own = tonePreference(id);
  if (!cast) return own;
  const allowed = own.filter((tone) => !CLASHES_WITH[cast].includes(tone));
  return cast === 'warm' ? ['teal' as CardTone, ...allowed.filter((tone) => tone !== 'teal')] : allowed;
}

export function cardTones(ids: readonly string[], photos: readonly (string | null | undefined)[] = []): CardTone[] {
  const out: CardTone[] = [];
  ids.forEach((id, i) => {
    const taken = new Set(out.slice(Math.max(0, i - 3), i));
    const options = tonesForPhoto(id, photos[i]);
    // The photo rule wins over "neighbours never match": with only two colours left, a neighbour may repeat — the photo
    // must never sit in its own colour.
    out.push(options.find((tone) => !taken.has(tone)) ?? options.find((tone) => tone !== out[i - 1]) ?? options[0]!);
  });
  return out;
}

/** For the tests and the docs: every pairing's ratio. */
export function toneRatios(tone: CardTone) {
  const { bg, title, body, titleHover, plate } = CARD_TONE_HEX[tone];
  // The body is measured against what it actually sits on: the plate where there is one.
  return { title: contrastRatio(bg, title), body: contrastRatio(plate ?? bg, body), titleHover: contrastRatio(bg, titleHover) };
}

/**
 * EACH CATEGORY'S LABEL COLOUR (owner, 2026-11-29: the labels were cream on cream — "white on white"). One of the same
 * four card colours with its legible words. Neighbours in the hero ring (cookies → brownies → bites → cookie fries →
 * sauces → drinks → back to cookies) never match, and no category is ink. Anything else ("More from FOKAK") is purple.
 */
export const CATEGORY_LABEL_TONE: Record<string, CardTone> = {
  cookies: 'teal',
  brownies: 'orange',
  bites: 'purple',
  'cookie-fries': 'orange',
  sauces: 'purple',
  drinks: 'yellow',
};
export function categoryLabelTone(slug: string): CardTone {
  return CATEGORY_LABEL_TONE[slug] ?? 'purple';
}
