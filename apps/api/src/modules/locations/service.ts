import type { z } from 'zod';
import type { Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import type { createLocationBodySchema, updateLocationBodySchema } from './adminSchemas.js';
import { findAllLocations, findLocationById, insertLocation, updateLocationById } from './repository.js';

function serialize(row: Awaited<ReturnType<typeof insertLocation>>) {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export async function listLocationsAdmin(db: Queryable) {
  const rows = await findAllLocations(db);
  return rows.map(serialize);
}

// Existence check for other modules (FOKAK OS Phase D's inventory module)
// to call — service -> service, the correct cross-module direction.
export async function getLocationOrThrow(db: Queryable, id: string) {
  const row = await findLocationById(db, id);
  if (!row) throw new AppError(404, 'LOCATION_NOT_FOUND', 'Location not found');
  return serialize(row);
}

export async function createLocationAdmin(db: Queryable, input: z.infer<typeof createLocationBodySchema>) {
  const row = await insertLocation(db, { name: input.name, type: input.type, address: input.address ?? null });
  return serialize(row);
}

export async function updateLocationAdmin(
  db: Queryable,
  id: string,
  input: z.infer<typeof updateLocationBodySchema>,
) {
  const row = await updateLocationById(db, id, input);
  if (!row) throw new AppError(404, 'LOCATION_NOT_FOUND', 'Location not found');
  return serialize(row);
}
