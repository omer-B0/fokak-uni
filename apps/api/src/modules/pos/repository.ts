import { and, desc, eq } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import { cashSessions, locations } from '../../db/schema/index.js';

export async function insertCashSession(db: Queryable, values: typeof cashSessions.$inferInsert) {
  const [row] = await db.insert(cashSessions).values(values).returning();
  if (!row) throw new Error('Failed to insert cash session');
  return row;
}

export async function findOpenCashSessionForLocation(db: Queryable, locationId: string) {
  const [row] = await db
    .select()
    .from(cashSessions)
    .where(and(eq(cashSessions.locationId, locationId), eq(cashSessions.status, 'OPEN')))
    .limit(1);
  return row ?? null;
}

export async function findCashSessionById(db: Queryable, id: string) {
  const [row] = await db.select().from(cashSessions).where(eq(cashSessions.id, id)).limit(1);
  return row ?? null;
}

export async function updateCashSessionClose(
  db: Queryable,
  id: string,
  values: {
    closingCountedMinor: number;
    expectedCashMinor: number;
    varianceMinor: number;
    note: string | null;
    closedByStaffId: string;
  },
) {
  const [row] = await db
    .update(cashSessions)
    .set({ ...values, status: 'CLOSED', closedAt: new Date() })
    .where(eq(cashSessions.id, id))
    .returning();
  return row ?? null;
}

export async function listCashSessionsForLocation(db: Queryable, locationId: string) {
  return db
    .select()
    .from(cashSessions)
    .where(eq(cashSessions.locationId, locationId))
    .orderBy(desc(cashSessions.openedAt));
}

// Read-only convenience query against a table modules/locations owns (same
// established exception as orders/repository.ts's findVariantsForPricing)
// — a simple, uncomposed filtered list, not business logic.
export async function findActiveBoothLocations(db: Queryable) {
  return db
    .select()
    .from(locations)
    .where(and(eq(locations.type, 'BOOTH'), eq(locations.isActive, true)));
}
