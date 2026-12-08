import { and, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { PgInsertValue } from 'drizzle-orm/pg-core';
import type { Queryable } from '../../db/client.js';
import { PAID_FROM_POT } from '../../lib/potExpense.js';
import { fromShopDate, shopDateLabel, throughShopDate } from '../../lib/shop-time.js';
import {
  collections,
  expenseCategories,
  expenses,
  fundingEntries,
  partnerReimbursements,
  partners,
  reconciliations,
} from '../../db/schema/index.js';

// --- Funding ---

export async function insertFundingEntry(db: Queryable, values: PgInsertValue<typeof fundingEntries>) {
  const [row] = await db.insert(fundingEntries).values(values).returning();
  if (!row) throw new Error('Failed to insert funding entry');
  return row;
}

export async function findFundingEntries(db: Queryable) {
  return db.select().from(fundingEntries).orderBy(desc(fundingEntries.date));
}

export async function findFundingEntryById(db: Queryable, id: string) {
  const [row] = await db.select().from(fundingEntries).where(eq(fundingEntries.id, id)).limit(1);
  return row ?? null;
}

export async function voidFundingEntryById(db: Queryable, id: string, voidedByAdminId: string, voidReason: string) {
  const [row] = await db
    .update(fundingEntries)
    .set({ voidedAt: new Date(), voidedByAdminId, voidReason })
    .where(eq(fundingEntries.id, id))
    .returning();
  return row ?? null;
}

export async function sumActiveFunding(db: Queryable): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${fundingEntries.amountMinor}), 0)::int` })
    .from(fundingEntries)
    .where(isNull(fundingEntries.voidedAt));
  return row?.total ?? 0;
}

// --- Expense categories ---

export async function insertExpenseCategory(db: Queryable, values: typeof expenseCategories.$inferInsert) {
  const [row] = await db.insert(expenseCategories).values(values).returning();
  if (!row) throw new Error('Failed to insert expense category');
  return row;
}

export async function findExpenseCategories(db: Queryable) {
  return db.select().from(expenseCategories).orderBy(expenseCategories.name);
}

export async function findExpenseCategoryById(db: Queryable, id: string) {
  const [row] = await db.select().from(expenseCategories).where(eq(expenseCategories.id, id)).limit(1);
  return row ?? null;
}

export async function updateExpenseCategoryById(
  db: Queryable,
  id: string,
  values: Partial<typeof expenseCategories.$inferInsert>,
) {
  const [row] = await db.update(expenseCategories).set(values).where(eq(expenseCategories.id, id)).returning();
  return row ?? null;
}

// --- Expenses ---

// PgInsertValue, not $inferInsert: it also accepts a SQL expression per column (a Cairo date's midnight, shopDateInstant).
export async function insertExpense(db: Queryable, values: PgInsertValue<typeof expenses>) {
  const [row] = await db.insert(expenses).values(values).returning();
  if (!row) throw new Error('Failed to insert expense');
  return row;
}

export type ExpenseFilters = {
  categoryId?: string;
  supplier?: string;
  paymentMethod?: typeof expenses.$inferInsert.paymentMethod;
  locationId?: string;
  // 'YYYY-MM-DD' (a whole Cairo day) or a full ISO timestamp (that instant) — lib/shop-time.ts.
  dateFrom?: string;
  dateTo?: string;
  minAmountMinor?: number;
  maxAmountMinor?: number;
};

export async function findExpenses(db: Queryable, filters: ExpenseFilters) {
  const conditions = [];
  if (filters.categoryId) conditions.push(eq(expenses.categoryId, filters.categoryId));
  if (filters.supplier) conditions.push(eq(expenses.supplier, filters.supplier));
  if (filters.paymentMethod) conditions.push(eq(expenses.paymentMethod, filters.paymentMethod));
  if (filters.locationId) conditions.push(eq(expenses.locationId, filters.locationId));
  if (filters.dateFrom) conditions.push(fromShopDate(expenses.date, filters.dateFrom));
  if (filters.dateTo) conditions.push(throughShopDate(expenses.date, filters.dateTo));
  if (filters.minAmountMinor !== undefined) conditions.push(gte(expenses.amountMinor, filters.minAmountMinor));
  if (filters.maxAmountMinor !== undefined) conditions.push(lte(expenses.amountMinor, filters.maxAmountMinor));

  return db
    .select()
    .from(expenses)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(expenses.date));
}

// Bulk insert for the CSV import: one statement, inside the caller's transaction.
export async function insertExpenses(db: Queryable, values: PgInsertValue<typeof expenses>[]) {
  if (values.length === 0) return [];
  return db.insert(expenses).values(values).returning({ id: expenses.id });
}

// Serialises CSV imports, so two admins importing the same file at once cannot both pass the duplicate check. Held
// until the transaction ends. The key is an arbitrary constant private to this use.
export async function lockExpenseImports(db: Queryable) {
  await db.execute(sql`select pg_advisory_xact_lock(${EXPENSE_IMPORT_LOCK_KEY})`);
}
const EXPENSE_IMPORT_LOCK_KEY = 4_611_000_301;

// The live (not voided) expenses on any of these Cairo dates: what an imported row is checked against for duplicates.
export async function findLiveExpensesOnShopDates(db: Queryable, dates: string[]) {
  if (dates.length === 0) return [];
  const day = shopDateLabel(expenses.date);
  return db
    .select({ date: day, amountMinor: expenses.amountMinor, supplier: expenses.supplier })
    .from(expenses)
    .where(and(isNull(expenses.voidedAt), inArray(day, dates)));
}

export async function findExpenseById(db: Queryable, id: string) {
  const [row] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
  return row ?? null;
}

export async function voidExpenseById(db: Queryable, id: string, voidedByAdminId: string, voidReason: string) {
  const [row] = await db
    .update(expenses)
    .set({ voidedAt: new Date(), voidedByAdminId, voidReason })
    .where(eq(expenses.id, id))
    .returning();
  return row ?? null;
}

export async function sumActiveExpenses(db: Queryable): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${expenses.amountMinor}), 0)::int` })
    .from(expenses)
    .where(isNull(expenses.voidedAt));
  return row?.total ?? 0;
}

