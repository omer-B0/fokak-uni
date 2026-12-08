import { sql } from 'drizzle-orm';
import type { Queryable } from '../db/client.js';

// The bounded wait for a row lock (owner, 2026-10-05). Every helper that takes a row lock calls this first, inside
// its transaction: a request queued behind a stalled holder gives up after LOCK_TIMEOUT with Postgres error 55P03,
// answered as a retryable 503 BUSY_NOTHING_SAVED (lib/dbErrors.ts) instead of waiting forever on a pool connection.
// Outside a transaction SET LOCAL does nothing — so these helpers must only ever be given one.
export const LOCK_TIMEOUT = '5s';

// Off only when the boot probe (db/client.ts probeSessionSettings) found the server refuses it: then a row lock waits
// as it did before (bounded instead by statement_timeout, if that was accepted) rather than every locked
// transaction failing on a refused SET.
let lockTimeoutEnabled = true;
export function setLockTimeoutEnabled(enabled: boolean): void {
  lockTimeoutEnabled = enabled;
}

export async function setLockTimeout(tx: Queryable): Promise<void> {
  if (!lockTimeoutEnabled) return;
  await tx.execute(sql.raw(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`));
}
