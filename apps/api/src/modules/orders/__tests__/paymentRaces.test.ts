import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, collections, orderEvents, orders, paymentAttempts } from '../../../db/schema/index.js';
import { recordCollectionAdmin, voidCollectionAdmin } from '../../finance/service.js';
import { newLookupToken, submitPaymentProofByToken, transitionOrderStatusAdmin, verifyPaymentAdmin } from '../service.js';

// The four payment races (docs/open-items.md, "Payment race conditions"). Each test
// fires the two overlapping requests for real, on two pooled connections, against
// fresh orders, several rounds — without the row lock every one of these fails in the
// first round or two (checked by reverting the fix). Fixtures are inserted directly,
// not through POST /orders, to stay off the shared order-creation rate limiter.

const ROUNDS = 5;

describe('payment races', () => {
  let app: FastifyInstance;
  let adminId: string;
  const created: string[] = [];

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Race Test Admin', email: `race-test-${Date.now()}@fokak.com`, passwordHash: 'x', role: 'STAFF' })
      .returning();
    if (!admin) throw new Error('Failed to insert fixture admin');
    adminId = admin.id;
  });

  afterAll(async () => {
    if (created.length) await app.db.delete(orders).where(inArray(orders.id, created));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  async function fixtureOrder(values: {
    status: (typeof orders.$inferInsert)['status'];
    paymentProvider: (typeof orders.$inferInsert)['paymentProvider'];
    paymentStatus: (typeof orders.$inferInsert)['paymentStatus'];
    totalMinor: number;
    attempt?: { status: (typeof paymentAttempts.$inferInsert)['status']; reference?: string };
  }) {
    const phone = '01000000999';
    const [order] = await app.db
      .insert(orders)
      .values({
        orderNumber: `TEST-RACE-${randomUUID()}`,
        idempotencyKey: randomUUID(),
        // A guest sends a payment reference with the order's lookup token (2026-10-25); the races are unchanged.
        lookupToken: newLookupToken(),
        customerName: 'Race Test',
        customerPhone: phone,
        status: values.status,
        paymentProvider: values.paymentProvider,
        paymentStatus: values.paymentStatus,
        subtotalMinor: values.totalMinor,
        totalMinor: values.totalMinor,
      })
      .returning();
    if (!order) throw new Error('Failed to insert fixture order');
    created.push(order.id);
    let attemptId = '';
    if (values.attempt) {
      const [attempt] = await app.db
        .insert(paymentAttempts)
        .values({
          orderId: order.id,
          provider: values.paymentProvider,
          amountMinor: values.totalMinor,
          status: values.attempt.status,
          reference: values.attempt.reference ?? null,
        })
        .returning();
      if (!attempt) throw new Error('Failed to insert fixture attempt');
      attemptId = attempt.id;
    }
    return { order, attemptId, phone, token: order.lookupToken! };
  }

  const reload = async (orderId: string) => {
    const [row] = await app.db.select().from(orders).where(eq(orders.id, orderId));
    return row!;
  };
  const activeCollections = (orderId: string) =>
    app.db.select().from(collections).where(and(eq(collections.orderId, orderId), isNull(collections.voidedAt)));
  const codeOf = (result: PromiseSettledResult<unknown>) =>
    result.status === 'rejected' ? (result.reason as { code?: string }).code : 'OK';

  it('race 1: two verifications of one InstaPay payment write ONE collection, and the second is refused', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const { order, attemptId } = await fixtureOrder({
        status: 'AWAITING_VERIFICATION',
        paymentProvider: 'INSTAPAY_MANUAL',
        paymentStatus: 'PENDING_REVIEW',
        totalMinor: 30000,
        attempt: { status: 'PENDING_REVIEW', reference: 'REF-A' },
      });

      const results = await Promise.allSettled([
        verifyPaymentAdmin(app.db, order.id, attemptId, 'PAID', undefined, undefined, adminId),
        verifyPaymentAdmin(app.db, order.id, attemptId, 'PAID', undefined, undefined, adminId),
      ]);

      expect(results.map(codeOf).sort()).toEqual(['OK', 'PAYMENT_ATTEMPT_ALREADY_DECIDED']);
      expect(await activeCollections(order.id)).toHaveLength(1);
      const after = await reload(order.id);
      expect(after.collectedMinor).toBe(30000);
      expect(after.status).toBe('CONFIRMED');
    }
  });

  it('race 1: an approval and a rejection at once leave one consistent decision, never a mix', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const { order, attemptId } = await fixtureOrder({
        status: 'AWAITING_VERIFICATION',
        paymentProvider: 'INSTAPAY_MANUAL',
        paymentStatus: 'PENDING_REVIEW',
        totalMinor: 30000,
        attempt: { status: 'PENDING_REVIEW', reference: 'REF-A' },
      });

      const results = await Promise.allSettled([
        verifyPaymentAdmin(app.db, order.id, attemptId, 'PAID', undefined, undefined, adminId),
        verifyPaymentAdmin(app.db, order.id, attemptId, 'FAILED', undefined, 'Amount does not match', adminId),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const after = await reload(order.id);
      const [attempt] = await app.db.select().from(paymentAttempts).where(eq(paymentAttempts.id, attemptId));
      const ledger = await activeCollections(order.id);
      if (results[0].status === 'fulfilled') {
        expect([after.status, after.paymentStatus, attempt!.status, ledger.length]).toEqual(['CONFIRMED', 'PAID', 'PAID', 1]);
      } else {
        expect([after.status, after.paymentStatus, attempt!.status, ledger.length]).toEqual([
          'PENDING_PAYMENT',
          'FAILED',
          'FAILED',
          0,
        ]);
      }
    }
  });

  it('race 2: two collections recorded at once both count toward the order', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const { order } = await fixtureOrder({
        status: 'CONFIRMED',
        paymentProvider: 'COD',
        paymentStatus: 'UNPAID',
        totalMinor: 30000,
      });
      const body = { orderId: order.id, date: new Date().toISOString(), amountMinor: 15000, method: 'CASH' as const };

      await Promise.all([recordCollectionAdmin(app.db, body, adminId), recordCollectionAdmin(app.db, body, adminId)]);

      const after = await reload(order.id);
      expect(after.collectedMinor).toBe(30000);
      expect(after.paymentStatus).toBe('PAID');
    }
  });

  it('race 2: a void racing a new collection leaves the order equal to its ledger, and a double void is refused', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const { order } = await fixtureOrder({
        status: 'CONFIRMED',
        paymentProvider: 'COD',
        paymentStatus: 'UNPAID',
        totalMinor: 30000,
      });
      const body = { orderId: order.id, date: new Date().toISOString(), amountMinor: 15000, method: 'CASH' as const };
      const first = await recordCollectionAdmin(app.db, body, adminId);

      await Promise.all([
        voidCollectionAdmin(app.db, first.id, 'wrong amount', adminId),
        recordCollectionAdmin(app.db, body, adminId),
      ]);
      const ledger = await activeCollections(order.id);
      const after = await reload(order.id);
      expect(after.collectedMinor).toBe(ledger.reduce((sum, row) => sum + row.amountMinor, 0));
      expect(after.collectedMinor).toBe(15000);

      const second = await recordCollectionAdmin(app.db, body, adminId);
      const voids = await Promise.allSettled([
        voidCollectionAdmin(app.db, second.id, 'dup', adminId),
        voidCollectionAdmin(app.db, second.id, 'dup', adminId),
      ]);
      expect(voids.map(codeOf).sort()).toEqual(['ALREADY_VOIDED', 'OK']);
    }
  });

  it('race 3: a payment reference submitted while the order is being cancelled never reopens it', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const { order, token } = await fixtureOrder({
        status: 'PENDING_PAYMENT',
        paymentProvider: 'INSTAPAY_MANUAL',
        paymentStatus: 'UNPAID',
        totalMinor: 30000,
        attempt: { status: 'UNPAID' },
      });

      await Promise.allSettled([
        submitPaymentProofByToken(app.db, token, 'REF-LATE', `race-ip-${randomUUID()}`),
        transitionOrderStatusAdmin(app.db, order.id, 'CANCELLED', adminId, 'customer asked'),
      ]);

      // Whichever went first, the order ends cancelled and its event log agrees with it.
      const after = await reload(order.id);
      const events = await app.db
        .select()
        .from(orderEvents)
        .where(eq(orderEvents.orderId, order.id))
        .orderBy(asc(orderEvents.createdAt));
      expect(after.status).toBe('CANCELLED');
      expect(events.at(-1)?.toStatus).toBe('CANCELLED');
    }
  });

  it('race 3: two submissions at once (double tap, two tabs) move the order into review once', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const { order, token } = await fixtureOrder({
        status: 'PENDING_PAYMENT',
        paymentProvider: 'INSTAPAY_MANUAL',
        paymentStatus: 'UNPAID',
        totalMinor: 30000,
        attempt: { status: 'UNPAID' },
      });

      const results = await Promise.allSettled([
        submitPaymentProofByToken(app.db, token, 'REF-ONE', `race-ip-${randomUUID()}`),
        submitPaymentProofByToken(app.db, token, 'REF-TWO', `race-ip-${randomUUID()}`),
      ]);

      expect(results.map(codeOf).sort()).toEqual(['INVALID_STATUS_TRANSITION', 'OK']);
      const events = await app.db
        .select()
        .from(orderEvents)
        .where(and(eq(orderEvents.orderId, order.id), eq(orderEvents.toStatus, 'AWAITING_VERIFICATION')));
      expect(events).toHaveLength(1);
    }
  });

  it('race 4: a resubmitted reference is a NEW attempt, and verifying the rejected one is refused', async () => {
    const { order, attemptId, token } = await fixtureOrder({
      status: 'AWAITING_VERIFICATION',
      paymentProvider: 'INSTAPAY_MANUAL',
      paymentStatus: 'PENDING_REVIEW',
      totalMinor: 30000,
      attempt: { status: 'PENDING_REVIEW', reference: 'REF-A' },
    });

    // The admin's page is open on attempt REF-A. Someone rejects it; the customer sends REF-B.
    await verifyPaymentAdmin(app.db, order.id, attemptId, 'FAILED', undefined, 'No such transfer', adminId);
    await submitPaymentProofByToken(app.db, token, 'REF-B', `race-ip-${randomUUID()}`);

    // The stale page's "Mark PAID" still names the REF-A attempt. It must not approve REF-B.
    await expect(
      verifyPaymentAdmin(app.db, order.id, attemptId, 'PAID', undefined, undefined, adminId),
    ).rejects.toMatchObject({ code: 'PAYMENT_ATTEMPT_ALREADY_DECIDED' });

    const attempts = await app.db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.orderId, order.id))
      .orderBy(asc(paymentAttempts.createdAt));
    expect(attempts.map((row) => [row.reference, row.status, row.rejectionReason])).toEqual([
      ['REF-A', 'FAILED', 'No such transfer'],
      ['REF-B', 'PENDING_REVIEW', null],
    ]);
    expect(await activeCollections(order.id)).toHaveLength(0);
  });

  // Review finding #1 (2026-10-07): the overwrite survived on a second path. An admin sends an order back to Pending
  // payment with "Change status" (the attempt stays PENDING_REVIEW, not FAILED); the customer resubmits; a second
  // admin's page still shows the old reference and clicks Mark PAID.
  it('race 4b: a resubmission after "Change status" is a new attempt; the stale one cannot be approved', async () => {
    const { order, attemptId, token } = await fixtureOrder({
      status: 'AWAITING_VERIFICATION',
      paymentProvider: 'INSTAPAY_MANUAL',
      paymentStatus: 'PENDING_REVIEW',
      totalMinor: 30000,
      attempt: { status: 'PENDING_REVIEW', reference: 'REF-X' },
    });
    await transitionOrderStatusAdmin(app.db, order.id, 'PENDING_PAYMENT', adminId, 'sent back');
    await submitPaymentProofByToken(app.db, token, 'REF-Y', `race-ip-${randomUUID()}`);

    await expect(
      verifyPaymentAdmin(app.db, order.id, attemptId, 'PAID', undefined, undefined, adminId),
    ).rejects.toMatchObject({ code: 'PAYMENT_ATTEMPT_ALREADY_DECIDED' });

    const attempts = await app.db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.orderId, order.id))
      .orderBy(asc(paymentAttempts.createdAt));
    expect(attempts.map((row) => [row.reference, row.status])).toEqual([
      ['REF-X', 'FAILED'],
      ['REF-Y', 'PENDING_REVIEW'],
    ]);
    expect(attempts[0]!.rejectionReason).toMatch(/Replaced by a newer payment reference/);
    expect(await activeCollections(order.id)).toHaveLength(0);
  });

});
