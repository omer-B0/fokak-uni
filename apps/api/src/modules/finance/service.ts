import type { z } from 'zod';
import type { Db, Queryable } from '../../db/client.js';
import { normalizeSupplier, parseExpenseCsv } from '@fokak/shared';
import { isUniqueViolation } from '../../lib/dbErrors.js';
import { AppError } from '../../lib/errors.js';
import { shopDateInstant, shopToday } from '../../lib/shop-time.js';
// IMPORT CYCLE, on purpose: orders/service.ts imports this file too (recordVerifiedPaymentCollection).
// Safe only because each module uses the other's exports inside function bodies, never at module
// scope. Keep it that way; see the note at the matching import in orders/service.ts.
import {
  getSalesSummaryForFinance,
  lockOrderForPaymentChange,
  syncPaymentStatusFromCollections,
} from '../orders/service.js';
import type {
  createExpenseBodySchema,
  createExpenseCategoryBodySchema,
  createFundingEntryBodySchema,
  createReconciliationBodySchema,
  createReimbursementBodySchema,
  recordCollectionBodySchema,
  setExpensePayerBodySchema,
  updateExpenseCategoryBodySchema,
} from './adminSchemas.js';
import {
  findCollectionById,
  findCollectionsByOrderId,
  findExpenseById,
  findExpenseCategories,
  findExpenseCategoryById,
  findExpenses,
  findLiveExpensesOnShopDates,
  findFundingEntries,
  findFundingEntryById,
  findReconciliations,
  findPartnerById,
  findPartnerByNameAnyCase,
  findPartnerReimbursementById,
  findPartnerReimbursements,
  findPartners,
  insertCollection,
  insertPartner,
  insertPartnerReimbursement,
  setExpensePayerIfUnrecorded,
  setFundingPartnerIfUnrecorded,
  setPartnerActiveById,
  sumActivePotExpenses,
  sumActiveReimbursements,
  sumFrontedByPartner,
  sumFundingByPartner,
  sumReimbursedByPartner,
  summarizeUnrecordedPayerExpenses,
  voidPartnerReimbursementById,
  insertExpense,
  insertExpenseCategory,
  insertExpenses,
  insertFundingEntry,
  insertReconciliation,
  lockExpenseImports,
  sumActiveCashCollectionsForSession,
  sumActiveCollectionsForOrder,
  sumActiveExpenses,
  sumActiveFunding,
  updateExpenseCategoryById,
  voidCollectionById,
  voidExpenseById,
  voidFundingEntryById,
  type ExpenseFilters,
} from './repository.js';

// --- Funding ---

function serializeFundingEntry(row: Awaited<ReturnType<typeof insertFundingEntry>>) {
  return {
    id: row.id,
    date: row.date.toISOString(),
    amountMinor: row.amountMinor,
    source: row.source,
    fundingType: row.fundingType,
    notes: row.notes,
    attachmentUrl: row.attachmentUrl,
    recordedByAdminId: row.recordedByAdminId,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    voidedByAdminId: row.voidedByAdminId,
    voidReason: row.voidReason,
    partnerId: row.partnerId,
  };
}

export async function createFundingEntryAdmin(
  db: Queryable,
  input: z.infer<typeof createFundingEntryBodySchema>,
  adminId: string,
) {
  if (input.partnerId) await requireActivePartner(db, input.partnerId);
  const row = await insertFundingEntry(db, {
    // A bare calendar date (the form sends one since 2026-11-06) is that day in Cairo, as for expenses.
    date: CALENDAR_DATE.test(input.date) ? shopDateInstant(input.date) : new Date(input.date),
    amountMinor: input.amountMinor,
    source: input.source,
    fundingType: input.fundingType,
    notes: input.notes ?? null,
    attachmentUrl: input.attachmentUrl ?? null,
    recordedByAdminId: adminId,
    partnerId: input.partnerId ?? null,
  });
  return serializeFundingEntry(row);
}

export async function listFundingEntriesAdmin(db: Queryable) {
  const rows = await findFundingEntries(db);
  return rows.map(serializeFundingEntry);
}

