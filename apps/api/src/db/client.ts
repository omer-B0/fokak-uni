import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { wrapTransaction } from '../lib/dbErrors.js';
import { LOCK_TIMEOUT } from '../lib/locks.js';
import * as schema from './schema/index.js';

// `max` caps this client's own connection pool (postgres.js defaults to
// 10). buildApp() passes a small value in the test environment — every
// integration test file calls buildApp() in its own beforeAll, and vitest
// runs test files concurrently, so N files x a 10-connection pool each can
// exceed Postgres's own max_connections (default 100) well before N gets
// large. That surfaced as intermittent, unrelated-looking query failures
// under full-suite runs (e.g. an order occasionally failing to create) —
// not a logic bug, a resource-exhaustion one. Everywhere else buildApp() passes
// DB_POOL_MAX (config/env.ts: 20 by default, and why).
//
// TIMEOUTS (owner, 2026-10-05). Postgres's own defaults are all 0 — wait forever — and a stalled
// transaction holding an order's lock used to queue every request for that order behind it, each one
// holding a pool connection, until the pool was empty and the whole API stalled. Sent as startup
// parameters, so they apply to every connection in this pool (and to nothing else: migrations use their
// own client, db/migrate.ts, so a long data migration is never cut off by these).
//
//  - statement_timeout 15s. MEASURED, not guessed: against a copy of the local database grown to 100,000
//    orders (≈5 years at 50+ a day: 210k lines, 85k collections, 200k events, 69k stock movements), the
//    slowest statement any page runs took 49 ms (the stock movements list); the slowest whole request
//    333 ms; every finance/costing report under 55 ms. 15 s is ~300× the slowest statement — room for a
//    slower host and a cold cache, and still short enough that a runaway query frees its connection.
//  - idle_in_transaction_session_timeout 30s. The half-open case: a transaction whose client vanished
//    mid-way runs no statement, so statement_timeout never fires; this ends it and releases its locks. No
//    transaction here waits on anything but the database (no network call inside one), so 30 s is ample.
//  - TCP keepalives, server side: 60 s idle, then every 10 s, 6 tries (the OS default is 2 hours before
//    the first probe). The client side already sends them: postgres.js `keep_alive` defaults to 60 s.
//  - lock_timeout is NOT here: it is set per transaction, 5 s, by the one helper that takes the order lock
//    (orders/repository.ts lockOrderById), where a wait is expected and its error is handled.
export const DB_SESSION_SETTINGS = {
  statement_timeout: 15_000,
  idle_in_transaction_session_timeout: 30_000,
  tcp_keepalives_idle: 60,
  tcp_keepalives_interval: 10,
  tcp_keepalives_count: 6,
} as const;

export type SessionSettings = Partial<Record<keyof typeof DB_SESSION_SETTINGS | string, string | number>>;

// `session` is what probeSessionSettings() found the server accepts (buildApp); a one-off script (the seed)
// passes nothing and runs without them.
export function createDbClient(databaseUrl: string, options: { max?: number; session?: SessionSettings } = {}) {
  const queryClient = postgres(databaseUrl, {
    ...(options.max !== undefined ? { max: options.max } : {}),
    ...(options.session && Object.keys(options.session).length > 0 ? { connection: { ...options.session } } : {}),
  });
  const db = drizzle(queryClient, { schema });
  // A transaction's error is marked "rolled back" only when that is CERTAIN (lib/dbErrors.ts wrapTransaction): the
  // work itself failed, or Postgres answered BEGIN/COMMIT with an error. A connection lost around COMMIT is not.
  db.transaction = wrapTransaction(db.transaction.bind(db));
  // Settings learned AFTER boot (review #4): postgres.js reads `options.connection` each time it opens a connection,
  // so adding to it here applies to every connection opened from now on. Ones already open keep what they had until
  // postgres.js retires them (its connection lifetime is 30–60 minutes).
  const applySession = (settings: SessionSettings) => {
    const options = (queryClient as unknown as { options: { connection: Record<string, unknown> } }).options;
    Object.assign(options.connection, settings);
  };
  return { db, close: () => queryClient.end(), applySession };
}

export type Db = ReturnType<typeof createDbClient>['db'];

// A repository function that must work both against the plain Db and
// inside a db.transaction() callback (needed for POST /orders, which must
// be atomic) should accept Queryable rather than Db.
type TxCallback = Parameters<Db['transaction']>[0];
export type Tx = TxCallback extends (tx: infer T) => unknown ? T : never;
export type Queryable = Db | Tx;

