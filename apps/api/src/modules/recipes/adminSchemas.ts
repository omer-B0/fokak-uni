import { z } from 'zod';

export const unitSchema = z.enum(['G', 'ML', 'PCS']);

const idParamsSchema = z.object({ id: z.string().uuid() });

// --- Recipes ---

export const recipeListItemSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  flavorVariantId: z.string().uuid().nullable(),
  name: z.string(),
  productNameEn: z.string(),
  productNameAr: z.string(),
  createdAt: z.string(),
});

export const listRecipesSchema = {
  response: { 200: z.object({ items: z.array(recipeListItemSchema) }) },
};

export const createRecipeBodySchema = z.object({
  productId: z.string().uuid(),
  flavorVariantId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(200),
});

export const recipeSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  flavorVariantId: z.string().uuid().nullable(),
  name: z.string(),
  createdAt: z.string(),
});

export const createRecipeSchema = {
  body: createRecipeBodySchema,
  response: { 201: recipeSchema },
};

export const recipeIngredientInputSchema = z.object({
  supplyItemId: z.string().uuid(),
  quantity: z.number().positive(),
  unit: unitSchema,
  sortOrder: z.number().int().nonnegative().optional(),
});

export const recipeVersionSchema = z.object({
  id: z.string().uuid(),
  recipeId: z.string().uuid(),
  versionNumber: z.number().int(),
  batchName: z.string().nullable(),
  batchYield: z.number(),
  yieldUnit: unitSchema,
  notes: z.string().nullable(),
  isCurrent: z.boolean(),
  createdByAdminId: z.string().uuid().nullable(),
  createdAt: z.string(),
});

export const recipeIngredientSchema = z.object({
  id: z.string().uuid(),
  supplyItemId: z.string().uuid(),
  supplyItemName: z.string(),
  quantity: z.number(),
  unit: unitSchema,
  sortOrder: z.number().int(),
});

export const recipeDetailSchema = z.object({
  recipe: recipeSchema,
  versions: z.array(recipeVersionSchema),
  currentVersion: recipeVersionSchema.nullable(),
  currentIngredients: z.array(recipeIngredientSchema),
});

export const getRecipeSchema = {
  params: idParamsSchema,
  response: { 200: recipeDetailSchema },
};

// Never silently overwrite an old recipe (spec §11) — this always creates a
// NEW version; isCurrent (default true — a newly-authored version is
// normally meant to take over) flips every other version off in the same
// transaction.
export const createRecipeVersionBodySchema = z.object({
  batchName: z.string().trim().max(200).optional(),
  batchYield: z.number().positive(),
  yieldUnit: unitSchema,
  notes: z.string().trim().max(1000).optional(),
  isCurrent: z.boolean().optional(),
  ingredients: z.array(recipeIngredientInputSchema).min(1),
});

export const createRecipeVersionSchema = {
  params: idParamsSchema,
  body: createRecipeVersionBodySchema,
  response: { 201: recipeVersionSchema },
};

// --- Costing (the acceptance-bar-critical endpoint) ---

export const costLineSchema = z.object({
  supplyItemId: z.string().uuid(),
  supplyItemName: z.string(),
  quantity: z.number(),
  unit: unitSchema,
  lineCostMinor: z.number(), // fractional piastres — not rounded (see costing.ts's header comment)
});

export const recipeCostSchema = z.object({
  recipeVersionId: z.string().uuid(),
  batchYield: z.number(),
  yieldUnit: unitSchema,
  lines: z.array(costLineSchema),
  batchCostMinor: z.number().int(), // rounded once, here — the only place this phase rounds a batch cost
  unitCostMinor: z.number().int(),
});

export const getRecipeVersionCostSchema = {
  params: z.object({ id: z.string().uuid(), versionId: z.string().uuid() }),
  response: { 200: recipeCostSchema },
};

// --- Product packaging items (Layer 2 costing) ---

export const productPackagingItemSchema = z.object({
  id: z.string().uuid(),
  flavorVariantId: z.string().uuid(),
  supplyItemId: z.string().uuid(),
  supplyItemName: z.string(),
  quantity: z.number(),
  sortOrder: z.number().int(),
});

// Create's response has no joined supply-item name (the caller already
// knows what they specified) — the list endpoint below is what returns the
// name-joined shape.
export const createdProductPackagingItemSchema = z.object({
  id: z.string().uuid(),
  flavorVariantId: z.string().uuid(),
  supplyItemId: z.string().uuid(),
  quantity: z.number(),
  sortOrder: z.number().int(),
});

export const createProductPackagingItemBodySchema = z.object({
  flavorVariantId: z.string().uuid(),
  supplyItemId: z.string().uuid(),
  quantity: z.number().positive(),
  sortOrder: z.number().int().nonnegative().optional(),
});

export const createProductPackagingItemSchema = {
  body: createProductPackagingItemBodySchema,
  response: { 201: createdProductPackagingItemSchema },
};

export const listProductPackagingItemsQuerySchema = z.object({ flavorVariantId: z.string().uuid() });

export const listProductPackagingItemsSchema = {
  querystring: listProductPackagingItemsQuerySchema,
  response: { 200: z.object({ items: z.array(productPackagingItemSchema) }) },
};

// --- Product margin (the "Products Module" cost/margin display, spec §13) ---

export const productMarginSchema = z.object({
  flavorVariantId: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  sellingPriceMinor: z.number().int(),
  hasRecipe: z.boolean(),
  ingredientCostMinor: z.number().int().nullable(),
  packagingCostMinor: z.number().int(),
  totalCostMinor: z.number().int().nullable(),
  grossProfitMinor: z.number().int().nullable(),
  // Basis points (1/100 of a percent) — an integer, not a float percentage,
  // matching this codebase's convention of never putting a raw float in an
  // API response where an integer will do.
  grossMarginBps: z.number().int().nullable(),
});

export const getProductMarginSchema = {
  params: z.object({ flavorVariantId: z.string().uuid() }),
  response: { 200: productMarginSchema },
};

// --- Product (selling) price history ---

export const productPriceHistoryEntrySchema = z.object({
  id: z.string().uuid(),
  flavorVariantId: z.string().uuid(),
  priceMinor: z.number().int(),
  effectiveFrom: z.string(),
  isPromotional: z.boolean(),
  recordedByAdminId: z.string().uuid().nullable(),
  createdAt: z.string(),
});

export const listProductPriceHistorySchema = {
  params: z.object({ flavorVariantId: z.string().uuid() }),
  response: { 200: z.object({ items: z.array(productPriceHistoryEntrySchema) }) },
};
