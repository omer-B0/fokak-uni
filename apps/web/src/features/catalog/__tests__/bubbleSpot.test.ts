import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUBBLE_NARROWER, chooseBubbleSpot, COIN_MARGIN, FACE_SHARE, type Box, type BubbleSize } from '../LandingHero';

// WHERE THE BUBBLE GOES: never over a coin, the eyes or the smile (owner, 2026-12-04). The geometry is the ring as
// MEASURED in a real browser at 1024 and 1440 (English): face and coins relative to the ring box.
const ring1024 = { width: 430, height: 430 };
const face1024: Box = { left: 146, top: 146, right: 284, bottom: 284 };
const coins1024: Box[] = [
  { left: 22, top: -4, right: 172, bottom: 156 }, // cookies
  { left: 272, top: 19, right: 419, bottom: 177 }, // brownies
  { left: 312, top: 211, right: 428, bottom: 339 }, // bites
  { left: 12, top: 182, right: 135, bottom: 331 }, // cookie-fries
  { left: 230, top: 352, right: 325, bottom: 460 }, // sauces
  { left: 104, top: 337, right: 190, bottom: 438 }, // drinks
];
const ring1440 = { width: 605, height: 605 };
const face1440: Box = { left: 206, top: 206, right: 399, bottom: 399 };
const coins1440: Box[] = [
  { left: 31, top: -3, right: 241, bottom: 216 },
  { left: 383, top: 29, right: 590, bottom: 245 },
  { left: 440, top: 300, right: 602, bottom: 473 },
  { left: 16, top: 270, right: 186, bottom: 451 },
  { left: 325, top: 498, right: 457, bottom: 644 },
  { left: 146, top: 477, right: 267, bottom: 613 },
];
// "Sharing? Sure you are." at each width tried (text-sm 1024 / text-base 1440, measured).
const sizes1024: BubbleSize[] = [{ maxWidth: null, width: 176, height: 59 }, { maxWidth: 150, width: 150, height: 59 }, { maxWidth: 124, width: 124, height: 79 }, { maxWidth: 104, width: 104, height: 79 }];
const sizes1440: BubbleSize[] = [{ maxWidth: null, width: 200, height: 68 }, { maxWidth: 150, width: 150, height: 68 }, { maxWidth: 124, width: 124, height: 92 }, { maxWidth: 104, width: 104, height: 92 }];
const intersects = (a: Box, b: Box) => Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
const boxOf = (spot: { left: number; top: number }, size: BubbleSize): Box => ({ left: spot.left, top: spot.top, right: spot.left + size.width, bottom: spot.top + size.height });
const sizeFor = (sizes: BubbleSize[], maxWidth: number | null) => sizes.find((s) => s.maxWidth === maxWidth)!;
const grown = (coin: Box): Box => ({ left: coin.left - COIN_MARGIN, top: coin.top - COIN_MARGIN, right: coin.right + COIN_MARGIN, bottom: coin.bottom + COIN_MARGIN });
// The smile's lowest point at rest (art y 540 in the face's ±340 box).
const smileBottom = (face: Box) => face.top + ((540 - 94.5) / 680) * (face.bottom - face.top);

describe('chooseBubbleSpot', () => {
  for (const [label, ring, face, coins, sizes] of [
    ['1024', ring1024, face1024, coins1024, sizes1024],
    ['1440', ring1440, face1440, coins1440, sizes1440],
  ] as const) {
    it(`at ${label}, hovering any coin: the bubble touches no coin and sits under the smile, inside the ring`, () => {
      for (let hovered = 0; hovered < coins.length; hovered++) {
        const spot = chooseBubbleSpot({ ring, face, coins, hovered, sizes, away: 'right' });
        const box = boxOf(spot, sizeFor([...sizes], spot.maxWidth));
        for (const coin of coins) expect(intersects(box, grown(coin))).toBe(false);
        expect(spot.kind).toBe('below');
        expect(box.top).toBeGreaterThan(smileBottom(face));
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(ring.width);
      }
    });
  }

  it('the OLD fixed spot (59% across, 57% down) covered a coin at both widths — the regression this replaces', () => {
    const old = (ring: { width: number }, size: BubbleSize): Box => ({ left: ring.width * 0.59, top: ring.width * 0.57 - size.height / 2, right: ring.width * 0.59 + size.width, bottom: ring.width * 0.57 + size.height / 2 });
    expect(coins1024.some((coin) => intersects(old(ring1024, sizes1024[0]!), coin))).toBe(true);
    expect(coins1440.some((coin) => intersects(old(ring1440, sizes1440[0]!), coin))).toBe(true);
  });

  it('a lean DOWN toward a coin moves the bubble down with the smile', () => {
    const still = chooseBubbleSpot({ ring: ring1440, face: face1440, coins: coins1440, hovered: null, sizes: sizes1440, away: 'right' });
    const leaning = chooseBubbleSpot({ ring: ring1440, face: face1440, coins: coins1440, hovered: 3, sizes: sizes1440, away: 'right', lean: { x: -7, y: 2, tilt: -6.7 } });
    expect(leaning.top).toBeGreaterThan(still.top + 2);
  });

  it('tries narrower bubbles before giving up on a spot (1024: the natural 176px under the chin hits a coin)', () => {
    const spot = chooseBubbleSpot({ ring: ring1024, face: face1024, coins: coins1024, hovered: null, sizes: sizes1024, away: 'right' });
    expect(spot.maxWidth).not.toBeNull();
    expect(BUBBLE_NARROWER).toContain(spot.maxWidth as (typeof BUBBLE_NARROWER)[number]);
  });

  it('FACE_SHARE matches the face\'s class (w-[32%])', () => {
    const source = readFileSync(resolve(__dirname, '../LandingHero.tsx'), 'utf8');
    expect(FACE_SHARE).toBe(0.32);
    expect(source).toMatch(/<HeroSmiley svgRef=\{smiley\}[^>]*w-\[32%\]/);
  });
});
