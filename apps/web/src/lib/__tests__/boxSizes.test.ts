import { describe, expect, it } from 'vitest';
import type { BoxSizeSummary, ProductSummary } from '@fokak/shared';
import { boxEntrySizes, formatSizeList } from '../boxSizes';

const box = (capacity: number, basePriceMinor: number): BoxSizeSummary => ({
  id: crypto.randomUUID(),
  nameEn: `Box of ${capacity}`,
  nameAr: `علبة ${capacity}`,
  slug: `box-${capacity}`,
  capacity,
  basePriceMinor,
  minPerVariant: 1,
  maxPerVariant: null,
  requireFull: true,
});
const product = (isBoxEligible: boolean) => ({ isBoxEligible }) as ProductSummary;

describe('boxEntrySizes — what the catalog advertises', () => {
  it('lists priced sizes ascending', () => {
    expect(boxEntrySizes([box(12, 300), box(4, 100), box(8, 200)], [product(true)])).toEqual([4, 8, 12]);
  });

  it('never advertises an unpriced box', () => {
    expect(boxEntrySizes([box(4, 0), box(8, 200)], [product(true)])).toEqual([8]);
    expect(boxEntrySizes([box(4, 0), box(8, 0), box(12, 0)], [product(true)])).toEqual([]);
  });

  it('shows nothing when no box-eligible product is visible ("mix any flavours" would be untrue)', () => {
    expect(boxEntrySizes([box(4, 100)], [product(false)])).toEqual([]);
    expect(boxEntrySizes([box(4, 100)], [])).toEqual([]);
  });

  it('shows nothing before the box list has loaded', () => {
    expect(boxEntrySizes([], [product(true)])).toEqual([]);
  });
});

describe('formatSizeList — the approved wording, from data', () => {
  it('English: "4, 8 or 12", no Oxford comma', () => {
    expect(formatSizeList([4, 8, 12], 'en')).toBe('4, 8 or 12');
    expect(formatSizeList([4, 8], 'en')).toBe('4 or 8');
    expect(formatSizeList([6], 'en')).toBe('6');
    expect(formatSizeList([4, 8, 12, 16], 'en')).toBe('4, 8, 12 or 16');
  });

  it('Arabic: Eastern Arabic-Indic digits joined with أو', () => {
    expect(formatSizeList([4, 8, 12], 'ar')).toBe('٤ أو ٨ أو ١٢');
    expect(formatSizeList([6], 'ar')).toBe('٦');
  });
});
