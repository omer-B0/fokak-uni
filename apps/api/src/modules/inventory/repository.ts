import { and, desc, eq, sql } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import { inventoryMovements, stockTransfers, wasteRecords } from '../../db/schema/index.js';

export async function insertMovement(db: Queryable, values: typeof inventoryMovements.$inferInsert) {
  const [row] = await db.insert(inventoryMovements).values(values).returning();
  if (!row) throw new Error('Failed to insert inventory movement');
  return row;
}

export async function findMovementsForLocation(db: Queryable, locationId: string) {
  return db
    .select()
    .from(inventoryMovements)
    .where(eq(inventoryMovements.locationId, locationId))
    .orderBy(desc(inventoryMovements.occurredAt));
}

// Current on-hand quantity for one (location, stockable) pair — always
// derived by summing the append-only ledger, never a cached column.
export async function findOnHandQuantity(
  db: Queryable,
  locationId: string,
  stockableType: typeof inventoryMovements.$inferInsert.stockableType,
  stockableId: string,
): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${inventoryMovements.quantityDelta}), 0)` })
    .from(inventoryMovements)
    .where(
      and(
        eq(inventoryMovements.locationId, locationId),
        eq(inventoryMovements.stockableType, stockableType),
        eq(inventoryMovements.stockableId, stockableId),
      ),
    );
  return Number(row?.total ?? 0);
}

// Every (stockableType, stockableId) this location has ever had a movement
// for, with its current on-hand quantity — the "current on-hand quantities
// per location" view. Names are resolved by the service layer (this stays
// a plain group-by, no cross-table join here since stockableId is
// polymorphic across two different tables).
export async function findStockLevelsForLocation(db: Queryable, locationId: string) {
  return db
    .select({
      stockableType: inventoryMovements.stockableType,
      stockableId: inventoryMovements.stockableId,
      quantityOnHand: sql<string>`sum(${inventoryMovements.quantityDelta})`,
    })
    .from(inventoryMovements)
    .where(eq(inventoryMovements.locationId, locationId))
    .groupBy(inventoryMovements.stockableType, inventoryMovements.stockableId);
}

export async function insertStockTransfer(db: Queryable, values: typeof stockTransfers.$inferInsert) {
  const [row] = await db.insert(stockTransfers).values(values).returning();
  if (!row) throw new Error('Failed to insert stock transfer');
  return row;
}

export async function findStockTransfers(db: Queryable) {
  return db.select().from(stockTransfers).orderBy(desc(stockTransfers.sentAt));
}

export async function insertWasteRecord(db: Queryable, values: typeof wasteRecords.$inferInsert) {
  const [row] = await db.insert(wasteRecords).values(values).returning();
  if (!row) throw new Error('Failed to insert waste record');
  return row;
}

export async function findWasteRecords(db: Queryable) {
  return db.select().from(wasteRecords).orderBy(desc(wasteRecords.createdAt));
}

// Stock movements recorded against a flavor variant, for the admin's delete confirmation. The ledger is append-only
// and keyed polymorphically (no foreign key), so these rows stay after a delete, pointing at an item that is gone.
export async function countMovementsForFlavorVariant(db: Queryable, flavorVariantId: string) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(inventoryMovements)
    .where(and(eq(inventoryMovements.stockableType, 'FLAVOR_VARIANT'), eq(inventoryMovements.stockableId, flavorVariantId)));
  return row?.n ?? 0;
}
