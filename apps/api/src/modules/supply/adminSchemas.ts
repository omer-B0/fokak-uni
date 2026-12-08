import { z } from 'zod';

export const unitSchema = z.enum(['G', 'ML', 'PCS']);
export const supplyItemTypeSchema = z.enum(['INGREDIENT', 'PACKAGING', 'CONSUMABLE']);
export const apInvoiceStatusSchema = z.enum(['OPEN', 'PARTIALLY_PAID', 'PAID', 'VOID']);
export const paymentMethodSchema = z.enum(['CASH', 'INSTAPAY', 'BANK_TRANSFER', 'CARD', 'WALLET', 'OTHER']);

const idParamsSchema = z.object({ id: z.string().uuid() });

// --- Supply items ---

export const supplyItemSchema = z.object({
  id: z.string().uuid(),
  itemCode: z.string().nullable(),
  name: z.string(),
  brand: z.string().nullable(),
  itemType: supplyItemTypeSchema,
  baseUnit: unitSchema,
  // Drizzle's numeric() columns come back from the DB as strings (avoids
  // JS float precision loss for arbitrary-precision NUMERIC) — converted to
  // a plain number at the service layer for the API response; well within
  // safe-float range at these quantities (see supply/service.ts).
  densityGPerMl: z.number().nullable(),
  isActive: z.boolean(),
  notes: z.string().nullable(),
  createdAt: z.string(),
});