export async function voidFundingEntryAdmin(db: Queryable, id: string, reason: string, adminId: string) {
  const existing = await findFundingEntryById(db, id);
  if (!existing) throw new AppError(404, 'FUNDING_ENTRY_NOT_FOUND', 'Funding entry not found');
  if (existing.voidedAt) throw new AppError(409, 'ALREADY_VOIDED', 'This funding entry is already voided');

  const row = await voidFundingEntryById(db, id, adminId, reason);
  if (!row) throw new Error(`Failed to void funding entry ${id}`);
  return serializeFundingEntry(row);
}

// Whose money a funding entry was, set ONCE while it is not recorded (owner, 2026-11-08) — the funding twin of
// setExpensePayerAdmin. Only partner_id can change (setFundingPartnerIfUnrecorded); a second call is 409.
export async function setFundingPartnerAdmin(db: Queryable, id: string, partnerId: string) {
  await requireActivePartner(db, partnerId);
  const row = await setFundingPartnerIfUnrecorded(db, id, partnerId);
  if (row) return serializeFundingEntry(row);
  const existing = await findFundingEntryById(db, id);
  if (!existing) throw new AppError(404, 'FUNDING_ENTRY_NOT_FOUND', 'Funding entry not found');
  throw new AppError(
    409,
    'FUNDING_PARTNER_ALREADY_SET',
    'Whose money this funding entry was is already recorded and cannot be changed. To correct it, void the entry and enter it again.',
  );
}

// --- Expense categories ---

export async function createExpenseCategoryAdmin(
  db: Queryable,
  input: z.infer<typeof createExpenseCategoryBodySchema>,
) {
  return insertExpenseCategory(db, { name: input.name, isEquipment: input.isEquipment ?? false });
}

export async function listExpenseCategoriesAdmin(db: Queryable) {
  return findExpenseCategories(db);
}

export async function updateExpenseCategoryAdmin(
  db: Queryable,
  id: string,
  input: z.infer<typeof updateExpenseCategoryBodySchema>,
) {
  const row = await updateExpenseCategoryById(db, id, input);
  if (!row) throw new AppError(404, 'EXPENSE_CATEGORY_NOT_FOUND', 'Expense category not found');
  return row;
}

// --- Expenses ---

function serializeExpense(row: Awaited<ReturnType<typeof insertExpense>>) {
  return {
    id: row.id,
    date: row.date.toISOString(),
    supplier: row.supplier,
    description: row.description,
    categoryId: row.categoryId,
    amountMinor: row.amountMinor,
    paymentMethod: row.paymentMethod,
    hasReceipt: row.hasReceipt,
    notes: row.notes,
    attachmentUrl: row.attachmentUrl,
    locationId: row.locationId,
    recordedByAdminId: row.recordedByAdminId,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    voidedByAdminId: row.voidedByAdminId,
    voidReason: row.voidReason,
    paidFrom: row.paidFrom,
    paidByPartnerId: row.paidByPartnerId,
  };
}

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Who paid, as sent by a form: absent = not recorded; PARTNER names an ACTIVE partner; POT names none.
async function payerFromInput(
  db: Queryable,
  paidFrom: 'POT' | 'PARTNER' | undefined,
  paidByPartnerId: string | undefined,
): Promise<{ paidFrom: 'POT' | 'PARTNER' | null; paidByPartnerId: string | null }> {
  if (paidFrom === undefined) {
    if (paidByPartnerId) throw new AppError(400, 'EXPENSE_PAYER_INVALID', 'Choose "Paid by a partner" to name a partner.');
    return { paidFrom: null, paidByPartnerId: null };
  }
  if (paidFrom === 'POT') {
    if (paidByPartnerId) throw new AppError(400, 'EXPENSE_PAYER_INVALID', 'An expense paid from the pot names no partner.');
    return { paidFrom: 'POT', paidByPartnerId: null };
  }
  if (!paidByPartnerId) throw new AppError(400, 'EXPENSE_PAYER_INVALID', 'Say which partner paid.');
  await requireActivePartner(db, paidByPartnerId);
  return { paidFrom: 'PARTNER', paidByPartnerId };
}

