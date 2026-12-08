import type { Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { countVariantStockMovements } from '../inventory/service.js';
import { countVariantOrderLines } from '../orders/service.js';
import { countProductRecipes, countVariantCostingRecords } from '../recipes/service.js';
import { countOtherPricedVariants, findProductByIdAdmin, findVariantsByProductIdAdmin } from './repository.js';
import { deleteProductAdmin } from './service.js';

// What deleting one flavor variant would affect, so the admin's confirmation can say so concretely instead of a
// generic "are you sure?". Its own file, not products/service.ts, on purpose: inventory/service.ts already imports
// products/service.ts, and importing the other way would add an import cycle.
export interface VariantDeleteImpact {
  /** Past order lines and box contents that name it. They keep their own snapshot; only the link is cleared. */
  orderLines: number;
  /** Recipes costed against it. They are kept, but unlinked from any sellable item. */
  recipes: number;
  /** Selling-price history rows. Deleted with it. */
  priceHistory: number;
  /** Packaging lines in its costing. Deleted with it. */
  packagingItems: number;
  /** Stock movements recorded against it. Kept (the ledger is append-only) but pointing at a removed item. */
  stockMovements: number;
  /** True when no other variant of the product has a price: the whole product then disappears from the menu. */
  removesProductFromMenu: boolean;
}

export async function getVariantDeleteImpact(db: Queryable, variantId: string): Promise<VariantDeleteImpact> {
  const otherPriced = await countOtherPricedVariants(db, variantId);
  if (otherPriced === null) throw new AppError(404, 'VARIANT_NOT_FOUND', 'Variant not found');
  const [orderLines, costing, stockMovements] = await Promise.all([
    countVariantOrderLines(db, variantId),
    countVariantCostingRecords(db, variantId),
    countVariantStockMovements(db, variantId),
  ]);
  return { orderLines, ...costing, stockMovements, removesProductFromMenu: otherPriced === 0 };
}

// --- Deleting a whole product (2026-09-29) ---------------------------------------------------------------------
//
// What happened before: in the admin, EVERY product delete failed with "The request could not be understood" (the
// client's JSON header on a bodiless DELETE, fixed in the web clients). Past that, a product with a costing recipe
// hit recipes.product_id's ON DELETE RESTRICT and came back as a raw 500 "Something went wrong"; a product with past
// orders or stock movements DELETED silently, clearing its orders' links and orphaning its stock ledger.
//
// The rule now, without touching a constraint and with no cascade or force: a product with ANY history — orders,
// stock or costing — is not deleted; the API says which, and archiving is the way to take it off the menu. A product
// with none is deleted, and the confirmation says what goes with it.
export interface ProductDeleteImpact {
  /** History that blocks the delete. */
  orderLines: number;
  stockMovements: number;
  recipes: number;
  /** What a delete would remove with it, when it is allowed. */
  variants: number;
  priceHistory: number;
  packagingItems: number;
  deletable: boolean;
}

export async function getProductDeleteImpact(db: Queryable, productId: string): Promise<ProductDeleteImpact> {
  const product = await findProductByIdAdmin(db, productId);
  if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  const variants = await findVariantsByProductIdAdmin(db, productId);
  let orderLines = 0;
  let stockMovements = 0;
  let variantRecipes = 0;
  let priceHistory = 0;
  let packagingItems = 0;
  for (const variant of variants) {
    const [lines, costing, stock] = await Promise.all([
      countVariantOrderLines(db, variant.id),
      countVariantCostingRecords(db, variant.id),
      countVariantStockMovements(db, variant.id),
    ]);
    orderLines += lines;
    stockMovements += stock;
    variantRecipes += costing.recipes;
    priceHistory += costing.priceHistory;
    packagingItems += costing.packagingItems;
  }
  // A recipe is attached to the product and optionally to one variant; count each recipe once.
  const recipes = Math.max(await countProductRecipes(db, productId), variantRecipes);
  return {
    orderLines,
    stockMovements,
    recipes,
    variants: variants.length,
    priceHistory,
    packagingItems,
    deletable: orderLines === 0 && stockMovements === 0 && recipes === 0,
  };
}

export async function deleteProductIfNoHistory(db: Queryable, productId: string): Promise<void> {
  const impact = await getProductDeleteImpact(db, productId);
  if (!impact.deletable) {
    throw new AppError(409, 'PRODUCT_HAS_HISTORY', 'This product has history and cannot be deleted — archive it instead', {
      orderLines: impact.orderLines,
      stockMovements: impact.stockMovements,
      recipes: impact.recipes,
    });
  }
  await deleteProductAdmin(db, productId);
}
