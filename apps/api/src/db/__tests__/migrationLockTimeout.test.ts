import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../../config/env.js';
import { createMigrationClient, MIGRATION_IDLE_IN_TRANSACTION_TIMEOUT_MS, MIGRATION_LOCK_TIMEOUT_MS } from '../migrationClient.js';

// The migration connection gives up on a held table lock after 5 seconds instead of waiting forever
// (db/migrationClient.ts). Proven against a REAL lock: another connection holds ACCESS EXCLUSIVE on a scratch table
// inside an open transaction, exactly what an in-flight transaction on "orders" would do to migration 0020.
// Without the setting this test hangs until vitest's timeout (checked).
const env = loadEnv();
const TABLE = `migration_lock_probe_${process.pid}`;

describe('the migration connection', () => {
  let setup: ReturnType<typeof postgres>;
  beforeAll(async () => {
    setup = postgres(env.DATABASE_URL, { max: 1, onnotice: () => undefined });
    await setup.unsafe(`CREATE TABLE IF NOT EXISTS ${TABLE} (id integer)`);
  });
  afterAll(async () => {
    await setup.unsafe(`DROP TABLE IF EXISTS ${TABLE}`);
    await setup.end();
  });

  it('runs with lock_timeout = 5s, idle_in_transaction_session_timeout = 1min (not the API\'s 30s), and NO statement_timeout', async () => {
    const client = createMigrationClient(env.DATABASE_URL);
    try {
      const [lock] = await client<{ lock_timeout: string }[]>`SHOW lock_timeout`;
      const [statement] = await client<{ statement_timeout: string }[]>`SHOW statement_timeout`;
      const [idle] = await client<{ idle_in_transaction_session_timeout: string }[]>`SHOW idle_in_transaction_session_timeout`;
      expect(MIGRATION_LOCK_TIMEOUT_MS).toBe(5_000);
      expect(lock?.lock_timeout).toBe('5s');
      expect(statement?.statement_timeout).toBe('0');
      expect(MIGRATION_IDLE_IN_TRANSACTION_TIMEOUT_MS).toBe(60_000);
      expect(idle?.idle_in_transaction_session_timeout).toBe('1min');
    } finally {
      await client.end();
    }
  });

  it('an ALTER TABLE behind a held lock fails with 55P03 in about 5 seconds, inside a transaction that rolls back', async () => {
    const holder = postgres(env.DATABASE_URL, { max: 1 });
    const client = createMigrationClient(env.DATABASE_URL);
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    const holding = holder.begin(async (tx) => {
      await tx.unsafe(`LOCK TABLE ${TABLE} IN ACCESS EXCLUSIVE MODE`);
      locked();
      await released;
    });
    try {
      await isLocked;
      const started = Date.now();
      const error = await client
        .begin(async (tx) => {
          await tx.unsafe(`ALTER TABLE ${TABLE} ADD COLUMN probe integer`);
        })
        .then(() => null, (e: unknown) => e as { code?: string });
      const waited = Date.now() - started;
      expect(error?.code).toBe('55P03');
      expect(waited).toBeGreaterThanOrEqual(4_500);
      expect(waited).toBeLessThan(9_000);
    } finally {
      release();
      await holding;
      await holder.end();
      await client.end();
    }
    // Nothing of the failed ALTER survived.
    const columns = await setup`SELECT column_name FROM information_schema.columns WHERE table_name = ${TABLE}`;
    expect(columns.map((c) => c.column_name)).toEqual(['id']);
  }, 20_000);
});
