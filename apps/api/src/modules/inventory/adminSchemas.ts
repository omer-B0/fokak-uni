import { z } from 'zod';

export const stockableTypeSchema = z.enum(['SUPPLY_ITEM', 'FLAVOR_VARIANT']);
export const movementTypeSchema = z.enum([
  'PURCHASE_IN',
  'PRODUCTION_IN',
  'TRANSFER_IN',
  'TRANSFER_OUT',
  'SALE_OUT',
  'WASTE',
  'ADJUSTMENT',
]);

// --- Adjustments (the only way stock enters the ledger in Phase D — no
// purchasing/production pipeline is wired to inventory yet) ---

export const movementSchema = z.object({
  id: z.string().uuid(),
  locationId: z.string().uuid(),
  stockableType: stockableTypeSchema,
  stockableId: z.string().uuid(),
  quantityDelta: z.number(),
  movementType: movementTypeSchema,
  referenceType: z.string().nullable(),
  referenceId: z.string().uuid().nullable(),
  occurredAt: z.string(),
  notes: z.string().nullable(),
  createdAt: z.string(),
});

export const recordAdjustmentBodySchema = z.object({
  locationId: z.string().uuid(),
  stockableType: stockableTypeSchema,
  stockableId: z.string().uuid(),
  // Can be negative (a correction downward) or positive (crediting initial
  // stock) — this is the one movement type that isn't sign-constrained,
  // since it's a manual correction, not a directional event.
  quantityDelta: z.number().refine((v) => v !== 0, 'quantityDelta must not be zero'),
  notes: z.string().trim().max(1000).optional(),
});

export const recordAdjustmentSchema = {
  body: recordAdjustmentBodySchema,
  response: { 201: movementSchema },
};

export const locationIdParamsSchema = z.object({ id: z.string().uuid() });

export const stockLevelRowSchema = z.object({
  stockableType: stockableTypeSchema,
  stockableId: z.string().uuid(),
  name: z.string(),
  quantityOnHand: z.number(),
});

export const getStockLevelsSchema = {
  params: locationIdParamsSchema,
  response: { 200: z.object({ items: z.array(stockLevelRowSchema) }) },
};

export const getMovementsForLocationSchema = {
  params: locationIdParamsSchema,
  response: { 200: z.object({ items: z.array(movementSchema) }) },
};

// --- Stock transfers ---

export const stockTransferSchema = z.object({
  id: z.string().uuid(),
  fromLocationId: z.string().uuid(),
  toLocationId: z.string().uuid(),
  stockableType: stockableTypeSchema,
  stockableId: z.string().uuid(),
  quantity: z.number(),
  status: z.string(),
  sentAt: z.string(),
});

export const createStockTransferBodySchema = z
  .object({
    fromLocationId: z.string().uuid(),
    toLocationId: z.string().uuid(),
    stockableType: stockableTypeSchema,
    stockableId: z.string().uuid(),
    quantity: z.number().positive(),
    notes: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.fromLocationId !== v.toLocationId, {
    message: 'A transfer must be between two different locations',
    path: ['toLocationId'],
  });

export const createStockTransferSchema = {
  body: createStockTransferBodySchema,
  response: { 201: stockTransferSchema },
};

export const listStockTransfersSchema = {
  response: { 200: z.object({ items: z.array(stockTransferSchema) }) },
};

// --- Waste records ---

export const wasteRecordSchema = z.object({
  id: z.string().uuid(),
  locationId: z.string().uuid(),
  stockableType: stockableTypeSchema,
  stockableId: z.string().uuid(),
  quantity: z.number(),
  reason: z.string(),
  createdAt: z.string(),
});

export const createWasteRecordBodySchema = z.object({
  locationId: z.string().uuid(),
  stockableType: stockableTypeSchema,
  stockableId: z.string().uuid(),
  quantity: z.number().positive(),
  reason: z.string().trim().min(1).max(500),
});

export const createWasteRecordSchema = {
  body: createWasteRecordBodySchema,
  response: { 201: wasteRecordSchema },
};

export const listWasteRecordsSchema = {
  response: { 200: z.object({ items: z.array(wasteRecordSchema) }) },
};
