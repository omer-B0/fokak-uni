import { z } from 'zod';
import { ADMIN_PASSWORD_MAX_LENGTH, ADMIN_PASSWORD_MIN_LENGTH } from './lib/password.js';

// Local to apps/api, not packages/shared: nothing outside the API consumes
// these yet since Phase 4 ships no admin frontend (see the project's design notes §8) — add
// them to packages/shared if/when an admin UI is built.
export const loginRequestSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
});

export const adminSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  role: z.enum(['OWNER', 'STAFF']),
});

export const loginSchema = {
  body: loginRequestSchema,
  response: {
    200: adminSummarySchema,
  },
};

export const meSchema = {
  response: {
    200: adminSummarySchema,
  },
};

// --- Admin → Users (owner, 2026-11-06) ---

export const adminUserSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  role: z.enum(['OWNER', 'STAFF']),
  isActive: z.boolean(),
  createdAt: z.string(),
});

export const listAdminUsersSchema = {
  response: { 200: z.object({ items: z.array(adminUserSchema) }) },
};

export const createAdminUserBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(254),
  password: z
    .string()
    .min(ADMIN_PASSWORD_MIN_LENGTH, `Password must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters`)
    .max(ADMIN_PASSWORD_MAX_LENGTH, `Password must be at most ${ADMIN_PASSWORD_MAX_LENGTH} characters`),
  role: z.enum(['OWNER', 'STAFF']),
});

export const createAdminUserSchema = {
  body: createAdminUserBodySchema,
  response: { 201: adminUserSchema },
};

// Only isActive: the role of an existing admin is not changeable here (owner, 2026-11-06).
export const updateAdminUserSchema = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({ isActive: z.boolean() }).strict(),
  response: { 200: adminUserSchema },
};
