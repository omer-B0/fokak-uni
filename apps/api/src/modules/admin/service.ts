import argon2 from 'argon2';
import type { Db, Queryable } from '../../db/client.js';
import { isUniqueViolation } from '../../lib/dbErrors.js';
import { AppError } from '../../lib/errors.js';
import { setLockTimeout } from '../../lib/locks.js';
import {
  findActiveSessionWithAdmin,
  findAdminByEmail,
  findAdminByEmailAnyCase,
  findAdminById,
  findAdminUsers,
  insertAdminSession,
  insertAdminUser,
  lockActiveOwners,
  revokeSessionByTokenHash,
  revokeSessionsForAdmin,
  setAdminActiveById,
} from './repository.js';
import { hashAdminPassword } from './lib/password.js';
import { checkRateLimit } from '../../lib/rateLimit.js';
import { generateSessionToken, hashSessionToken, sessionExpiryFromNow } from './lib/session.js';

// A valid-shaped argon2id hash of a value nobody will ever type, computed
// once at process start. Login always calls argon2.verify exactly once —
// against the real admin's hash if the email matched, against this dummy
// hash otherwise — so a timing attack can't distinguish "no such email"
// from "wrong password" by how long the response took.
const DUMMY_HASH_PROMISE = argon2.hash('fokak-dummy-timing-safety-value', {
  type: argon2.argon2id,
});

const GENERIC_LOGIN_ERROR = 'Invalid email or password';
const LOGIN_MAX_ATTEMPTS_PER_IP = 20;
const LOGIN_MAX_ATTEMPTS_PER_EMAIL = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export type AuthenticatedAdmin = {
  id: string;
  name: string;
  email: string;
  role: 'OWNER' | 'STAFF';
};

export async function login(
  db: Db,
  email: string,
  password: string,
  ip: string,
  sessionSecret: string,
): Promise<{ admin: AuthenticatedAdmin; token: string; expiresAt: Date }> {
  const normalizedEmail = email.trim().toLowerCase();

  if (
    !checkRateLimit(`login:ip:${ip}`, LOGIN_MAX_ATTEMPTS_PER_IP, LOGIN_WINDOW_MS) ||
    !checkRateLimit(`login:email:${normalizedEmail}`, LOGIN_MAX_ATTEMPTS_PER_EMAIL, LOGIN_WINDOW_MS)
  ) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many login attempts. Please try again later.');
  }

  const admin = await findAdminByEmail(db, normalizedEmail);
  const dummyHash = await DUMMY_HASH_PROMISE;

  const passwordValid = admin
    ? await argon2.verify(admin.passwordHash, password)
    : await argon2.verify(dummyHash, password);

  if (!admin || !admin.isActive || !passwordValid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR);
  }

  const token = generateSessionToken();
  const expiresAt = sessionExpiryFromNow();
  await insertAdminSession(db, {
    adminUserId: admin.id,
    tokenHash: hashSessionToken(token, sessionSecret),
    expiresAt,
  });

  return {
    admin: { id: admin.id, name: admin.name, email: admin.email, role: admin.role },
    token,
    expiresAt,
  };
}

export async function logout(db: Db, token: string, sessionSecret: string): Promise<void> {
  await revokeSessionByTokenHash(db, hashSessionToken(token, sessionSecret));
}

export async function verifySessionToken(
  db: Queryable,
  token: string,
  sessionSecret: string,
): Promise<AuthenticatedAdmin | null> {
  const session = await findActiveSessionWithAdmin(db, hashSessionToken(token, sessionSecret));
  if (!session) return null;
  return {
    id: session.admin.id,
    name: session.admin.name,
    email: session.admin.email,
    role: session.admin.role,
  };
}

// --- Admin → Users (owner, 2026-11-06). OWNER only (requireRole('OWNER') on every route). ---

type AdminUserRow = Awaited<ReturnType<typeof findAdminUsers>>[number];

function serializeAdminUser(row: AdminUserRow) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listAdminUsersAdmin(db: Queryable) {
  return (await findAdminUsers(db)).map(serializeAdminUser);
}

const EMAIL_TAKEN = 'An admin with this email already exists.';

export async function createAdminUserAdmin(
  db: Queryable,
  input: { name: string; email: string; password: string; role: 'OWNER' | 'STAFF' },
) {
  // Stored the way login looks it up (trimmed, lower-case), so the new admin can sign in however they type it.
  const email = input.email.trim().toLowerCase();
  if (await findAdminByEmailAnyCase(db, email)) throw new AppError(409, 'ADMIN_EMAIL_TAKEN', EMAIL_TAKEN);
  const passwordHash = await hashAdminPassword(input.password);
  try {
    return serializeAdminUser(await insertAdminUser(db, { name: input.name, email, passwordHash, role: input.role }));
  } catch (error) {
    // Two creates with the same email at once: the unique index refuses the second.
    if (isUniqueViolation(error)) throw new AppError(409, 'ADMIN_EMAIL_TAKEN', EMAIL_TAKEN);
    throw error;
  }
}

// Deactivating signs the admin out everywhere, in the same transaction: an inactive admin's session is already refused
// on every request (findActiveSessionWithAdmin), and revoking means reactivating them later does not bring old sessions
// back either. Guard rails: an OWNER never deactivates themselves, and the last active OWNER is never deactivated.
export async function setAdminUserActiveAdmin(db: Db, actorId: string, targetId: string, isActive: boolean) {
  return db.transaction(async (tx) => {
    const target = await findAdminById(tx, targetId);
    if (!target) throw new AppError(404, 'ADMIN_USER_NOT_FOUND', 'Admin user not found');

    if (!isActive) {
      if (targetId === actorId) {
        throw new AppError(409, 'CANNOT_DEACTIVATE_SELF', "You can't deactivate your own account. Ask another owner.");
      }
      if (target.role === 'OWNER') {
        await setLockTimeout(tx);
        const activeOwners = await lockActiveOwners(tx);
        if (activeOwners.includes(targetId) && activeOwners.length <= 1) {
          throw new AppError(
            409,
            'LAST_ACTIVE_OWNER',
            'This is the last active owner, so it cannot be deactivated. Add or activate another owner first.',
          );
        }
      }
    }

    const row = await setAdminActiveById(tx, targetId, isActive);
    if (!row) throw new AppError(404, 'ADMIN_USER_NOT_FOUND', 'Admin user not found');
    if (!isActive) await revokeSessionsForAdmin(tx, targetId);
    return serializeAdminUser(row);
  });
}
