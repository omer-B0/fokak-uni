import { z } from 'zod';

export const adminBoxSizeSchema = z.object({
  id: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  slug: z.string(),
  capacity: z.number().int(),
  pricingMode: z.enum(['FIXED']),
  basePriceMinor: z.number().int(),
  minPerVariant: z.number().int(),
  maxPerVariant: z.number().int().nullable(),
  requireFull: z.boolean(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const listBoxSizesAdminSchema = {
  response: { 200: z.object({ items: z.array(adminBoxSizeSchema) }) },
};

export const boxSizeIdParamsSchema = z.object({ id: z.string().uuid() });

export const createBoxSizeBodySchema = z.object({
  nameEn: z.string().trim().min(1).max(200),
  nameAr: z.string().trim().min(1).max(200),
  slug: z.string().trim().min(1).max(200),
  capacity: z.number().int().positive(),
  // FIXED is the only pricing mode implemented in V1 (decision #3) — the
  // field still round-trips through the API rather than being hardcoded
  // here, so a future strategy addition only touches the enum + registry.
  pricingMode: z.enum(['FIXED']).optional(),
  basePriceMinor: z.number().int().positive(),
  minPerVariant: z.number().int().nonnegative().optional(),
  maxPerVariant: z.number().int().positive().nullable().optional(),
  requireFull: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const createBoxSizeSchema = {
  body: createBoxSizeBodySchema,
  response: { 201: adminBoxSizeSchema },
};

export const updateBoxSizeBodySchema = createBoxSizeBodySchema.partial();

export const updateBoxSizeSchema = {
  params: boxSizeIdParamsSchema,
  body: updateBoxSizeBodySchema,
  response: { 200: adminBoxSizeSchema },
};

export const deleteBoxSizeSchema = {
  params: boxSizeIdParamsSchema,
};
