import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { orderEvents, orders } from '../../../db/schema/index.js';
import { insertOrderEvent } from '../repository.js';

// Found 2026-10-07 by the payment-race test: an order's timeline sorted a later step before an earlier one, because
// events were stamped with the transaction's START time. Forced here: a transaction starts, waits, and writes its
// event AFTER an event written meanwhile — it must sort after it.
describe('the order timeline is in the order things happened', () => {
  let app: FastifyInstance;
  let orderId: string;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const [order] = await app.db
      .insert(orders)
      .values({ orderNumber: `TEST-EVT-${randomUUID()}`, idempotencyKey: randomUUID(), customerName: 'Event Order', status: 'CONFIRMED', paymentProvider: 'COD', paymentStatus: 'UNPAID', subtotalMinor: 100, totalMinor: 100 })
      .returning();
    orderId = order!.id;
  });
  afterAll(async () => {
    await app.db.delete(orders).where(eq(orders.id, orderId));
    await app.close();
  });

  it('an event is timestamped when it is written, not when its transaction began', async () => {
    const late = app.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_sleep(0.4)`);
      await insertOrderEvent(tx, { orderId, type: 'STATUS_CHANGE', note: 'written second' });
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    await insertOrderEvent(app.db, { orderId, type: 'STATUS_CHANGE', note: 'written first' });
    await late;
    const events = await app.db.select().from(orderEvents).where(eq(orderEvents.orderId, orderId)).orderBy(asc(orderEvents.createdAt));
    expect(events.map((event) => event.note)).toEqual(['written first', 'written second']);
  });
});