async function requireActivePartner(db: Queryable, id: string) {
  const partner = await findPartnerById(db, id);
  if (!partner) throw new AppError(404, 'PARTNER_NOT_FOUND', 'Partner not found');
  if (!partner.isActive) throw new AppError(409, 'PARTNER_INACTIVE', `${partner.name} is inactive. Activate them first.`);
  return partner;
}

export async function createExpenseAdmin(
  db: Queryable,
  input: z.infer<typeof createExpenseBodySchema>,
  adminId: string,
) {
  const category = await findExpenseCategoryById(db, input.categoryId);
  if (!category) throw new AppError(404, 'EXPENSE_CATEGORY_NOT_FOUND', 'Expense category not found');
  const payer = await payerFromInput(db, input.paidFrom, input.paidByPartnerId);

  const row = await insertExpense(db, {
    // A bare calendar date (the form sends one since 2026-11-03) is that day in Cairo, not UTC midnight.
    date: CALENDAR_DATE.test(input.date) ? shopDateInstant(input.date) : new Date(input.date),
    supplier: input.supplier ?? null,
    description: input.description,
    categoryId: input.categoryId,
    amountMinor: input.amountMinor,
    paymentMethod: input.paymentMethod,
    hasReceipt: input.hasReceipt ?? false,
    notes: input.notes ?? null,
    attachmentUrl: input.attachmentUrl ?? null,
    locationId: input.locationId ?? null,
    recordedByAdminId: adminId,
    paidFrom: payer.paidFrom,
    paidByPartnerId: payer.paidByPartnerId,
  });
  return serializeExpense(row);
}

// THE ONE EXCEPTION TO APPEND-ONLY (owner, 2026-11-06): an expense whose payer is not recorded may have it set, ONCE.
// Only the two payer columns can change (repository: setExpensePayerIfUnrecorded); a second call is 409.
export async function setExpensePayerAdmin(db: Queryable, id: string, input: z.infer<typeof setExpensePayerBodySchema>) {
  const payer = await payerFromInput(db, input.paidFrom, input.paidByPartnerId);
  if (payer.paidFrom === null) throw new AppError(400, 'EXPENSE_PAYER_INVALID', 'Say who paid.');
  const row = await setExpensePayerIfUnrecorded(db, id, { paidFrom: payer.paidFrom, paidByPartnerId: payer.paidByPartnerId });
  if (row) return serializeExpense(row);
  const existing = await findExpenseById(db, id);
  if (!existing) throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Expense not found');
  throw new AppError(
    409,
    'EXPENSE_PAYER_ALREADY_SET',
    'Who paid this expense is already recorded and cannot be changed. To correct it, void the expense and enter it again.',
  );
}

// --- Expense CSV import (owner, 2026-11-03) ---
// The whole file or nothing: preview reports every row; import re-checks the same text inside one transaction and
// writes every row or none. A row matching a live expense (or an earlier row of the file) on Cairo date, amount and
// supplier is a WARNING, not an error: importing it needs `confirmDuplicates`, so a repeat is never written unseen.

