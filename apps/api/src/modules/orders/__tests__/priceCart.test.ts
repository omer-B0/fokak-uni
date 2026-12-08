import { MAX_PAID_SAUCE_CUPS, type CartLineInput } from '@fokak/shared';
import { describe, expect, it } from 'vitest';
import { priceCart, type CatalogBoxSize, type CatalogVariant } from '../priceCart.js';

const plainVariant: CatalogVariant = {
  priceMinor: 4500,
  status: 'AVAILABLE',
  isBoxEligible: true,
  nameEn: 'Plain',
  nameAr: 'سادة',
  productNameEn: 'Croissant',
  productNameAr: 'كرواسون',
  includedSauceCups: 0,
  boxSurchargeMinor: 0,
  productStatus: 'ACTIVE',
  categorySlug: 'cookies',
};

const chocolateVariant: CatalogVariant = {
  priceMinor: 5500,
  status: 'AVAILABLE',
  isBoxEligible: true,
  nameEn: 'Chocolate',
  nameAr: 'شوكولاتة',
  productNameEn: 'Croissant',
  productNameAr: 'كرواسون',
  includedSauceCups: 0,
  boxSurchargeMinor: 0,
  productStatus: 'ACTIVE',
  categorySlug: 'cookies',
};

// Bites sizes and sauces, for the free-sauce rule (shared lib/sauces.ts). The entitlement is the variant's explicit
// `includedSauceCups` (a 500g Bites is 2); `categorySlug` is what proves a chosen sauce is a sauce.
const bites500g: CatalogVariant = {
  priceMinor: 20000,
  status: 'AVAILABLE',
  isBoxEligible: false,
  nameEn: '500g',
  nameAr: '500 جم',
  productNameEn: 'Bel Wa7da',
  productNameAr: 'بالوحدة',
  includedSauceCups: 2,
  boxSurchargeMinor: 0,
  productStatus: 'ACTIVE',
  categorySlug: 'bites',
};

// Priced, like every real sauce (they also sell on their own, and only priced ones are for sale) — and still never
// charged on a Bites line, which is what these tests pin.
const darkSauce: CatalogVariant = {
  priceMinor: 2500,
  status: 'AVAILABLE',
  isBoxEligible: false,
  nameEn: 'Cup',
  nameAr: 'كوب',
  productNameEn: 'Ghamma2ha',
  productNameAr: 'غمقها',
  includedSauceCups: 0,
  boxSurchargeMinor: 0,
  productStatus: 'ACTIVE',
  categorySlug: 'sauces',
};

const nutellaSauce: CatalogVariant = { ...darkSauce, productNameEn: 'Ghara2ha', productNameAr: 'غرقها' };

const soldOutVariant: CatalogVariant = { ...plainVariant, status: 'SOLD_OUT' };

const boxOf6: CatalogBoxSize = {
  nameEn: 'Box of 6',
  nameAr: 'علبة ٦',
  capacity: 6,
  minPerVariant: 1,
  maxPerVariant: null,
  requireFull: true,
  basePriceMinor: 25000,
  pricingMode: 'FIXED',
  isActive: true,
};

function catalog(overrides: {
  variants?: Record<string, CatalogVariant>;
  boxSizes?: Record<string, CatalogBoxSize>;
  defaultSauceVariantIds?: readonly string[];
}) {
  return {
    variantsById: new Map(Object.entries(overrides.variants ?? {})),
    boxSizesById: new Map(Object.entries(overrides.boxSizes ?? {})),
    defaultSauceVariantIds: overrides.defaultSauceVariantIds,
  };
}

