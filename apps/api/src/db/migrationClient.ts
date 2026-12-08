import postgres from 'postgres';

// THE MIGRATION CONNECTION'S TWO SESSION SETTINGS (owner, 2026-11-30, before migration 0020).
//
// lock_timeout = 5s. An ALTER TABLE takes an ACCESS EXCLUSIVE lock on its table (0020 alters "orders"). Without a
// timeout it waits FOREVER for that lock behind any open transaction on the table — and while it waits, every new
// query on the table (live checkout, the admin) queues behind IT, and the API never starts (railway.toml runs
// `migrate.js && main.js`). With it, a lock that cannot be had in 5 seconds fails with 55P03: Drizzle runs every
// pending migration in ONE transaction, so the whole batch rolls back, nothing is recorded in
// drizzle.__drizzle_migrations, migrate.js exits 1, the new deployment does not start, and the next deploy retries
// from the start. At FOKAK's order volume the lock is instant; failing fast is the right outcome when it is not.
//
// idle_in_transaction_session_timeout = 60s. If migrate.js stalls MID-TRANSACTION while still connected (a hung event
// loop, a paused container), it keeps holding that exclusive lock on "orders" with no end. Postgres then ends the
// session after 60 s idle inside the transaction, which rolls the batch back and frees the lock. A migration that is
// WORKING is never idle (the runner sends its statements back to back; a long statement is busy, not idle), so this
// cannot cut a legitimate long migration short. 60 s, NOT the API's 30 s (db/client.ts DB_SESSION_SETTINGS): a
// migration legitimately does more between statements than an API request does, and a minute of queued orders is
// already a bounded failure (owner, 2026-11-30).
//
// NOT statement_timeout, on purpose: a future migration may legitimately run for minutes (a backfill, an index on a
// large table), and aborting that half-way through a deploy would be worse than waiting. Do not add the API's
// DB_SESSION_SETTINGS wholesale either: the TCP keepalives and the boot-time settings probe were judged not worth it
// here (owner, 2026-11-30).
//
// It is a STARTUP parameter (postgres.js `connection`), so it covers every statement on the connection, the migration
// transaction included. Kept separate from lib/locks.ts's LOCK_TIMEOUT so changing the API's row-lock wait never
// silently changes a deploy's.
/** Milliseconds (postgres.js types the startup parameter as a number); Postgres reports it as `5s`. */
export const MIGRATION_LOCK_TIMEOUT_MS = 5_000;
/** Milliseconds. Deliberately 60 s, not the API's 30 s — see above. */
export const MIGRATION_IDLE_IN_TRANSACTION_TIMEOUT_MS = 60_000;

export function createMigrationClient(databaseUrl: string, onNotice?: (notice: postgres.Notice) => void) {
  return postgres(databaseUrl, {
    max: 1,
    connection: { lock_timeout: MIGRATION_LOCK_TIMEOUT_MS, idle_in_transaction_session_timeout: MIGRATION_IDLE_IN_TRANSACTION_TIMEOUT_MS },
    ...(onNotice ? { onnotice: onNotice } : {}),
  });
}