async function checkExpenseImport(db: Queryable, csv: string) {
  const [categories, partnerRows] = await Promise.all([findExpenseCategories(db), findPartners(db)]);
  // Any existing partner, active or not: an imported line may be history from before a partner was deactivated.
  const parsed = parseExpenseCsv(csv, categories, shopToday(), partnerRows);
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));

  const keyOf = (v: { date: string; amountMinor: number; supplier: string | null }) =>
    `${v.date}|${v.amountMinor}|${normalizeSupplier(v.supplier)}`;
  const valid = parsed.rows.flatMap((row) => (row.value ? [row.value] : []));
  const existing = await findLiveExpensesOnShopDates(db, [...new Set(valid.map((v) => v.date))]);
  const existingCount = new Map<string, number>();
  for (const row of existing) existingCount.set(keyOf(row), (existingCount.get(keyOf(row)) ?? 0) + 1);

  const firstLineWithKey = new Map<string, number>();
  let duplicateRowCount = 0;
  let totalMinor = 0;
  const rows = parsed.rows.map((row) => {
    const warnings: string[] = [];
    if (row.value) {
      totalMinor += row.value.amountMinor;
      const key = keyOf(row.value);
      const already = existingCount.get(key) ?? 0;
      const supplierWords = row.value.supplier ? `supplier "${row.value.supplier}"` : 'no supplier';
      if (already > 0) {
        warnings.push(
          `${already === 1 ? 'An expense' : `${already} expenses`} already recorded on ${row.value.date} with the same amount and ${supplierWords}.`,
        );
      }
      const earlier = firstLineWithKey.get(key);
      if (earlier !== undefined) warnings.push(`Same date, amount and supplier as line ${earlier} of this file.`);
      else firstLineWithKey.set(key, row.line);
      if (warnings.length > 0) duplicateRowCount += 1;
    }
    return {
      line: row.line,
      date: row.raw.Date,
      supplier: row.raw.Supplier,
      description: row.raw.Description,
      category: row.value ? (categoryNames.get(row.value.categoryId) ?? row.raw.Category) : row.raw.Category,
      amount: row.raw['Amount (EGP)'],
      amountMinor: row.value?.amountMinor ?? null,
      paymentMethod: row.value?.paymentMethod ?? row.raw['Payment method'],
      receipt: row.value ? (row.value.hasReceipt ? 'yes' : 'no') : row.raw.Receipt,
      notes: row.raw.Notes,
      paidFrom: row.raw['Paid from'],
      paidBy: row.raw['Paid by'],
      errors: row.errors,
      warnings,
    };
  });

  const report = {
    fileErrors: parsed.fileErrors,
    rows,
    invalidRowCount: rows.filter((row) => row.errors.length > 0).length,
    duplicateRowCount,
    totalMinor,
  };
  return { report, values: valid };
}

export async function previewExpenseImportAdmin(db: Queryable, csv: string) {
  return (await checkExpenseImport(db, csv)).report;
}

export async function importExpensesAdmin(db: Db, csv: string, confirmDuplicates: boolean, adminId: string) {
  return db.transaction(async (tx) => {
    await lockExpenseImports(tx);
    const { report, values } = await checkExpenseImport(tx, csv);
    if (report.fileErrors.length > 0 || report.invalidRowCount > 0) {
      throw new AppError(
        400,
        'EXPENSE_IMPORT_INVALID',
        'The file has problems, so nothing was imported. Fix the flagged lines and upload it again.',
        report,
      );
    }
    if (report.duplicateRowCount > 0 && !confirmDuplicates) {
      throw new AppError(
        409,
        'EXPENSE_IMPORT_DUPLICATES',
        `${report.duplicateRowCount} line(s) look like expenses already recorded. Nothing was imported; confirm them to import anyway.`,
        report,
      );
    }
    const inserted = await insertExpenses(
      tx,
      values.map((v) => ({
        date: shopDateInstant(v.date),
        supplier: v.supplier,
        description: v.description,
        categoryId: v.categoryId,
        amountMinor: v.amountMinor,
        paymentMethod: v.paymentMethod,
        hasReceipt: v.hasReceipt,
        notes: v.notes,
        recordedByAdminId: adminId,
        paidFrom: v.paidFrom,
        paidByPartnerId: v.paidByPartnerId,
      })),
    );
    return { imported: inserted.length, totalMinor: report.totalMinor };
  });
}

export async function listExpensesAdmin(
  db: Queryable,
  filters: {
    categoryId?: string;
    supplier?: string;
    paymentMethod?: ExpenseFilters['paymentMethod'];
    locationId?: string;
    dateFrom?: string;
    dateTo?: string;
    minAmountMinor?: number;
    maxAmountMinor?: number;
  },
) {
  const rows = await findExpenses(db, {
    categoryId: filters.categoryId,
    supplier: filters.supplier,
    paymentMethod: filters.paymentMethod,
    locationId: filters.locationId,
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    minAmountMinor: filters.minAmountMinor,
    maxAmountMinor: filters.maxAmountMinor,
  });
  return rows.map(serializeExpense);
}

