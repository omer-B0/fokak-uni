import { eq } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import { locations } from '../../db/schema/index.js';

export async function findAllLocations(db: Queryable) {
  return db.select().from(locations).orderBy(locations.name);
}

export async function findLocationById(db: Queryable, id: string) {
  const [row] = await db.select().from(locations).where(eq(locations.id, id)).limit(1);
  return row ?? null;
}

export async function insertLocation(db: Queryable, values: typeof locations.$inferInsert) {
  const [row] = await db.insert(locations).values(values).returning();
  if (!row) throw new Error('Failed to insert location');
  return row;
}

export async function updateLocationById(
  db: Queryable,
  id: string,
  values: Partial<typeof locations.$inferInsert>,
) {
  const [row] = await db.update(locations).set(values).where(eq(locations.id, id)).returning();
  return row ?? null;
}
