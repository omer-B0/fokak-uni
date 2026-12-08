import { MIN_SEAM, seamRatio, type Tone } from './bands';
import type { LogoArt } from './logoArt';

// Which transition plays on a storefront navigation. DETERMINISTIC: a fixed table keyed by the DESTINATION, so the
// same page always arrives the same way, and never Math.random. The header's order (menu, Build a Box, Track Order,
// About, Contact) alternates between the two, so moving between neighbouring pages tends to alternate too.
//   iris   the pattern covers the screen and a coin-rimmed circle opens in it onto the new page (the default)
//   slats  five palette bars slide off in alternating directions
export type Transition = 'iris' | 'slats';

export const DESTINATION_TRANSITION: Record<string, Transition> = {
  '/': 'iris',
  '/build-a-box': 'slats',
  '/orders/lookup': 'iris',
  '/orders/track': 'iris',
  '/about': 'slats',
  '/contact': 'iris',
  '/cart': 'slats',
  '/checkout': 'iris',
};

/** Pages reached in bulk, matched by prefix: a product page arrives by slats (the menu it came from is iris). */
const PREFIX_TRANSITION: Array<[string, Transition]> = [
  ['/products/', 'slats'],
  ['/orders/', 'iris'],
];

/** FNV-1a, for the fallback only: an unlisted path still gets the same transition every time. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function transitionFor(pathname: string): Transition {
  const exact = DESTINATION_TRANSITION[pathname];
  if (exact) return exact;
  for (const [prefix, transition] of PREFIX_TRANSITION) if (pathname.startsWith(prefix)) return transition;
  return hash(pathname) % 2 === 0 ? 'iris' : 'slats';
}

/**
 * The slat colours, top to bottom. Two sets, chosen by destination (fixed, not random), so the colours vary across
 * the palette. Neighbouring bars follow the same seam rule as neighbouring bands (MIN_SEAM, lib/bands.ts), which is
 * why purple sits between the ink-text colours; a test checks every set.
 */
export const SLAT_SETS: Tone[][] = [
  ['teal', 'purple', 'yellow', 'purple', 'orange'],
  ['orange', 'purple', 'teal', 'ink', 'yellow'], // teal replaced orange (2026-11-28)
];

export function slatsFor(pathname: string): Tone[] {
  return SLAT_SETS[hash(pathname) % SLAT_SETS.length]!;
}

export function slatSetsAreSeamSafe(): boolean {
  return SLAT_SETS.every((set) => set.every((tone, i) => i === 0 || seamRatio(set[i - 1]!, tone) >= MIN_SEAM));
}

// ---- the intro (once per session, on first arrival) ----

/** Beats of the intro, in ms: the lettering screen, the dive into it, and the iris out of the pattern. */
export const INTRO = { hold: 110, diveEnd: 370, irisStart: 330, end: 560 } as const;

/**
 * The widest solid point of each lettering (the centre of its largest inscribed circle, and that circle's radius),
 * in the art's own units: where the camera dives, so the letter fills the screen instead of a gap between letters.
 * Measured from the traced lettering (a distance transform over its rasterised mask). RE-MEASURE when
 * lib/logoArt.ts changes: a test fails if the point is not inside the art's box.
 */
export const DIVE_POINT = {
  en: { x: 708, y: 300, r: 50 },
  ar: { x: 609, y: 177, r: 34 },
} as const;

export interface IntroGeometry {
  /** The lettering box, in viewport px. */
  width: number;
  height: number;
  /** The dive point, in viewport px (the transform origin). */
  originX: number;
  originY: number;
  /** How far to scale so the letter at the dive point covers the whole viewport. */
  scale: number;
}

export function introGeometry(art: LogoArt, point: { x: number; y: number; r: number }, vw: number, vh: number): IntroGeometry {
  const width = Math.min(vw * 0.78, 720, (vh * 0.6 * art.width) / art.height);
  const k = width / art.width;
  const height = art.height * k;
  const originX = vw / 2 - width / 2 + point.x * k;
  const originY = vh / 2 - height / 2 + point.y * k;
  const farthest = Math.max(
    Math.hypot(originX, originY),
    Math.hypot(vw - originX, originY),
    Math.hypot(originX, vh - originY),
    Math.hypot(vw - originX, vh - originY),
  );
  // 15% past the farthest corner, so the letter's own edge is well off screen when the dive ends.
  return { width, height, originX, originY, scale: (farthest * 1.15) / (point.r * k) };
}
