import type { z } from 'zod';
import type { Db, Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import type { PriceHistoryInfo, SupplyItemCostInfo, Unit } from '../recipes/costing.js';
import type {
  createSupplierBodySchema,
  createSupplierInvoiceBodySchema,
  createSupplierItemBodySchema,
  createSupplyItemBodySchema,
  recordSupplierPaymentBodySchema,
  recordSupplyItemPriceBodySchema,
  updateSupplierBodySchema,
  updateSupplyItemBodySchema,
} from './adminSchemas.js';
import {
  findLatestPriceAsOf,
  findPriceHistoryForItem,
  findSupplierApBalance,
  findSupplierById,
  lockSupplierInvoiceById,
  findSupplierInvoices,
  findSupplierItems,
  findSupplierPaymentsForInvoice,
  findSuppliers,
  findSupplyItemById,
  findSupplyItems,
  insertSupplier,
  insertSupplierInvoice,
  insertSupplierItem,
  insertSupplierPayment,
  insertSupplyItem,
  insertSupplyItemPrice,
  sumPaymentsForInvoice,
  updateSupplierInvoiceStatus,
  updateSupplierById,
  updateSupplyItemById,
} from './repository.js';

// --- Supply items ---

function serializeSupplyItem(row: Awaited<ReturnType<typeof insertSupplyItem>>) {
  return {
    id: row.id,
    itemCode: row.itemCode,
    name: row.name,
    brand: row.brand,
    itemType: row.itemType,
    baseUnit: row.baseUnit,
    densityGPerMl: row.densityGPerMl === null ? null : Number(row.densityGPerMl),
    isActive: row.isActive,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
  };
}

// Existence check + name lookup for other modules (FOKAK OS Phase D's
// inventory module) to call — service -> service, the correct cross-module
// direction.
export async function getSupplyItemOrThrow(db: Queryable, id: string) {
  const row = await findSupplyItemById(db, id);
  if (!row) throw new AppError(404, 'SUPPLY_ITEM_NOT_FOUND', 'Supply item not found');
  return serializeSupplyItem(row);
}

export async function createSupplyItemAdmin(db: Queryable, input: z.infer<typeof createSupplyItemBodySchema>) {
  const row = await insertSupplyItem(db, {
    itemCode: input.itemCode ?? null,
    name: input.name,
    brand: input.brand ?? null,
    itemType: input.itemType,
    baseUnit: input.baseUnit,
    densityGPerMl: input.densityGPerMl !== undefined ? String(input.densityGPerMl) : null,
    notes: input.notes ?? null,
  });
  return serializeSupplyItem(row);
}

export async function listSupplyItemsAdmin(
  db: Queryable,
  itemType?: z.infer<typeof createSupplyItemBodySchema>['itemType'],
) {
  const rows = await findSupplyItems(db, itemType);
  return rows.map(serializeSupplyItem);
}

export async function updateSupplyItemAdmin(
  db: Queryable,
  id: string,
  input: z.infer<typeof updateSupplyItemBodySchema>,
) {
  const row = await updateSupplyItemById(db, id, {
    ...input,
    densityGPerMl: input.densityGPerMl !== undefined ? String(input.densityGPerMl) : undefined,
  });
  if (!row) throw new AppError(404, 'SUPPLY_ITEM_NOT_FOUND', 'Supply item not found');
  return serializeSupplyItem(row);
}

// --- Price history ---

function serializePrice(row: Awaited<ReturnType<typeof insertSupplyItemPrice>>) {
  return {
    id: row.id,
    supplyItemId: row.supplyItemId,
    supplierId: row.supplierId,
    packQuantity: Number(row.packQuantity),
    packUnit: row.packUnit,
    packPriceMinor: row.packPriceMinor,
    effectiveFrom: row.effectiveFrom.toISOString(),
    recordedByAdminId: row.recordedByAdminId,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function recordSupplyItemPriceAdmin(
  db: Queryable,
  supplyItemId: string,
  input: z.infer<typeof recordSupplyItemPriceBodySchema>,
  adminId: string,
) {
  const item = await findSupplyItemById(db, supplyItemId);
  if (!item) throw new AppError(404, 'SUPPLY_ITEM_NOT_FOUND', 'Supply item not found');

  const row = await insertSupplyItemPrice(db, {
    supplyItemId,
    supplierId: input.supplierId ?? null,
    packQuantity: String(input.packQuantity),
    packUnit: input.packUnit,
    packPriceMinor: input.packPriceMinor,
    effectiveFrom: input.effectiveFrom ? new Date(input.effectiveFrom) : new Date(),
    recordedByAdminId: adminId,
  });
  return serializePrice(row);
}

export async function listPriceHistoryAdmin(db: Queryable, supplyItemId: string) {
  const rows = await findPriceHistoryForItem(db, supplyItemId);
  return rows.map(serializePrice);
}

// Resolves a supply item's cost-relevant static info + its latest price as
// of a given date into the shapes modules/recipes/costing.ts's pure
// functions expect — the one place this module's data crosses into the
// costing engine. Returns { price: null } when no price history exists yet
// (never fabricates a cost) — the caller (recipes/service.ts) decides how
// to surface that.
export async function getSupplyItemCostInfoAsOf(
  db: Queryable,
  supplyItemId: string,
  asOf: Date,
): Promise<{ item: SupplyItemCostInfo; price: PriceHistoryInfo | null } | null> {
  const itemRow = await findSupplyItemById(db, supplyItemId);
  if (!itemRow) return null;

  const priceRow = await findLatestPriceAsOf(db, supplyItemId, asOf);

  return {
    item: {
      supplyItemId: itemRow.id,
      name: itemRow.name,
      baseUnit: itemRow.baseUnit as Unit,
      densityGPerMl: itemRow.densityGPerMl === null ? null : Number(itemRow.densityGPerMl),
    },
    price: priceRow
      ? {
          packQuantity: Number(priceRow.packQuantity),
          packUnit: priceRow.packUnit as Unit,
          packPriceMinor: priceRow.packPriceMinor,
        }
      : null,
  };
}

// --- Suppliers ---

function serializeSupplier(row: Awaited<ReturnType<typeof insertSupplier>>) {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export async function createSupplierAdmin(db: Queryable, input: z.infer<typeof createSupplierBodySchema>) {
  const row = await insertSupplier(db, {
    name: input.name,
    contactName: input.contactName ?? null,
    phone: input.phone ?? null,
    email: input.email ?? null,
    paymentTermsDays: input.paymentTermsDays ?? null,
    notes: input.notes ?? null,
  });
  return serializeSupplier(row);
}

export async function listSuppliersAdmin(db: Queryable) {
  const rows = await findSuppliers(db);
  return rows.map(serializeSupplier);
}

export async function updateSupplierAdmin(db: Queryable, id: string, input: z.infer<typeof updateSupplierBodySchema>) {
  const row = await updateSupplierById(db, id, input);
  if (!row) throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found');
  return serializeSupplier(row);
}

// --- Supplier <-> item links ---

function serializeSupplierItem(row: Awaited<ReturnType<typeof insertSupplierItem>>) {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export async function createSupplierItemAdmin(db: Queryable, input: z.infer<typeof createSupplierItemBodySchema>) {
  const [supplier, item] = await Promise.all([
    findSupplierById(db, input.supplierId),
    findSupplyItemById(db, input.supplyItemId),
  ]);
  if (!supplier) throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found');
  if (!item) throw new AppError(404, 'SUPPLY_ITEM_NOT_FOUND', 'Supply item not found');

  const row = await insertSupplierItem(db, {
    supplierId: input.supplierId,
    supplyItemId: input.supplyItemId,
    supplierItemCode: input.supplierItemCode ?? null,
    isPreferred: input.isPreferred ?? false,
    leadTimeDays: input.leadTimeDays ?? null,
  });
  return serializeSupplierItem(row);
}

export async function listSupplierItemsAdmin(db: Queryable, filters: { supplierId?: string; supplyItemId?: string }) {
  const rows = await findSupplierItems(db, filters);
  return rows.map(serializeSupplierItem);
}

// --- Accounts payable ledger ---

function serializeInvoice(row: Awaited<ReturnType<typeof insertSupplierInvoice>>) {
  return {
    id: row.id,
    supplierId: row.supplierId,
    invoiceNumber: row.invoiceNumber,
    amountMinor: row.amountMinor,
    dueDate: row.dueDate ? row.dueDate.toISOString() : null,
    status: row.status,
    relatedExpenseId: row.relatedExpenseId,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createSupplierInvoiceAdmin(
  db: Queryable,
  input: z.infer<typeof createSupplierInvoiceBodySchema>,
) {
  const supplier = await findSupplierById(db, input.supplierId);
  if (!supplier) throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found');

  const row = await insertSupplierInvoice(db, {
    supplierId: input.supplierId,
    invoiceNumber: input.invoiceNumber ?? null,
    amountMinor: input.amountMinor,
    dueDate: input.dueDate ? new Date(input.dueDate) : null,
    relatedExpenseId: input.relatedExpenseId ?? null,
  });
  return serializeInvoice(row);
}

export async function listSupplierInvoicesAdmin(db: Queryable, supplierId: string) {
  const rows = await findSupplierInvoices(db, supplierId);
  return rows.map(serializeInvoice);
}

function serializePayment(row: Awaited<ReturnType<typeof insertSupplierPayment>>) {
  return {
    id: row.id,
    supplierInvoiceId: row.supplierInvoiceId,
    date: row.date.toISOString(),
    amountMinor: row.amountMinor,
    method: row.method,
    reference: row.reference,
    recordedByAdminId: row.recordedByAdminId,
    createdAt: row.createdAt.toISOString(),
  };
}

// Records a payment, then derives the invoice's status from
// sum(payments) vs amountMinor — OPEN/PARTIALLY_PAID/PAID — same
// derive-don't-cache pattern as Phase A's orders.paymentStatus. A VOID
// invoice is left alone (paying against a voided invoice is refused).
// ONE TRANSACTION (owner, 2026-10-06: "This is money"). The payment row and the invoice's status are written
// together or not at all — it used to insert the payment, then update the status as a separate write, so a failure
// between them left a payment recorded against an invoice still showing OPEN. The invoice is locked first so two
// payments at once cannot each sum without the other (the collections race, 2026-10-05).
export async function recordSupplierPaymentAdmin(
  db: Db,
  supplierInvoiceId: string,
  input: z.infer<typeof recordSupplierPaymentBodySchema>,
  adminId: string,
) {
  return db.transaction(async (tx) => {
    const invoice = await lockSupplierInvoiceById(tx, supplierInvoiceId);
    if (!invoice) throw new AppError(404, 'SUPPLIER_INVOICE_NOT_FOUND', 'Supplier invoice not found');
    if (invoice.status === 'VOID') {
      throw new AppError(409, 'INVOICE_VOID', 'Cannot record a payment against a voided invoice');
    }

    const row = await insertSupplierPayment(tx, {
      supplierInvoiceId,
      date: new Date(input.date),
      amountMinor: input.amountMinor,
      method: input.method,
      reference: input.reference ?? null,
      recordedByAdminId: adminId,
    });

    const totalPaid = await sumPaymentsForInvoice(tx, supplierInvoiceId);
    const newStatus = totalPaid <= 0 ? 'OPEN' : totalPaid >= invoice.amountMinor ? 'PAID' : 'PARTIALLY_PAID';
    await updateSupplierInvoiceStatus(tx, supplierInvoiceId, newStatus);

    return serializePayment(row);
  });
}

export async function listSupplierPaymentsAdmin(db: Queryable, supplierInvoiceId: string) {
  const rows = await findSupplierPaymentsForInvoice(db, supplierInvoiceId);
  return rows.map(serializePayment);
}

export async function getSupplierApBalanceAdmin(db: Queryable, supplierId: string) {
  return findSupplierApBalance(db, supplierId);
}