describe('priceCart', () => {
  it('computes subtotals from server-side prices, ignoring any price the client might send', () => {
    const items: CartLineInput[] = [
      { kind: 'PRODUCT', flavorVariantId: 'plain', quantity: 2 },
      { kind: 'PRODUCT', flavorVariantId: 'chocolate', quantity: 1 },
    ];
    const result = priceCart(
      items,
      catalog({ variants: { plain: plainVariant, chocolate: chocolateVariant } }),
      null,
    );

    expect(result.valid).toBe(true);
    // 2 * 4500 + 1 * 5500
    expect(result.subtotalMinor).toBe(14500);
    expect(result.totalMinor).toBe(14500);
  });

  it('multiplies a box line price by the number of boxes ordered, not just its contents', () => {
    const items: CartLineInput[] = [
      {
        kind: 'BOX',
        boxSizeId: 'box-of-6',
        quantity: 3,
        items: [{ flavorVariantId: 'plain', quantity: 6 }],
      },
    ];
    const result = priceCart(
      items,
      catalog({ variants: { plain: plainVariant }, boxSizes: { 'box-of-6': boxOf6 } }),
      null,
    );

    expect(result.valid).toBe(true);
    const [line] = result.lines;
    expect(line?.kind).toBe('BOX');
    expect(line?.unitPriceMinor).toBe(25000);
    // FIXED pricing: 25000 per box * 3 boxes, regardless of what's inside each.
    expect(line?.lineTotalMinor).toBe(75000);
    expect(result.subtotalMinor).toBe(75000);
  });

  it('applies the shipping fee when the subtotal is under the free-shipping threshold', () => {
    const items: CartLineInput[] = [{ kind: 'PRODUCT', flavorVariantId: 'plain', quantity: 1 }];
    const result = priceCart(
      items,
      catalog({ variants: { plain: plainVariant } }),
      { id: 'zone-1', nameEn: 'Cairo', nameAr: 'القاهرة', feeMinor: 3000, freeShippingThresholdMinor: 50000 },
    );

    expect(result.subtotalMinor).toBe(4500);
    expect(result.shippingFeeMinor).toBe(3000);
    expect(result.totalMinor).toBe(7500);
  });

  it('waives the shipping fee once the subtotal meets the free-shipping threshold', () => {
    const items: CartLineInput[] = [{ kind: 'PRODUCT', flavorVariantId: 'plain', quantity: 20 }];
    const result = priceCart(
      items,
      catalog({ variants: { plain: plainVariant } }),
      { id: 'zone-1', nameEn: 'Cairo', nameAr: 'القاهرة', feeMinor: 3000, freeShippingThresholdMinor: 50000 },
    );

    expect(result.subtotalMinor).toBe(90000);
    expect(result.shippingFeeMinor).toBe(0);
    expect(result.totalMinor).toBe(90000);
  });

  it('charges the flat fee with no waiver when there is no free-shipping threshold', () => {
    const items: CartLineInput[] = [{ kind: 'PRODUCT', flavorVariantId: 'plain', quantity: 20 }];
    const result = priceCart(
      items,
      catalog({ variants: { plain: plainVariant } }),
      { id: 'zone-1', nameEn: 'Cairo', nameAr: 'القاهرة', feeMinor: 3000, freeShippingThresholdMinor: null },
    );

    expect(result.shippingFeeMinor).toBe(3000);
  });

  it('charges no shipping fee when no zone was resolved', () => {
    const items: CartLineInput[] = [{ kind: 'PRODUCT', flavorVariantId: 'plain', quantity: 1 }];
    const result = priceCart(items, catalog({ variants: { plain: plainVariant } }), null);

    expect(result.shippingFeeMinor).toBe(0);
    expect(result.shippingZoneId).toBeNull();
  });

  it('flags a sold-out product line and excludes it from the subtotal', () => {
    const items: CartLineInput[] = [
      { kind: 'PRODUCT', flavorVariantId: 'plain', quantity: 1 },
      { kind: 'PRODUCT', flavorVariantId: 'sold-out', quantity: 1 },
    ];
    const result = priceCart(
      items,
      catalog({ variants: { plain: plainVariant, 'sold-out': soldOutVariant } }),
      null,
    );

    expect(result.valid).toBe(false);
    expect(result.lineErrors).toContainEqual({
      lineIndex: 1,
      kind: 'PRODUCT',
      flavorVariantId: 'sold-out',
      code: 'VARIANT_SOLD_OUT',
    });
    expect(result.subtotalMinor).toBe(4500);
  });

  it('flags an unknown product variant', () => {
    const items: CartLineInput[] = [{ kind: 'PRODUCT', flavorVariantId: 'ghost', quantity: 1 }];
    const result = priceCart(items, catalog({}), null);

    expect(result.valid).toBe(false);
    expect(result.lineErrors).toEqual([
      { lineIndex: 0, kind: 'PRODUCT', flavorVariantId: 'ghost', code: 'VARIANT_NOT_FOUND' },
    ]);
  });

  it('flags an unknown box size', () => {
    const items: CartLineInput[] = [
      { kind: 'BOX', boxSizeId: 'ghost-box', quantity: 1, items: [] },
    ];
    const result = priceCart(items, catalog({}), null);

    expect(result.valid).toBe(false);
    expect(result.lineErrors).toEqual([
      { lineIndex: 0, kind: 'BOX', boxSizeId: 'ghost-box', code: 'BOX_SIZE_NOT_FOUND' },
    ]);
  });

  it('propagates box composition errors with the originating line index', () => {
    const items: CartLineInput[] = [
      {
        kind: 'BOX',
        boxSizeId: 'box-of-6',
        quantity: 1,
        items: [{ flavorVariantId: 'plain', quantity: 3 }],
      },
    ];
    const result = priceCart(
      items,
      catalog({ variants: { plain: plainVariant }, boxSizes: { 'box-of-6': boxOf6 } }),
      null,
    );

    expect(result.valid).toBe(false);
    expect(result.lineErrors).toContainEqual({
      lineIndex: 0,
      kind: 'BOX',
      boxSizeId: 'box-of-6',
      code: 'CAPACITY_NOT_FULL',
      capacity: 6,
      actual: 3,
    });
  });

  // --- Free sauces on Bites lines (shared lib/sauces.ts) ---

  it('attaches the chosen sauces to a Bites line without charging for them', () => {
    const items: CartLineInput[] = [
      { kind: 'PRODUCT', flavorVariantId: 'bites500', quantity: 1, sauceFlavorVariantIds: ['dark', 'nutella'] },
    ];
    const result = priceCart(
      items,
      catalog({ variants: { bites500: bites500g, dark: darkSauce, nutella: nutellaSauce } }),
      null,
    );

    expect(result.valid).toBe(true);
    const line = result.lines[0];
    expect(line?.kind).toBe('PRODUCT');
    expect(line?.kind === 'PRODUCT' && line.sauces?.length).toBe(2);
    // The whole point: included, never charged.
    expect(result.subtotalMinor).toBe(20000);
  });

  it('counts a repeated sauce twice rather than merging it away', () => {
    const items: CartLineInput[] = [
      { kind: 'PRODUCT', flavorVariantId: 'bites500', quantity: 1, sauceFlavorVariantIds: ['dark', 'dark'] },
    ];
    const result = priceCart(items, catalog({ variants: { bites500: bites500g, dark: darkSauce } }), null);

    expect(result.valid).toBe(true);
    const line = result.lines[0];
    expect(line?.kind === 'PRODUCT' && line.sauces).toEqual([
      expect.objectContaining({ flavorVariantId: 'dark', quantity: 2 }),
    ]);
  });

  it('falls back to the default sauces when the client sent no selection at all', () => {
    const items: CartLineInput[] = [{ kind: 'PRODUCT', flavorVariantId: 'bites500', quantity: 1 }];
    const result = priceCart(
      items,
      catalog({
        variants: { bites500: bites500g, dark: darkSauce, nutella: nutellaSauce },
        defaultSauceVariantIds: ['nutella', 'dark', 'white-not-loaded'],
      }),
      null,
    );

    expect(result.valid).toBe(true);
    const line = result.lines[0];
    // Exactly the entitlement (2 for 500g), taken from the front of the list.
    expect(line?.kind === 'PRODUCT' && line.sauces?.length).toBe(2);
  });

  it('rejects a selection whose length does not match the entitlement', () => {
    const items: CartLineInput[] = [
      { kind: 'PRODUCT', flavorVariantId: 'bites500', quantity: 1, sauceFlavorVariantIds: ['dark'] },
    ];
    const result = priceCart(items, catalog({ variants: { bites500: bites500g, dark: darkSauce } }), null);

    expect(result.valid).toBe(false);
    expect(result.lineErrors[0]).toMatchObject({ code: 'SAUCE_COUNT_MISMATCH', capacity: 2, actual: 1 });
  });

  it('refuses a non-sauce variant in a sauce slot, so nothing else can be had for free', () => {
    const items: CartLineInput[] = [
      { kind: 'PRODUCT', flavorVariantId: 'bites500', quantity: 1, sauceFlavorVariantIds: ['dark', 'chocolate'] },
    ];
    const result = priceCart(
      items,
      catalog({ variants: { bites500: bites500g, dark: darkSauce, chocolate: chocolateVariant } }),
      null,
    );

    expect(result.valid).toBe(false);
    expect(result.lineErrors[0]).toMatchObject({ code: 'SAUCE_NOT_A_SAUCE', flavorVariantId: 'chocolate' });
  });

  it('leaves non-Bites products completely untouched', () => {
    const items: CartLineInput[] = [{ kind: 'PRODUCT', flavorVariantId: 'plain', quantity: 1 }];
    const result = priceCart(items, catalog({ variants: { plain: plainVariant } }), null);

    expect(result.valid).toBe(true);
    const line = result.lines[0];
    expect(line?.kind === 'PRODUCT' && line.sauces).toBeUndefined();
  });
});

