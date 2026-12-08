import { eq, inArray } from 'drizzle-orm';
import type { Db, Queryable } from '../../db/client.js';
import { boxSizes, flavorVariants, products } from '../../db/schema/index.js';

export async function findActiveBoxSizes(db: Db) {
  return db.select().from(boxSizes).where(eq(boxSizes.isActive, true)).orderBy(boxSizes.capacity);
}

export async function findBoxSizeById(db: Db, id: string) {
  const [row] = await db
    .select()
    .from(boxSizes)
    .where(eq(boxSizes.id, id))
    .limit(1);
  return row ?? null;
}

// --- Admin ---

export async function findAllBoxSizesAdmin(db: Queryable) {
  return db.select().from(boxSizes).orderBy(boxSizes.capacity);
}

export async function insertBoxSize(db: Queryable, values: typeof boxSizes.$inferInsert) {
  const [row] = await db.insert(boxSizes).values(values).returning();
  if (!row) throw new Error('Failed to insert box size');
  return row;
}

export async function updateBoxSizeById(
  db: Queryable,
  id: string,
  values: Partial<typeof boxSizes.$inferInsert>,
) {
  const [row] = await db
    .update(boxSizes)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(boxSizes.id, id))
    .returning();
  return row ?? null;
}

export async function deleteBoxSizeById(db: Queryable, id: string): Promise<boolean> {
  const rows = await db.delete(boxSizes).where(eq(boxSizes.id, id)).returning({ id: boxSizes.id });
  return rows.length > 0;
}

export async function findVariantsForBoxValidation(db: Db, flavorVariantIds: string[]) {
  if (flavorVariantIds.length === 0) return [];
  return db
    .select({
      id: flavorVariants.id,
      status: flavorVariants.status,
      isBoxEligible: products.isBoxEligible,
      boxSurchargeMinor: products.boxSurchargeMinor,
    })
    .from(flavorVariants)
    .innerJoin(products, eq(flavorVariants.productId, products.id))
    .where(inArray(flavorVariants.id, flavorVariantIds));
}
