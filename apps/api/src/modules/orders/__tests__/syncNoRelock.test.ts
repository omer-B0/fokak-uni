import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, orders } from '../../../db/schema/index.js';
import { lockOrderForPaymentChange, syncPaymentStatusFromCollections } from '../service.js';

// Review #11 (2026-10-07): the sync ran under a lock its callers already hold and took it again — a second
// SET LOCAL lock_timeout and a second SELECT … FOR NO KEY UPDATE on every collection recorded or voided.
describe('syncing payment status does not re-lock the order', () => {
  let app: FastifyInstance;
  let orderId: string;
  let adminId: string;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const [admin] = await app.db.insert(adminUsers).values({ name: 'Sync', email: `sync-${Date.now()}@fokak.com`, passwordHash: 'x', role: 'OWNER' }).returning();
    adminId = admin!.id;
    const [order] = await app.db
      .insert(orders)
      .values({ orderNumber: `TEST-SYNC-${randomUUID()}`, idempotencyKey: randomUUID(), customerName: 'Sync', status: 'CONFIRMED', paymentProvider: 'COD', paymentStatus: 'UNPAID', subtotalMinor: 100, totalMinor: 100 })
      .returning();
    orderId = order!.id;
  });
  afterAll(async () => {
    await app.db.delete(orders).where(eq(orders.id, orderId));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('runs no lock statement of its own when the caller holds the lock', async () => {
    let lockStatements = -1;
    await app.db.transaction(async (tx) => {
      await lockOrderForPaymentChange(tx, orderId); // the caller's lock
      let count = 0;
      const counting = new Proxy(tx, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver);
          if (prop === 'execute') {
            return (...args: unknown[]) => {
              count += 1;
              return (value as (...a: unknown[]) => unknown).apply(target, args);
            };
          }
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      await syncPaymentStatusFromCollections(counting, orderId, 100, adminId, 'record');
      lockStatements = count;
    });
    expect(lockStatements).toBe(0);
    const [after] = await app.db.select().from(orders).where(eq(orders.id, orderId));
    expect(after!.paymentStatus).toBe('PAID');
  });
});
