import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import { adminSessions, adminUsers } from '../../db/schema/index.js';

export async function findAdminByEmail(db: Queryable, email: string) {
  const [row] = await db.select().from(adminUsers).where(eq(adminUsers.email, email)).limit(1);
  return row ?? null;
}

export async function findAdminById(db: Queryable, id: string) {
  const [row] = await db.select().from(adminUsers).where(eq(adminUsers.id, id)).limit(1);
  return row ?? null;
}

export async function insertAdminSession(
  db: Queryable,
  values: typeof adminSessions.$inferInsert,
) {
  const [row] = await db.insert(adminSessions).values(values).returning();
  if (!row) throw new Error('Failed to insert admin session');
  return row;
}

// Joins to admin_users in one round trip and only returns a row for a
// session that is unexpired, unrevoked, and belongs to an active admin —
// callers never need to re-check any of those conditions.
export async function findActiveSessionWithAdmin(db: Queryable, tokenHash: string) {
  const [row] = await db
    .select({
      sessionId: adminSessions.id,
      expiresAt: adminSessions.expiresAt,
      admin: adminUsers,
    })
    .from(adminSessions)
    .innerJoin(adminUsers, eq(adminSessions.adminUserId, adminUsers.id))
    .where(and(eq(adminSessions.tokenHash, tokenHash), isNull(adminSessions.revokedAt)))
    .limit(1);

  if (!row) return null;
  if (row.expiresAt.getTime() <= Date.now()) return null;
  if (!row.admin.isActive) return null;
  return row;
}

export async function revokeSessionByTokenHash(db: Queryable, tokenHash: string) {
  await db
    .update(adminSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(adminSessions.tokenHash, tokenHash), isNull(adminSessions.revokedAt)));
}

export async function countAdminUsers(db: Queryable): Promise<number> {
  const rows = await db.select({ id: adminUsers.id }).from(adminUsers);
  return rows.length;
}

// --- Admin → Users (owner, 2026-11-06) ---

// Every column except passwordHash: the list never carries a hash, not even to the service.
const adminUserColumns = {
  id: adminUsers.id,
  name: adminUsers.name,
  email: adminUsers.email,
  role: adminUsers.role,
  isActive: adminUsers.isActive,
  createdAt: adminUsers.createdAt,
};

export async function findAdminUsers(db: Queryable) {
  return db.select(adminUserColumns).from(adminUsers).orderBy(asc(adminUsers.createdAt));
}

// Emails are stored lower-case by every path since 2026-11-06, but the seed's first owner was stored as typed — so a
// duplicate is looked for without regard to case.
export async function findAdminByEmailAnyCase(db: Queryable, email: string) {
  const [row] = await db
    .select(adminUserColumns)
    .from(adminUsers)
    .where(sql`lower(${adminUsers.email}) = lower(${email})`)
    .limit(1);
  return row ?? null;
}

export async function insertAdminUser(db: Queryable, values: typeof adminUsers.$inferInsert) {
  const [row] = await db.insert(adminUsers).values(values).returning(adminUserColumns);
  if (!row) throw new Error('Failed to insert admin user');
  return row;
}

// Locks every active OWNER row until the transaction ends, and returns their ids. Two owners changing owners at once
// queue here, and the second one sees the first one's change, so "the last active owner" can't be removed by a race.
export async function lockActiveOwners(db: Queryable): Promise<string[]> {
  const rows = await db
    .select({ id: adminUsers.id })
    .from(adminUsers)
    .where(and(eq(adminUsers.role, 'OWNER'), eq(adminUsers.isActive, true)))
    .for('update');
  return rows.map((row) => row.id);
}

export async function setAdminActiveById(db: Queryable, id: string, isActive: boolean) {
  const [row] = await db
    .update(adminUsers)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(adminUsers.id, id))
    .returning(adminUserColumns);
  return row ?? null;
}

// Same statement as `npm run admin:set-password` (db/setAdminPassword.ts): every unrevoked session of that admin.
export async function revokeSessionsForAdmin(db: Queryable, adminUserId: string): Promise<number> {
  const rows = await db
    .update(adminSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(adminSessions.adminUserId, adminUserId), isNull(adminSessions.revokedAt)))
    .returning({ id: adminSessions.id });
  return rows.length;
}
