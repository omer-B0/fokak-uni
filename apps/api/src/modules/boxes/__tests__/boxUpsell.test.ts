import { boxPriceMinor, boxUpsell } from '@fokak/shared';
import { describe, expect, it } from 'vitest';

// "ONE MORE AND IT'S A BOX" (owner, 2026-12-02): THE SAVING MUST BE REAL — computed from the cart, surcharges included,
// the least over every piece the customer could add; nothing when it is zero or less. Production's prices: boxes of
// 4/6/8/12 at EGP 176/258/336/480; a cookie EGP 45 (surcharge 0); a premium piece EGP 60 that adds EGP 10 to a box.
const size = (capacity: number, basePriceMinor: number, over: { minPerVariant?: number; maxPerVariant?: number | null } = {}) => ({
  id: `box-${capacity}`,
  capacity,
  basePriceMinor,
  minPerVariant: over.minPerVariant ?? 1,
  maxPerVariant: over.maxPerVariant ?? null,
});
const BOXES = [size(4, 17600), size(6, 25800), size(8, 33600), size(12, 48000)];
const cookie = { variantId: 'cookie', priceMinor: 4500, surchargeMinor: 0 };
const premium = { variantId: 'premium', priceMinor: 6000, surchargeMinor: 1000 };

describe('boxUpsell', () => {
  it('3 cookies → a box of 4: 4 × 45 − 176 = EGP 4, the exact difference', () => {
    const offer = boxUpsell([{ ...cookie, quantity: 3 }], [cookie], BOXES);
    expect(offer).toMatchObject({ box: { capacity: 4 }, addCount: 1, savingMinor: 4 * 4500 - 17600 });
  });

  it('5 → a box of 6, and the figure is the LEAST over every piece that could be added (surcharges included)', () => {
    const singles = [{ ...cookie, quantity: 3 }, { ...premium, quantity: 2 }];
    const offer = boxUpsell(singles, [cookie, premium], BOXES);
    const retail = 3 * 4500 + 2 * 6000;
    const withCookie = retail + 4500 - boxPriceMinor(25800, [{ quantity: 3, surchargeMinor: 0 }, { quantity: 2, surchargeMinor: 1000 }, { quantity: 1, surchargeMinor: 0 }]);
    const withPremium = retail + 6000 - boxPriceMinor(25800, [{ quantity: 3, surchargeMinor: 0 }, { quantity: 2, surchargeMinor: 1000 }, { quantity: 1, surchargeMinor: 1000 }]);
    expect(offer).toMatchObject({ box: { capacity: 6 }, savingMinor: Math.min(withCookie, withPremium) });
  });

  it('shows NOTHING when the saving is zero or negative — a surcharge can eat it', () => {
    expect(boxUpsell([{ ...cookie, quantity: 3 }], [cookie], [size(4, 18000)])).toBeNull(); // 4 × 45 = 180: saves 0
    expect(boxUpsell([{ ...cookie, quantity: 3 }], [cookie], [size(4, 19000)])).toBeNull(); // costs more as a box
    const pricey = { variantId: 'pricey', priceMinor: 4500, surchargeMinor: 2000 };
    expect(boxUpsell([{ ...pricey, quantity: 3 }], [pricey], BOXES)).toBeNull();
  });

  it('a cheap possible last piece lowers the floor; one that would make it a loss removes the offer', () => {
    const cheap = { variantId: 'cheap', priceMinor: 500, surchargeMinor: 0 };
    expect(boxUpsell([{ ...cookie, quantity: 3 }], [cookie, cheap], BOXES)).toBeNull(); // 135 + 5 − 176 < 0
  });

  it('only when ONE short of a box on sale: not at 2, 4 or 7 if no box of 3, 5 or 8 is sold; not for an unpriced box', () => {
    expect(boxUpsell([{ ...cookie, quantity: 2 }], [cookie], BOXES)).toBeNull();
    expect(boxUpsell([{ ...cookie, quantity: 4 }], [cookie], BOXES)).toBeNull();
    expect(boxUpsell([{ ...cookie, quantity: 3 }], [cookie], [size(4, 0)])).toBeNull();
    expect(boxUpsell([], [cookie], BOXES)).toBeNull();
  });

  it('respects the size\'s per-flavour limits: a last piece that breaks them is not a choice', () => {
    const capped = [size(4, 17600, { maxPerVariant: 3 })];
    expect(boxUpsell([{ ...cookie, quantity: 3 }], [cookie], capped)).toBeNull();
    expect(boxUpsell([{ ...cookie, quantity: 3 }], [cookie, premium], capped)).toMatchObject({
      savingMinor: 3 * 4500 + 6000 - (17600 + 1000),
    });
  });
});