// The free-sauce rule keys on the variant's explicit "Free sauce cups", never its slug (2026-09-22: slugs were
// hand-edited in the admin to random letters, and a slug-keyed rule silently removed the Bites picker).
describe('free sauce cups are an explicit field, not the slug', () => {
  it('a variant with 2 free cups gets 2 sauces whatever its slug or name is', () => {
    const renamed: CatalogVariant = { ...bites500g, nameEn: 'gf', nameAr: 'gf' };
    const result = priceCart(
      [{ kind: 'PRODUCT', flavorVariantId: 'renamed', quantity: 1, sauceFlavorVariantIds: ['dark', 'nutella'] }],
      catalog({ variants: { renamed, dark: darkSauce, nutella: nutellaSauce } }),
      null,
    );
    expect(result.valid).toBe(true);
    const line = result.lines[0];
    expect(line?.kind === 'PRODUCT' && line.sauces?.length).toBe(2);
  });

  it('Cookie Fries (1 free cup) take exactly one sauce, with the same validation as Bites', () => {
    const fries: CatalogVariant = { ...plainVariant, isBoxEligible: false, productNameEn: 'Dallamha', categorySlug: 'cookie-fries', includedSauceCups: 1 };
    const one = priceCart(
      [{ kind: 'PRODUCT', flavorVariantId: 'fries', quantity: 1, sauceFlavorVariantIds: ['dark'] }],
      catalog({ variants: { fries, dark: darkSauce } }),
      null,
    );
    expect(one.valid).toBe(true);
    const two = priceCart(
      [{ kind: 'PRODUCT', flavorVariantId: 'fries', quantity: 1, sauceFlavorVariantIds: ['dark', 'dark'] }],
      catalog({ variants: { fries, dark: darkSauce } }),
      null,
    );
    expect(two.valid).toBe(false);
  });

  it('a variant with 0 free cups never takes sauces, even in a Bites-looking slot', () => {
    const noSauce: CatalogVariant = { ...bites500g, includedSauceCups: 0 };
    const result = priceCart([{ kind: 'PRODUCT', flavorVariantId: 'x', quantity: 1 }], catalog({ variants: { x: noSauce } }), null);
    expect(result.valid).toBe(true);
    const line = result.lines[0];
    expect(line?.kind === 'PRODUCT' && line.sauces).toBeUndefined();
  });
});

