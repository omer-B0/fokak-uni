import { z } from 'zod';

export const productProfitabilityRowSchema = z.object({
  flavorVariantId: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  productNameEn: z.string(),
  sellingPriceMinor: z.number().int(),
  hasRecipe: z.boolean(),
  ingredientCostMinor: z.number().int().nullable(),
  packagingCostMinor: z.number().int(),
  totalCostMinor: z.number().int().nullable(),
  grossProfitMinor: z.number().int().nullable(),
  grossMarginBps: z.number().int().nullable(),
  // Set when a recipe exists but can't be fully costed yet (a missing
  // ingredient price) — the row still appears in the report rather than
  // being silently dropped, per spec §11: never fabricate a cost, but
  // never hide a gap either.
  costError: z.string().nullable(),
});

export const getProductProfitabilityReportSchema = {
  response: { 200: z.object({ items: z.array(productProfitabilityRowSchema) }) },
};

export const expenseCategoryReportRowSchema = z.object({
  categoryId: z.string().uuid(),
  categoryName: z.string(),
  isEquipment: z.boolean(),
  totalMinor: z.number().int(),
});

export const getExpensesByCategoryReportSchema = {
  response: { 200: z.object({ items: z.array(expenseCategoryReportRowSchema) }) },
};

export const receivableRowSchema = z.object({
  id: z.string().uuid(),
  orderNumber: z.string(),
  customerName: z.string().nullable(),
  totalMinor: z.number().int(),
  collectedMinor: z.number().int(),
  outstandingMinor: z.number().int(),
  placedAt: z.string(),
  daysOutstanding: z.number().int(),
});

export const getReceivablesAgingReportSchema = {
  response: { 200: z.object({ items: z.array(receivableRowSchema) }) },
};

export const cashFlowMonthRowSchema = z.object({
  month: z.string(), // "YYYY-MM"
  fundingMinor: z.number().int(),
  collectionsMinor: z.number().int(),
  // Every expense (the cost, whoever paid)...
  expensesMinor: z.number().int(),
  // ...and what actually left the pot that month (owner, 2026-11-06): pot-paid expenses (incl. unrecorded payer) and
  // reimbursements paid to partners. netMinor = funding + collections − these two.
  potExpensesMinor: z.number().int(),
  reimbursementsMinor: z.number().int(),
  netMinor: z.number().int(),
});

export const getCashFlowReportSchema = {
  response: { 200: z.object({ items: z.array(cashFlowMonthRowSchema) }) },
};