export async function voidExpenseAdmin(db: Queryable, id: string, reason: string, adminId: string) {
  const existing = await findExpenseById(db, id);
  if (!existing) throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Expense not found');
  if (existing.voidedAt) throw new AppError(409, 'ALREADY_VOIDED', 'This expense is already voided');

  const row = await voidExpenseById(db, id, adminId, reason);
  if (!row) throw new Error(`Failed to void expense ${id}`);
  return serializeExpense(row);
}

// --- Collections ---

function serializeCollection(row: Awaited<ReturnType<typeof insertCollection>>) {
  return {
    id: row.id,
    orderId: row.orderId,
    date: row.date.toISOString(),
    amountMinor: row.amountMinor,
    method: row.method,
    reference: row.reference,
    notes: row.notes,
    recordedByAdminId: row.recordedByAdminId,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    voidedByAdminId: row.voidedByAdminId,
    voidReason: row.voidReason,
  };
}

// Writes the collection row and keeps orders.paymentStatus/collectedMinor
// in sync in the same transaction — the orders module owns that mutation
// (module-boundary rule, the project's design notes §4), this only calls into its service
// after inserting.
export async function recordCollectionAdmin(
  db: Db,
  input: z.infer<typeof recordCollectionBodySchema>,
  adminId: string,
) {
  return db.transaction(async (tx) => {
    // Before the insert and the sum, never after: see lockOrderForPaymentChange.
    await lockOrderForPaymentChange(tx, input.orderId);
    const row = await insertCollection(tx, {
      orderId: input.orderId,
      date: new Date(input.date),
      amountMinor: input.amountMinor,
      method: input.method,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
      recordedByAdminId: adminId,
    });
    const total = await sumActiveCollectionsForOrder(tx, input.orderId);
    await syncPaymentStatusFromCollections(tx, input.orderId, total, adminId, 'record');
    return serializeCollection(row);
  });
}

// FOKAK OS Phase E — a booth sale's payment, recorded by staff rather than
// an admin. Deliberately does NOT call syncPaymentStatusFromCollections
// (unlike recordCollectionAdmin above): orders/service.ts's
// buildPosSaleOrder already sets the order's collectedMinor/paymentStatus
// correctly at creation (a booth sale is always paid in full at the
// counter before it's ever recorded), so there's nothing left to derive
// here — this only needs to exist for the collections ledger/cash-session
// reconciliation, not to drive the order row.
export async function recordPosCollection(
  db: Queryable,
  input: {
    orderId: string;
    cashSessionId: string;
    amountMinor: number;
    method: 'CASH' | 'INSTAPAY';
    staffId: string;
    /** When the money was received: the sale's own time (an offline sale syncs later). Defaults to now. */
    receivedAt?: Date;
  },
) {
  const row = await insertCollection(db, {
    orderId: input.orderId,
    date: input.receivedAt ?? new Date(),
    amountMinor: input.amountMinor,
    method: input.method,
    cashSessionId: input.cashSessionId,
    recordedByStaffId: input.staffId,
  });
  return serializeCollection(row);
}

// A verified InstaPay payment IS money collected, so verifying one writes a
// collection like every other way an order gets paid (booth, COD, manual sale).
// Before this existed, verification set paymentStatus PAID but left the ledger
// and orders.collectedMinor at zero, so the finance dashboard's receivables and
// cash figures ignored the order while the aging report did not.
//
// Only inserts the row and returns the new running total: the orders module
// owns the orders-row mutation (module-boundary rule), so verifyPaymentAdmin
// applies collectedMinor/paymentStatus itself, in the same transaction.
export async function recordVerifiedPaymentCollection(
  db: Queryable,
  input: { orderId: string; amountMinor: number; reference: string | null; adminId: string },
) {
  const row = await insertCollection(db, {
    orderId: input.orderId,
    date: new Date(),
    amountMinor: input.amountMinor,
    method: 'INSTAPAY',
    reference: input.reference,
    notes: 'Recorded when the InstaPay payment was verified',
    recordedByAdminId: input.adminId,
  });
  const totalCollectedMinor = await sumActiveCollectionsForOrder(db, input.orderId);
  return { collection: serializeCollection(row), totalCollectedMinor };
}

