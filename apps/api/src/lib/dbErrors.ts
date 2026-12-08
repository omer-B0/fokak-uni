// WHEN THE DATABASE SAYS "BUSY", AND WHETHER ANYTHING WAS SAVED (owner, 2026-10-05).
//
// A deadlock, a lock wait that hit `lock_timeout`, or a statement that hit `statement_timeout` is not a
// bug in the request — trying again a moment later is the right move. They used to fall through to a
// generic 500 "Something went wrong", which told an admin who had just clicked "Verify payment" nothing
// about whether the money was recorded; their next move was to click it again.
//
// Whether "nothing was saved" is TRUE depends on where the failure happened. Inside a transaction,
// Postgres rolled every write back, so it is guaranteed. Outside one (a handler making separate writes),
// an earlier write may already be committed — so it is only ever claimed for errors that escaped a
// transaction, which `markRolledBack` records (db/client.ts wraps every transaction).

const ROLLED_BACK = Symbol.for('fokak.rolledBack');

/** Recorded on an error as it propagates out of db.transaction(): Postgres rolled the whole transaction back. */
export function markRolledBack(error: unknown): void {
  if (error && typeof error === 'object') (error as Record<symbol, unknown>)[ROLLED_BACK] = true;
}

// WHICH FAILURES ARE A CERTAIN ROLLBACK (review #5, 2026-10-07). An error thrown INSIDE the transaction's work means
// COMMIT was never sent — certain. An error from BEGIN/COMMIT itself is certain only when Postgres ANSWERED with an
// error (it has a SQLSTATE). A connection lost with no answer — COMMIT may have succeeded and the reply been lost —
// is NOT marked: the user is told to check before trying again, never "nothing was saved". This is the message, not
// the cure: a retried write can still double up, which only an idempotency key fixes (docs/open-items.md).
export function wrapTransaction<T extends (...args: never[]) => Promise<unknown>>(transaction: T): T {
  return (async (callback: (tx: unknown) => Promise<unknown>, ...rest: unknown[]) => {
    try {
      return await (transaction as unknown as (cb: (tx: unknown) => Promise<unknown>, ...r: unknown[]) => Promise<unknown>)(
        async (tx: unknown) => {
          try {
            return await callback(tx);
          } catch (error) {
            markRolledBack(error); // the work failed: COMMIT was never sent
            throw error;
          }
        },
        ...rest,
      );
    } catch (error) {
      if (!wasRolledBack(error) && pgCode(error) !== null) markRolledBack(error); // the server refused BEGIN/COMMIT
      throw error;
    }
  }) as unknown as T;
}

export function wasRolledBack(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as Record<symbol, unknown>)[ROLLED_BACK]);
}

// The Postgres error itself, looking through Drizzle's wrapper: Drizzle 0.45 throws a DrizzleQueryError whose `cause` is
// the driver's error, so the SQLSTATE and the constraint name are on error.cause, NOT on the error a catch receives.
// Every check of a database error goes through here — never read error.code directly (2026-11-06: three catches did,
// so none of them ever matched).
type PostgresError = { code: string; constraint_name?: unknown; message?: unknown };

function postgresError(error: unknown): PostgresError | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return current as PostgresError;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/** The SQLSTATE of a Postgres error, looking through Drizzle's wrapper (DrizzleQueryError.cause). */
export function pgCode(error: unknown): string | null {
  return postgresError(error)?.code ?? null;
}

/**
 * A unique-index violation (23505), optionally on a constraint whose name includes `constraintNameIncludes`. Looks
 * through Drizzle's wrapper. The idempotency-key recovery in POST /orders and POST /pos/sales depends on it.
 */
export function isUniqueViolation(error: unknown, constraintNameIncludes?: string): boolean {
  const pg = postgresError(error);
  if (pg?.code !== '23505') return false;
  if (!constraintNameIncludes) return true;
  // The driver names the constraint; the message ("…violates unique constraint \"orders_idempotency_key_unique\"") is the
  // fallback if it ever does not.
  return String(pg.constraint_name ?? pg.message ?? '').includes(constraintNameIncludes);
}

export type BusyReason = 'DEADLOCK' | 'LOCK_TIMEOUT' | 'STATEMENT_TIMEOUT';

const BUSY: Record<string, BusyReason> = {
  '40P01': 'DEADLOCK', // deadlock_detected
  '55P03': 'LOCK_TIMEOUT', // lock_not_available (lock_timeout)
  '57014': 'STATEMENT_TIMEOUT', // query_canceled (statement_timeout)
};

export type BusyResponse = {
  status: 503;
  code: 'BUSY_NOTHING_SAVED' | 'BUSY_CHECK_FIRST';
  message: string;
  reason: BusyReason;
};

/** A retryable database refusal, shaped for the client — or null when the error is something else. */
export function classifyBusy(error: unknown): BusyResponse | null {
  const code = pgCode(error);
  const reason = code ? BUSY[code] : undefined;
  if (!reason) return null;
  return wasRolledBack(error)
    ? {
        status: 503,
        code: 'BUSY_NOTHING_SAVED',
        message: 'The server was busy and NOTHING WAS SAVED. Please try again in a moment.',
        reason,
      }
    : {
        status: 503,
        code: 'BUSY_CHECK_FIRST',
        message: 'The server was busy and this request did not finish. Reload to check what was saved before trying again.',
        reason,
      };
}
