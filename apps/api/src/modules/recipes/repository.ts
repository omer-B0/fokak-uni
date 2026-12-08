import { and, desc, eq, lte, sql } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import {
  flavorVariants,
  productPackagingItems,
  productPriceHistory,
  products,
  recipeIngredients,
  recipeVersions,
  recipes,
  supplyItemPriceHistory,
  supplyItems,
} from '../../db/schema/index.js';

// --- Recipes ---

export async function insertRecipe(db: Queryable, values: typeof recipes.$inferInsert) {
  const [row] = await db.insert(recipes).values(values).returning();
  if (!row) throw new Error('Failed to insert recipe');
  return row;
}

export async function findRecipes(db: Queryable) {
  return db
    .select({
      id: recipes.id,
      productId: recipes.productId,
      flavorVariantId: recipes.flavorVariantId,
      name: recipes.name,
      createdAt: recipes.createdAt,
      productNameEn: products.nameEn,
      productNameAr: products.nameAr,
    })
    .from(recipes)
    .innerJoin(products, eq(recipes.productId, products.id))
    .orderBy(recipes.name);
}

export async function findRecipeById(db: Queryable, id: string) {
  const [row] = await db.select().from(recipes).where(eq(recipes.id, id)).limit(1);
  return row ?? null;
}

export async function findRecipeByFlavorVariantId(db: Queryable, flavorVariantId: string) {
  const [row] = await db.select().from(recipes).where(eq(recipes.flavorVariantId, flavorVariantId)).limit(1);
  return row ?? null;
}

// --- Recipe versions ---

export async function insertRecipeVersion(db: Queryable, values: typeof recipeVersions.$inferInsert) {
  const [row] = await db.insert(recipeVersions).values(values).returning();
  if (!row) throw new Error('Failed to insert recipe version');
  return row;
}

export async function findRecipeVersions(db: Queryable, recipeId: string) {
  return db
    .select()
    .from(recipeVersions)
    .where(eq(recipeVersions.recipeId, recipeId))
    .orderBy(desc(recipeVersions.versionNumber));
}

export async function findCurrentRecipeVersion(db: Queryable, recipeId: string) {
  const [row] = await db
    .select()
    .from(recipeVersions)
    .where(and(eq(recipeVersions.recipeId, recipeId), eq(recipeVersions.isCurrent, true)))
    .limit(1);
  return row ?? null;
}

export async function findLatestVersionNumber(db: Queryable, recipeId: string): Promise<number> {
  const [row] = await db
    .select({ max: sql<number>`coalesce(max(${recipeVersions.versionNumber}), 0)::int` })
    .from(recipeVersions)
    .where(eq(recipeVersions.recipeId, recipeId));
  return row?.max ?? 0;
}

// Un-flags every other version of this recipe as current — called inside
// the same transaction as setting the new one, so "only one current
// version" never has a window where it's violated in application logic
// even though the DB's partial unique index is the real backstop.
export async function clearCurrentRecipeVersion(db: Queryable, recipeId: string) {
  await db
    .update(recipeVersions)
    .set({ isCurrent: false })
    .where(and(eq(recipeVersions.recipeId, recipeId), eq(recipeVersions.isCurrent, true)));
}

// --- Recipe ingredients ---

export async function insertRecipeIngredients(db: Queryable, values: (typeof recipeIngredients.$inferInsert)[]) {
  if (values.length === 0) return [];
  return db.insert(recipeIngredients).values(values).returning();
}

// Joins recipe_ingredients -> supply_items directly (read-only convenience
// join, mirroring orders/repository.ts's findVariantsForPricing joining
// flavorVariants+products directly) rather than round-tripping through
// modules/supply's service layer for what's fundamentally one cohesive
// read. Price history (a separate, per-ingredient lookup — "latest as of a
// date" isn't a plain join) is still resolved via a batched per-item call.
export async function findRecipeIngredientsWithSupplyItems(db: Queryable, recipeVersionId: string) {
  return db
    .select({
      id: recipeIngredients.id,
      quantity: recipeIngredients.quantity,
      unit: recipeIngredients.unit,
      sortOrder: recipeIngredients.sortOrder,
      supplyItemId: supplyItems.id,
      supplyItemName: supplyItems.name,
      baseUnit: supplyItems.baseUnit,
      densityGPerMl: supplyItems.densityGPerMl,
    })
    .from(recipeIngredients)
    .innerJoin(supplyItems, eq(recipeIngredients.supplyItemId, supplyItems.id))
    .where(eq(recipeIngredients.recipeVersionId, recipeVersionId))
    .orderBy(recipeIngredients.sortOrder);
}