// FOKAK OS Phase E — used by modules/pos/service.ts's closeCashSession.
export async function sumCashCollectedForCashSession(db: Queryable, cashSessionId: string): Promise<number> {
  return sumActiveCashCollectionsForSession(db, cashSessionId);
}

export async function listCollectionsForOrderAdmin(db: Queryable, orderId: string) {
  const rows = await findCollectionsByOrderId(db, orderId);
  return rows.map(serializeCollection);
}

export async function voidCollectionAdmin(db: Db, id: string, reason: string, adminId: string) {
  return db.transaction(async (tx) => {
    const found = await findCollectionById(tx, id);
    if (!found) throw new AppError(404, 'COLLECTION_NOT_FOUND', 'Collection not found');
    // Lock the order (a collection's order never changes), then re-read the collection
    // under it: two voids at once must not both pass the "already voided" check, and a
    // void racing a new collection must not write a stale total.
    await lockOrderForPaymentChange(tx, found.orderId);
    const existing = await findCollectionById(tx, id);
    if (!existing) throw new AppError(404, 'COLLECTION_NOT_FOUND', 'Collection not found');
    if (existing.voidedAt) throw new AppError(409, 'ALREADY_VOIDED', 'This collection is already voided');

    const row = await voidCollectionById(tx, id, adminId, reason);
    if (!row) throw new Error(`Failed to void collection ${id}`);
    const total = await sumActiveCollectionsForOrder(tx, existing.orderId);
    await syncPaymentStatusFromCollections(tx, existing.orderId, total, adminId, 'void');
    return serializeCollection(row);
  });
}

// --- Reconciliation ---

function serializeReconciliation(row: Awaited<ReturnType<typeof insertReconciliation>>) {
  return {
    id: row.id,
    date: row.date.toISOString(),
    bookCashMinor: row.bookCashMinor,
    physicalCashMinor: row.physicalCashMinor,
    differenceMinor: row.differenceMinor,
    note: row.note,
    recordedByAdminId: row.recordedByAdminId,
    createdAt: row.createdAt.toISOString(),
  };
}

// bookCashMinor and differenceMinor are computed here, server-side, from
// live totals — never client-submitted (spec's own house rule: no core
// financial metric relies on a manually typed total).
export async function createReconciliationAdmin(
  db: Queryable,
  input: z.infer<typeof createReconciliationBodySchema>,
  adminId: string,
) {
  const { bookCashMinor } = await computeBookCash(db);
  const differenceMinor = input.physicalCashMinor - bookCashMinor;

  const row = await insertReconciliation(db, {
    date: new Date(input.date),
    bookCashMinor,
    physicalCashMinor: input.physicalCashMinor,
    differenceMinor,
    note: input.note ?? null,
    recordedByAdminId: adminId,
  });
  return serializeReconciliation(row);
}

export async function listReconciliationsAdmin(db: Queryable) {
  const rows = await findReconciliations(db);
  return rows.map(serializeReconciliation);
}

// --- Book cash: the pot (owner, 2026-11-06) ---

