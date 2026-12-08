import { z } from 'zod';
import { pinAreaSchema, pinAreasSchema } from '@fokak/shared';

export const adminShippingZoneSchema = z.object({
  id: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  governorates: z.array(z.string()),
  feeMinor: z.number().int(),
  freeShippingThresholdMinor: z.number().int().nullable(),
  etaDaysMin: z.number().int().nullable(),
  etaDaysMax: z.number().int().nullable(),
  isActive: z.boolean(),
  pinAreas: pinAreasSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const listShippingZonesAdminSchema = {
  response: { 200: z.object({ items: z.array(adminShippingZoneSchema) }) },
};

export const shippingZoneIdParamsSchema = z.object({ id: z.string().uuid() });

export const createShippingZoneBodySchema = z.object({
  nameEn: z.string().trim().min(1).max(200),
  nameAr: z.string().trim().min(1).max(200),
  governorates: z.array(z.string().trim().min(1)).min(1),
  feeMinor: z.number().int().nonnegative(),
  freeShippingThresholdMinor: z.number().int().positive().nullable().optional(),
  etaDaysMin: z.number().int().positive().nullable().optional(),
  etaDaysMax: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
  // Each governorate's pin box (migration 0021). Every box is checked by pinAreaSchema (inside Egypt, west < east,
  // south < north, no side over 2 degrees); the service also refuses a box for a governorate the zone does not deliver.
  // null clears them all.
  pinAreas: pinAreasSchema.nullable().optional(),
});

export const createShippingZoneSchema = {
  body: createShippingZoneBodySchema,
  response: { 201: adminShippingZoneSchema },
};

export const updateShippingZoneBodySchema = createShippingZoneBodySchema.partial();

export const updateShippingZoneSchema = {
  params: shippingZoneIdParamsSchema,
  body: updateShippingZoneBodySchema,
  response: { 200: adminShippingZoneSchema },
};

// One governorate's box (owner, 2026-12-08): what the editor's Save sends. Only this governorate changes; the server
// keeps every other box on the zone as it is stored at that moment. `area: null` clears it.
export const setZonePinAreaBodySchema = z
  .object({ governorate: z.string().trim().min(1).max(100), area: pinAreaSchema.nullable() })
  .strict();

export const setZonePinAreaSchema = {
  params: shippingZoneIdParamsSchema,
  body: setZonePinAreaBodySchema,
  response: { 200: adminShippingZoneSchema },
};

export const deleteShippingZoneSchema = {
  params: shippingZoneIdParamsSchema,
};
