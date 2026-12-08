import type { CashSession, CreatePosSaleRequest, OrderSummary } from '@fokak/shared';
import type { Db, Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { getLocationOrThrow } from '../locations/service.js';
import { recordPosCollection, sumCashCollectedForCashSession } from '../finance/service.js';
import { recordSaleOutUnvalidated } from '../inventory/service.js';
import {
  buildPosSaleOrder,
  getOrderSummaryByIdempotencyKey,
  loadOrderSummary,
} from '../orders/service.js';
import { isUniqueViolation } from '../../lib/dbErrors.js';
import {
  findActiveBoothLocations,
  findCashSessionById,
  findOpenCashSessionForLocation,
  insertCashSession,
  listCashSessionsForLocation,
  updateCashSessionClose,
} from './repository.js';

function serializeCashSession(row: Awaited<ReturnType<typeof insertCashSession>>): CashSession {
  return {
    id: row.id,
    locationId: row.locationId,
    status: row.status,
    openingFloatMinor: row.openingFloatMinor,
    closingCountedMinor: row.closingCountedMinor,
    expectedCashMinor: row.expectedCashMinor,
    varianceMinor: row.varianceMinor,
    note: row.note,
    openedAt: row.openedAt.toISOString(),
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
  };
}

export async function listBoothLocationsForStaff(db: Queryable) {
  const rows = await findActiveBoothLocations(db);
  return rows.map((row) => ({ id: row.id, name: row.name }));
}

// A cash session is a location-level state (the till), not a staff-level
// one (see db/schema/pos.ts's comment) — a shift-swap is just a second
// staff login finding the same OPEN session via getCurrentCashSession
// rather than opening a second one, so this refuses outright when one is
// already open at the location.
export async function openCashSession(
  db: Queryable,
  input: { locationId: string; openingFloatMinor: number },
  staffId: string,
): Promise<CashSession> {
  await getLocationOrThrow(db, input.locationId);
  const existing = await findOpenCashSessionForLocation(db, input.locationId);
  if (existing) {
    throw new AppError(
      409,
      'CASH_SESSION_ALREADY_OPEN',
      'A cash session is already open at this location',
      { cashSessionId: existing.id },
    );
  }

  const row = await insertCashSession(db, {
    locationId: input.locationId,
    openingFloatMinor: input.openingFloatMinor,
    openedByStaffId: staffId,
  });
  return serializeCashSession(row);
}

export async function getCurrentCashSession(db: Queryable, locationId: string): Promise<CashSession | null> {
  await getLocationOrThrow(db, locationId);
  const row = await findOpenCashSessionForLocation(db, locationId);
  return row ? serializeCashSession(row) : null;
}

export async function listCashSessionHistoryForLocation(db: Queryable, locationId: string) {
  await getLocationOrThrow(db, locationId);
  const rows = await listCashSessionsForLocation(db, locationId);
  return rows.map(serializeCashSession);
}

// expectedCashMinor/varianceMinor are computed here, server-side, from live
// totals — never client-submitted (the same house rule
// createReconciliationAdmin already applies to a physical cash count).
export async function closeCashSession(
  db: Queryable,
  id: string,
  input: { closingCountedMinor: number; note?: string },
  staffId: string,
): Promise<CashSession> {
  const session = await findCashSessionById(db, id);
  if (!session) throw new AppError(404, 'CASH_SESSION_NOT_FOUND', 'Cash session not found');
  if (session.status !== 'OPEN') {
    throw new AppError(409, 'CASH_SESSION_ALREADY_CLOSED', 'This cash session is already closed');
  }

  const cashCollected = await sumCashCollectedForCashSession(db, id);
  const expectedCashMinor = session.openingFloatMinor + cashCollected;
  const varianceMinor = input.closingCountedMinor - expectedCashMinor;

  const row = await updateCashSessionClose(db, id, {
    closingCountedMinor: input.closingCountedMinor,
    expectedCashMinor,
    varianceMinor,
    note: input.note ?? null,
    closedByStaffId: staffId,
  });
  if (!row) throw new Error(`Failed to close cash session ${id}`);
  return serializeCashSession(row);
}

// The sale-recording/offline-sync endpoint. One request = one sale,
// whether it's arriving online (rung and synced in the same second) or
// hours late from an offline queue — there is no separate "offline sync"
// code path, by design (see buildPosSaleOrder's comment). Idempotent via
// request.idempotencyKey, mirroring createOrder's exact pattern above: a
// retried sync (device didn't see the first response) returns the same
// order rather than double-recording the sale.
export async function recordSale(
  db: Db,
  request: CreatePosSaleRequest,
  staffId: string,
): Promise<{ order: OrderSummary; stockWarning: boolean }> {
  const existing = await getOrderSummaryByIdempotencyKey(db, request.idempotencyKey);
  if (existing) {
    return { order: existing, stockWarning: false };
  }

  const session = await findCashSessionById(db, request.cashSessionId);
  if (!session) throw new AppError(404, 'CASH_SESSION_NOT_FOUND', 'Cash session not found');
  if (session.status !== 'OPEN') {
    throw new AppError(409, 'CASH_SESSION_CLOSED', 'This cash session is closed — open a new one to record sales');
  }

  try {
    return await db.transaction(async (tx) => {
      const { orderId, totalMinor, soldAt } = await buildPosSaleOrder(tx, request, staffId, session.locationId);

      // Oversell is flagged, never prevented (explicit instruction) —
      // recordSaleOutUnvalidated has no on-hand check at all, unlike
      // inventory's transfer/waste paths.
      let stockWarning = false;
      for (const item of request.items) {
        const { oversold } = await recordSaleOutUnvalidated(tx, {
          locationId: session.locationId,
          stockableId: item.flavorVariantId,
          quantity: item.quantity,
          referenceId: orderId,
          staffId,
          occurredAt: soldAt,
        });
        if (oversold) stockWarning = true;
      }

      await recordPosCollection(tx, {
        orderId,
        cashSessionId: request.cashSessionId,
        amountMinor: totalMinor,
        method: request.paymentMethod,
        staffId,
        // The money changed hands at the counter when the sale was rung, not when the queue synced.
        receivedAt: soldAt,
      });

      return { order: await loadOrderSummary(tx, orderId), stockWarning };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    // Same concurrent-duplicate recovery as createOrder — two syncs of the
    // same queued sale racing (e.g. a flaky connection retried mid-flight)
    // land on the unique idempotency_key constraint instead of a
    // duplicated order.
    if (isUniqueViolation(error, 'idempotency_key')) {
      const recovered = await getOrderSummaryByIdempotencyKey(db, request.idempotencyKey);
      if (recovered) return { order: recovered, stockWarning: false };
    }
    throw error;
  }
}