// What left the pot: lib/potExpense.ts.
export async function sumActivePotExpenses(db: Queryable): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${expenses.amountMinor}), 0)::int` })
    .from(expenses)
    .where(and(isNull(expenses.voidedAt), PAID_FROM_POT));
  return row?.total ?? 0;
}

// Expenses whose payer is not recorded yet: the warning on the Partners page.
export async function summarizeUnrecordedPayerExpenses(db: Queryable) {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      totalMinor: sql<number>`coalesce(sum(${expenses.amountMinor}), 0)::int`,
    })
    .from(expenses)
    .where(and(isNull(expenses.voidedAt), isNull(expenses.paidFrom)));
  return { count: row?.count ?? 0, totalMinor: row?.totalMinor ?? 0 };
}

// THE ONE EXCEPTION TO APPEND-ONLY (owner, 2026-11-06): the payer of an expense may be set once, while it is not
// recorded. The WHERE makes it atomic — two calls at once cannot both set it — and the SET names only the two payer
// columns, so nothing else on the row can change through it.
export async function setExpensePayerIfUnrecorded(
  db: Queryable,
  id: string,
  payer: { paidFrom: 'POT' | 'PARTNER'; paidByPartnerId: string | null },
) {
  const [row] = await db
    .update(expenses)
    .set({ paidFrom: payer.paidFrom, paidByPartnerId: payer.paidByPartnerId })
    .where(and(eq(expenses.id, id), isNull(expenses.paidFrom)))
    .returning();
  return row ?? null;
}

// The same exception for funding (owner, 2026-11-08): whose money an entry was may be set once, while it is not
// recorded. Atomic by its WHERE; the SET names only partner_id, so amount, date, source, type and notes cannot change.
export async function setFundingPartnerIfUnrecorded(db: Queryable, id: string, partnerId: string) {
  const [row] = await db
    .update(fundingEntries)
    .set({ partnerId })
    .where(and(eq(fundingEntries.id, id), isNull(fundingEntries.partnerId)))
    .returning();
  return row ?? null;
}

// --- Partners (owner, 2026-11-06) ---

export async function findPartners(db: Queryable) {
  return db.select().from(partners).orderBy(partners.name);
}

export async function findPartnerById(db: Queryable, id: string) {
  const [row] = await db.select().from(partners).where(eq(partners.id, id)).limit(1);
  return row ?? null;
}

export async function findPartnerByNameAnyCase(db: Queryable, name: string) {
  const [row] = await db.select().from(partners).where(sql`lower(${partners.name}) = lower(${name})`).limit(1);
  return row ?? null;
}

export async function insertPartner(db: Queryable, values: typeof partners.$inferInsert) {
  const [row] = await db.insert(partners).values(values).returning();
  if (!row) throw new Error('Failed to insert partner');
  return row;
}

export async function setPartnerActiveById(db: Queryable, id: string, isActive: boolean) {
  const [row] = await db.update(partners).set({ isActive }).where(eq(partners.id, id)).returning();
  return row ?? null;
}

// --- Partner reimbursements ---

export async function insertPartnerReimbursement(db: Queryable, values: PgInsertValue<typeof partnerReimbursements>) {
  const [row] = await db.insert(partnerReimbursements).values(values).returning();
  if (!row) throw new Error('Failed to insert reimbursement');
  return row;
}

export async function findPartnerReimbursements(db: Queryable) {
  return db.select().from(partnerReimbursements).orderBy(desc(partnerReimbursements.date), desc(partnerReimbursements.createdAt));
}

export async function findPartnerReimbursementById(db: Queryable, id: string) {
  const [row] = await db.select().from(partnerReimbursements).where(eq(partnerReimbursements.id, id)).limit(1);
  return row ?? null;
}

export async function voidPartnerReimbursementById(db: Queryable, id: string, voidedByAdminId: string, voidReason: string) {
  const [row] = await db
    .update(partnerReimbursements)
    .set({ voidedAt: new Date(), voidedByAdminId, voidReason })
    .where(and(eq(partnerReimbursements.id, id), isNull(partnerReimbursements.voidedAt)))
    .returning();
  return row ?? null;
}

export async function sumActiveReimbursements(db: Queryable): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${partnerReimbursements.amountMinor}), 0)::int` })
    .from(partnerReimbursements)
    .where(isNull(partnerReimbursements.voidedAt));
  return row?.total ?? 0;
}

