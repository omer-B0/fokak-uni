import { eq, sql } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import { shippingZones } from '../../db/schema/index.js';
import type { PinArea } from '@fokak/shared';

export async function findShippingZoneByGovernorate(db: Queryable, governorate: string) {
  const zones = await db.select().from(shippingZones).where(eq(shippingZones.isActive, true));
  const normalized = governorate.trim().toLowerCase();
  return (
    zones.find((zone) => zone.governorates.some((g) => g.trim().toLowerCase() === normalized)) ??
    null
  );
}

/** Active zones, only what the pin rule needs (lib/location.ts pinAreaFor). */
export async function findActiveZonePinAreas(db: Queryable) {
  return db
    .select({ governorates: shippingZones.governorates, pinAreas: shippingZones.pinAreas })
    .from(shippingZones)
    .where(eq(shippingZones.isActive, true));
}

export async function findAllShippingZonesAdmin(db: Queryable) {
  return db.select().from(shippingZones).orderBy(shippingZones.nameEn);
}

// Public shape — active zones only, and only the columns needed to render
// a governorate <select> (no fee/threshold/ETA, which stay admin-only).
export async function findActiveShippingZonesPublic(db: Queryable) {
  return db
    .select({
      id: shippingZones.id,
      nameEn: shippingZones.nameEn,
      nameAr: shippingZones.nameAr,
      governorates: shippingZones.governorates,
      pinAreas: shippingZones.pinAreas,
    })
    .from(shippingZones)
    .where(eq(shippingZones.isActive, true))
    .orderBy(shippingZones.nameEn);
}

export async function findShippingZoneById(db: Queryable, id: string) {
  const [row] = await db.select().from(shippingZones).where(eq(shippingZones.id, id)).limit(1);
  return row ?? null;
}

export async function insertShippingZone(db: Queryable, values: typeof shippingZones.$inferInsert) {
  const [row] = await db.insert(shippingZones).values(values).returning();
  if (!row) throw new Error('Failed to insert shipping zone');
  return row;
}

export async function updateShippingZoneById(
  db: Queryable,
  id: string,
  values: Partial<typeof shippingZones.$inferInsert>,
) {
  const [row] = await db
    .update(shippingZones)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(shippingZones.id, id))
    .returning();
  return row ?? null;
}

/**
 * ONE GOVERNORATE'S BOX, CHANGED IN ONE STATEMENT (owner, 2026-12-08). The rest of the zone's boxes are read and
 * rewritten by the database inside this single UPDATE — never sent by a browser — so two saves on one zone (Cairo and
 * Giza near-simultaneously, or a second admin tab) each keep the other's box: under a concurrent update Postgres
 * re-evaluates the SET against the row as the other save left it. The key is spelled as the zone spells the governorate
 * (any existing key for it, in any case, is replaced). `area: null` removes it; no boxes left → NULL.
 * Returns null when no zone has this id OR the zone does not deliver to this governorate (the caller tells them apart).
 */
export async function setZonePinAreaById(db: Queryable, id: string, governorate: string, area: PinArea | null) {
  const wanted = governorate.trim().toLowerCase();
  const canonical = sql`(SELECT g FROM jsonb_array_elements_text(${shippingZones.governorates}) AS g WHERE lower(btrim(g)) = ${wanted} LIMIT 1)`;
  const others = sql`coalesce((SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(coalesce(${shippingZones.pinAreas}, '{}'::jsonb)) AS e WHERE lower(btrim(e.key)) <> ${wanted}), '{}'::jsonb)`;
  const added = area === null ? sql`'{}'::jsonb` : sql`jsonb_build_object(${canonical}, ${JSON.stringify(area)}::jsonb)`;
  const [row] = await db
    .update(shippingZones)
    .set({ pinAreas: sql`nullif(${others} || ${added}, '{}'::jsonb)`, updatedAt: new Date() })
    .where(sql`${shippingZones.id} = ${id} AND ${canonical} IS NOT NULL`)
    .returning();
  return row ?? null;
}

export async function deleteShippingZoneById(db: Queryable, id: string): Promise<boolean> {
  const rows = await db
    .delete(shippingZones)
    .where(eq(shippingZones.id, id))
    .returning({ id: shippingZones.id });
  return rows.length > 0;
}
