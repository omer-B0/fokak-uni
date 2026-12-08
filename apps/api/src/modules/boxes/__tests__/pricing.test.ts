import { describe, expect, it } from 'vitest';
import { priceBox } from '../pricing.js';
import type { BoxCompositionResult } from '../composition.js';

const composition: BoxCompositionResult = {
  valid: true,
  errors: [],
  mergedItems: [{ flavorVariantId: 'plain', quantity: 6 }],
  totalQuantity: 6,
};

describe('priceBox', () => {
  it('FIXED pricing always returns the box base price, regardless of contents', () => {
    const price = priceBox('FIXED', { basePriceMinor: 30000 }, composition);
    expect(price).toBe(30000);
  });

  it('FIXED pricing ignores totalQuantity/composition entirely', () => {
    const emptierComposition: BoxCompositionResult = {
      ...composition,
      totalQuantity: 1,
      mergedItems: [{ flavorVariantId: 'plain', quantity: 1 }],
    };
    const price = priceBox('FIXED', { basePriceMinor: 30000 }, emptierComposition);
    expect(price).toBe(30000);
  });
});
