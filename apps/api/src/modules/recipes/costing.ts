// Pure, framework-free recipe/ingredient costing — mirrors priceCart.ts /
// composition.ts's shape (no DB access here; callers resolve rows and pass
// plain data in). Every cost value here is a fractional-piastre `number`,
// never rounded until a caller is about to snapshot it onto a real money
// column — see the project's design notes' FOKAK OS Phase B entry for why: ingredient unit
// cost is inherently a division (EGP 125 / 30 eggs = 4.1666... EGP/egg)
// that doesn't land on a whole piastre, and rounding it early would
// compound error across every recipe that uses it. Nothing here ever
// invents a number — see calculateBatchCostMinor's throw when an
// ingredient has no price history at all.

export type Unit = 'G' | 'ML' | 'PCS';

export type SupplyItemCostInfo = {
  supplyItemId: string;
  name: string;
  baseUnit: Unit;
  densityGPerMl: number | null;
};

export type PriceHistoryInfo = {
  packQuantity: number;
  packUnit: Unit;
  packPriceMinor: number;
};

// Converts a quantity between G and ML using density (g per mL) — the one
// conversion pair the FOKAK OS architecture proposal's gap #2 asked for,
// not a general unit-conversion graph. Same unit is always a no-op;
// anything else (G<->PCS, ML<->PCS) has no general conversion and throws.
export function convertQuantity(
  quantity: number,
  fromUnit: Unit,
  toUnit: Unit,
  densityGPerMl: number | null,
): number {
  if (fromUnit === toUnit) return quantity;

  if (fromUnit === 'G' && toUnit === 'ML') {
    if (!densityGPerMl) {
      throw new CostingError(`Cannot convert grams to millilitres without a density`);
    }
    return quantity / densityGPerMl;
  }
  if (fromUnit === 'ML' && toUnit === 'G') {
    if (!densityGPerMl) {
      throw new CostingError(`Cannot convert millilitres to grams without a density`);
    }
    return quantity * densityGPerMl;
  }

  throw new CostingError(`Cannot convert ${fromUnit} to ${toUnit} — no supported conversion`);
}

export class CostingError extends Error {
  readonly supplyItemId?: string;

  constructor(message: string, supplyItemId?: string) {
    super(message);
    this.supplyItemId = supplyItemId;
  }
}

// Cost per `unit` of one supply item, derived from its (already-selected,
// as-of-date) price history row.
export function unitCostMinor(item: SupplyItemCostInfo, price: PriceHistoryInfo, unit: Unit): number {
  const packQuantityInTargetUnit = convertQuantity(price.packQuantity, price.packUnit, unit, item.densityGPerMl);
  if (packQuantityInTargetUnit <= 0) {
    throw new CostingError(`Pack quantity must be positive for ${item.name}`, item.supplyItemId);
  }
  return price.packPriceMinor / packQuantityInTargetUnit;
}

export type RecipeIngredientCostInput = {
  quantity: number;
  unit: Unit;
  supplyItem: SupplyItemCostInfo;
  // null when this ingredient has no price history at all yet — never
  // silently treated as 0 (that would understate cost and lie about
  // margin); the caller must decide how to surface this (see
  // calculateBatchCostMinor below, which throws).
  price: PriceHistoryInfo | null;
};

// Sum of quantity x unit cost across every ingredient — the recipe's batch
// cost, in fractional-piastre precision. Throws (rather than silently
// skipping or treating as free) if any ingredient has no price history —
// spec §11: never hardcode/fabricate a cost.
export function calculateBatchCostMinor(ingredients: RecipeIngredientCostInput[]): number {
  return ingredients.reduce((total, ingredient) => {
    if (!ingredient.price) {
      throw new CostingError(
        `No price history for "${ingredient.supplyItem.name}" — cannot cost this recipe`,
        ingredient.supplyItem.supplyItemId,
      );
    }
    const costPerUnit = unitCostMinor(ingredient.supplyItem, ingredient.price, ingredient.unit);
    return total + ingredient.quantity * costPerUnit;
  }, 0);
}

export function calculateUnitCostMinor(batchCostMinor: number, batchYield: number): number {
  if (batchYield <= 0) {
    throw new CostingError('Batch yield must be positive');
  }
  return batchCostMinor / batchYield;
}

// The one place fractional-piastre precision becomes a real, storable
// integer money value — called exactly once per snapshot (a recipe's
// current unit cost for display, or an order line's costSnapshotMinor).
export function roundToMinor(value: number): number {
  return Math.round(value);
}
