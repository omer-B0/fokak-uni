import type { z } from 'zod';
import type { Db, Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import {
  CostingError,
  calculateBatchCostMinor,
  calculateUnitCostMinor,
  roundToMinor,
  unitCostMinor as computeUnitCostMinor,
  type RecipeIngredientCostInput,
  type Unit,
} from './costing.js';
import type {
  createProductPackagingItemBodySchema,
  createRecipeBodySchema,
  createRecipeVersionBodySchema,
} from './adminSchemas.js';
import {
  countRecipesForProduct,
  countVariantCostingLinks,
  clearCurrentRecipeVersion,
  findCurrentRecipeVersion,
  findFlavorVariantForCosting,
  findLatestSupplyItemPriceAsOf,
  findLatestVersionNumber,
  findProductPackagingItems,
  findProductPriceHistory,
  findRecipeById,
  findRecipeByFlavorVariantId,
  findRecipeIngredientsWithSupplyItems,
  findRecipeVersions,
  findRecipes,
  insertProductPackagingItem,
  insertProductPriceHistory,
  insertRecipe,
  insertRecipeIngredients,
  insertRecipeVersion,
} from './repository.js';

// --- Recipes ---

function serializeRecipe(row: Awaited<ReturnType<typeof insertRecipe>>) {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export async function createRecipeAdmin(db: Queryable, input: z.infer<typeof createRecipeBodySchema>) {
  const row = await insertRecipe(db, {
    productId: input.productId,
    flavorVariantId: input.flavorVariantId ?? null,
    name: input.name,
  });
  return serializeRecipe(row);
}

export async function listRecipesAdmin(db: Queryable) {
  const rows = await findRecipes(db);
  return rows.map((row) => ({
    id: row.id,
    productId: row.productId,
    flavorVariantId: row.flavorVariantId,
    name: row.name,
    productNameEn: row.productNameEn,
    productNameAr: row.productNameAr,
    createdAt: row.createdAt.toISOString(),
  }));
}

function serializeVersion(row: Awaited<ReturnType<typeof insertRecipeVersion>>) {
  return {
    id: row.id,
    recipeId: row.recipeId,
    versionNumber: row.versionNumber,
    batchName: row.batchName,
    batchYield: Number(row.batchYield),
    yieldUnit: row.yieldUnit,
    notes: row.notes,
    isCurrent: row.isCurrent,
    createdByAdminId: row.createdByAdminId,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getRecipeAdmin(db: Queryable, id: string) {
  const recipe = await findRecipeById(db, id);
  if (!recipe) throw new AppError(404, 'RECIPE_NOT_FOUND', 'Recipe not found');

  const [versionRows, currentVersionRow] = await Promise.all([
    findRecipeVersions(db, id),
    findCurrentRecipeVersion(db, id),
  ]);

  const currentIngredients = currentVersionRow
    ? await findRecipeIngredientsWithSupplyItems(db, currentVersionRow.id)
    : [];

  return {
    recipe: serializeRecipe(recipe),
    versions: versionRows.map(serializeVersion),
    currentVersion: currentVersionRow ? serializeVersion(currentVersionRow) : null,
    currentIngredients: currentIngredients.map((row) => ({
      id: row.id,
      supplyItemId: row.supplyItemId,
      supplyItemName: row.supplyItemName,
      quantity: Number(row.quantity),
      unit: row.unit,
      sortOrder: row.sortOrder,
    })),
  };
}

// Never silently overwrites an old recipe (spec §11) — always a new
// version row. If isCurrent (default true), every other version of this
// recipe is un-flagged in the same transaction, so "exactly one current
// version" holds throughout, not just after the DB's partial unique index
// would catch a violation.
export async function createRecipeVersionAdmin(
  db: Db,
  recipeId: string,
  input: z.infer<typeof createRecipeVersionBodySchema>,
  adminId: string,
) {
  return db.transaction(async (tx) => {
    const recipe = await findRecipeById(tx, recipeId);
    if (!recipe) throw new AppError(404, 'RECIPE_NOT_FOUND', 'Recipe not found');

    const isCurrent = input.isCurrent ?? true;
    if (isCurrent) {
      await clearCurrentRecipeVersion(tx, recipeId);
    }

    const nextVersionNumber = (await findLatestVersionNumber(tx, recipeId)) + 1;
    const versionRow = await insertRecipeVersion(tx, {
      recipeId,
      versionNumber: nextVersionNumber,
      batchName: input.batchName ?? null,
      batchYield: String(input.batchYield),
      yieldUnit: input.yieldUnit,
      notes: input.notes ?? null,
      isCurrent,
      createdByAdminId: adminId,
    });

    await insertRecipeIngredients(
      tx,
      input.ingredients.map((ingredient, index) => ({
        recipeVersionId: versionRow.id,
        supplyItemId: ingredient.supplyItemId,
        quantity: String(ingredient.quantity),
        unit: ingredient.unit,
        sortOrder: ingredient.sortOrder ?? index,
      })),
    );

    return serializeVersion(versionRow);
  });
}

// --- Costing (framework-free costing.ts + this module's DB reads) ---

type RawRecipeCost = {
  lines: Array<{ supplyItemId: string; supplyItemName: string; quantity: number; unit: Unit; lineCostMinor: number }>;
  batchYield: number;
  yieldUnit: Unit;
  batchCostMinorRaw: number;
  unitCostMinorRaw: number;
};

// Resolves a recipe version's ingredients + their as-of-date prices, then
// hands them to costing.ts's pure calculateBatchCostMinor. Throws
// CostingError (surfaced as a 409, see getRecipeVersionCostAdmin) when any
// ingredient has no price history yet — spec §11: never fabricate a cost.
async function calculateRecipeVersionCostRaw(
  db: Queryable,
  recipeVersionId: string,
  batchYield: number,
  yieldUnit: Unit,
  asOf: Date,
): Promise<RawRecipeCost> {
  const ingredientRows = await findRecipeIngredientsWithSupplyItems(db, recipeVersionId);

  const costInputs: RecipeIngredientCostInput[] = await Promise.all(
    ingredientRows.map(async (row) => {
      const priceRow = await findLatestSupplyItemPriceAsOf(db, row.supplyItemId, asOf);
      return {
        quantity: Number(row.quantity),
        unit: row.unit as Unit,
        supplyItem: {
          supplyItemId: row.supplyItemId,
          name: row.supplyItemName,
          baseUnit: row.baseUnit as Unit,
          densityGPerMl: row.densityGPerMl === null ? null : Number(row.densityGPerMl),
        },
        price: priceRow
          ? { packQuantity: Number(priceRow.packQuantity), packUnit: priceRow.packUnit as Unit, packPriceMinor: priceRow.packPriceMinor }
          : null,
      };
    }),
  );

  const lines = costInputs.map((input) => ({
    supplyItemId: input.supplyItem.supplyItemId,
    supplyItemName: input.supplyItem.name,
    quantity: input.quantity,
    unit: input.unit,
    lineCostMinor: input.price ? input.quantity * computeUnitCostMinor(input.supplyItem, input.price, input.unit) : 0,
  }));

  const batchCostMinorRaw = calculateBatchCostMinor(costInputs);
  const unitCostMinorRaw = calculateUnitCostMinor(batchCostMinorRaw, batchYield);

  return { lines, batchYield, yieldUnit, batchCostMinorRaw, unitCostMinorRaw };
}

export async function getRecipeVersionCostAdmin(db: Queryable, recipeId: string, versionId: string) {
  const recipe = await findRecipeById(db, recipeId);
  if (!recipe) throw new AppError(404, 'RECIPE_NOT_FOUND', 'Recipe not found');

  const versions = await findRecipeVersions(db, recipeId);
  const version = versions.find((v) => v.id === versionId);
  if (!version) throw new AppError(404, 'RECIPE_VERSION_NOT_FOUND', 'Recipe version not found');

  try {
    const raw = await calculateRecipeVersionCostRaw(
      db,
      versionId,
      Number(version.batchYield),
      version.yieldUnit as Unit,
      new Date(),
    );
    return {
      recipeVersionId: versionId,
      batchYield: raw.batchYield,
      yieldUnit: raw.yieldUnit,
      lines: raw.lines,
      batchCostMinor: roundToMinor(raw.batchCostMinorRaw),
      unitCostMinor: roundToMinor(raw.unitCostMinorRaw),
    };
  } catch (error) {
    // Only a genuine "missing price data" business condition becomes a
    // 409 — anything else (a real bug, a driver error) must propagate as a
    // 500 and get logged, not be silently reclassified as "no cost yet".
    if (error instanceof CostingError) {
      throw new AppError(409, 'INCOMPLETE_COST_DATA', error.message);
    }
    throw error;
  }
}

// Packaging cost (Layer 2) for a variant, in fractional-piastre precision —
// same "never fabricate" rule: an item with no price history makes this
// throw, same as ingredient costing.
async function calculatePackagingCostRaw(db: Queryable, flavorVariantId: string, asOf: Date): Promise<number> {
  const packagingRows = await findProductPackagingItems(db, flavorVariantId);
  if (packagingRows.length === 0) return 0;

  let total = 0;
  for (const row of packagingRows) {
    const priceRow = await findLatestSupplyItemPriceAsOf(db, row.supplyItemId, asOf);
    if (!priceRow) {
      throw new AppError(409, 'INCOMPLETE_COST_DATA', `No price history for packaging item "${row.supplyItemName}"`);
    }
    const cost = computeUnitCostMinor(
      {
        supplyItemId: row.supplyItemId,
        name: row.supplyItemName,
        baseUnit: row.baseUnit as Unit,
        densityGPerMl: row.densityGPerMl === null ? null : Number(row.densityGPerMl),
      },
      { packQuantity: Number(priceRow.packQuantity), packUnit: priceRow.packUnit as Unit, packPriceMinor: priceRow.packPriceMinor },
      row.baseUnit as Unit,
    );
    total += Number(row.quantity) * cost;
  }
  return total;
}

// The one call site orders/service.ts uses at order-creation time (both
// website checkout and manual sales) — per-unit ingredient+packaging cost
// for a flavor variant, rounded to the nearest piastre exactly once, here.
// Returns null when there's no recipe, no current version, or the recipe
// can't be fully costed yet (missing a price) — costSnapshotMinor stays
// null on the order line rather than fabricating a number.
export async function getCostSnapshotForVariant(
  db: Queryable,
  flavorVariantId: string,
  asOf: Date = new Date(),
): Promise<number | null> {
  // The whole body is inside this try, deliberately (not just the cost
  // calculation) — an order must never fail to create just because ANY
  // part of the cost lookup breaks, including "does this variant even have
  // a recipe" (the common case, since most variants have none). Missing
  // price data is surfaced clearly via the admin costing endpoints
  // instead, where an unexpected error is a genuine 500, not silently
  // reclassified as "no cost yet".
  try {
    const recipe = await findRecipeByFlavorVariantId(db, flavorVariantId);
    if (!recipe) return null;

    const version = await findCurrentRecipeVersion(db, recipe.id);
    if (!version) return null;

    const raw = await calculateRecipeVersionCostRaw(
      db,
      version.id,
      Number(version.batchYield),
      version.yieldUnit as Unit,
      asOf,
    );
    const packagingCostRaw = await calculatePackagingCostRaw(db, flavorVariantId, asOf);
    return roundToMinor(raw.unitCostMinorRaw + packagingCostRaw);
  } catch {
    return null;
  }
}

// --- Product packaging items ---

function serializePackagingItem(row: {
  id: string;
  flavorVariantId: string;
  supplyItemId: string;
  quantity: string;
  sortOrder: number;
}) {
  return { ...row, quantity: Number(row.quantity) };
}

export async function createProductPackagingItemAdmin(
  db: Queryable,
  input: z.infer<typeof createProductPackagingItemBodySchema>,
) {
  const row = await insertProductPackagingItem(db, {
    flavorVariantId: input.flavorVariantId,
    supplyItemId: input.supplyItemId,
    quantity: String(input.quantity),
    sortOrder: input.sortOrder ?? 0,
  });
  return serializePackagingItem(row);
}

export async function listProductPackagingItemsAdmin(db: Queryable, flavorVariantId: string) {
  const rows = await findProductPackagingItems(db, flavorVariantId);
  return rows.map((row) => ({
    id: row.id,
    flavorVariantId,
    supplyItemId: row.supplyItemId,
    supplyItemName: row.supplyItemName,
    quantity: Number(row.quantity),
    sortOrder: row.sortOrder,
  }));
}

// --- Product margin ---

export async function getProductMarginAdmin(db: Queryable, flavorVariantId: string) {
  const variant = await findFlavorVariantForCosting(db, flavorVariantId);
  if (!variant) throw new AppError(404, 'VARIANT_NOT_FOUND', 'Flavor variant not found');

  const recipe = await findRecipeByFlavorVariantId(db, flavorVariantId);
  const version = recipe ? await findCurrentRecipeVersion(db, recipe.id) : null;

  if (!version) {
    return {
      flavorVariantId,
      nameEn: variant.nameEn,
      nameAr: variant.nameAr,
      sellingPriceMinor: variant.priceMinor,
      hasRecipe: false,
      ingredientCostMinor: null,
      packagingCostMinor: 0,
      totalCostMinor: null,
      grossProfitMinor: null,
      grossMarginBps: null,
    };
  }

  try {
    const raw = await calculateRecipeVersionCostRaw(
      db,
      version.id,
      Number(version.batchYield),
      version.yieldUnit as Unit,
      new Date(),
    );
    const ingredientCostMinor = roundToMinor(raw.unitCostMinorRaw);
    const packagingCostMinor = roundToMinor(await calculatePackagingCostRaw(db, flavorVariantId, new Date()));
    const totalCostMinor = ingredientCostMinor + packagingCostMinor;
    const grossProfitMinor = variant.priceMinor - totalCostMinor;
    const grossMarginBps =
      variant.priceMinor > 0 ? Math.round((grossProfitMinor / variant.priceMinor) * 10000) : null;

    return {
      flavorVariantId,
      nameEn: variant.nameEn,
      nameAr: variant.nameAr,
      sellingPriceMinor: variant.priceMinor,
      hasRecipe: true,
      ingredientCostMinor,
      packagingCostMinor,
      totalCostMinor,
      grossProfitMinor,
      grossMarginBps,
    };
  } catch (error) {
    // calculatePackagingCostRaw already throws AppError directly (its own
    // 409 INCOMPLETE_COST_DATA) — pass that straight through; only wrap a
    // CostingError (from ingredient costing). Anything else is a genuine
    // bug and must propagate as a 500, not be reclassified.
    if (error instanceof AppError) {
      throw error;
    }
    if (error instanceof CostingError) {
      throw new AppError(409, 'INCOMPLETE_COST_DATA', error.message);
    }
    throw error;
  }
}

// --- Product (selling) price history ---

// Called from modules/products/service.ts whenever a variant's priceMinor
// is set (create) or actually changes (update) — see products/service.ts's
// createVariantAdmin/updateVariantAdmin. Cross-module write, correct
// direction (products' service calls recipes' service, not the reverse).
export async function recordProductPriceChange(
  db: Queryable,
  flavorVariantId: string,
  priceMinor: number,
  adminId: string,
) {
  await insertProductPriceHistory(db, {
    flavorVariantId,
    priceMinor,
    recordedByAdminId: adminId,
  });
}

export async function listProductPriceHistoryAdmin(db: Queryable, flavorVariantId: string) {
  const rows = await findProductPriceHistory(db, flavorVariantId);
  return rows.map((row) => ({
    id: row.id,
    flavorVariantId: row.flavorVariantId,
    priceMinor: row.priceMinor,
    effectiveFrom: row.effectiveFrom.toISOString(),
    isPromotional: row.isPromotional,
    recordedByAdminId: row.recordedByAdminId,
    createdAt: row.createdAt.toISOString(),
  }));
}

/** Costing records tied to a variant (recipes, price history, packaging) — for the admin's delete confirmation. */
export async function countProductRecipes(db: Queryable, productId: string): Promise<number> {
  return countRecipesForProduct(db, productId);
}

export async function countVariantCostingRecords(db: Queryable, flavorVariantId: string) {
  return countVariantCostingLinks(db, flavorVariantId);
}