// --- Per-partner sums (live rows only) ---

// Funding per partner, split: a LOAN is money owed back (it counts toward the balance), anything else is capital.
export async function sumFundingByPartner(db: Queryable) {
  return db
    .select({
      partnerId: fundingEntries.partnerId,
      capitalMinor: sql<number>`coalesce(sum(${fundingEntries.amountMinor}) FILTER (WHERE ${fundingEntries.fundingType} <> 'LOAN'), 0)::int`,
      loanMinor: sql<number>`coalesce(sum(${fundingEntries.amountMinor}) FILTER (WHERE ${fundingEntries.fundingType} = 'LOAN'), 0)::int`,
    })
    .from(fundingEntries)
    .where(isNull(fundingEntries.voidedAt))
    .groupBy(fundingEntries.partnerId);
}

export async function sumFrontedByPartner(db: Queryable) {
  return db
    .select({
      partnerId: expenses.paidByPartnerId,
      totalMinor: sql<number>`coalesce(sum(${expenses.amountMinor}), 0)::int`,
    })
    .from(expenses)
    .where(and(isNull(expenses.voidedAt), eq(expenses.paidFrom, 'PARTNER')))
    .groupBy(expenses.paidByPartnerId);
}

export async function sumReimbursedByPartner(db: Queryable) {
  return db
    .select({
      partnerId: partnerReimbursements.partnerId,
      totalMinor: sql<number>`coalesce(sum(${partnerReimbursements.amountMinor}), 0)::int`,
    })
    .from(partnerReimbursements)
    .where(isNull(partnerReimbursements.voidedAt))
    .groupBy(partnerReimbursements.partnerId);
}

// --- Collections ---

export async function insertCollection(db: Queryable, values: typeof collections.$inferInsert) {
  const [row] = await db.insert(collections).values(values).returning();
  if (!row) throw new Error('Failed to insert collection');
  return row;
}

export async function findCollectionsByOrderId(db: Queryable, orderId: string) {
  return db.select().from(collections).where(eq(collections.orderId, orderId)).orderBy(desc(collections.date));
}

export async function findCollectionById(db: Queryable, id: string) {
  const [row] = await db.select().from(collections).where(eq(collections.id, id)).limit(1);
  return row ?? null;
}

export async function voidCollectionById(db: Queryable, id: string, voidedByAdminId: string, voidReason: string) {
  const [row] = await db
    .update(collections)
    .set({ voidedAt: new Date(), voidedByAdminId, voidReason })
    .where(eq(collections.id, id))
    .returning();
  return row ?? null;
}

export async function sumActiveCollectionsForOrder(db: Queryable, orderId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${collections.amountMinor}), 0)::int` })
    .from(collections)
    .where(and(eq(collections.orderId, orderId), isNull(collections.voidedAt)));
  return row?.total ?? 0;
}

// FOKAK OS Phase E — how much CASH was actually collected during one cash
// session, used by modules/pos/service.ts's closeCashSession to compute
// expectedCashMinor (openingFloat + this). INSTAPAY collections in the
// same session are correctly excluded — they never touch the physical
// till, so they play no part in a cash count's variance.
export async function sumActiveCashCollectionsForSession(db: Queryable, cashSessionId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${collections.amountMinor}), 0)::int` })
    .from(collections)
    .where(
      and(
        eq(collections.cashSessionId, cashSessionId),
        eq(collections.method, 'CASH'),
        isNull(collections.voidedAt),
      ),
    );
  return row?.total ?? 0;
}

// --- Reconciliation ---

export async function insertReconciliation(db: Queryable, values: typeof reconciliations.$inferInsert) {
  const [row] = await db.insert(reconciliations).values(values).returning();
  if (!row) throw new Error('Failed to insert reconciliation');
  return row;
}

export async function findReconciliations(db: Queryable) {
  return db.select().from(reconciliations).orderBy(desc(reconciliations.date));
}
