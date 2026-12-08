import { boxPriceMinor, boxesAreSellable, isBoxSizeSellable, minimumBoxSavingMinor } from '@fokak/shared';
import { describe, expect, it } from 'vitest';

// The box price rules live in packages/shared/src/lib/boxes.ts so the API, the builder's running total,
// the cart and the checkout all compute the same number. Tested here because the shared package has no
// test runner of its own.

describe('boxPriceMinor', () => {
  it('is the fixed price when nothing carries a surcharge (decision #3 unchanged for them)', () => {
    expect(boxPriceMinor(20000, [{ quantity: 4, surchargeMinor: 0 }])).toBe(20000);
    expect(boxPriceMinor(20000, [])).toBe(20000);
  });

  it('adds each piece\'s surcharge, per piece', () => {
    expect(
      boxPriceMinor(20000, [
        { quantity: 3, surchargeMinor: 1000 },
        { quantity: 1, surchargeMinor: 0 },
      ]),
    ).toBe(23000);
  });
});

describe('minimumBoxSavingMinor', () => {
  it('measures against the cheapest piece, so it never overstates the saving', () => {
    const pieces = [
      { priceMinor: 5000, surchargeMinor: 0 },
      { priceMinor: 4500, surchargeMinor: 0 },
    ];
    // 4 × 45 = 180 bought singly, against a 160 box: at least 20 saved.
    expect(minimumBoxSavingMinor({ capacity: 4, basePriceMinor: 16000 }, pieces)).toBe(2000);
  });

  it('counts a surcharge against the saving', () => {
    // 4 × (50 − 10) = 160 against a 150 box.
    expect(minimumBoxSavingMinor({ capacity: 4, basePriceMinor: 15000 }, [{ priceMinor: 5000, surchargeMinor: 1000 }])).toBe(1000);
  });

  it('claims nothing when there is no saving, or nothing priced to compare with', () => {
    expect(minimumBoxSavingMinor({ capacity: 4, basePriceMinor: 20000 }, [{ priceMinor: 5000, surchargeMinor: 0 }])).toBeNull();
    expect(minimumBoxSavingMinor({ capacity: 4, basePriceMinor: 10000 }, [{ priceMinor: 0, surchargeMinor: 0 }])).toBeNull();
    expect(minimumBoxSavingMinor({ capacity: 4, basePriceMinor: 10000 }, [])).toBeNull();
  });
});

describe('is a box for sale', () => {
  it('only when it is priced above 0', () => {
    expect(isBoxSizeSellable({ basePriceMinor: 0 })).toBe(false);
    expect(isBoxSizeSellable({ basePriceMinor: -1 })).toBe(false);
    expect(isBoxSizeSellable({ basePriceMinor: 1 })).toBe(true);
    expect(boxesAreSellable([{ basePriceMinor: 0 }, { basePriceMinor: 0 }])).toBe(false);
    expect(boxesAreSellable([{ basePriceMinor: 0 }, { basePriceMinor: 30000 }])).toBe(true);
    expect(boxesAreSellable([])).toBe(false);
  });
});
