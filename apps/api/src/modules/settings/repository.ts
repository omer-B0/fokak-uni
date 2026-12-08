import { eq } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import { settings } from '../../db/schema/index.js';

export async function findAllSettings(db: Queryable) {
  return db.select().from(settings).orderBy(settings.key);
}

export async function findSettingByKey(db: Queryable, key: string) {
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  return row ?? null;
}

export async function upsertSetting(db: Queryable, key: string, value: unknown) {
  const [row] = await db
    .insert(settings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value, updatedAt: new Date() },
    })
    .returning();
  if (!row) throw new Error('Failed to upsert setting');
  return row;
}

export async function deleteSettingByKey(db: Queryable, key: string): Promise<boolean> {
  const rows = await db.delete(settings).where(eq(settings.key, key)).returning({ key: settings.key });
  return rows.length > 0;
}
