import type { SectionKey } from './bands';

// The catalog's "cut" rhythm: every band's top edge is a diagonal that overlaps the band above, and
// each band has its own tilt, depth and height, so the stack stops reading as one band repeated.
//
// It is DETERMINISTIC by construction: a fixed table per section, never Math.random and never
// derived from anything that changes between loads. The same catalog always renders the same
// shapes. The tables are keyed by SECTION, not by position, so a band keeps its shape when another
// category is empty; only the direction (which alternates) depends on the rendered order.
//
// The colours are not touched here: seams between neighbouring bands still have to clear
// MIN_SEAM, which lib/bands.ts decides. This file only decides shape.

/** Depth of a band's diagonal top edge, in vw (so it scales with the page). */
export const CUT_AMP: Record<SectionKey, number> = {
  cookies: 7,
  box: 4,
  brownies: 8,
  bites: 5,
  'cookie-fries': 9,
  sauces: 6,
  drinks: 4,
  other: 5,
};

/**
 * Extra bottom padding in rem, on top of the room needed for the next band's diagonal. Bands that carry a
 * sticker burst (cookies, brownies, bites) keep 10rem or more: the burst hangs over the seam and is up to
 * ~10rem tall, and it must never reach the last row of tiles (the browser audit fails if it does).
 */
export const CUT_PAD_BOTTOM: Record<SectionKey, number> = {
  cookies: 10,
  box: 4,
  brownies: 10,
  bites: 10,
  'cookie-fries': 8,
  sauces: 6,
  drinks: 5,
  other: 5,
};

export interface BandCut {
  /** This band's position among the rendered bands (0 = first). Picks its window arrangement. */
  index: number;
  /** Diagonal depth in vw. */
  amp: number;
  /** True when the edge climbs toward the trailing side; alternates with the band above. */
  up: boolean;
  /** The next band's diagonal depth in vw (0 for the last band): bottom padding must clear it. */
  nextAmp: number;
  /** Extra bottom padding in rem. */
  padBottom: number;
  /** Heading tilt in degrees; the sign follows `up`. */
  tilt: number;
  /** Extra top padding in rem, for a band something (a ribbon) has been laid across. */
  extraTop?: number;
}

/** Heading tilt magnitude per direction. Fixed, so it is never re-rolled. */
const TILT_UP = -2.4;
const TILT_DOWN = 1.8;

/** The cut for every rendered section, in page order. */
export function bandCuts(keys: SectionKey[]): BandCut[] {
  return keys.map((key, index) => {
    const up = index % 2 === 0;
    const next = keys[index + 1];
    return {
      index,
      amp: CUT_AMP[key],
      up,
      nextAmp: next ? CUT_AMP[next] : 0,
      padBottom: CUT_PAD_BOTTOM[key],
      tilt: up ? TILT_UP : TILT_DOWN,
    };
  });
}
