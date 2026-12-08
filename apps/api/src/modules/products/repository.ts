import { and, eq, gt, inArray } from 'drizzle-orm';
import type { Db, Queryable } from '../../db/client.js';
import { categories, flavorVariants, products } from '../../db/schema/index.js';

const productColumns = {
  id: products.id,
  nameEn: products.nameEn,
  nameAr: products.nameAr,
  slug: products.slug,
  subtitleEn: products.subtitleEn,
  subtitleAr: products.subtitleAr,
  descriptionEn: products.descriptionEn,
  descriptionAr: products.descriptionAr,
  // Only toProductDetail emits these; the public list leaves them out.
  detailsEn: products.detailsEn,
  detailsAr: products.detailsAr,
  imageUrl: products.imageUrl,
  labelEn: products.labelEn,
  labelAr: products.labelAr,
  imageIsCutout: products.imageIsCutout,
  boxSurchargeMinor: products.boxSurchargeMinor,
  sauceArt: products.sauceArt,
  isBoxEligible: products.isBoxEligible,
  team: products.team,
  defaultSauceRank: products.defaultSauceRank,
  sortOrder: products.sortOrder,
  categoryId: categories.id,
  categoryNameEn: categories.nameEn,
  categoryNameAr: categories.nameAr,
  categorySlug: categories.slug,
  categoryTeam: categories.team,
} as const;

export type ProductRow = Awaited<ReturnType<typeof findActiveProducts>>['productRows'][number];
export type VariantRow = Awaited<ReturnType<typeof findActiveProducts>>['variantRows'][number];

// A product with no real-priced variant must never reach a customer, no
// matter its `status` — `priceMinor: 0` is a required-NOT-NULL placeholder
// (see db/seed.ts), not a real price, and `status` alone isn't a reliable
// gate against it being flipped to ACTIVE before pricing is finished. Enforced here at the query
// level — `> 0`, not `!== 0`, since a negative price is equally invalid —
// rather than trusted to every call site to re-check.
const hasRealPrice = gt(flavorVariants.priceMinor, 0);

export async function findActiveProducts(db: Db) {
  const productRows = await db
    .select(productColumns)
    .from(products)
    .leftJoin(categories, eq(products.categoryId, categories.id))
    .where(eq(products.status, 'ACTIVE'))
    .orderBy(products.sortOrder);

  const productIds = productRows.map((row) => row.id);
  const variantRows = productIds.length
    ? await db
        .select()
        .from(flavorVariants)
        .where(and(inArray(flavorVariants.productId, productIds), hasRealPrice))
        .orderBy(flavorVariants.sortOrder)
    : [];

  const pricedProductIds = new Set(variantRows.map((row) => row.productId));
  return {
    productRows: productRows.filter((row) => pricedProductIds.has(row.id)),
    variantRows,
  };
}

export async function findActiveProductBySlug(db: Db, slug: string) {
  const [productRow] = await db
    .select(productColumns)
    .from(products)
    .leftJoin(categories, eq(products.categoryId, categories.id))
    .where(and(eq(products.slug, slug), eq(products.status, 'ACTIVE')))
    .limit(1);

  if (!productRow) {
    return null;
  }

  const variantRows = await db
    .select()
    .from(flavorVariants)
    .where(and(eq(flavorVariants.productId, productRow.id), hasRealPrice))
    .orderBy(flavorVariants.sortOrder);

  if (variantRows.length === 0) {
    return null;
  }

  return { productRow, variantRows };
}

// --- Admin: unlike the public reads above, these are not filtered to
// ACTIVE/status-restricted rows — admins manage products in every status. ---

// Every category, for the admin product page's Category control (read-only: categories themselves have no
// editor, and their slugs still decide menu order, colours and which products are sauces).
export async function findAllCategoriesAdmin(db: Queryable) {
  return db
    .select({ id: categories.id, nameEn: categories.nameEn, nameAr: categories.nameAr, slug: categories.slug })
    .from(categories)
    .orderBy(categories.sortOrder, categories.nameEn);
}

export async function findAllProductsAdmin(db: Queryable) {
  return db.select().from(products).orderBy(products.sortOrder);
}

export async function findProductByIdAdmin(db: Queryable, id: string) {
  const [row] = await db.select().from(products).where(eq(products.id, id)).limit(1);
  return row ?? null;
}

export async function insertProduct(db: Queryable, values: typeof products.$inferInsert) {
  const [row] = await db.insert(products).values(values).returning();
  if (!row) throw new Error('Failed to insert product');
  return row;
}

export async function updateProductById(
  db: Queryable,
  id: string,
  values: Partial<typeof products.$inferInsert>,
) {
  const [row] = await db
    .update(products)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(products.id, id))
    .returning();
  return row ?? null;
}

export async function deleteProductById(db: Queryable, id: string): Promise<boolean> {
  const rows = await db.delete(products).where(eq(products.id, id)).returning({ id: products.id });
  return rows.length > 0;
}

export async function findVariantsByProductIdAdmin(db: Queryable, productId: string) {
  return db
    .select()
    .from(flavorVariants)
    .where(eq(flavorVariants.productId, productId))
    .orderBy(flavorVariants.sortOrder);
}

export async function findVariantByIdAdmin(db: Queryable, id: string) {
  const [row] = await db.select().from(flavorVariants).where(eq(flavorVariants.id, id)).limit(1);
  return row ?? null;
}

export async function insertVariant(db: Queryable, values: typeof flavorVariants.$inferInsert) {
  const [row] = await db.insert(flavorVariants).values(values).returning();
  if (!row) throw new Error('Failed to insert flavor variant');
  return row;
}

export async function updateVariantById(
  db: Queryable,
  id: string,
  values: Partial<typeof flavorVariants.$inferInsert>,
) {
  const [row] = await db
    .update(flavorVariants)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(flavorVariants.id, id))
    .returning();
  return row ?? null;
}

export async function deleteVariantById(db: Queryable, id: string): Promise<boolean> {
  const rows = await db
    .delete(flavorVariants)
    .where(eq(flavorVariants.id, id))
    .returning({ id: flavorVariants.id });
  return rows.length > 0;
}

// The OTHER variants of a variant's product that carry a real price: 0 means deleting this one leaves the product
// with no priced variant, and the storefront then hides the whole product (findActiveProducts' hasRealPrice).
export async function countOtherPricedVariants(db: Queryable, variantId: string) {
  const [variant] = await db.select({ productId: flavorVariants.productId }).from(flavorVariants).where(eq(flavorVariants.id, variantId));
  if (!variant) return null;
  const others = await db
    .select({ id: flavorVariants.id })
    .from(flavorVariants)
    .where(and(eq(flavorVariants.productId, variant.productId), hasRealPrice));
  return others.filter((row) => row.id !== variantId).length;
}