// THE ONE DEFINITION of the cash the business holds, used by the dashboard, every new reconciliation and the Partners
// page: funding + money collected − expenses paid from the pot − reimbursements paid out to partners. An expense a
// partner paid personally never left the pot, so it is not subtracted; an expense whose payer is not recorded still is
// (lib/potExpense.ts), so the figure did not move the day payers shipped. Old reconciliation rows keep the figure they
// stored. Book cash is NET OF REFUNDS: money received on every order that is not refunded (cash still held on a
// cancelled order is still in the till, so it stays in). This assumes a refund returns the whole order, which is the
// only refund FOKAK has. It becomes wrong the day partial refunds exist: revisit it then (see LIVE_ORDER in
// orders/repository.ts and docs/open-items.md).
async function computeBookCash(db: Queryable) {
  const [fundingMinor, salesSummary, paidFromPotMinor, reimbursedMinor] = await Promise.all([
    sumActiveFunding(db),
    getSalesSummaryForFinance(db),
    sumActivePotExpenses(db),
    sumActiveReimbursements(db),
  ]);
  const collectedMinor = salesSummary.collectedForBookCashMinor;
  return {
    fundingMinor,
    collectedMinor,
    paidFromPotMinor,
    reimbursedMinor,
    bookCashMinor: fundingMinor + collectedMinor - paidFromPotMinor - reimbursedMinor,
    salesSummary,
  };
}

// --- Dashboard ---

export async function getFinanceDashboardAdmin(db: Queryable) {
  const [book, expensesTotal, reconciliationRows] = await Promise.all([
    computeBookCash(db),
    sumActiveExpenses(db),
    findReconciliations(db),
  ]);
  const { salesSummary } = book;
  const latest = reconciliationRows[0] ?? null;

  return {
    totalFundingMinor: book.fundingMinor,
    totalExpensesMinor: expensesTotal,
    expensesPaidFromPotMinor: book.paidFromPotMinor,
    reimbursedMinor: book.reimbursedMinor,
    bookCashMinor: book.bookCashMinor,
    // The three sales figures (owner-approved 2026-09-20), in the order they are shown.
    collectedMinor: salesSummary.collectedMinor,
    toCollectMinor: salesSummary.toCollectMinor,
    bookedMinor: salesSummary.bookedMinor,
    awaitingPaymentCount: salesSummary.awaitingPaymentCount,
    heldOnCancelledMinor: salesSummary.heldOnCancelledMinor,
    heldOnCancelledCount: salesSummary.heldOnCancelledCount,
    latestPhysicalCashMinor: latest?.physicalCashMinor ?? null,
    latestReconciliationDifferenceMinor: latest?.differenceMinor ?? null,
  };
}

// --- Partners, reimbursements and balances (owner, 2026-11-06). OWNER only, except listPartnerOptionsAdmin. ---

type PartnerRow = Awaited<ReturnType<typeof findPartners>>[number];

function serializePartner(row: PartnerRow) {
  return { id: row.id, name: row.name, isActive: row.isActive, createdAt: row.createdAt.toISOString() };
}

export async function listPartnersAdmin(db: Queryable) {
  return (await findPartners(db)).map(serializePartner);
}

// Names only, for the forms STAFF use: the Paid by / Partner dropdowns (which offer the active ones) and the names on
// past rows and in the CSV export (which need the inactive ones too). Nothing about money.
export async function listPartnerOptionsAdmin(db: Queryable) {
  return (await findPartners(db)).map((p) => ({ id: p.id, name: p.name, isActive: p.isActive }));
}

const PARTNER_NAME_TAKEN = 'A partner with this name already exists.';

export async function createPartnerAdmin(db: Queryable, name: string) {
  const trimmed = name.trim();
  // The database refuses two names that differ only in case (partners_name_lower_unique); this says it plainly first.
  if (await findPartnerByNameAnyCase(db, trimmed)) throw new AppError(409, 'PARTNER_NAME_TAKEN', PARTNER_NAME_TAKEN);
  try {
    return serializePartner(await insertPartner(db, { name: trimmed }));
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError(409, 'PARTNER_NAME_TAKEN', PARTNER_NAME_TAKEN);
    }
    throw error;
  }
}

// Deactivating hides a partner from the dropdowns; every past row and their balance stay.
export async function setPartnerActiveAdmin(db: Queryable, id: string, isActive: boolean) {
  const row = await setPartnerActiveById(db, id, isActive);
  if (!row) throw new AppError(404, 'PARTNER_NOT_FOUND', 'Partner not found');
  return serializePartner(row);
}

