import { z } from 'zod';

export const locationTypeSchema = z.enum(['KITCHEN', 'BOOTH', 'WAREHOUSE']);

export const adminLocationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  type: locationTypeSchema,
  address: z.string().nullable(),
  isActive: z.boolean(),
  createdAt: z.string(),
});

export const listLocationsAdminSchema = {
  response: { 200: z.object({ items: z.array(adminLocationSchema) }) },
};

export const createLocationBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  type: locationTypeSchema,
  address: z.string().trim().max(500).optional(),
});

export const createLocationSchema = {
  body: createLocationBodySchema,
  response: { 201: adminLocationSchema },
};

export const locationIdParamsSchema = z.object({ id: z.string().uuid() });

export const updateLocationBodySchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  address: z.string().trim().max(500).optional(),
  isActive: z.boolean().optional(),
});

export const updateLocationSchema = {
  params: locationIdParamsSchema,
  body: updateLocationBodySchema,
  response: { 200: adminLocationSchema },
};
