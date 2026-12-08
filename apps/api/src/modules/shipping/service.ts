import type { Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import type { createShippingZoneBodySchema, updateShippingZoneBodySchema } from './adminSchemas.js';
import { pinAreaFor, type PinArea, type PinAreas } from '@fokak/shared';
import {
  deleteShippingZoneById,
  findActiveZonePinAreas,
  findShippingZoneById,
  findActiveShippingZonesPublic,
  findAllShippingZonesAdmin,
  insertShippingZone,
  setZonePinAreaById,
  updateShippingZoneById,
} from './repository.js';
import type { z } from 'zod';

function serializeZone(row: Awaited<ReturnType<typeof insertShippingZone>>) {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

/** THE PIN RULE ON THE SERVER: the box a pin for this governorate must fall in, or null when none is offered — the same
 *  `pinAreaFor` the browser uses, over the active zones (orders/service.ts and accounts/service.ts call this). */
export async function pinAreaForGovernorate(db: Queryable, governorate: string): Promise<PinArea | null> {
  return pinAreaFor(governorate, await findActiveZonePinAreas(db));
}

// A box for a governorate the zone does not deliver to would never be used — almost always a typo in the name.
function assertBoxesMatchGovernorates(pinAreas: PinAreas | null | undefined, governorates: readonly string[]) {
  if (!pinAreas) return;
  const delivered = new Set(governorates.map((g) => g.trim().toLowerCase()));
  const stray = Object.keys(pinAreas).filter((key) => !delivered.has(key.trim().toLowerCase()));
  if (stray.length > 0) {
    throw new AppError(400, 'PIN_AREA_UNKNOWN_GOVERNORATE', `A pin box is set for ${stray.join(', ')}, which this zone does not deliver to`, { governorates: stray });
  }
}

export async function listShippingZonesAdmin(db: Queryable) {
  const rows = await findAllShippingZonesAdmin(db);
  return rows.map(serializeZone);
}

// Public — backs the checkout governorate <select>, so a customer can only
// ever pick a governorate that actually resolves to a shipping zone.
export async function listShippingZonesPublic(db: Queryable) {
  return findActiveShippingZonesPublic(db);
}

export async function createShippingZoneAdmin(
  db: Queryable,
  input: z.infer<typeof createShippingZoneBodySchema>,
) {
  assertBoxesMatchGovernorates(input.pinAreas, input.governorates);
  const row = await insertShippingZone(db, {
    pinAreas: input.pinAreas ?? null,
    nameEn: input.nameEn,
    nameAr: input.nameAr,
    governorates: input.governorates,
    feeMinor: input.feeMinor,
    freeShippingThresholdMinor: input.freeShippingThresholdMinor,
    etaDaysMin: input.etaDaysMin,
    etaDaysMax: input.etaDaysMax,
    isActive: input.isActive,
  });
  return serializeZone(row);
}

export async function updateShippingZoneAdmin(
  db: Queryable,
  id: string,
  input: z.infer<typeof updateShippingZoneBodySchema>,
) {
  if (input.pinAreas !== undefined || input.governorates !== undefined) {
    const existing = await findShippingZoneById(db, id);
    if (!existing) throw new AppError(404, 'SHIPPING_ZONE_NOT_FOUND', 'Shipping zone not found');
    assertBoxesMatchGovernorates(input.pinAreas !== undefined ? input.pinAreas : existing.pinAreas, input.governorates ?? existing.governorates);
  }
  const row = await updateShippingZoneById(db, id, input);
  if (!row) throw new AppError(404, 'SHIPPING_ZONE_NOT_FOUND', 'Shipping zone not found');
  return serializeZone(row);
}

/** Save or clear ONE governorate's pin box, leaving the zone's other boxes exactly as stored (setZonePinAreaById). */
export async function setZonePinAreaAdmin(db: Queryable, id: string, input: { governorate: string; area: PinArea | null }) {
  const row = await setZonePinAreaById(db, id, input.governorate, input.area);
  if (row) return serializeZone(row);
  if (!(await findShippingZoneById(db, id))) throw new AppError(404, 'SHIPPING_ZONE_NOT_FOUND', 'Shipping zone not found');
  throw new AppError(400, 'PIN_AREA_UNKNOWN_GOVERNORATE', `A pin box is set for ${input.governorate}, which this zone does not deliver to`, {
    governorates: [input.governorate],
  });
}

export async function deleteShippingZoneAdmin(db: Queryable, id: string) {
  const deleted = await deleteShippingZoneById(db, id);
  if (!deleted) throw new AppError(404, 'SHIPPING_ZONE_NOT_FOUND', 'Shipping zone not found');
}
