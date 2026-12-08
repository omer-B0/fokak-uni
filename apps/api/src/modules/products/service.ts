import { SAUCE_ART_VALUES, type CategorySummary, type FlavorVariant, type ProductDetail, type ProductSummary, type SauceArt } from '@fokak/shared';
import type { Db, Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { recordProductPriceChange } from '../recipes/service.js';
import type { ProductRow, VariantRow } from './repository.js';
import {
  deleteProductById,
  deleteVariantById,
  findActiveProductBySlug,
  findActiveProducts,
  findAllCategoriesAdmin,
  findAllProductsAdmin,
  findProductByIdAdmin,
  findVariantByIdAdmin,
  findVariantsByProductIdAdmin,
  insertProduct,
  insertVariant,
  updateProductById,
  updateVariantById,
} from './repository.js';
import type {
  createProductBodySchema,
  createVariantBodySchema,
  updateProductBodySchema,
  updateVariantBodySchema,
} from './adminSchemas.js';
import type { z } from 'zod';

function toCategorySummary(row: ProductRow): CategorySummary | null {
  if (!row.categoryId || !row.categoryNameEn || !row.categoryNameAr || !row.categorySlug) {
    return null;
  }
  return {
    id: row.categoryId,
    nameEn: row.categoryNameEn,
    nameAr: row.categoryNameAr,
    slug: row.categorySlug,
  };
}

function toFlavorVariant(row: VariantRow): FlavorVariant {
  return {
    id: row.id,
    nameEn: row.nameEn,
    nameAr: row.nameAr,
    slug: row.slug,
    priceMinor: row.priceMinor,
    status: row.status,
    includedSauceCups: row.includedSauceCups,
  };
}

// The column is plain text; anything that is not a known drawing (hand-edited in the database) reads as unset.
function toSauceArt(value: string | null): SauceArt | null {
  return value !== null && (SAUCE_ART_VALUES as readonly string[]).includes(value) ? (value as SauceArt) : null;
}

export function toProductSummary(row: ProductRow, variantRows: VariantRow[]): ProductSummary {
  return {
    id: row.id,
    nameEn: row.nameEn,
    nameAr: row.nameAr,
    slug: row.slug,
    subtitleEn: row.subtitleEn,
    subtitleAr: row.subtitleAr,
    // The tagline moved onto the summary shape so catalog tiles can show it
    // without a per-tile detail fetch — see the note on the same fields in
    // packages/shared/src/contracts/products.ts.
    descriptionEn: row.descriptionEn,
    descriptionAr: row.descriptionAr,
    imageUrl: row.imageUrl,
    // The corner label and the cutout flag are card decoration, so they ride on the summary.
    // Both ship empty/false: nothing in code, seed or migration writes them.
    labelEn: row.labelEn,
    labelAr: row.labelAr,
    imageIsCutout: row.imageIsCutout,
    isBoxEligible: row.isBoxEligible,
    boxSurchargeMinor: row.boxSurchargeMinor,
    sauceArt: toSauceArt(row.sauceArt),
    team: row.team ?? row.categoryTeam ?? null,
    defaultSauceRank: row.defaultSauceRank,
    category: toCategorySummary(row),
    variants: variantRows.filter((variant) => variant.productId === row.id).map(toFlavorVariant),
  };
}

export function toProductDetail(row: ProductRow, variantRows: VariantRow[]): ProductDetail {
  return {
    ...toProductSummary(row, variantRows),
    // The fuller "what is it" text. Null until an admin writes it; never populated by code.
    detailsEn: row.detailsEn,
    detailsAr: row.detailsAr,
  };
}

export async function listProducts(db: Db): Promise<ProductSummary[]> {
  const { productRows, variantRows } = await findActiveProducts(db);
  return productRows.map((row) => toProductSummary(row, variantRows));
}

export async function getProductBySlug(db: Db, slug: string): Promise<ProductDetail | null> {
  const result = await findActiveProductBySlug(db, slug);
  if (!result) {
    return null;
  }
  return toProductDetail(result.productRow, result.variantRows);
}

// --- Admin ---

function serializeProduct(row: Awaited<ReturnType<typeof insertProduct>>) {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

function serializeVariant(row: Awaited<ReturnType<typeof insertVariant>>) {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export async function listProductsAdmin(db: Queryable) {
  const rows = await findAllProductsAdmin(db);
  return rows.map(serializeProduct);
}

export async function getProductAdmin(db: Queryable, id: string) {
  const product = await findProductByIdAdmin(db, id);
  if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  const variants = await findVariantsByProductIdAdmin(db, id);
  return {
    product: serializeProduct(product),
    variants: variants.map(serializeVariant),
  };
}

export async function createProductAdmin(db: Queryable, input: z.infer<typeof createProductBodySchema>) {
  const row = await insertProduct(db, {
    categoryId: input.categoryId ?? null,
    nameEn: input.nameEn,
    nameAr: input.nameAr,
    slug: input.slug,
    subtitleEn: input.subtitleEn ?? null,
    subtitleAr: input.subtitleAr ?? null,
    descriptionEn: input.descriptionEn ?? null,
    descriptionAr: input.descriptionAr ?? null,
    detailsEn: input.detailsEn ?? null,
    detailsAr: input.detailsAr ?? null,
    imageUrl: input.imageUrl ?? null,
    labelEn: input.labelEn ?? null,
    labelAr: input.labelAr ?? null,
    imageIsCutout: input.imageIsCutout,
    boxSurchargeMinor: input.boxSurchargeMinor,
    sauceArt: input.sauceArt ?? null,
    status: input.status,
    isBoxEligible: input.isBoxEligible,
    team: input.team ?? null,
    defaultSauceRank: input.defaultSauceRank ?? null,
    sortOrder: input.sortOrder,
  });
  return serializeProduct(row);
}

export async function listCategoriesAdmin(db: Queryable) {
  return findAllCategoriesAdmin(db);
}

export async function updateProductAdmin(
  db: Queryable,
  id: string,
  input: z.infer<typeof updateProductBodySchema>,
) {
  const row = await updateProductById(db, id, input);
  if (!row) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  return serializeProduct(row);
}

export async function deleteProductAdmin(db: Queryable, id: string) {
  const deleted = await deleteProductById(db, id);
  if (!deleted) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
}

// Wrapped in a transaction (FOKAK OS Phase B) so the variant insert and its
// initial product_price_history row (recipes/service.ts's
// recordProductPriceChange — flavor_variants.priceMinor had no history at
// all before this phase) land atomically.
export async function createVariantAdmin(
  db: Db,
  productId: string,
  input: z.infer<typeof createVariantBodySchema>,
  actingAdminId: string,
) {
  return db.transaction(async (tx) => {
    const product = await findProductByIdAdmin(tx, productId);
    if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');

    const row = await insertVariant(tx, {
      productId,
      nameEn: input.nameEn,
      nameAr: input.nameAr,
      slug: input.slug,
      priceMinor: input.priceMinor,
      status: input.status,
      includedSauceCups: input.includedSauceCups,
      sortOrder: input.sortOrder,
    });
    await recordProductPriceChange(tx, row.id, row.priceMinor, actingAdminId);
    return serializeVariant(row);
  });
}

// FOKAK OS Phase B: records a product_price_history row whenever
// priceMinor actually changes (not on every unrelated field edit) — same
// transaction as the update, so the two can never land inconsistently.
export async function updateVariantAdmin(
  db: Db,
  id: string,
  input: z.infer<typeof updateVariantBodySchema>,
  actingAdminId: string,
) {
  return db.transaction(async (tx) => {
    const before = await findVariantByIdAdmin(tx, id);
    if (!before) throw new AppError(404, 'VARIANT_NOT_FOUND', 'Flavor variant not found');

    const row = await updateVariantById(tx, id, input);
    if (!row) throw new Error(`Failed to update variant ${id}`);

    if (input.priceMinor !== undefined && input.priceMinor !== before.priceMinor) {
      await recordProductPriceChange(tx, id, input.priceMinor, actingAdminId);
    }
    return serializeVariant(row);
  });
}

export async function deleteVariantAdmin(db: Queryable, id: string) {
  const deleted = await deleteVariantById(db, id);
  if (!deleted) throw new AppError(404, 'VARIANT_NOT_FOUND', 'Flavor variant not found');
}

// The "fast sold-out toggle" from the project's design notes §8 Phase 4 — a single-field
// update with no other product/variant editing overhead.
export async function setVariantStatusAdmin(
  db: Queryable,
  id: string,
  status: 'AVAILABLE' | 'SOLD_OUT',
) {
  const row = await updateVariantById(db, id, { status });
  if (!row) throw new AppError(404, 'VARIANT_NOT_FOUND', 'Flavor variant not found');
  return serializeVariant(row);
}

export async function getVariantAdmin(db: Queryable, id: string) {
  const row = await findVariantByIdAdmin(db, id);
  if (!row) throw new AppError(404, 'VARIANT_NOT_FOUND', 'Flavor variant not found');
  return serializeVariant(row);
}
