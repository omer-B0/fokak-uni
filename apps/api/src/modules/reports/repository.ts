import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import { LIVE_ORDER } from '../../lib/live-order.js';
import { PAID_FROM_POT } from '../../lib/potExpense.js';
import { shopMonth, shopMonthLabel } from '../../lib/shop-time.js';
import {
  collections,
  expenseCategories,
  expenses,
  flavorVariants,
  fundingEntries,
  orders,
  partnerReimbursements,
  products,
} from '../../db/schema/index.js';

// Read-only cross-module join (flavorVariants + products), mirroring the
// established precedent (orders/repository.ts's findVariantsForPricing,
// recipes/repository.ts's supply-item joins) — one cohesive read, not a
// service round trip, for a report that needs every active variant.
export async function findActiveVariantsForReport(db: Queryable) {
  return db
    .select({
      id: flavorVariants.id,
      nameEn: flavorVariants.nameEn,
      nameAr: flavorVariants.nameAr,
      priceMinor: flavorVariants.priceMinor,
      productNameEn: products.nameEn,
    })
    .from(flavorVariants)
    .innerJoin(products, eq(flavorVariants.productId, products.id))
    .where(eq(flavorVariants.status, 'AVAILABLE'))
    .orderBy(products.nameEn, flavorVariants.nameEn);
}

// Expense totals grouped by category — voided expenses excluded, same rule
// as every other expense sum in the finance module.
export async function findExpensesByCategory(db: Queryable) {
  return db
    .select({
      categoryId: expenseCategories.id,
      categoryName: expenseCategories.name,
      isEquipment: expenseCategories.isEquipment,
      totalMinor: sql<number>`coalesce(sum(${expenses.amountMinor}), 0)::int`,
    })
    .from(expenseCategories)
    .leftJoin(expenses, and(eq(expenses.categoryId, expenseCategories.id), isNull(expenses.voidedAt)))
    .groupBy(expenseCategories.id, expenseCategories.name, expenseCategories.isEquipment)
    .orderBy(expenseCategories.name);
}

// Receivables aging — every live order with money still to collect, oldest first. Same definition as the
// finance dashboard's "To collect" (LIVE_ORDER, not yet PAID, something owed), so the report's rows add up to
// that card. Cancelled and refunded orders are excluded.
export async function findReceivablesAging(db: Queryable) {
  return db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      customerName: orders.customerName,
      totalMinor: orders.totalMinor,
      collectedMinor: orders.collectedMinor,
      placedAt: orders.placedAt,
    })
    .from(orders)
    .where(and(LIVE_ORDER, sql`${orders.paymentStatus} <> 'PAID'`, sql`${orders.totalMinor} > ${orders.collectedMinor}`))
    .orderBy(orders.placedAt);
}

// One row per Cairo calendar month (lib/shop-time.ts; was the UTC month until 2026-10-21) with any funding/collection/expense activity —
// merged in the service layer (each of these three is grouped
// independently here since they're different tables with independent
// `date` columns).
export async function findFundingByMonth(db: Queryable) {
  return db
    .select({
      month: shopMonthLabel(fundingEntries.date),
      totalMinor: sql<number>`coalesce(sum(${fundingEntries.amountMinor}), 0)::int`,
    })
    .from(fundingEntries)
    .where(isNull(fundingEntries.voidedAt))
    .groupBy(shopMonth(fundingEntries.date))
    .orderBy(shopMonth(fundingEntries.date));
}

export async function findCollectionsByMonth(db: Queryable) {
  return db
    .select({
      month: shopMonthLabel(collections.date),
      totalMinor: sql<number>`coalesce(sum(${collections.amountMinor}), 0)::int`,
    })
    .from(collections)
    .where(isNull(collections.voidedAt))
    .groupBy(shopMonth(collections.date))
    .orderBy(shopMonth(collections.date));
}

export async function findExpensesByMonth(db: Queryable) {
  return db
    .select({
      month: shopMonthLabel(expenses.date),
      totalMinor: sql<number>`coalesce(sum(${expenses.amountMinor}), 0)::int`,
      potMinor: sql<number>`coalesce(sum(${expenses.amountMinor}) FILTER (WHERE ${PAID_FROM_POT}), 0)::int`,
    })
    .from(expenses)
    .where(isNull(expenses.voidedAt))
    .groupBy(shopMonth(expenses.date))
    .orderBy(shopMonth(expenses.date));
}

export async function findReimbursementsByMonth(db: Queryable) {
  return db
    .select({
      month: shopMonthLabel(partnerReimbursements.date),
      totalMinor: sql<number>`coalesce(sum(${partnerReimbursements.amountMinor}), 0)::int`,
    })
    .from(partnerReimbursements)
    .where(isNull(partnerReimbursements.voidedAt))
    .groupBy(shopMonth(partnerReimbursements.date))
    .orderBy(shopMonth(partnerReimbursements.date));
}