// NON-FATAL BY DESIGN (owner, 2026-10-06: "I have no staging, so the first deploy is the test, and a rejected timeout
// setting must not be the thing that takes the site down").
//
// The settings above travel as connection STARTUP parameters, and a server — or a pooler in front of it — that
// rejects one refuses the WHOLE connection, every time: the API would be up and every request would fail. So at
// boot, ONE probe connection tries them all, plus `SET LOCAL lock_timeout` inside a transaction (the row-lock
// helpers' setting). If anything is refused, each setting is tried on its own against a baseline connection with
// none, and the pool is built with only what was accepted. If even the baseline cannot connect (the database is
// unreachable at boot), the API starts with NONE of them — it cannot prove they are safe, and they must never be
// the reason the site is down. Every dropped setting is reported loudly by the caller (app.ts); the API carries on.
export type SessionProbe = {
  /** Startup parameters to use: the accepted ones. */
  accepted: SessionSettings;
  /** Settings refused (or unverifiable), with the server's reason. Empty when all were accepted. */
  dropped: Array<{ setting: string; reason: string }>;
  /** Whether `SET LOCAL lock_timeout` works in a transaction (lib/locks.ts uses it only if so). */
  lockTimeout: boolean;
  /** The database could not be reached at all, so nothing was verified — worth trying again later. */
  unreachable: boolean;
};

async function tryConnect(databaseUrl: string, session: SessionSettings, withLockTimeout: boolean): Promise<string | null> {
  const client = postgres(databaseUrl, {
    max: 1,
    connect_timeout: 10,
    onnotice: () => {},
    ...(Object.keys(session).length > 0 ? { connection: { ...session } } : {}),
  });
  try {
    await client`select 1`;
    if (withLockTimeout) {
      await client.begin(async (tx) => {
        // The value the app actually uses (review #12): a probe of a different value proves nothing.
        await tx.unsafe(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
      });
    }
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    await client.end({ timeout: 2 }).catch(() => {});
  }
}


export async function probeSessionSettings(databaseUrl: string, wanted: SessionSettings = DB_SESSION_SETTINGS): Promise<SessionProbe> {
  if ((await tryConnect(databaseUrl, wanted, true)) === null) return { accepted: { ...wanted }, dropped: [], lockTimeout: true, unreachable: false };

  const baseline = await tryConnect(databaseUrl, {}, false);
  if (baseline !== null) {
    // Cannot even connect plainly: nothing can be verified, so nothing is sent.
    return {
      accepted: {},
      dropped: [
        ...Object.keys(wanted).map((setting) => ({ setting, reason: `not verified — the database was unreachable at startup (${baseline})` })),
        { setting: 'lock_timeout', reason: `not verified — the database was unreachable at startup (${baseline})` },
      ],
      lockTimeout: false,
      unreachable: true,
    };
  }

  const accepted: SessionSettings = {};
  const dropped: SessionProbe['dropped'] = [];
  for (const [setting, value] of Object.entries(wanted)) {
    const refused = await tryConnect(databaseUrl, { [setting]: value as string | number }, false);
    if (refused === null) accepted[setting] = value as string | number;
    else dropped.push({ setting, reason: refused });
  }
  const lockRefused = await tryConnect(databaseUrl, {}, true);
  if (lockRefused !== null) dropped.push({ setting: 'lock_timeout', reason: lockRefused });
  return { accepted, dropped, lockTimeout: lockRefused === null, unreachable: false };
}

// UNREACHABLE AT BOOT IS NOT FOREVER (review #4, 2026-10-07). If the database could not be reached when the API
// started (Railway restarting the API while Postgres is still coming up), the probe ran with nothing verified and the
// API started with no timeouts. This keeps trying in the background and, the first time the database answers,
// applies whatever it accepts — then stops. The timer never keeps the process alive.
export function retrySessionProbe(options: {
  probe: () => Promise<SessionProbe>;
  onResolved: (probe: SessionProbe) => void;
  intervalMs?: number;
}): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  const attempt = async () => {
    if (stopped) return;
    const result = await options.probe().catch(() => null);
    if (stopped) return;
    if (result && !result.unreachable) {
      stopped = true;
      options.onResolved(result);
      return;
    }
    timer = setTimeout(attempt, options.intervalMs ?? 30_000);
    timer.unref?.();
  };
  timer = setTimeout(attempt, options.intervalMs ?? 30_000);
  timer.unref?.();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