export const createSupplyItemBodySchema = z.object({
  itemCode: z.string().trim().max(100).optional(),
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(200).optional(),
  itemType: supplyItemTypeSchema,
  baseUnit: unitSchema,
  densityGPerMl: z.number().positive().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const createSupplyItemSchema = {
  body: createSupplyItemBodySchema,
  response: { 201: supplyItemSchema },
};

export const listSupplyItemsQuerySchema = z.object({ itemType: supplyItemTypeSchema.optional() });

export const listSupplyItemsSchema = {
  querystring: listSupplyItemsQuerySchema,
  response: { 200: z.object({ items: z.array(supplyItemSchema) }) },
};

export const updateSupplyItemBodySchema = z.object({
  itemCode: z.string().trim().max(100).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  brand: z.string().trim().max(200).optional(),
  densityGPerMl: z.number().positive().optional(),
  isActive: z.boolean().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const updateSupplyItemSchema = {
  params: idParamsSchema,
  body: updateSupplyItemBodySchema,
  response: { 200: supplyItemSchema },
};

// --- Price history ---

export const supplyItemPriceSchema = z.object({
  id: z.string().uuid(),
  supplyItemId: z.string().uuid(),
  supplierId: z.string().uuid().nullable(),
  packQuantity: z.number(), // see supplyItemSchema's densityGPerMl note above
  packUnit: unitSchema,
  packPriceMinor: z.number().int(),
  effectiveFrom: z.string(),
  recordedByAdminId: z.string().uuid().nullable(),
  createdAt: z.string(),
});

export const recordSupplyItemPriceBodySchema = z.object({
  supplierId: z.string().uuid().optional(),
  packQuantity: z.number().positive(),
  packUnit: unitSchema,
  packPriceMinor: z.number().int().positive(),
  effectiveFrom: z.string().datetime().or(z.string().date()).optional(),
});

export const recordSupplyItemPriceSchema = {
  params: idParamsSchema,
  body: recordSupplyItemPriceBodySchema,
  response: { 201: supplyItemPriceSchema },
};

export const listPriceHistorySchema = {
  params: idParamsSchema,
  response: { 200: z.object({ items: z.array(supplyItemPriceSchema) }) },
};

// --- Suppliers ---

export const supplierSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  contactName: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  paymentTermsDays: z.number().int().nullable(),
  isActive: z.boolean(),
  notes: z.string().nullable(),
  createdAt: z.string(),
});

export const createSupplierBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  contactName: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().email().max(200).optional(),
  paymentTermsDays: z.number().int().positive().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const createSupplierSchema = {
  body: createSupplierBodySchema,
  response: { 201: supplierSchema },
};

export const listSuppliersSchema = {
  response: { 200: z.object({ items: z.array(supplierSchema) }) },
};

export const updateSupplierBodySchema = createSupplierBodySchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const updateSupplierSchema = {
  params: idParamsSchema,
  body: updateSupplierBodySchema,
  response: { 200: supplierSchema },
};

// --- Supplier <-> item links ---

export const supplierItemSchema = z.object({
  id: z.string().uuid(),
  supplierId: z.string().uuid(),
  supplyItemId: z.string().uuid(),
  supplierItemCode: z.string().nullable(),
  isPreferred: z.boolean(),
  leadTimeDays: z.number().int().nullable(),
  createdAt: z.string(),
});

export const createSupplierItemBodySchema = z.object({
  supplierId: z.string().uuid(),
  supplyItemId: z.string().uuid(),
  supplierItemCode: z.string().trim().max(100).optional(),
  isPreferred: z.boolean().optional(),
  leadTimeDays: z.number().int().positive().optional(),
});

export const createSupplierItemSchema = {
  body: createSupplierItemBodySchema,
  response: { 201: supplierItemSchema },
};

export const listSupplierItemsQuerySchema = z.object({
  supplierId: z.string().uuid().optional(),
  supplyItemId: z.string().uuid().optional(),
});

export const listSupplierItemsSchema = {
  querystring: listSupplierItemsQuerySchema,
  response: { 200: z.object({ items: z.array(supplierItemSchema) }) },
};

// --- Accounts payable ledger ---

export const supplierInvoiceSchema = z.object({
  id: z.string().uuid(),
  supplierId: z.string().uuid(),
  invoiceNumber: z.string().nullable(),
  amountMinor: z.number().int(),
  dueDate: z.string().nullable(),
  status: apInvoiceStatusSchema,
  relatedExpenseId: z.string().uuid().nullable(),
  createdAt: z.string(),
});

export const createSupplierInvoiceBodySchema = z.object({
  supplierId: z.string().uuid(),
  invoiceNumber: z.string().trim().max(100).optional(),
  amountMinor: z.number().int().positive(),
  dueDate: z.string().datetime().or(z.string().date()).optional(),
  relatedExpenseId: z.string().uuid().optional(),
});

export const createSupplierInvoiceSchema = {
  body: createSupplierInvoiceBodySchema,
  response: { 201: supplierInvoiceSchema },
};

export const listSupplierInvoicesQuerySchema = z.object({ supplierId: z.string().uuid() });

export const listSupplierInvoicesSchema = {
  querystring: listSupplierInvoicesQuerySchema,
  response: { 200: z.object({ items: z.array(supplierInvoiceSchema) }) },
};

export const supplierPaymentSchema = z.object({
  id: z.string().uuid(),
  supplierInvoiceId: z.string().uuid(),
  date: z.string(),
  amountMinor: z.number().int(),
  method: paymentMethodSchema,
  reference: z.string().nullable(),
  recordedByAdminId: z.string().uuid().nullable(),
  createdAt: z.string(),
});

export const recordSupplierPaymentBodySchema = z.object({
  date: z.string().datetime().or(z.string().date()),
  amountMinor: z.number().int().positive(),
  method: paymentMethodSchema,
  reference: z.string().trim().max(200).optional(),
});

export const recordSupplierPaymentSchema = {
  params: idParamsSchema,
  body: recordSupplierPaymentBodySchema,
  response: { 201: supplierPaymentSchema },
};

export const listSupplierPaymentsSchema = {
  params: idParamsSchema,
  response: { 200: z.object({ items: z.array(supplierPaymentSchema) }) },
};

export const supplierApBalanceSchema = z.object({
  invoicedMinor: z.number().int(),
  paidMinor: z.number().int(),
  balanceMinor: z.number().int(),
});

export const getSupplierApBalanceSchema = {
  params: idParamsSchema,
  response: { 200: supplierApBalanceSchema },
};
