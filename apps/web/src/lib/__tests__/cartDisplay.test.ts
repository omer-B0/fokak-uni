import { describe, expect, it } from 'vitest';
import { formatBoxComposition, formatItemName, type VariantLookupEntry } from '../cartDisplay';

// The real catalog names every box-eligible variant for its SIZE — "60g" for
// a cookie, "6x6cm" for a brownie — and what tells two of them apart is the
// PRODUCT name. A box rendered from variant names reads "2 × 60g, 2 × 60g".
const variant = (
  productNameEn: string,
  nameEn: string,
  productNameAr = productNameEn,
  nameAr = nameEn,
): VariantLookupEntry => ({
  nameEn,
  nameAr,
  productNameEn,
  productNameAr,
  priceMinor: 4500,
  status: 'AVAILABLE',
});

const lookup = new Map<string, VariantLookupEntry>([
  ['ya-sater-60g', variant('Ya Sater', '60g', 'يا ساتر', '٦٠ جم')],
  ['leh-la2-60g', variant('Leh La2?', '60g')],
  ['lakhbata-6x6', variant('Lakhbata', '6x6cm')],
  ['ya-sater-100g', variant('Ya Sater', '100g')],
]);

describe('formatBoxComposition', () => {
  it('names the products in the box, not their sizes', () => {
    const text = formatBoxComposition(
      [
        { flavorVariantId: 'ya-sater-60g', quantity: 2 },
        { flavorVariantId: 'leh-la2-60g', quantity: 1 },
        { flavorVariantId: 'lakhbata-6x6', quantity: 1 },
      ],
      lookup,
      'en',
    );
    expect(text).toBe('2 × Ya Sater, 1 × Leh La2?, 1 × Lakhbata');
    // The old bug, stated as a test: two different cookies must never both
    // render as their shared size.
    expect(text).not.toContain('60g');
  });

  it('appends the size only where a product appears twice, so the two entries can be told apart', () => {
    expect(
      formatBoxComposition(
        [
          { flavorVariantId: 'ya-sater-60g', quantity: 2 },
          { flavorVariantId: 'ya-sater-100g', quantity: 1 },
          { flavorVariantId: 'lakhbata-6x6', quantity: 1 },
        ],
        lookup,
        'en',
      ),
    ).toBe('2 × Ya Sater — 60g, 1 × Ya Sater — 100g, 1 × Lakhbata');
  });

  it('uses the Arabic product name in Arabic', () => {
    expect(formatBoxComposition([{ flavorVariantId: 'ya-sater-60g', quantity: 3 }], lookup, 'ar')).toBe('3 × يا ساتر');
  });

  it('falls back to "?" for a variant the catalog no longer has, rather than dropping the line', () => {
    expect(formatBoxComposition([{ flavorVariantId: 'gone', quantity: 1 }], lookup, 'en')).toBe('1 × ?');
  });
});

describe('formatItemName', () => {
  it('puts the product name in front of the variant name', () => {
    expect(formatItemName('10 pcs', 'Dallamha')).toBe('Dallamha — 10 pcs');
  });

  it('tells two lines apart that the variant name alone cannot', () => {
    // The real defect: three Cookie Fries products all have a variant
    // called "10 pcs", so a cart with all three showed "10 pcs" three
    // times and "remove" was a guess.
    const rendered = ['Dallamha', 'Hat Wa7da', 'Bayadha'].map((product) => formatItemName('10 pcs', product));
    expect(new Set(rendered).size).toBe(3);
  });

  it('renders the name alone when there is genuinely no product — a box line, a manual sale, a pre-0012 order', () => {
    expect(formatItemName('Box of 4')).toBe('Box of 4');
    expect(formatItemName('Box of 4', undefined)).toBe('Box of 4');
    expect(formatItemName('Box of 4', null)).toBe('Box of 4');
    // Never a dangling separator.
    expect(formatItemName('Box of 4', '')).toBe('Box of 4');
  });
});

