import { z } from 'zod';

export const staffUserSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  role: z.literal('BOOTH_STAFF'),
  isActive: z.boolean(),
  createdAt: z.string(),
});

const pinSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{4,6}$/, 'PIN must be 4-6 digits');

export const createStaffUserBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(50).optional(),
  pin: pinSchema,
});

export const createStaffUserSchema = {
  body: createStaffUserBodySchema,
  response: { 201: staffUserSchema },
};

export const listStaffUsersSchema = {
  response: { 200: z.object({ items: z.array(staffUserSchema) }) },
};

export const staffUserIdParamsSchema = z.object({ id: z.string().uuid() });

export const updateStaffUserBodySchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().max(50).optional(),
  isActive: z.boolean().optional(),
  pin: pinSchema.optional(),
});

export const updateStaffUserSchema = {
  params: staffUserIdParamsSchema,
  body: updateStaffUserBodySchema,
  response: { 200: staffUserSchema },
};
