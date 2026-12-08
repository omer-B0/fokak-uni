import { and, eq, isNull } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import { staffSessions, staffUsers } from '../../db/schema/index.js';

export async function insertStaffUser(db: Queryable, values: typeof staffUsers.$inferInsert) {
  const [row] = await db.insert(staffUsers).values(values).returning();
  if (!row) throw new Error('Failed to insert staff user');
  return row;
}

export async function findStaffUsers(db: Queryable) {
  return db.select().from(staffUsers).orderBy(staffUsers.name);
}

// Public roster (id + name only) for a POS login screen's tile picker —
// active staff only.
export async function findActiveStaffRoster(db: Queryable) {
  return db
    .select({ id: staffUsers.id, name: staffUsers.name })
    .from(staffUsers)
    .where(eq(staffUsers.isActive, true))
    .orderBy(staffUsers.name);
}

export async function findStaffUserById(db: Queryable, id: string) {
  const [row] = await db.select().from(staffUsers).where(eq(staffUsers.id, id)).limit(1);
  return row ?? null;
}

export async function updateStaffUserById(db: Queryable, id: string, values: Partial<typeof staffUsers.$inferInsert>) {
  const [row] = await db.update(staffUsers).set(values).where(eq(staffUsers.id, id)).returning();
  return row ?? null;
}

export async function insertStaffSession(db: Queryable, values: typeof staffSessions.$inferInsert) {
  const [row] = await db.insert(staffSessions).values(values).returning();
  if (!row) throw new Error('Failed to insert staff session');
  return row;
}

// Joins to staff_users in one round trip and only returns a row for a
// session that is unexpired, unrevoked, and belongs to an active staff
// member — mirrors admin/repository.ts's findActiveSessionWithAdmin exactly.
export async function findActiveStaffSessionWithUser(db: Queryable, tokenHash: string) {
  const [row] = await db
    .select({
      sessionId: staffSessions.id,
      expiresAt: staffSessions.expiresAt,
      staff: staffUsers,
    })
    .from(staffSessions)
    .innerJoin(staffUsers, eq(staffSessions.staffUserId, staffUsers.id))
    .where(and(eq(staffSessions.tokenHash, tokenHash), isNull(staffSessions.revokedAt)))
    .limit(1);

  if (!row) return null;
  if (row.expiresAt.getTime() <= Date.now()) return null;
  if (!row.staff.isActive) return null;
  return row;
}

export async function revokeStaffSessionByTokenHash(db: Queryable, tokenHash: string) {
  await db
    .update(staffSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(staffSessions.tokenHash, tokenHash), isNull(staffSessions.revokedAt)));
}
