import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { loadEnv } from '../../config/env.js';
import { createDbClient, DB_SESSION_SETTINGS, probeSessionSettings, retrySessionProbe, type SessionProbe } from '../../db/client.js';

// Owner, 2026-10-06: "If Railway's Postgres rejects statement_timeout, lock_timeout, idle_in_transaction_session_timeout
// or the keepalive settings, the API must still boot — log it loudly and carry on." A refused startup parameter makes
// Postgres refuse the whole connection, so these hand the server settings it genuinely refuses.

describe('database settings the server refuses never stop the API', () => {
  const env = loadEnv();
  const show = async (app: Awaited<ReturnType<typeof buildApp>>, name: string) =>
    ((await app.db.execute(sql.raw(`SHOW ${name}`))) as unknown as Array<Record<string, string>>)[0]![name];

  it('a refused value and an unknown parameter are dropped; the rest apply; the API serves', async () => {
    const app = await buildApp(env, {
      sessionSettings: { ...DB_SESSION_SETTINGS, statement_timeout: 'banana', fokak_not_a_real_setting: 1 },
    });
    try {
      expect(app.dbSessionProbe.dropped.map((d) => d.setting).sort()).toEqual(['fokak_not_a_real_setting', 'statement_timeout']);
      expect(app.dbSessionProbe.dropped.every((d) => d.reason.length > 0)).toBe(true);
      expect(app.dbSessionProbe.lockTimeout).toBe(true);
      // The API works, and the settings that WERE accepted are in force on its connections.
      expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
      expect(await show(app, 'idle_in_transaction_session_timeout')).toBe('30s');
      expect(await show(app, 'statement_timeout')).toBe('0'); // the refused one is simply not set
    } finally {
      await app.close();
    }
  });

  it('a database unreachable at boot: nothing is sent (nothing could be verified), and it says so', async () => {
    const probe = await probeSessionSettings('postgres://nobody:nothing@127.0.0.1:1/none');
    expect(probe.accepted).toEqual({});
    expect(probe.lockTimeout).toBe(false);
    expect(probe.dropped.map((d) => d.setting)).toEqual([...Object.keys(DB_SESSION_SETTINGS), 'lock_timeout']);
    expect(probe.dropped[0]!.reason).toMatch(/unreachable at startup/);
  });

  it('a server that accepts everything gets everything', async () => {
    const probe = await probeSessionSettings(env.DATABASE_URL);
    expect(probe).toEqual({ accepted: { ...DB_SESSION_SETTINGS }, dropped: [], lockTimeout: true, unreachable: false });
  });
});

// Review #4 (2026-10-07): a database unreachable at boot used to leave the API without its timeouts until the next
// restart. It now keeps trying and applies the settings the first time the database answers.
describe('the settings arrive once the database does', () => {
  it('retries while unreachable, applies once on the first answer, then stops', async () => {
    const unreachable: SessionProbe = { accepted: {}, dropped: [], lockTimeout: false, unreachable: true };
    const answered: SessionProbe = { accepted: { ...DB_SESSION_SETTINGS }, dropped: [], lockTimeout: true, unreachable: false };
    const sequence = [unreachable, unreachable, answered];
    let calls = 0;
    const resolved: SessionProbe[] = [];
    await new Promise<void>((done) => {
      retrySessionProbe({
        intervalMs: 10,
        probe: async () => sequence[Math.min(calls++, sequence.length - 1)]!,
        onResolved: (probe) => {
          resolved.push(probe);
          done();
        },
      });
    });
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(calls).toBe(3);
    expect(resolved).toEqual([answered]);
  });

  it('a running pool uses settings applied after it was created', async () => {
    const { db, close, applySession } = createDbClient(loadEnv().DATABASE_URL, { max: 1, session: {} });
    try {
      applySession({ ...DB_SESSION_SETTINGS });
      const rows = (await db.execute(sql.raw('SHOW statement_timeout'))) as unknown as Array<Record<string, string>>;
      expect(rows[0]!.statement_timeout).toBe('15s');
    } finally {
      await close();
    }
  });
});

// Review #12 (2026-10-07): the probe tested its own copy of the lock timeout; if lib/locks.ts changed, the probe would
// keep proving a value the app no longer uses. One constant, used by both.
describe('the probe tests the lock timeout the app uses', () => {
  it('db/client.ts takes LOCK_TIMEOUT from lib/locks.ts and holds no copy of its own', async () => {
    const { readFileSync } = await import('node:fs');
    const { dirname, resolve } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const client = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../db/client.ts'), 'utf-8');
    expect(client).toMatch(/import \{ LOCK_TIMEOUT \} from '\.\.\/lib\/locks\.js'/);
    expect(client).toMatch(/SET LOCAL lock_timeout = '\$\{LOCK_TIMEOUT\}'/);
    expect(client).not.toMatch(/lock_timeout = '\d+m?s'/);
    expect(client).not.toMatch(/LOCK_TIMEOUT_PROBE/);
  });
});
