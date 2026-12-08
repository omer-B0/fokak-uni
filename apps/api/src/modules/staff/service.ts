import argon2 from 'argon2';
import type { z } from 'zod';
import type { Db, Queryable } from '../../db/client.js';
import type { staffUsers } from '../../db/schema/index.js';
import { AppError } from '../../lib/errors.js';
import { checkRateLimit } from '../../lib/rateLimit.js';
import { generateSessionToken, hashSessionToken, sessionExpiryFromNow } from './lib/session.js';
import type { createStaffUserBodySchema, updateStaffUserBodySchema } from './adminSchemas.js';
import {
  findActiveStaffRoster,
  findActiveStaffSessionWithUser,
  findStaffUserById,
  findStaffUsers,
  insertStaffSession,
  insertStaffUser,
  revokeStaffSessionByTokenHash,
  updateStaffUserById,
} from './repository.js';

export type AuthenticatedStaff = {
  id: string;
  name: string;
  role: 'BOOTH_STAFF';
};

const GENERIC_LOGIN_ERROR = 'Incorrect PIN';
const LOGIN_MAX_ATTEMPTS_PER_IP = 20;
const LOGIN_MAX_ATTEMPTS_PER_STAFF = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

// No dummy-hash timing-safety trick here (unlike admin login) — a
// staffUserId is a UUID the client already has from the roster tile list,
// not a guessable secret the way an email address is, so there's no
// meaningful "does this staff member exist" enumeration to defend against
// via timing. Rate limiting still matters: a 4-6 digit PIN is a much
// weaker secret space than a real password, so brute-forcing it is
// realistic without a tight attempt limit.
export async function loginStaff(
  db: Db,
  staffUserId: string,
  pin: string,
  ip: string,
  sessionSecret: string,
): Promise<{ staff: AuthenticatedStaff; token: string; expiresAt: Date }> {
  if (
    !checkRateLimit(`staff-login:ip:${ip}`, LOGIN_MAX_ATTEMPTS_PER_IP, LOGIN_WINDOW_MS) ||
    !checkRateLimit(`staff-login:staff:${staffUserId}`, LOGIN_MAX_ATTEMPTS_PER_STAFF, LOGIN_WINDOW_MS)
  ) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please try again later.');
  }

  const staff = await findStaffUserById(db, staffUserId);
  const pinValid = staff ? await argon2.verify(staff.pinHash, pin) : false;

  if (!staff || !staff.isActive || !pinValid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR);
  }

  const token = generateSessionToken();
  const expiresAt = sessionExpiryFromNow();
  await insertStaffSession(db, {
    staffUserId: staff.id,
    tokenHash: hashSessionToken(token, sessionSecret),
    expiresAt,
  });

  return { staff: { id: staff.id, name: staff.name, role: staff.role }, token, expiresAt };
}

export async function logoutStaff(db: Db, token: string, sessionSecret: string): Promise<void> {
  await revokeStaffSessionByTokenHash(db, hashSessionToken(token, sessionSecret));
}

export async function listStaffRoster(db: Queryable) {
  return findActiveStaffRoster(db);
}

export async function verifyStaffSessionToken(
  db: Queryable,
  token: string,
  sessionSecret: string,
): Promise<AuthenticatedStaff | null> {
  const session = await findActiveStaffSessionWithUser(db, hashSessionToken(token, sessionSecret));
  if (!session) return null;
  return { id: session.staff.id, name: session.staff.name, role: session.staff.role };
}

// --- Admin management of staff accounts ---

function serializeStaffUser(row: Awaited<ReturnType<typeof insertStaffUser>>) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    role: row.role,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createStaffUserAdmin(db: Queryable, input: z.infer<typeof createStaffUserBodySchema>) {
  const pinHash = await argon2.hash(input.pin, { type: argon2.argon2id });
  const row = await insertStaffUser(db, { name: input.name, phone: input.phone ?? null, pinHash });
  return serializeStaffUser(row);
}

export async function listStaffUsersAdmin(db: Queryable) {
  const rows = await findStaffUsers(db);
  return rows.map(serializeStaffUser);
}

export async function updateStaffUserAdmin(db: Queryable, id: string, input: z.infer<typeof updateStaffUserBodySchema>) {
  const values: Partial<typeof staffUsers.$inferInsert> = {
    name: input.name,
    phone: input.phone,
    isActive: input.isActive,
  };
  if (input.pin) {
    values.pinHash = await argon2.hash(input.pin, { type: argon2.argon2id });
  }
  const row = await updateStaffUserById(db, id, values);
  if (!row) throw new AppError(404, 'STAFF_USER_NOT_FOUND', 'Staff user not found');
  return serializeStaffUser(row);
}
