import type { BoxCompositionError, BoxSelectionItem } from '@fokak/shared';

export type BoxCompositionRules = {
  capacity: number;
  minPerVariant: number;
  maxPerVariant: number | null;
  requireFull: boolean;
};

export type VariantLookup = {
  isBoxEligible: boolean;
  status: 'AVAILABLE' | 'SOLD_OUT';
};

export type BoxCompositionResult = {
  valid: boolean;
  errors: BoxCompositionError[];
  mergedItems: BoxSelectionItem[];
  totalQuantity: number;
};

// Framework-free by design (no DB access) so it's cheap to unit test —
// variant eligibility/status is resolved by the caller and passed in via
// `variantsById`. See the project's design notes §8 Phase 2 for the rule list.
export function validateBoxComposition(
  box: BoxCompositionRules,
  items: BoxSelectionItem[],
  variantsById: ReadonlyMap<string, VariantLookup>,
): BoxCompositionResult {
  const errors: BoxCompositionError[] = [];

  // Duplicate merging: the same flavorVariantId may appear as separate line
  // items (e.g. added to the box builder twice); sum them before validating.
  const mergedByVariant = new Map<string, number>();
  for (const item of items) {
    mergedByVariant.set(
      item.flavorVariantId,
      (mergedByVariant.get(item.flavorVariantId) ?? 0) + item.quantity,
    );
  }
  const mergedItems: BoxSelectionItem[] = Array.from(mergedByVariant, ([flavorVariantId, quantity]) => ({
    flavorVariantId,
    quantity,
  }));

  if (mergedItems.length === 0) {
    // Short-circuit: capacity checks are meaningless noise on top of "you
    // haven't selected anything" — an empty box is never separately
    // CAPACITY_NOT_FULL.
    return { valid: false, errors: [{ code: 'EMPTY_SELECTION' }], mergedItems: [], totalQuantity: 0 };
  }

  for (const item of mergedItems) {
    const variant = variantsById.get(item.flavorVariantId);

    if (!variant) {
      errors.push({ code: 'VARIANT_NOT_FOUND', flavorVariantId: item.flavorVariantId });
      continue;
    }
    if (!variant.isBoxEligible) {
      errors.push({ code: 'VARIANT_NOT_BOX_ELIGIBLE', flavorVariantId: item.flavorVariantId });
      continue;
    }
    if (variant.status === 'SOLD_OUT') {
      errors.push({ code: 'VARIANT_SOLD_OUT', flavorVariantId: item.flavorVariantId });
      continue;
    }
    if (item.quantity < box.minPerVariant) {
      errors.push({
        code: 'VARIANT_BELOW_MIN',
        flavorVariantId: item.flavorVariantId,
        min: box.minPerVariant,
        actual: item.quantity,
      });
    }
    if (box.maxPerVariant !== null && item.quantity > box.maxPerVariant) {
      errors.push({
        code: 'VARIANT_ABOVE_MAX',
        flavorVariantId: item.flavorVariantId,
        max: box.maxPerVariant,
        actual: item.quantity,
      });
    }
  }

  const totalQuantity = mergedItems.reduce((sum, item) => sum + item.quantity, 0);

  if (totalQuantity > box.capacity) {
    errors.push({ code: 'CAPACITY_EXCEEDED', capacity: box.capacity, actual: totalQuantity });
  } else if (box.requireFull && totalQuantity < box.capacity) {
    errors.push({ code: 'CAPACITY_NOT_FULL', capacity: box.capacity, actual: totalQuantity });
  }

  return { valid: errors.length === 0, errors, mergedItems, totalQuantity };
}
