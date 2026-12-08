import { and, desc, eq, lte, sql } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import { setLockTimeout } from '../../lib/locks.js';
import {
  supplierInvoices,
  supplierItems,
  supplierPayments,
  suppliers,
  supplyItemPriceHistory,
  supplyItems,
} from '../../db/schema/index.js';

// --- Supply items (ingredients/packaging/consumables) ---

export async function insertSupplyItem(db: Queryable, values: typeof supplyItems.$inferInsert) {
  const [row] = await db.insert(supplyItems).values(values).returning();
  if (!row) throw new Error('Failed to insert supply item');
  return row;
}

export async function findSupplyItems(db: Queryable, itemType?: typeof supplyItems.$inferInsert.itemType) {
  return db
    .select()
    .from(supplyItems)
    .where(itemType ? eq(supplyItems.itemType, itemType) : undefined)
    .orderBy(supplyItems.name);
}

export async function findSupplyItemById(db: Queryable, id: string) {
  const [row] = await db.select().from(supplyItems).where(eq(supplyItems.id, id)).limit(1);
  return row ?? null;
}

export async function updateSupplyItemById(
  db: Queryable,
  id: string,
  values: Partial<typeof supplyItems.$inferInsert>,
) {
  const [row] = await db.update(supplyItems).set(values).where(eq(supplyItems.id, id)).returning();
  return row ?? null;
}

// --- Price history (append-only) ---

export async function insertSupplyItemPrice(db: Queryable, values: typeof supplyItemPriceHistory.$inferInsert) {
  const [row] = await db.insert(supplyItemPriceHistory).values(values).returning();
  if (!row) throw new Error('Failed to insert supply item price history row');
  return row;
}

export async function findPriceHistoryForItem(db: Queryable, supplyItemId: string) {
  return db
    .select()
    .from(supplyItemPriceHistory)
    .where(eq(supplyItemPriceHistory.supplyItemId, supplyItemId))
    .orderBy(desc(supplyItemPriceHistory.effectiveFrom));
}

// The latest price effective at or before `asOf` — costing always derives
// from this, never a cached "current cost" column (spec §11: calculate
// dynamically). Supports a future offline-POS sync computing cost as of a
// past sale time, not just "right now" (every Phase B call site passes
// `new Date()`).
export async function findLatestPriceAsOf(db: Queryable, supplyItemId: string, asOf: Date) {
  const [row] = await db
    .select()
    .from(supplyItemPriceHistory)
    .where(and(eq(supplyItemPriceHistory.supplyItemId, supplyItemId), lte(supplyItemPriceHistory.effectiveFrom, asOf)))
    .orderBy(desc(supplyItemPriceHistory.effectiveFrom))
    .limit(1);
  return row ?? null;
}

// --- Suppliers ---

export async function insertSupplier(db: Queryable, values: typeof suppliers.$inferInsert) {
  const [row] = await db.insert(suppliers).values(values).returning();
  if (!row) throw new Error('Failed to insert supplier');
  return row;
}

export async function findSuppliers(db: Queryable) {
  return db.select().from(suppliers).orderBy(suppliers.name);
}

export async function findSupplierById(db: Queryable, id: string) {
  const [row] = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
  return row ?? null;
}

export async function updateSupplierById(db: Queryable, id: string, values: Partial<typeof suppliers.$inferInsert>) {
  const [row] = await db.update(suppliers).set(values).where(eq(suppliers.id, id)).returning();
  return row ?? null;
}

// --- Supplier <-> item relationships ---

export async function insertSupplierItem(db: Queryable, values: typeof supplierItems.$inferInsert) {
  const [row] = await db.insert(supplierItems).values(values).returning();
  if (!row) throw new Error('Failed to insert supplier item link');
  return row;
}

export async function findSupplierItems(db: Queryable, filters: { supplierId?: string; supplyItemId?: string }) {
  const conditions = [];
  if (filters.supplierId) conditions.push(eq(supplierItems.supplierId, filters.supplierId));
  if (filters.supplyItemId) conditions.push(eq(supplierItems.supplyItemId, filters.supplyItemId));
  return db
    .select()
    .from(supplierItems)
    .where(conditions.length ? and(...conditions) : undefined);
}

// --- Accounts payable ledger ---

export async function insertSupplierInvoice(db: Queryable, values: typeof supplierInvoices.$inferInsert) {
  const [row] = await db.insert(supplierInvoices).values(values).returning();
  if (!row) throw new Error('Failed to insert supplier invoice');
  return row;
}

// Reads the invoice AND row-locks it for the rest of the transaction (bounded by lib/locks.ts). Recording a payment
// inserts, sums and writes the status; two at once used to each sum without the other's row, and the last to commit
// wrote a stale status — the same race the order collections had. Always call inside a transaction.
export async function lockSupplierInvoiceById(tx: Queryable, id: string) {
  await setLockTimeout(tx);
  const [row] = await tx.select().from(supplierInvoices).where(eq(supplierInvoices.id, id)).limit(1).for('no key update');
  return row ?? null;
}

export async function findSupplierInvoices(db: Queryable, supplierId: string) {
  return db
    .select()
    .from(supplierInvoices)
    .where(eq(supplierInvoices.supplierId, supplierId))
    .orderBy(desc(supplierInvoices.createdAt));
}

export async function updateSupplierInvoiceStatus(
  db: Queryable,
  id: string,
  status: typeof supplierInvoices.$inferInsert.status,
) {
  const [row] = await db.update(supplierInvoices).set({ status }).where(eq(supplierInvoices.id, id)).returning();
  return row ?? null;
}

export async function insertSupplierPayment(db: Queryable, values: typeof supplierPayments.$inferInsert) {
  const [row] = await db.insert(supplierPayments).values(values).returning();
  if (!row) throw new Error('Failed to insert supplier payment');
  return row;
}

export async function findSupplierPaymentsForInvoice(db: Queryable, supplierInvoiceId: string) {
  return db
    .select()
    .from(supplierPayments)
    .where(eq(supplierPayments.supplierInvoiceId, supplierInvoiceId))
    .orderBy(desc(supplierPayments.date));
}

export async function sumPaymentsForInvoice(db: Queryable, supplierInvoiceId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${supplierPayments.amountMinor}), 0)::int` })
    .from(supplierPayments)
    .where(eq(supplierPayments.supplierInvoiceId, supplierInvoiceId));
  return row?.total ?? 0;
}

// AP balance for one supplier: sum of non-VOID invoices minus sum of all
// payments against them — computed live, never cached, same "derive don't
// cache" rule as Phase A's collections sums.
export async function findSupplierApBalance(db: Queryable, supplierId: string) {
  const [invoiceTotals] = await db
    .select({ total: sql<number>`coalesce(sum(${supplierInvoices.amountMinor}), 0)::int` })
    .from(supplierInvoices)
    .where(and(eq(supplierInvoices.supplierId, supplierId), sql`${supplierInvoices.status} != 'VOID'`));

  const [paymentTotals] = await db
    .select({ total: sql<number>`coalesce(sum(${supplierPayments.amountMinor}), 0)::int` })
    .from(supplierPayments)
    .innerJoin(supplierInvoices, eq(supplierPayments.supplierInvoiceId, supplierInvoices.id))
    .where(and(eq(supplierInvoices.supplierId, supplierId), sql`${supplierInvoices.status} != 'VOID'`));

  const invoicedMinor = invoiceTotals?.total ?? 0;
  const paidMinor = paymentTotals?.total ?? 0;
  return { invoicedMinor, paidMinor, balanceMinor: invoicedMinor - paidMinor };
}
