import { boxPriceMinor } from '@fokak/shared';
import { boxPricingModeEnum } from '../../db/schema/index.js';
import type { BoxCompositionResult } from './composition.js';

export type BoxPricingMode = (typeof boxPricingModeEnum.enumValues)[number];

export type BoxPriceInput = {
  basePriceMinor: number;
};

// A piece's product "box surcharge" by flavor variant id (0 or absent = none).
export type SurchargeLookup = (flavorVariantId: string) => number;

// Keyed by pricing_mode so a future SUM_OF_ITEMS strategy (see the project's design notes decision #3) only needs a new
// case here plus an `ALTER TYPE ... ADD VALUE`, never a rewrite of callers.
type PricingStrategy = (box: BoxPriceInput, composition: BoxCompositionResult, surchargeOf: SurchargeLookup) => number;

const pricingStrategies: Record<BoxPricingMode, PricingStrategy> = {
  // The size's fixed price, plus each piece's box surcharge (decision #3 as revised 2026-09-28). With no
  // surcharges set this is the original fixed price.
  FIXED: (box, composition, surchargeOf) =>
    boxPriceMinor(
      box.basePriceMinor,
      composition.mergedItems.map((item) => ({ quantity: item.quantity, surchargeMinor: surchargeOf(item.flavorVariantId) })),
    ),
};

export function priceBox(
  pricingMode: BoxPricingMode,
  box: BoxPriceInput,
  composition: BoxCompositionResult,
  surchargeOf: SurchargeLookup = () => 0,
): number {
  return pricingStrategies[pricingMode](box, composition, surchargeOf);
}
