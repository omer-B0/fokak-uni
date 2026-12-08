import type { z } from 'zod';
import type { Db, Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { getLocationOrThrow } from '../locations/service.js';
import { getVariantAdmin } from '../products/service.js';
import { getSupplyItemOrThrow } from '../supply/service.js';
import type {
  createStockTransferBodySchema,
  createWasteRecordBodySchema,
  recordAdjustmentBodySchema,
} from './adminSchemas.js';
import {
  countMovementsForFlavorVariant,
  findMovementsForLocation,
  findOnHandQuantity,
  findStockLevelsForLocation,
  findStockTransfers,
  findWasteRecords,
  insertMovement,
  insertStockTransfer,
  insertWasteRecord,
} from './repository.js';

// FOKAK OS Phase E — a booth sale's SALE_OUT movement, deliberately with
// NO on-hand check (unlike recordStockTransferAdmin/recordWasteAdmin
// above). Instruction is explicit: "oversell is flagged at sync, never
// prevented" — a POS sale must never fail to record because the ledger
// says a booth is out of stock. Returns whether this movement drove the
// location's on-hand for this item negative, for the caller to surface as
// a soft warning (never used to block anything).
export async function recordSaleOutUnvalidated(
  db: Queryable,
  input: {
    locationId: string;
    stockableId: string;
    quantity: number;
    referenceId: string;
    staffId: string;
    occurredAt: Date;
  },
): Promise<{ oversold: boolean }> {
  await insertMovement(db, {
    locationId: input.locationId,
    stockableType: 'FLAVOR_VARIANT',
    stockableId: input.stockableId,
    quantityDelta: String(-input.quantity),
    movementType: 'SALE_OUT',
    referenceType: 'ORDER',
    referenceId: input.referenceId,
    occurredAt: input.occurredAt,
    recordedByStaffId: input.staffId,
  });
  const onHand = await findOnHandQuantity(db, input.locationId, 'FLAVOR_VARIANT', input.stockableId);
  return { oversold: onHand < 0 };
}

type StockableType = 'SUPPLY_ITEM' | 'FLAVOR_VARIANT';

// Existence check + display name for a polymorphic (stockableType,
// stockableId) pair — calls into whichever module actually owns that
// table (service -> service, the correct direction; see
// locations/supply/products' *OrThrow helpers).
async function getStockableNameOrThrow(db: Queryable, stockableType: StockableType, stockableId: string): Promise<string> {
  if (stockableType === 'SUPPLY_ITEM') {
    const item = await getSupplyItemOrThrow(db, stockableId);
    return item.name;
  }
  const variant = await getVariantAdmin(db, stockableId);
  return variant.nameEn;
}

function serializeMovement(row: Awaited<ReturnType<typeof insertMovement>>) {
  return {
    id: row.id,
    locationId: row.locationId,
    stockableType: row.stockableType,
    stockableId: row.stockableId,
    quantityDelta: Number(row.quantityDelta),
    movementType: row.movementType,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    occurredAt: row.occurredAt.toISOString(),
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
  };
}

// The only way stock enters the ledger in Phase D — no purchasing/
// production pipeline is wired to inventory_movements yet, so a founder
// crediting initial/corrected stock via an ADJUSTMENT is how a location
// gets anything to transfer out in the first place.
export async function recordAdjustmentAdmin(
  db: Queryable,
  input: z.infer<typeof recordAdjustmentBodySchema>,
  actingAdminId: string,
) {
  await getLocationOrThrow(db, input.locationId);
  await getStockableNameOrThrow(db, input.stockableType, input.stockableId);

  const row = await insertMovement(db, {
    locationId: input.locationId,
    stockableType: input.stockableType,
    stockableId: input.stockableId,
    quantityDelta: String(input.quantityDelta),
    movementType: 'ADJUSTMENT',
    notes: input.notes ?? null,
    recordedByAdminId: actingAdminId,
  });
  return serializeMovement(row);
}

export async function getStockLevelsForLocationAdmin(db: Queryable, locationId: string) {
  await getLocationOrThrow(db, locationId);
  const rows = await findStockLevelsForLocation(db, locationId);

  return Promise.all(
    rows.map(async (row) => ({
      stockableType: row.stockableType,
      stockableId: row.stockableId,
      name: await getStockableNameOrThrow(db, row.stockableType, row.stockableId),
      quantityOnHand: Number(row.quantityOnHand),
    })),
  );
}

export async function listMovementsForLocationAdmin(db: Queryable, locationId: string) {
  await getLocationOrThrow(db, locationId);
  const rows = await findMovementsForLocation(db, locationId);
  return rows.map(serializeMovement);
}

function serializeTransfer(row: Awaited<ReturnType<typeof insertStockTransfer>>) {
  return {
    id: row.id,
    fromLocationId: row.fromLocationId,
    toLocationId: row.toLocationId,
    stockableType: row.stockableType,
    stockableId: row.stockableId,
    quantity: Number(row.quantity),
    status: row.status,
    sentAt: row.sentAt.toISOString(),
  };
}

// Records a transfer as already-completed (a founder entering it after the
// fact) — one stock_transfers row plus a paired TRANSFER_OUT/TRANSFER_IN
// movement, atomically. Refused (409) if the source location doesn't have
// enough on hand — a booth/kitchen's sellable stock is bounded by what's
// actually been transferred to it (the FOKAK OS architecture proposal's
// offline-POS design depends on this bound existing before Phase E).
export async function recordStockTransferAdmin(
  db: Db,
  input: z.infer<typeof createStockTransferBodySchema>,
  actingAdminId: string,
) {
  return db.transaction(async (tx) => {
    await getLocationOrThrow(tx, input.fromLocationId);
    await getLocationOrThrow(tx, input.toLocationId);
    await getStockableNameOrThrow(tx, input.stockableType, input.stockableId);

    const onHand = await findOnHandQuantity(tx, input.fromLocationId, input.stockableType, input.stockableId);
    if (onHand < input.quantity) {
      throw new AppError(
        409,
        'INSUFFICIENT_STOCK',
        `Only ${onHand} on hand at the source location — cannot transfer ${input.quantity}`,
        { onHand, requested: input.quantity },
      );
    }

    const transfer = await insertStockTransfer(tx, {
      fromLocationId: input.fromLocationId,
      toLocationId: input.toLocationId,
      stockableType: input.stockableType,
      stockableId: input.stockableId,
      quantity: String(input.quantity),
      sentByAdminId: actingAdminId,
    });

    await insertMovement(tx, {
      locationId: input.fromLocationId,
      stockableType: input.stockableType,
      stockableId: input.stockableId,
      quantityDelta: String(-input.quantity),
      movementType: 'TRANSFER_OUT',
      referenceType: 'STOCK_TRANSFER',
      referenceId: transfer.id,
      notes: input.notes ?? null,
      recordedByAdminId: actingAdminId,
    });
    await insertMovement(tx, {
      locationId: input.toLocationId,
      stockableType: input.stockableType,
      stockableId: input.stockableId,
      quantityDelta: String(input.quantity),
      movementType: 'TRANSFER_IN',
      referenceType: 'STOCK_TRANSFER',
      referenceId: transfer.id,
      notes: input.notes ?? null,
      recordedByAdminId: actingAdminId,
    });

    return serializeTransfer(transfer);
  });
}

export async function listStockTransfersAdmin(db: Queryable) {
  const rows = await findStockTransfers(db);
  return rows.map(serializeTransfer);
}

function serializeWasteRecord(row: Awaited<ReturnType<typeof insertWasteRecord>>) {
  return {
    id: row.id,
    locationId: row.locationId,
    stockableType: row.stockableType,
    stockableId: row.stockableId,
    quantity: Number(row.quantity),
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
  };
}

// Same on-hand guard as a transfer — you can't waste more than what's
// there.
export async function recordWasteAdmin(
  db: Db,
  input: z.infer<typeof createWasteRecordBodySchema>,
  actingAdminId: string,
) {
  return db.transaction(async (tx) => {
    await getLocationOrThrow(tx, input.locationId);
    await getStockableNameOrThrow(tx, input.stockableType, input.stockableId);

    const onHand = await findOnHandQuantity(tx, input.locationId, input.stockableType, input.stockableId);
    if (onHand < input.quantity) {
      throw new AppError(
        409,
        'INSUFFICIENT_STOCK',
        `Only ${onHand} on hand at this location — cannot waste ${input.quantity}`,
        { onHand, requested: input.quantity },
      );
    }

    const waste = await insertWasteRecord(tx, {
      locationId: input.locationId,
      stockableType: input.stockableType,
      stockableId: input.stockableId,
      quantity: String(input.quantity),
      reason: input.reason,
      recordedByAdminId: actingAdminId,
    });

    await insertMovement(tx, {
      locationId: input.locationId,
      stockableType: input.stockableType,
      stockableId: input.stockableId,
      quantityDelta: String(-input.quantity),
      movementType: 'WASTE',
      referenceType: 'WASTE_RECORD',
      referenceId: waste.id,
      notes: input.reason,
      recordedByAdminId: actingAdminId,
    });

    return serializeWasteRecord(waste);
  });
}

export async function listWasteRecordsAdmin(db: Queryable) {
  const rows = await findWasteRecords(db);
  return rows.map(serializeWasteRecord);
}

/** Stock movements recorded against a variant — for the admin's delete confirmation. */
export async function countVariantStockMovements(db: Queryable, flavorVariantId: string): Promise<number> {
  return countMovementsForFlavorVariant(db, flavorVariantId);
}
