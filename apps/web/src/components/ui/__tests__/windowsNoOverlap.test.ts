import { describe, expect, it } from 'vitest';
import { MIN_DECOR_GAP, withoutOverlaps } from '../PatternWindows';

// NO TWO PATTERN WINDOWS EVER OVERLAP, and a window keeps MIN_DECOR_GAP from every other decoration (2026-09-29).
// Positions are percentages of a band whose height depends on its content, so two windows apart on a tall band met
// on a short one (every page hero, the account band).
const two = [
  { shape: 'spark' as const, x: 100, y: 4, size: 11 },
  { shape: 'smiley' as const, x: 100, y: 74, size: 8 },
];

describe('withoutOverlaps', () => {
  it('keeps both windows on a band tall enough to hold them apart', () => {
    expect(withoutOverlaps(two, { w: 1280, h: 900, rem: 16 })).toHaveLength(2);
  });

  it('drops the later window on a band too short for both — the page-hero case', () => {
    expect(withoutOverlaps(two, { w: 1280, h: 300, rem: 16 }).map((w) => w.shape)).toEqual(['spark']);
  });

  it('drops a window that would sit within MIN_DECOR_GAP of another decoration', () => {
    // The spark's shape box starts near x 1125 on this band; a sticker ending 6px before it.
    const sticker = { l: 1000, t: 60, r: 1119, b: 120 };
    expect(MIN_DECOR_GAP).toBeGreaterThan(6);
    expect(withoutOverlaps([two[0]!], { w: 1280, h: 900, rem: 16, others: [sticker] })).toHaveLength(0);
    expect(withoutOverlaps([two[0]!], { w: 1280, h: 900, rem: 16, others: [{ l: 0, t: 0, r: 100, b: 100 }] })).toHaveLength(1);
  });
});