type ReimbursementRow = Awaited<ReturnType<typeof findPartnerReimbursements>>[number];

function serializeReimbursement(row: ReimbursementRow) {
  return {
    id: row.id,
    partnerId: row.partnerId,
    date: row.date.toISOString(),
    amountMinor: row.amountMinor,
    paymentMethod: row.paymentMethod,
    notes: row.notes,
    recordedByAdminId: row.recordedByAdminId,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    voidedByAdminId: row.voidedByAdminId,
    voidReason: row.voidReason,
  };
}

export async function createReimbursementAdmin(
  db: Queryable,
  input: z.infer<typeof createReimbursementBodySchema>,
  adminId: string,
) {
  await requireActivePartner(db, input.partnerId);
  if (input.date > shopToday()) throw new AppError(400, 'DATE_IN_FUTURE', 'The date is in the future.');
  const row = await insertPartnerReimbursement(db, {
    partnerId: input.partnerId,
    date: shopDateInstant(input.date),
    amountMinor: input.amountMinor,
    paymentMethod: input.paymentMethod,
    notes: input.notes ?? null,
    recordedByAdminId: adminId,
  });
  return serializeReimbursement(row);
}

export async function listReimbursementsAdmin(db: Queryable) {
  return (await findPartnerReimbursements(db)).map(serializeReimbursement);
}

export async function voidReimbursementAdmin(db: Queryable, id: string, reason: string, adminId: string) {
  const row = await voidPartnerReimbursementById(db, id, adminId, reason);
  if (row) return serializeReimbursement(row);
  const existing = await findPartnerReimbursementById(db, id);
  if (!existing) throw new AppError(404, 'REIMBURSEMENT_NOT_FOUND', 'Reimbursement not found');
  throw new AppError(409, 'ALREADY_VOIDED', 'This reimbursement is already voided');
}

// The pot and each partner's two SEPARATE figures (owner, 2026-11-06):
//   capital  = funding they put in that is not a loan                — never added to the balance
//   balance  = what they fronted + what they lent − what was paid back to them
// A positive balance is what the business owes them; a negative one is what they owe the business.
export async function getPartnerBalancesAdmin(db: Queryable) {
  const [book, unrecordedPayer, partnerRows, funding, fronted, reimbursed] = await Promise.all([
    computeBookCash(db),
    summarizeUnrecordedPayerExpenses(db),
    findPartners(db),
    sumFundingByPartner(db),
    sumFrontedByPartner(db),
    sumReimbursedByPartner(db),
  ]);
  const fundingBy = new Map(funding.map((r) => [r.partnerId, r]));
  const frontedBy = new Map(fronted.map((r) => [r.partnerId, r.totalMinor]));
  const reimbursedBy = new Map(reimbursed.map((r) => [r.partnerId, r.totalMinor]));
  const unattributed = fundingBy.get(null);

  return {
    pot: {
      balanceMinor: book.bookCashMinor,
      fundingMinor: book.fundingMinor,
      collectedMinor: book.collectedMinor,
      paidFromPotMinor: book.paidFromPotMinor,
      reimbursedMinor: book.reimbursedMinor,
    },
    unrecordedPayer,
    unattributedFundingMinor: (unattributed?.capitalMinor ?? 0) + (unattributed?.loanMinor ?? 0),
    partners: partnerRows.map((p) => {
      const capitalMinor = fundingBy.get(p.id)?.capitalMinor ?? 0;
      const loanMinor = fundingBy.get(p.id)?.loanMinor ?? 0;
      const frontedMinor = frontedBy.get(p.id) ?? 0;
      const reimbursedMinor = reimbursedBy.get(p.id) ?? 0;
      return {
        id: p.id,
        name: p.name,
        isActive: p.isActive,
        capitalMinor,
        frontedMinor,
        loanMinor,
        reimbursedMinor,
        balanceMinor: frontedMinor + loanMinor - reimbursedMinor,
      };
    }),
  };
}