// The latest supply-item price effective at or before `asOf` — same
// pragmatic direct-join precedent as above; owned in schema terms by
// modules/supply, read here for costing composition.
export async function findLatestSupplyItemPriceAsOf(db: Queryable, supplyItemId: string, asOf: Date) {
  const [row] = await db
    .select()
    .from(supplyItemPriceHistory)
    .where(and(eq(supplyItemPriceHistory.supplyItemId, supplyItemId), lte(supplyItemPriceHistory.effectiveFrom, asOf)))
    .orderBy(desc(supplyItemPriceHistory.effectiveFrom))
    .limit(1);
  return row ?? null;
}

// --- Product packaging items (Layer 2 costing) ---

export async function insertProductPackagingItem(db: Queryable, values: typeof productPackagingItems.$inferInsert) {
  const [row] = await db.insert(productPackagingItems).values(values).returning();
  if (!row) throw new Error('Failed to insert product packaging item');
  return row;
}

export async function findProductPackagingItems(db: Queryable, flavorVariantId: string) {
  return db
    .select({
      id: productPackagingItems.id,
      quantity: productPackagingItems.quantity,
      sortOrder: productPackagingItems.sortOrder,
      supplyItemId: supplyItems.id,
      supplyItemName: supplyItems.name,
      baseUnit: supplyItems.baseUnit,
      densityGPerMl: supplyItems.densityGPerMl,
    })
    .from(productPackagingItems)
    .innerJoin(supplyItems, eq(productPackagingItems.supplyItemId, supplyItems.id))
    .where(eq(productPackagingItems.flavorVariantId, flavorVariantId))
    .orderBy(productPackagingItems.sortOrder);
}

// --- Product (selling) price history ---

export async function insertProductPriceHistory(db: Queryable, values: typeof productPriceHistory.$inferInsert) {
  const [row] = await db.insert(productPriceHistory).values(values).returning();
  if (!row) throw new Error('Failed to insert product price history row');
  return row;
}

export async function findProductPriceHistory(db: Queryable, flavorVariantId: string) {
  return db
    .select()
    .from(productPriceHistory)
    .where(eq(productPriceHistory.flavorVariantId, flavorVariantId))
    .orderBy(desc(productPriceHistory.effectiveFrom));
}

// Direct read of flavorVariants for the fields costing/margin needs
// (sellingPrice, names) — same pragmatic cross-module join precedent noted
// above; flavorVariants stays owned (writes, CRUD) by modules/products.
export async function findFlavorVariantForCosting(db: Queryable, flavorVariantId: string) {
  const [row] = await db
    .select({
      id: flavorVariants.id,
      nameEn: flavorVariants.nameEn,
      nameAr: flavorVariants.nameAr,
      priceMinor: flavorVariants.priceMinor,
      productId: flavorVariants.productId,
    })
    .from(flavorVariants)
    .where(eq(flavorVariants.id, flavorVariantId))
    .limit(1);
  return row ?? null;
}

// What deleting a flavor variant would take with it on the costing side, for the admin's delete confirmation:
// recipes linked to it (unlinked, not deleted), its selling-price history and packaging lines (both deleted with it).
/** Recipes costed for a product (recipes.product_id is ON DELETE RESTRICT: a product with one cannot be deleted). */
export async function countRecipesForProduct(db: Queryable, productId: string): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(recipes).where(eq(recipes.productId, productId));
  return row?.n ?? 0;
}

export async function countVariantCostingLinks(db: Queryable, flavorVariantId: string) {
  const count = async (query: Promise<Array<{ n: number }>>) => (await query)[0]?.n ?? 0;
  const n = sql<number>`count(*)::int`;
  return {
    recipes: await count(db.select({ n }).from(recipes).where(eq(recipes.flavorVariantId, flavorVariantId))),
    priceHistory: await count(db.select({ n }).from(productPriceHistory).where(eq(productPriceHistory.flavorVariantId, flavorVariantId))),
    packagingItems: await count(db.select({ n }).from(productPackagingItems).where(eq(productPackagingItems.flavorVariantId, flavorVariantId))),
  };
}