describe('priceCart — a line carries the product name, not just the variant name', () => {
  it('returns the product name beside the variant name on a PRODUCT line', () => {
    const result = priceCart(
      [{ kind: 'PRODUCT', flavorVariantId: 'plain', quantity: 1 }],
      catalog({ variants: { plain: plainVariant } }),
      null,
    );

    const line = result.lines[0]!;
    expect(line.kind).toBe('PRODUCT');
    // The variant name alone is "Plain" — and in the real catalog it is
    // "60g" or "10 pcs", which identifies nothing. Both names travel.
    expect(line.nameEn).toBe('Plain');
    expect(line.kind === 'PRODUCT' && line.productNameEn).toBe('Croissant');
    expect(line.kind === 'PRODUCT' && line.productNameAr).toBe('كرواسون');
  });

  it('leaves a BOX line alone — its name is the box size, which needs nothing added', () => {
    const result = priceCart(
      [
        {
          kind: 'BOX',
          boxSizeId: 'box-6',
          quantity: 1,
          items: [
            { flavorVariantId: 'plain', quantity: 3 },
            { flavorVariantId: 'chocolate', quantity: 3 },
          ],
        },
      ],
      catalog({
        variants: { plain: plainVariant, chocolate: chocolateVariant },
        boxSizes: { 'box-6': boxOf6 },
      }),
      null,
    );

    const line = result.lines[0]!;
    expect(line.kind).toBe('BOX');
    expect(line.nameEn).toBe('Box of 6');
    expect('productNameEn' in line).toBe(false);
  });

  describe(`paid sauce cups per order (MAX_PAID_SAUCE_CUPS, 2026-12-01)`, () => {
    it('allows up to the cap across all sauce lines, and does not count the FREE cups on a Bites line', () => {
      const items: CartLineInput[] = [
        { kind: 'PRODUCT', flavorVariantId: 'bites500', quantity: 3, sauceFlavorVariantIds: ['dark', 'nutella'] },
        { kind: 'PRODUCT', flavorVariantId: 'dark', quantity: MAX_PAID_SAUCE_CUPS - 4 },
        { kind: 'PRODUCT', flavorVariantId: 'nutella', quantity: 4 },
      ];
      const result = priceCart(items, catalog({ variants: { bites500: bites500g, dark: darkSauce, nutella: nutellaSauce } }), null);
      expect(result.valid).toBe(true);
      // Paid cups are charged as their own lines at their own price; the free ones add nothing.
      expect(result.subtotalMinor).toBe(3 * bites500g.priceMinor + MAX_PAID_SAUCE_CUPS * darkSauce.priceMinor);
    });

    it('one cup over the cap: EVERY sauce line is flagged with the cap and the total, and the cart is invalid', () => {
      const items: CartLineInput[] = [
        { kind: 'PRODUCT', flavorVariantId: 'plain', quantity: 1 },
        { kind: 'PRODUCT', flavorVariantId: 'dark', quantity: MAX_PAID_SAUCE_CUPS - 4 },
        { kind: 'PRODUCT', flavorVariantId: 'nutella', quantity: 5 },
      ];
      const result = priceCart(items, catalog({ variants: { plain: plainVariant, dark: darkSauce, nutella: nutellaSauce } }), null);
      expect(result.valid).toBe(false);
      expect(result.lineErrors).toEqual([
        { lineIndex: 1, kind: 'PRODUCT', flavorVariantId: 'dark', code: 'SAUCE_LIMIT_EXCEEDED', capacity: MAX_PAID_SAUCE_CUPS, actual: MAX_PAID_SAUCE_CUPS + 1 },
        { lineIndex: 2, kind: 'PRODUCT', flavorVariantId: 'nutella', code: 'SAUCE_LIMIT_EXCEEDED', capacity: MAX_PAID_SAUCE_CUPS, actual: MAX_PAID_SAUCE_CUPS + 1 },
      ]);
    });

    // No sauce is box-eligible today, but ONE admin tick ("Box eligible") would make it so — and cups inside a box would
    // then bypass the cap entirely unless they are counted (owner, 2026-12-02). Counted × the box line's quantity.
    const boxableSauce: CatalogVariant = { ...darkSauce, isBoxEligible: true };
    const boxWithSauce = (quantity: number): CartLineInput => ({
      kind: 'BOX',
      boxSizeId: 'box-6',
      quantity,
      items: [
        { flavorVariantId: 'plain', quantity: 3 },
        { flavorVariantId: 'sauceInBox', quantity: 3 },
      ],
    });
    const withBoxableSauce = () =>
      catalog({ variants: { plain: plainVariant, sauceInBox: boxableSauce, nutella: nutellaSauce }, boxSizes: { 'box-6': boxOf6 } });

    it('counts sauce cups INSIDE a box toward the cap, times the number of boxes — exactly the cap passes', () => {
      const result = priceCart(
        [boxWithSauce(1), { kind: 'PRODUCT', flavorVariantId: 'nutella', quantity: MAX_PAID_SAUCE_CUPS - 3 }],
        withBoxableSauce(),
        null,
      );
      expect(result.valid).toBe(true);
    });

    it('a box of sauces cannot carry the order past the cap: the box line AND the sauce line are flagged', () => {
      // 2 boxes × 3 sauce pieces = 6 cups, plus 5 on their own = 11.
      const result = priceCart(
        [boxWithSauce(2), { kind: 'PRODUCT', flavorVariantId: 'nutella', quantity: 5 }],
        withBoxableSauce(),
        null,
      );
      expect(result.valid).toBe(false);
      expect(result.lineErrors).toEqual([
        { lineIndex: 0, kind: 'BOX', boxSizeId: 'box-6', code: 'SAUCE_LIMIT_EXCEEDED', capacity: MAX_PAID_SAUCE_CUPS, actual: 11 },
        { lineIndex: 1, kind: 'PRODUCT', flavorVariantId: 'nutella', code: 'SAUCE_LIMIT_EXCEEDED', capacity: MAX_PAID_SAUCE_CUPS, actual: 11 },
      ]);
    });

    it('boxes of sauces ALONE are capped too', () => {
      // 4 boxes × 3 = 12 cups, no sauce line at all.
      const result = priceCart([boxWithSauce(4)], withBoxableSauce(), null);
      expect(result.valid).toBe(false);
      expect(result.lineErrors).toEqual([
        { lineIndex: 0, kind: 'BOX', boxSizeId: 'box-6', code: 'SAUCE_LIMIT_EXCEEDED', capacity: MAX_PAID_SAUCE_CUPS, actual: 12 },
      ]);
    });
  });
});
