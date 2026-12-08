import type { CSSProperties } from 'react';
import { ARTWORK, windowCrop, type CropHost } from './patternCrops';
import { PATTERN_SRC } from './pattern';
import shapeData from './brandShapes.json';

// "Windows" onto the brand pattern, in the brand's own shapes. Each window is a coin, a four-point sparkle or a
// smiley (the shapes the whole pattern kit is made of) cut out of the artwork, with a sticker outline so it reads
// as a deliberate cut-out rather than a stray patch.
//
// NO ASTERISK WINDOW (owner, 2026-10-01). There was a fourth shape, `aster` (three thick round-capped bars), and
// filled with the pattern it read as a petalled rosette. The owner wants it nowhere, so it is gone from the shape
// data (brandShapes.json), this type and the crops, not just from the presets: it cannot be placed again without
// re-adding it on purpose. The small line-drawn asterisk doodle (components/ui/Asterisk.tsx) is a different mark
// and stays.
//
// Each window shows its OWN crop of the artwork, chosen at build time for its shape and the colour of the band
// it sits on (lib/patternCrops.ts). That replaces the earlier design (blobs cut from ONE shared background so
// fragments lined up as one picture): the artwork is 37% yellow and 22% navy, so an arbitrary spot was mostly
// one flat colour, and the crops are what make each window read as a piece of the picture. A crop always fits
// inside one copy of the artwork, so there is never a seam.

export type BrandShape = 'coin' | 'spark' | 'smiley';
export const BRAND_SHAPES: readonly BrandShape[] = ['coin', 'spark', 'smiley'];

export interface PatternWindow {
  shape: BrandShape;
  /**
   * Position, as percentages of the container: 0% is flush start, 100% flush end, and the window is aligned by
   * the same percentage point of itself, so 100% never overflows.
   */
  x: number;
  y: number;
  /** Width and height of the window, in rem. */
  size: number;
  /** Which of the chooser's runners-up to show (wraps). */
  variant?: number;
  /** A small tilt, in degrees. */
  rotate?: number;
}

/** A window's shape as a CSS mask image (a data URI: alpha is the shape). */
export function shapeMaskUrl(shape: BrandShape): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${shapeData.viewBox}">${shapeData.shapes[shape]}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** The sparkle's outline path, read from the same data the mask uses so the two can never disagree. */
const SPARK_D = shapeData.shapes.spark.match(/ d="([^"]+)"/)![1]!;

/** The sticker outline for a shape: the shape itself, grown by `grow` viewBox units, in one colour. */
export function outlineMarkup(shape: BrandShape, colour: string, grow: number): string {
  const round = `stroke-linejoin="round" stroke-linecap="round"`;
  switch (shape) {
    case 'coin':
    case 'smiley':
      return `<circle cx="50" cy="50" r="48" fill="${colour}" stroke="${colour}" stroke-width="${grow}" ${round}/>`;
    case 'spark':
      return `<path d="${SPARK_D}" fill="${colour}" stroke="${colour}" stroke-width="${grow}" ${round}/>`;
  }
}

/** The outline colours for a host band: ink where ink shows, cream (with a yellow shadow) on purple. */
export function outlineFor(host: CropHost): { ring: string; shadow: string | null } {
  return host === 'purple' ? { ring: '#FDEBDB', shadow: '#FFD400' } : { ring: '#241F3A', shadow: '#241F3A' };
}

