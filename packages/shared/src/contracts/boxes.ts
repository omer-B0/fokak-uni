import { z } from 'zod';

export const boxSizeSummarySchema = z.object({
  id: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  slug: z.string(),
  capacity: z.number().int(),
  basePriceMinor: z.number().int(),
  minPerVariant: z.number().int(),
  maxPerVariant: z.number().int().nullable(),
  requireFull: z.boolean(),
});
export type BoxSizeSummary = z.infer<typeof boxSizeSummarySchema>;

export const boxListResponseSchema = z.object({
  items: z.array(boxSizeSummarySchema),
});
export type BoxListResponse = z.infer<typeof boxListResponseSchema>;

export const boxSelectionItemSchema = z.object({
  flavorVariantId: z.string().uuid(),
  quantity: z.number().int().positive(),
});
export type BoxSelectionItem = z.infer<typeof boxSelectionItemSchema>;

export const validateBoxRequestSchema = z.object({
  boxSizeId: z.string().uuid(),
  items: z.array(boxSelectionItemSchema),
});
export type ValidateBoxRequest = z.infer<typeof validateBoxRequestSchema>;

// Every rule validateBoxComposition can report — see the project's design notes §8 Phase 2
// (capacity, sold-out, eligibility, min/max, duplicate merging, requireFull).
export const boxCompositionErrorCodeSchema = z.enum([
  'EMPTY_SELECTION',
  'VARIANT_NOT_FOUND',
  'VARIANT_NOT_BOX_ELIGIBLE',
  'VARIANT_SOLD_OUT',
  'VARIANT_BELOW_MIN',
  'VARIANT_ABOVE_MAX',
  'CAPACITY_EXCEEDED',
  'CAPACITY_NOT_FULL',
]);
export type BoxCompositionErrorCode = z.infer<typeof boxCompositionErrorCodeSchema>;

export const boxCompositionErrorSchema = z.object({
  code: boxCompositionErrorCodeSchema,
  flavorVariantId: z.string().uuid().optional(),
  min: z.number().int().optional(),
  max: z.number().int().optional(),
  actual: z.number().int().optional(),
  capacity: z.number().int().optional(),
});
export type BoxCompositionError = z.infer<typeof boxCompositionErrorSchema>;

export const validateBoxResponseSchema = z.object({
  valid: z.boolean(),
  errors: z.array(boxCompositionErrorSchema),
  capacity: z.number().int(),
  totalQuantity: z.number().int(),
  priceMinor: z.number().int().nullable(),
});
export type ValidateBoxResponse = z.infer<typeof validateBoxResponseSchema>;
