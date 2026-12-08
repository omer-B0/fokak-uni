import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { eq, sql } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { loadEnv } from '../../config/env.js';
import { DB_SESSION_SETTINGS } from '../../db/client.js';
import { adminUsers, orderEvents, orders, paymentAttempts } from '../../db/schema/index.js';
import { classifyBusy, markRolledBack, wasRolledBack } from '../../lib/dbErrors.js';

// Lock and timeout safety (owner, 2026-10-05): a request queued behind a stalled transaction must get a
// clear, retryable answer that says NOTHING WAS SAVED — never hang, never a bare "Something went wrong".

describe('a request queued behind a held order lock', () => {
  let app: FastifyInstance;
  let holder: ReturnType<typeof postgres>;
  let adminId: string;
  let cookie: string;
  const orderIds: string[] = [];
  const env = loadEnv();

  beforeAll(async () => {
    app = await buildApp(env);
    holder = postgres(env.DATABASE_URL, { max: 1 });
    const email = `busy-test-${Date.now()}@fokak.com`;
    const passwordHash = await argon2.hash('busy-test-password-1', { type: argon2.argon2id });
    const [admin] = await app.db.insert(adminUsers).values({ name: 'Busy Test', email, passwordHash, role: 'STAFF' }).returning();
    adminId = admin!.id;
    const login = await app.inject({ method: 'POST', url: '/admin/login', payload: { email, password: 'busy-test-password-1' } });
    cookie = String(login.headers['set-cookie']).split(';')[0]!;
  });

  afterAll(async () => {
    await holder.end();
    for (const id of orderIds) await app.db.delete(orders).where(eq(orders.id, id));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('gives up after lock_timeout with a retryable 503 BUSY_NOTHING_SAVED — and saves nothing', async () => {
    const [order] = await app.db
      .insert(orders)
      .values({
        orderNumber: `TEST-BUSY-${randomUUID()}`,
        idempotencyKey: randomUUID(),
        customerName: 'Busy Test',
        status: 'AWAITING_VERIFICATION',
        paymentProvider: 'INSTAPAY_MANUAL',
        paymentStatus: 'PENDING_REVIEW',
        subtotalMinor: 30000,
        totalMinor: 30000,
      })
      .returning();
    orderIds.push(order!.id);
    const [attempt] = await app.db
      .insert(paymentAttempts)
      .values({ orderId: order!.id, provider: 'INSTAPAY_MANUAL', status: 'PENDING_REVIEW', amountMinor: 30000, reference: 'REF' })
      .returning();

    // Another transaction holds the order's row lock and does not let go (the "stalled holder").
    const reserved = await holder.reserve();
    await reserved`BEGIN`;
    await reserved`SELECT id FROM orders WHERE id = ${order!.id} FOR UPDATE`;
    try {
      const started = performance.now();
      const response = await app.inject({
        method: 'POST',
        url: `/admin/orders/${order!.id}/payment-attempts/${attempt!.id}/verify`,
        headers: { cookie },
        payload: { status: 'PAID' },
      });
      const elapsed = performance.now() - started;

      expect(response.statusCode).toBe(503);
      expect(response.headers['retry-after']).toBe('2');
      expect(response.json().error).toMatchObject({
        code: 'BUSY_NOTHING_SAVED',
        details: { reason: 'LOCK_TIMEOUT', nothingSaved: true },
      });
      expect(response.json().error.message).toMatch(/NOTHING WAS SAVED/);
      // Bounded by the 5 s lock_timeout, not an indefinite wait.
      expect(elapsed).toBeGreaterThan(4_000);
      expect(elapsed).toBeLessThan(10_000);
    } finally {
      await reserved`ROLLBACK`;
      reserved.release();
    }

    // Nothing was saved: still awaiting verification, no event, attempt untouched.
    const [after] = await app.db.select().from(orders).where(eq(orders.id, order!.id));
    expect([after!.status, after!.paymentStatus, after!.collectedMinor]).toEqual(['AWAITING_VERIFICATION', 'PENDING_REVIEW', 0]);
    expect(await app.db.select().from(orderEvents).where(eq(orderEvents.orderId, order!.id))).toHaveLength(0);

    // And once the holder lets go, the same click works.
    const retry = await app.inject({
      method: 'POST',
      url: `/admin/orders/${order!.id}/payment-attempts/${attempt!.id}/verify`,
      headers: { cookie },
      payload: { status: 'PAID' },
    });
    expect(retry.statusCode).toBe(200);
  }, 20_000);

  it('runs every pooled connection with the measured timeouts and server-side keepalives', async () => {
    const show = async (name: string) =>
      ((await app.db.execute(sql.raw(`SHOW ${name}`))) as unknown as Array<Record<string, string>>)[0]![name];
    expect(await show('statement_timeout')).toBe(`${DB_SESSION_SETTINGS.statement_timeout / 1000}s`);
    expect(await show('idle_in_transaction_session_timeout')).toBe(`${DB_SESSION_SETTINGS.idle_in_transaction_session_timeout / 1000}s`);
    expect(await show('tcp_keepalives_idle')).toBe(String(DB_SESSION_SETTINGS.tcp_keepalives_idle));
  });

  it('sets generous HTTP timeouts instead of none', async () => {
    await app.ready();
    expect(app.server.requestTimeout).toBe(30_000);
    expect(app.server.timeout).toBe(120_000);
  });

  it('marks an error that escaped a transaction as rolled back — and only that', async () => {
    const thrown = await app.db
      .transaction(async () => {
        throw new Error('inside');
      })
      .catch((error: unknown) => error);
    expect(wasRolledBack(thrown)).toBe(true);
    expect(wasRolledBack(new Error('outside'))).toBe(false);
  });
});

describe('classifyBusy', () => {
  const pg = (code: string) => Object.assign(new Error(code), { code });

  it('answers a deadlock, a lock timeout and a statement timeout as retryable 503s', () => {
    for (const [code, reason] of [
      ['40P01', 'DEADLOCK'],
      ['55P03', 'LOCK_TIMEOUT'],
      ['57014', 'STATEMENT_TIMEOUT'],
    ] as const) {
      const error = pg(code);
      markRolledBack(error);
      expect(classifyBusy(error)).toMatchObject({ status: 503, code: 'BUSY_NOTHING_SAVED', reason });
    }
  });

  it('finds the code through Drizzle’s wrapper', () => {
    const wrapped = Object.assign(new Error('Failed query'), { cause: pg('40P01') });
    markRolledBack(wrapped);
    expect(classifyBusy(wrapped)?.reason).toBe('DEADLOCK');
  });

  it('never claims "nothing saved" outside a transaction — it says to check first', () => {
    const busy = classifyBusy(pg('40P01'))!;
    expect(busy.code).toBe('BUSY_CHECK_FIRST');
    expect(busy.message).not.toMatch(/nothing was saved/i);
  });

  it('leaves every other error alone', () => {
    expect(classifyBusy(pg('23505'))).toBeNull();
    expect(classifyBusy(new Error('plain'))).toBeNull();
  });
});
