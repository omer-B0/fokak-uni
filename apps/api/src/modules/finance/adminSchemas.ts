import { z } from 'zod';

export const fundingTypeSchema = z.enum([
  'FOUNDER_CONTRIBUTION',
  'SHAREHOLDER_CONTRIBUTION',
  'LOAN',
  'REIMBURSEMENT',
  'OTHER',
]);

// What a NEW funding entry may be (owner, 2026-11-06): REIMBURSEMENT is no longer offered — money paid back to a partner
// is a partner reimbursement, its own table. The enum value stays (and reads back above) but nothing writes it.
export const newFundingTypeSchema = z.enum(['FOUNDER_CONTRIBUTION', 'SHAREHOLDER_CONTRIBUTION', 'LOAN', 'OTHER']);

export const paymentMethodSchema = z.enum(['CASH', 'INSTAPAY', 'BANK_TRANSFER', 'CARD', 'WALLET', 'OTHER']);

export const expensePaidFromSchema = z.enum(['POT', 'PARTNER']);

const voidBodySchema = z.object({ reason: z.string().trim().min(1).max(1000) });
const idParamsSchema = z.object({ id: z.string().uuid() });

// --- Funding ---

export const fundingEntrySchema = z.object({
  id: z.string().uuid(),
  date: z.string(),
  amountMinor: z.number().int(),
  source: z.string(),
  fundingType: fundingTypeSchema,
  notes: z.string().nullable(),
  attachmentUrl: z.string().nullable(),
  recordedByAdminId: z.string().uuid().nullable(),
  createdAt: z.string(),
  voidedAt: z.string().nullable(),
  voidedByAdminId: z.string().uuid().nullable(),
  voidReason: z.string().nullable(),
  partnerId: z.string().uuid().nullable(),
});

export const createFundingEntryBodySchema = z.object({
  date: z.string().datetime().or(z.string().date()),
  amountMinor: z.number().int().positive(),
  source: z.string().trim().min(1).max(200),
  fundingType: newFundingTypeSchema,
  notes: z.string().trim().max(1000).optional(),
  attachmentUrl: z.string().trim().url().max(2000).optional(),
  partnerId: z.string().uuid().optional(),
});

export const createFundingEntrySchema = {
  body: createFundingEntryBodySchema,
  response: { 201: fundingEntrySchema },
};

export const listFundingEntriesSchema = {
  response: { 200: z.object({ items: z.array(fundingEntrySchema) }) },
};

// PATCH /admin/finance/funding/:id/partner (owner, 2026-11-08) — the only change a funding entry ever takes, and only
// while its partner is not recorded. Strict: any other field (amount, date, source…) is a 400, never silently ignored.
export const setFundingPartnerBodySchema = z
  .object({
    partnerId: z.string().uuid(),
  })
  .strict();

export const setFundingPartnerSchema = {
  params: idParamsSchema,
  body: setFundingPartnerBodySchema,
  response: { 200: fundingEntrySchema },
};

export const voidFundingEntrySchema = {
  params: idParamsSchema,
  body: voidBodySchema,
  response: { 200: fundingEntrySchema },
};

// --- Expense categories ---

export const expenseCategorySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  isEquipment: z.boolean(),
  isActive: z.boolean(),
});

export const createExpenseCategoryBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  isEquipment: z.boolean().optional(),
});

export const createExpenseCategorySchema = {
  body: createExpenseCategoryBodySchema,
  response: { 201: expenseCategorySchema },
};

export const listExpenseCategoriesSchema = {
  response: { 200: z.object({ items: z.array(expenseCategorySchema) }) },
};

export const updateExpenseCategoryBodySchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  isEquipment: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const updateExpenseCategorySchema = {
  params: idParamsSchema,
  body: updateExpenseCategoryBodySchema,
  response: { 200: expenseCategorySchema },
};

// --- Expenses ---

export const expenseSchema = z.object({
  id: z.string().uuid(),
  date: z.string(),
  supplier: z.string().nullable(),
  description: z.string(),
  categoryId: z.string().uuid(),
  amountMinor: z.number().int(),
  paymentMethod: paymentMethodSchema,
  hasReceipt: z.boolean(),
  notes: z.string().nullable(),
  attachmentUrl: z.string().nullable(),
  locationId: z.string().uuid().nullable(),
  recordedByAdminId: z.string().uuid().nullable(),
  createdAt: z.string(),
  voidedAt: z.string().nullable(),
  voidedByAdminId: z.string().uuid().nullable(),
  voidReason: z.string().nullable(),
  paidFrom: expensePaidFromSchema.nullable(),
  paidByPartnerId: z.string().uuid().nullable(),
});

