import type { Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { getProductMarginAdmin } from '../recipes/service.js';
import {
  findActiveVariantsForReport,
  findCollectionsByMonth,
  findExpensesByCategory,
  findExpensesByMonth,
  findReimbursementsByMonth,
  findFundingByMonth,
  findReceivablesAging,
} from './repository.js';

// Profitability by product (spec §21) — loops every active variant and
// reuses recipes/service.ts's margin computation (service -> service, the
// correct cross-module direction). A variant whose recipe can't be fully
// costed yet (a missing ingredient price) still appears in the report,
// flagged via costError, rather than being silently dropped or breaking
// the whole report for one incomplete item.
export async function getProductProfitabilityReportAdmin(db: Queryable) {
  const variants = await findActiveVariantsForReport(db);

  return Promise.all(
    variants.map(async (variant) => {
      try {
        const margin = await getProductMarginAdmin(db, variant.id);
        return { ...margin, productNameEn: variant.productNameEn, costError: null };
      } catch (error) {
        return {
          flavorVariantId: variant.id,
          nameEn: variant.nameEn,
          nameAr: variant.nameAr,
          productNameEn: variant.productNameEn,
          sellingPriceMinor: variant.priceMinor,
          hasRecipe: false,
          ingredientCostMinor: null,
          packagingCostMinor: 0,
          totalCostMinor: null,
          grossProfitMinor: null,
          grossMarginBps: null,
          costError: error instanceof AppError ? error.message : 'Unexpected error computing cost',
        };
      }
    }),
  );
}

export async function getExpensesByCategoryReportAdmin(db: Queryable) {
  return findExpensesByCategory(db);
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export async function getReceivablesAgingReportAdmin(db: Queryable) {
  const rows = await findReceivablesAging(db);
  const now = Date.now();
  return rows.map((row) => ({
    id: row.id,
    orderNumber: row.orderNumber,
    customerName: row.customerName,
    totalMinor: row.totalMinor,
    collectedMinor: row.collectedMinor,
    outstandingMinor: Math.max(row.totalMinor - row.collectedMinor, 0),
    placedAt: row.placedAt.toISOString(),
    daysOutstanding: Math.floor((now - row.placedAt.getTime()) / MS_PER_DAY),
  }));
}

// Merges three independently-grouped-by-month queries (funding,
// collections, expenses each live in different tables) into one row per
// month that had ANY activity across the three.
export async function getCashFlowReportAdmin(db: Queryable) {
  const [fundingRows, collectionsRows, expensesRows, reimbursementRows] = await Promise.all([
    findFundingByMonth(db),
    findCollectionsByMonth(db),
    findExpensesByMonth(db),
    findReimbursementsByMonth(db),
  ]);

  const months = new Set<string>([
    ...fundingRows.map((r) => r.month),
    ...collectionsRows.map((r) => r.month),
    ...expensesRows.map((r) => r.month),
    ...reimbursementRows.map((r) => r.month),
  ]);

  const fundingByMonth = new Map(fundingRows.map((r) => [r.month, r.totalMinor]));
  const collectionsByMonth = new Map(collectionsRows.map((r) => [r.month, r.totalMinor]));
  const expensesByMonth = new Map(expensesRows.map((r) => [r.month, r]));
  const reimbursementsByMonth = new Map(reimbursementRows.map((r) => [r.month, r.totalMinor]));

  return Array.from(months)
    .sort()
    .map((month) => {
      const fundingMinor = fundingByMonth.get(month) ?? 0;
      const collectionsMinor = collectionsByMonth.get(month) ?? 0;
      const expensesMinor = expensesByMonth.get(month)?.totalMinor ?? 0;
      const potExpensesMinor = expensesByMonth.get(month)?.potMinor ?? 0;
      const reimbursementsMinor = reimbursementsByMonth.get(month) ?? 0;
      return {
        month,
        fundingMinor,
        collectionsMinor,
        expensesMinor,
        potExpensesMinor,
        reimbursementsMinor,
        // Cash in and out of the POT (owner, 2026-11-06): an expense a partner paid personally is not cash out until it
        // is reimbursed, and then it is the reimbursement that counts.
        netMinor: fundingMinor + collectionsMinor - potExpensesMinor - reimbursementsMinor,
      };
    });
}
