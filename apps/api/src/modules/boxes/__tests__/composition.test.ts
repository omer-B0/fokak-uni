import { describe, expect, it } from 'vitest';
import { validateBoxComposition, type BoxCompositionRules, type VariantLookup } from '../composition.js';

const box: BoxCompositionRules = {
  capacity: 6,
  minPerVariant: 1,
  maxPerVariant: 4,
  requireFull: true,
};

const variants = new Map<string, VariantLookup>([
  ['plain', { isBoxEligible: true, status: 'AVAILABLE' }],
  ['chocolate', { isBoxEligible: true, status: 'AVAILABLE' }],
  ['sold-out', { isBoxEligible: true, status: 'SOLD_OUT' }],
  ['not-eligible', { isBoxEligible: false, status: 'AVAILABLE' }],
]);

describe('validateBoxComposition', () => {
  it('accepts a valid, fully-packed composition', () => {
    const result = validateBoxComposition(
      box,
      [
        { flavorVariantId: 'plain', quantity: 3 },
        { flavorVariantId: 'chocolate', quantity: 3 },
      ],
      variants,
    );

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.totalQuantity).toBe(6);
  });

  it('merges duplicate line items for the same variant before validating', () => {
    const result = validateBoxComposition(
      box,
      [
        { flavorVariantId: 'plain', quantity: 2 },
        { flavorVariantId: 'plain', quantity: 2 },
        { flavorVariantId: 'chocolate', quantity: 2 },
      ],
      variants,
    );

    expect(result.mergedItems).toEqual([
      { flavorVariantId: 'plain', quantity: 4 },
      { flavorVariantId: 'chocolate', quantity: 2 },
    ]);
    expect(result.totalQuantity).toBe(6);
    expect(result.valid).toBe(true);
  });

  it('flags an empty selection', () => {
    const result = validateBoxComposition(box, [], variants);

    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([{ code: 'EMPTY_SELECTION' }]);
  });

  it('flags a variant that does not exist', () => {
    const result = validateBoxComposition(
      box,
      [{ flavorVariantId: 'ghost', quantity: 6 }],
      variants,
    );

    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual({ code: 'VARIANT_NOT_FOUND', flavorVariantId: 'ghost' });
  });

  it('flags a variant whose product is not box-eligible', () => {
    const result = validateBoxComposition(
      box,
      [{ flavorVariantId: 'not-eligible', quantity: 6 }],
      variants,
    );

    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual({
      code: 'VARIANT_NOT_BOX_ELIGIBLE',
      flavorVariantId: 'not-eligible',
    });
  });

  it('flags a sold-out variant', () => {
    const result = validateBoxComposition(
      box,
      [{ flavorVariantId: 'sold-out', quantity: 6 }],
      variants,
    );

    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual({ code: 'VARIANT_SOLD_OUT', flavorVariantId: 'sold-out' });
  });

  it('flags a quantity below minPerVariant', () => {
    const strictBox: BoxCompositionRules = { ...box, minPerVariant: 2 };
    const result = validateBoxComposition(
      strictBox,
      [
        { flavorVariantId: 'plain', quantity: 1 },
        { flavorVariantId: 'chocolate', quantity: 5 },
      ],
      variants,
    );

    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual({
      code: 'VARIANT_BELOW_MIN',
      flavorVariantId: 'plain',
      min: 2,
      actual: 1,
    });
  });

  it('flags a quantity above maxPerVariant', () => {
    const result = validateBoxComposition(
      box,
      [{ flavorVariantId: 'plain', quantity: 5 }],
      variants,
    );

    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual({
      code: 'VARIANT_ABOVE_MAX',
      flavorVariantId: 'plain',
      max: 4,
      actual: 5,
    });
  });

  it('does not enforce maxPerVariant when it is null (no cap)', () => {
    const uncappedBox: BoxCompositionRules = { ...box, maxPerVariant: null };
    const result = validateBoxComposition(
      uncappedBox,
      [{ flavorVariantId: 'plain', quantity: 6 }],
      variants,
    );

    expect(result.errors).not.toContainEqual(
      expect.objectContaining({ code: 'VARIANT_ABOVE_MAX' }),
    );
  });

  it('flags a composition that exceeds capacity', () => {
    const result = validateBoxComposition(
      box,
      [
        { flavorVariantId: 'plain', quantity: 4 },
        { flavorVariantId: 'chocolate', quantity: 4 },
      ],
      variants,
    );

    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual({ code: 'CAPACITY_EXCEEDED', capacity: 6, actual: 8 });
  });

  it('flags an under-filled box when requireFull is true', () => {
    const result = validateBoxComposition(
      box,
      [{ flavorVariantId: 'plain', quantity: 3 }],
      variants,
    );

    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual({ code: 'CAPACITY_NOT_FULL', capacity: 6, actual: 3 });
  });

  it('allows an under-filled box when requireFull is false', () => {
    const looseBox: BoxCompositionRules = { ...box, requireFull: false };
    const result = validateBoxComposition(
      looseBox,
      [{ flavorVariantId: 'plain', quantity: 3 }],
      variants,
    );

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });
});