export const createExpenseBodySchema = z.object({
  date: z.string().datetime().or(z.string().date()),
  supplier: z.string().trim().max(200).optional(),
  description: z.string().trim().min(1).max(500),
  categoryId: z.string().uuid(),
  amountMinor: z.number().int().positive(),
  paymentMethod: paymentMethodSchema,
  hasReceipt: z.boolean().optional(),
  notes: z.string().trim().max(1000).optional(),
  attachmentUrl: z.string().trim().url().max(2000).optional(),
  locationId: z.string().uuid().optional(),
  // Who paid (owner, 2026-11-06). Absent = not recorded. PARTNER needs paidByPartnerId; POT must not carry one.
  paidFrom: expensePaidFromSchema.optional(),
  paidByPartnerId: z.string().uuid().optional(),
});

export const createExpenseSchema = {
  body: createExpenseBodySchema,
  response: { 201: expenseSchema },
};

export const listExpensesQuerySchema = z.object({
  categoryId: z.string().uuid().optional(),
  supplier: z.string().trim().min(1).optional(),
  paymentMethod: paymentMethodSchema.optional(),
  locationId: z.string().uuid().optional(),
  dateFrom: z.string().datetime().or(z.string().date()).optional(),
  dateTo: z.string().datetime().or(z.string().date()).optional(),
  minAmountMinor: z.coerce.number().int().nonnegative().optional(),
  maxAmountMinor: z.coerce.number().int().nonnegative().optional(),
});

export const listExpensesSchema = {
  querystring: listExpensesQuerySchema,
  response: { 200: z.object({ items: z.array(expenseSchema) }) },
};

// --- Expense CSV import (owner, 2026-11-03) ---
// The browser sends the file's text as it is; the server parses and judges it (packages/shared/src/lib/expenseCsv.ts).

// 500 rows of the longest allowed cells in Arabic (2 bytes a character) is about 1.7 MB; the default limit is 1 MB.
export const EXPENSE_IMPORT_BODY_LIMIT = 2 * 1024 * 1024;

const expenseImportBodySchema = z.object({ csv: z.string().min(1) });

// PATCH /admin/finance/expenses/:id/payer — the only change an expense ever takes, and only while its payer is not
// recorded. Strict: any other field (amount, date, supplier…) is a 400, never silently ignored.
export const setExpensePayerBodySchema = z
  .object({
    paidFrom: expensePaidFromSchema,
    paidByPartnerId: z.string().uuid().optional(),
  })
  .strict();

export const setExpensePayerSchema = {
  params: idParamsSchema,
  body: setExpensePayerBodySchema,
  response: { 200: expenseSchema },
};

const expenseImportRowSchema = z.object({
  line: z.number().int(),
  date: z.string(),
  supplier: z.string(),
  description: z.string(),
  category: z.string(),
  amount: z.string(),
  amountMinor: z.number().int().nullable(),
  paymentMethod: z.string(),
  receipt: z.string(),
  notes: z.string(),
  paidFrom: z.string(),
  paidBy: z.string(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});

export const expenseImportReportSchema = z.object({
  fileErrors: z.array(z.string()),
  rows: z.array(expenseImportRowSchema),
  invalidRowCount: z.number().int(),
  duplicateRowCount: z.number().int(),
  totalMinor: z.number().int(),
});

export const previewExpenseImportSchema = {
  body: expenseImportBodySchema,
  response: { 200: expenseImportReportSchema },
};

export const importExpensesSchema = {
  body: expenseImportBodySchema.extend({ confirmDuplicates: z.boolean().optional() }),
  response: { 201: z.object({ imported: z.number().int(), totalMinor: z.number().int() }) },
};

export const voidExpenseSchema = {
  params: idParamsSchema,
  body: voidBodySchema,
  response: { 200: expenseSchema },
};

// --- Collections ---

export const collectionSchema = z.object({
  id: z.string().uuid(),
  orderId: z.string().uuid(),
  date: z.string(),
  amountMinor: z.number().int(),
  method: paymentMethodSchema,
  reference: z.string().nullable(),
  notes: z.string().nullable(),
  recordedByAdminId: z.string().uuid().nullable(),
  createdAt: z.string(),
  voidedAt: z.string().nullable(),
  voidedByAdminId: z.string().uuid().nullable(),
  voidReason: z.string().nullable(),
});

export const recordCollectionBodySchema = z.object({
  orderId: z.string().uuid(),
  date: z.string().datetime().or(z.string().date()),
  amountMinor: z.number().int().positive(),
  method: paymentMethodSchema,
  reference: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const recordCollectionSchema = {
  body: recordCollectionBodySchema,
  response: { 201: collectionSchema },
};

export const listCollectionsQuerySchema = z.object({ orderId: z.string().uuid() });

export const listCollectionsSchema = {
  querystring: listCollectionsQuerySchema,
  response: { 200: z.object({ items: z.array(collectionSchema) }) },
};

export const voidCollectionSchema = {
  params: idParamsSchema,
  body: voidBodySchema,
  response: { 200: collectionSchema },
};

// --- Reconciliation ---

export const reconciliationSchema = z.object({
  id: z.string().uuid(),
  date: z.string(),
  bookCashMinor: z.number().int(),
  physicalCashMinor: z.number().int(),
  differenceMinor: z.number().int(),
  note: z.string().nullable(),
  recordedByAdminId: z.string().uuid().nullable(),
  createdAt: z.string(),
});

// bookCashMinor/differenceMinor are never client-submitted — computed
// server-side from live funding/collections/expenses totals, per the house
// rule that no core financial metric relies on a manually typed total.
export const createReconciliationBodySchema = z.object({
  date: z.string().datetime().or(z.string().date()),
  physicalCashMinor: z.number().int(),
  note: z.string().trim().max(1000).optional(),
});

export const createReconciliationSchema = {
  body: createReconciliationBodySchema,
  response: { 201: reconciliationSchema },
};

export const listReconciliationsSchema = {
  response: { 200: z.object({ items: z.array(reconciliationSchema) }) },
};

// --- Dashboard ---

export const financeDashboardSchema = z.object({
  totalFundingMinor: z.number().int(),
  totalExpensesMinor: z.number().int(),
  // Book cash's own terms (owner, 2026-11-06): expenses paid from the pot (incl. unrecorded payer) and reimbursements.
  expensesPaidFromPotMinor: z.number().int(),
  reimbursedMinor: z.number().int(),
  bookCashMinor: z.number().int(),
  collectedMinor: z.number().int(),
  toCollectMinor: z.number().int(),
  bookedMinor: z.number().int(),
  awaitingPaymentCount: z.number().int(),
  heldOnCancelledMinor: z.number().int(),
  heldOnCancelledCount: z.number().int(),
  latestPhysicalCashMinor: z.number().int().nullable(),
  latestReconciliationDifferenceMinor: z.number().int().nullable(),
});

export const getFinanceDashboardSchema = {
  response: { 200: financeDashboardSchema },
};

// --- Partners and what they are owed (owner, 2026-11-06). OWNER only, except the name list the forms need. ---

export const partnerSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  isActive: z.boolean(),
  createdAt: z.string(),
});

export const listPartnersSchema = {
  response: { 200: z.object({ items: z.array(partnerSchema) }) },
};

// Partners' names (and whether active), for the Expenses and Funding forms and the CSV export, which STAFF use.
export const listPartnerOptionsSchema = {
  response: {
    200: z.object({ items: z.array(z.object({ id: z.string().uuid(), name: z.string(), isActive: z.boolean() })) }),
  },
};

export const createPartnerBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
});