/** The CSS for one window's picture: its chosen crop, scaled so the crop exactly fills the window. */
export function windowPictureStyle(window: PatternWindow, host: CropHost): CSSProperties {
  const crop = windowCrop(window.shape, host, window.variant ?? 0);
  const k = window.size / crop.size; // rem per artwork unit
  const mask = shapeMaskUrl(window.shape);
  return {
    backgroundImage: `url("${PATTERN_SRC}")`,
    backgroundRepeat: 'no-repeat',
    backgroundSize: `${ARTWORK.width * k}rem ${ARTWORK.height * k}rem`,
    backgroundPosition: `${-crop.x * k}rem ${-crop.y * k}rem`,
    maskImage: mask,
    maskSize: '100% 100%',
    maskRepeat: 'no-repeat',
    // Older Chrome and Safari only know the prefixed properties.
    WebkitMaskImage: mask,
    WebkitMaskSize: '100% 100%',
    WebkitMaskRepeat: 'no-repeat',
  };
}

/** The same arrangement for a right-to-left page: every window's horizontal position reflected. */
export function mirrorWindows(windows: PatternWindow[]): PatternWindow[] {
  return windows.map((window) => ({ ...window, x: 100 - window.x }));
}

// Where a band's windows sit. Every preset keeps to the band's edges and corners: the only text that
// sits directly on a band is its heading (top-start), everything else is on opaque plates and cards
// that paint over a window, so "never behind text" is a matter of where the corners are. The audit
// (scripts/browser-audit.mjs) measures it rather than trusting this comment.
export const WINDOW_PRESETS = {
  /**
   * The catalog's cut bands (lib/rhythm.ts), on the side opposite the heading. Three arrangements, chosen by
   * the band's position so neighbours differ; the lower window sits higher than the band's bottom, because a
   * cut band's bottom is overlapped by the next band's diagonal and the next heading lands there.
   *
   * EVERY WINDOW IS FLUSH TO THE END EDGE (`x: 100`, aligned by its own 100% point so it never
   * overflows). It used to sit at 86-90%, which is INSIDE the content column — the tiles fill that
   * column's full width, so "opposite the heading" buys nothing against them, and a window landed
   * behind a product's name and size on the Drinks band (the browser audit caught it). The column is
   * `max-w-5xl` centred, so at 1280px it ends at 90% and a window flush to the edge clears it.
   * Vertical position cannot solve this: band heights change with their content.
   */
  // About 30% larger since 2026-09-29 ("more pattern coverage — bigger and fewer beats more and smaller"). A window
  // that no longer fits beside the others or a decoration is dropped at render time (PatternWindows, withoutOverlaps),
  // so a larger size can only ever cost a window, never an overlap.
  cut: [
    // About and Account (2026-11-29): the coin a size smaller and the star lower — on these short bands the two sat
    // 14px apart, crowding each other.
    [
      { shape: 'coin', x: 100, y: 0, size: 14 },
      { shape: 'spark', x: 100, y: 94, size: 11, rotate: 8 },
    ],
    [
      { shape: 'smiley', x: 100, y: 4, size: 15, rotate: -10 },
      { shape: 'spark', x: 100, y: 78, size: 11, variant: 2, rotate: -6 },
    ],
    [
      { shape: 'spark', x: 100, y: 2, size: 17, variant: 1 },
      { shape: 'coin', x: 100, y: 82, size: 11, variant: 1 },
    ],
  ],
  /** A short colour hero (PageHero, Build a Box): ONE larger window, centred on the end edge (2026-09-29). Two
   *  windows on a hero this short landed on top of each other; bigger and fewer reads better than more and smaller. */
  // 11rem high up (was 16rem, centred): the page heroes are short (~270px), and the larger star's lower point went
  // under the divider's lobes — it read as cut off (owner, 2026-11-29, "F"). It may cross the screen's side; nothing else.
  hero: [{ shape: 'spark', x: 100, y: 8, size: 11, variant: 2, rotate: -10 }],
  /** Cream page gutters, either side of a narrow centred column (needs `xl`: 1280px+). */
  gutters: [
    { shape: 'smiley', x: 0, y: 12, size: 12 },
    { shape: 'spark', x: 100, y: 78, size: 12, rotate: 6 },
  ],
} satisfies { cut: PatternWindow[][]; hero: PatternWindow[]; gutters: PatternWindow[] };
