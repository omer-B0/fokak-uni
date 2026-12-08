import { describe, expect, it } from 'vitest';
import {
  CostingError,
  calculateBatchCostMinor,
  calculateUnitCostMinor,
  convertQuantity,
  roundToMinor,
  type RecipeIngredientCostInput,
  type SupplyItemCostInfo,
} from '../costing.js';

// Fixture ingredient prices are exactly the project's design notes §12's "current known
// prices" table — packQuantity/packUnit are the purchase basis converted to
// grams (matching the spec's own worked example: "pack: 1000 g, price: 490
// EGP"), packPriceMinor is that price in piastres.
function item(name: string, baseUnit: 'G' | 'PCS' = 'G'): SupplyItemCostInfo {
  return { supplyItemId: name, name, baseUnit, densityGPerMl: null };
}

describe('recipe costing — reproduces the design notes §12 worked numbers exactly', () => {
  // The Cookie Recipe — Current (spec §12). Batch yields 12 cookies.
  const cookieIngredients: RecipeIngredientCostInput[] = [
    { quantity: 120, unit: 'G', supplyItem: item('NZ Butter'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 49000 } },
    { quantity: 170, unit: 'G', supplyItem: item('Sugar'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 3300 } },
    { quantity: 35, unit: 'G', supplyItem: item('Molasses'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 9000 } },
    { quantity: 1, unit: 'PCS', supplyItem: item('Egg', 'PCS'), price: { packQuantity: 30, packUnit: 'PCS', packPriceMinor: 12500 } },
    { quantity: 4, unit: 'G', supplyItem: item('Vanilla'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 80000 } },
    { quantity: 215, unit: 'G', supplyItem: item('Flour'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 2200 } },
    { quantity: 5, unit: 'G', supplyItem: item('Baking Powder'), price: { packQuantity: 16, packUnit: 'G', packPriceMinor: 400 } },
    { quantity: 2, unit: 'G', supplyItem: item('Baking Soda'), price: { packQuantity: 60, packUnit: 'G', packPriceMinor: 1500 } },
    { quantity: 3, unit: 'G', supplyItem: item('Salt'), price: { packQuantity: 200, packUnit: 'G', packPriceMinor: 225 } },
    { quantity: 135, unit: 'G', supplyItem: item('Cookie Chocolate'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 86000 } },
  ];

  it('cookie batch cost is EGP 197.54 and unit cost is EGP 16.46 per cookie', () => {
    const batchCostMinor = calculateBatchCostMinor(cookieIngredients);
    const unitCostMinorValue = calculateUnitCostMinor(batchCostMinor, 12);

    expect(roundToMinor(batchCostMinor)).toBe(19754); // EGP 197.54
    expect(roundToMinor(unitCostMinorValue)).toBe(1646); // EGP 16.46
  });

  // The Brownie Recipe — Current (spec §12). Batch yields 16 pieces.
  const brownieIngredients: RecipeIngredientCostInput[] = [
    { quantity: 220, unit: 'G', supplyItem: item('Fern Butter'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 16500 } },
    { quantity: 350, unit: 'G', supplyItem: item('Sugar'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 3300 } },
    { quantity: 30, unit: 'G', supplyItem: item('Veliche Cocoa Powder'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 60000 } },
    { quantity: 55, unit: 'G', supplyItem: item('Molasses'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 9000 } },
    { quantity: 150, unit: 'G', supplyItem: item('Dreem Chocolate'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 25000 } },
    { quantity: 50, unit: 'G', supplyItem: item('San Peter 70% Dark Chocolate'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 78000 } },
    { quantity: 4, unit: 'PCS', supplyItem: item('Eggs', 'PCS'), price: { packQuantity: 30, packUnit: 'PCS', packPriceMinor: 12500 } },
    { quantity: 4, unit: 'G', supplyItem: item('Vanilla'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 80000 } },
    { quantity: 150, unit: 'G', supplyItem: item('Flour'), price: { packQuantity: 1000, packUnit: 'G', packPriceMinor: 2200 } },
    { quantity: 4, unit: 'G', supplyItem: item('Salt'), price: { packQuantity: 200, packUnit: 'G', packPriceMinor: 225 } },
  ];

  // The spec states "approximately EGP 170.55" for the batch, but its own
  // itemized ingredient table sums to EGP 170.51 — a ~4-piastre discrepancy
  // in the source document, confirmed independently before implementation
  // (see the project's design notes' FOKAK OS Phase B entry). Seeding the ingredient data
  // exactly as given, per explicit instruction, means the app computes
  // EGP 170.51 here, not EGP 170.55 — this test asserts the correct,
  // itemized-table-derived figure, not the spec's approximate prose.
  it('brownie batch cost is EGP 170.51 (the itemized-table figure — see the note above) and unit cost is EGP 10.66 per brownie', () => {
    const batchCostMinor = calculateBatchCostMinor(brownieIngredients);
    const unitCostMinorValue = calculateUnitCostMinor(batchCostMinor, 16);

    expect(roundToMinor(batchCostMinor)).toBe(17051); // EGP 170.51
    expect(roundToMinor(unitCostMinorValue)).toBe(1066); // EGP 10.66 — matches the spec exactly despite the batch discrepancy
  });
});

describe('convertQuantity', () => {
  it('is a no-op when units already match', () => {
    expect(convertQuantity(100, 'G', 'G', null)).toBe(100);
  });

  it('converts G <-> ML using density', () => {
    // Water-like density: 1 g/mL.
    expect(convertQuantity(100, 'G', 'ML', 1)).toBe(100);
    // A denser liquid, e.g. honey-like ~1.4 g/mL: 140 g -> 100 mL.
    expect(convertQuantity(140, 'G', 'ML', 1.4)).toBeCloseTo(100, 6);
    expect(convertQuantity(100, 'ML', 'G', 1.4)).toBeCloseTo(140, 6);
  });

  it('throws when a G<->ML conversion is needed but no density is set', () => {
    expect(() => convertQuantity(100, 'G', 'ML', null)).toThrow(CostingError);
  });

  it('throws for a conversion pair with no supported path (e.g. G <-> PCS)', () => {
    expect(() => convertQuantity(100, 'G', 'PCS', null)).toThrow(CostingError);
  });
});

describe('calculateBatchCostMinor — missing price history', () => {
  it('throws rather than treating a priceless ingredient as free', () => {
    const ingredients: RecipeIngredientCostInput[] = [
      { quantity: 100, unit: 'G', supplyItem: item('Mystery Ingredient'), price: null },
    ];
    expect(() => calculateBatchCostMinor(ingredients)).toThrow(CostingError);
  });
});