export const createPartnerSchema = {
  body: createPartnerBodySchema,
  response: { 201: partnerSchema },
};

export const updatePartnerBodySchema = z.object({
  isActive: z.boolean(),
}).strict();

export const updatePartnerSchema = {
  params: idParamsSchema,
  body: updatePartnerBodySchema,
  response: { 200: partnerSchema },
};

export const reimbursementSchema = z.object({
  id: z.string().uuid(),
  partnerId: z.string().uuid(),
  date: z.string(),
  amountMinor: z.number().int(),
  paymentMethod: paymentMethodSchema,
  notes: z.string().nullable(),
  recordedByAdminId: z.string().uuid().nullable(),
  createdAt: z.string(),
  voidedAt: z.string().nullable(),
  voidedByAdminId: z.string().uuid().nullable(),
  voidReason: z.string().nullable(),
});

export const createReimbursementBodySchema = z.object({
  partnerId: z.string().uuid(),
  date: z.string().date(),
  amountMinor: z.number().int().positive(),
  paymentMethod: paymentMethodSchema,
  notes: z.string().trim().max(1000).optional(),
});

export const createReimbursementSchema = {
  body: createReimbursementBodySchema,
  response: { 201: reimbursementSchema },
};

export const listReimbursementsSchema = {
  response: { 200: z.object({ items: z.array(reimbursementSchema) }) },
};

export const voidReimbursementSchema = {
  params: idParamsSchema,
  body: voidBodySchema,
  response: { 200: reimbursementSchema },
};

// Capital and balance are separate figures and are never added together.
export const partnerBalancesSchema = {
  response: {
    200: z.object({
      pot: z.object({
        balanceMinor: z.number().int(),
        fundingMinor: z.number().int(),
        collectedMinor: z.number().int(),
        paidFromPotMinor: z.number().int(),
        reimbursedMinor: z.number().int(),
      }),
      unrecordedPayer: z.object({ count: z.number().int(), totalMinor: z.number().int() }),
      unattributedFundingMinor: z.number().int(),
      partners: z.array(
        z.object({
          id: z.string().uuid(),
          name: z.string(),
          isActive: z.boolean(),
          capitalMinor: z.number().int(),
          frontedMinor: z.number().int(),
          loanMinor: z.number().int(),
          reimbursedMinor: z.number().int(),
          balanceMinor: z.number().int(),
        }),
      ),
    }),
  },
};
