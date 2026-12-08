import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import {
  adminUsers,
  collections as collectionsTable,
  customers,
  expenseCategories,
  expenses,
  fundingEntries,
  orderEvents,
  orders,
  paymentAttempts,
} from '../../../db/schema/index.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('FOKAK OS finance (Phase A)', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const adminEmail = `admin-finance-test-${suffix}@fokak.com`;
  const adminPassword = 'finance-test-correct-horse';
  let adminId: string;
  let cookie: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Finance Test Admin', email: adminEmail, passwordHash, role: 'STAFF' })
      .returning();
    if (!admin) throw new Error('Failed to insert fixture admin');
    adminId = admin.id;

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email: adminEmail, password: adminPassword },
    });
    cookie = extractCookie(loginResponse.headers['set-cookie']);
  });

  afterAll(async () => {
    await app.db.delete(fundingEntries).where(eq(fundingEntries.recordedByAdminId, adminId));
    await app.db.delete(expenses).where(eq(expenses.recordedByAdminId, adminId));
    await app.db.delete(expenseCategories).where(eq(expenseCategories.name, `Test Category ${suffix}`));
    await app.db.delete(customers).where(eq(customers.phone, `0101${suffix.toString().slice(-7)}`));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('rejects unauthenticated access to finance routes', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/finance/dashboard' });
    expect(response.statusCode).toBe(401);
  });

  it('records, lists, and voids a funding entry (append-only, never edited in place)', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/admin/finance/funding',
      headers: { cookie },
      payload: { date: new Date().toISOString(), amountMinor: 100000, source: 'Test Founder', fundingType: 'FOUNDER_CONTRIBUTION' },
    });
    expect(created.statusCode).toBe(201);
    const entry = created.json();
    expect(entry.voidedAt).toBeNull();

    const list = await app.inject({ method: 'GET', url: '/admin/finance/funding', headers: { cookie } });
    expect(list.json().items.some((item: { id: string }) => item.id === entry.id)).toBe(true);

    const voided = await app.inject({
      method: 'POST',
      url: `/admin/finance/funding/${entry.id}/void`,
      headers: { cookie },
      payload: { reason: 'Entered twice by mistake' },
    });
    expect(voided.statusCode).toBe(200);
    expect(voided.json().voidedAt).not.toBeNull();
    expect(voided.json().voidReason).toBe('Entered twice by mistake');

    // Voiding an already-voided entry is refused, not silently repeated.
    const doubleVoid = await app.inject({
      method: 'POST',
      url: `/admin/finance/funding/${entry.id}/void`,
      headers: { cookie },
      payload: { reason: 'again' },
    });
    expect(doubleVoid.statusCode).toBe(409);
  });

  it('creates an expense category, then an expense against it, and can filter/void', async () => {
    const category = await app.inject({
      method: 'POST',
      url: '/admin/finance/expense-categories',
      headers: { cookie },
      payload: { name: `Test Category ${suffix}` },
    });
    expect(category.statusCode).toBe(201);
    const categoryId = category.json().id;

    const expense = await app.inject({
      method: 'POST',
      url: '/admin/finance/expenses',
      headers: { cookie },
      payload: {
        date: new Date().toISOString(),
        supplier: 'Test Supplier',
        description: 'Test ingredients purchase',
        categoryId,
        amountMinor: 5000,
        paymentMethod: 'CASH',
      },
    });
    expect(expense.statusCode).toBe(201);
    const expenseId = expense.json().id;

    const filtered = await app.inject({
      method: 'GET',
      url: `/admin/finance/expenses?categoryId=${categoryId}`,
      headers: { cookie },
    });
    expect(filtered.json().items.some((item: { id: string }) => item.id === expenseId)).toBe(true);

    const voided = await app.inject({
      method: 'POST',
      url: `/admin/finance/expenses/${expenseId}/void`,
      headers: { cookie },
      payload: { reason: 'Wrong amount entered' },
    });
    expect(voided.statusCode).toBe(200);
    expect(voided.json().voidedAt).not.toBeNull();
  });

  // An admin-entered sale carries its own prices, so its total needs the same bound as a website order (2026-09-29).
  // 30 lines × 999 × EGP 50,000 is under every per-field cap and 1.5e11 piastres in total: a 500 before this.
  it('refuses a manual sale whose total would overflow with 422 ORDER_TOO_LARGE, and absurd single numbers with 400', async () => {
    const manual = (items: Array<{ quantity: number; unitPriceMinor: number }>) =>
      app.inject({
        method: 'POST',
        url: '/admin/orders/manual',
        headers: { cookie },
        payload: {
          customer: { name: 'Overflow Probe' },
          channel: 'FRIENDS_PRELAUNCH',
          items: items.map((item) => ({ description: 'Cookies', ...item })),
        },
      });
    const tooLarge = await manual(Array.from({ length: 30 }, () => ({ quantity: 999, unitPriceMinor: 5_000_000 })));
    expect(tooLarge.statusCode, tooLarge.body.slice(0, 300)).toBe(422);
    expect(tooLarge.json().error.code).toBe('ORDER_TOO_LARGE');
    expect((await manual([{ quantity: 1000, unitPriceMinor: 100 }])).statusCode).toBe(400);
    expect((await manual([{ quantity: 1, unitPriceMinor: 100_000_001 }])).statusCode).toBe(400);
  });

  it('creates a manual sale, links the customer silently by phone, and tracks partial then full collection', async () => {
    const phone = `0101${suffix.toString().slice(-7)}`;

    const sale = await app.inject({
      method: 'POST',
      url: '/admin/orders/manual',
      headers: { cookie },
      payload: {
        customer: { name: 'Test Manual Customer', phone },
        channel: 'FRIENDS_PRELAUNCH',
        items: [{ description: 'Assorted cookies', quantity: 2, unitPriceMinor: 5000 }],
      },
    });
    expect(sale.statusCode).toBe(201);
    const saleBody = sale.json();
    expect(saleBody.paymentProvider).toBe('MANUAL_OTHER');
    expect(saleBody.paymentStatus).toBe('UNPAID');
    expect(saleBody.totalMinor).toBe(10000);

    // Silent customer auto-link: exactly one customers row for this phone.
    const linkedCustomers = await app.db.select().from(customers).where(eq(customers.phone, phone));
    expect(linkedCustomers).toHaveLength(1);
    expect(linkedCustomers[0]?.name).toBe('Test Manual Customer');

    // A second manual sale from the same phone reuses the same customer row.
    const secondSale = await app.inject({
      method: 'POST',
      url: '/admin/orders/manual',
      headers: { cookie },
      payload: {
        customer: { name: 'Test Manual Customer', phone },
        channel: 'FRIENDS_PRELAUNCH',
        items: [{ description: 'More cookies', quantity: 1, unitPriceMinor: 3000 }],
      },
    });
    const stillLinkedCustomers = await app.db.select().from(customers).where(eq(customers.phone, phone));
    expect(stillLinkedCustomers).toHaveLength(1);

    // Partial collection -> PARTIALLY_PAID.
    const partial = await app.inject({
      method: 'POST',
      url: '/admin/finance/collections',
      headers: { cookie },
      payload: { orderId: saleBody.id, date: new Date().toISOString(), amountMinor: 4000, method: 'CASH' },
    });
    expect(partial.statusCode).toBe(201);

    const afterPartial = await app.inject({ method: 'GET', url: `/admin/orders/${saleBody.id}`, headers: { cookie } });
    expect(afterPartial.json().paymentStatus).toBe('PARTIALLY_PAID');
    expect(afterPartial.json().collectedMinor).toBe(4000);

    // Second collection completes it -> PAID.
    const rest = await app.inject({
      method: 'POST',
      url: '/admin/finance/collections',
      headers: { cookie },
      payload: { orderId: saleBody.id, date: new Date().toISOString(), amountMinor: 6000, method: 'INSTAPAY' },
    });
    expect(rest.statusCode).toBe(201);
    const restCollectionId = rest.json().id;

    const afterFull = await app.inject({ method: 'GET', url: `/admin/orders/${saleBody.id}`, headers: { cookie } });
    expect(afterFull.json().paymentStatus).toBe('PAID');
    expect(afterFull.json().collectedMinor).toBe(10000);

    // Voiding the second collection drops it back to PARTIALLY_PAID —
    // proves collectedMinor/paymentStatus are derived, not just written once.
    const voided = await app.inject({
      method: 'POST',
      url: `/admin/finance/collections/${restCollectionId}/void`,
      headers: { cookie },
      payload: { reason: 'Reference did not clear' },
    });
    expect(voided.statusCode).toBe(200);

    const afterVoid = await app.inject({ method: 'GET', url: `/admin/orders/${saleBody.id}`, headers: { cookie } });
    expect(afterVoid.json().paymentStatus).toBe('PARTIALLY_PAID');
    expect(afterVoid.json().collectedMinor).toBe(4000);

    await app.db.delete(orders).where(eq(orders.id, secondSale.json().id));
    await app.db.delete(orders).where(eq(orders.id, saleBody.id));
  });

  it('refuses to let a recorded collection set paymentStatus on an INSTAPAY_MANUAL order — the bypass this defect allowed', async () => {
    // Inserted directly rather than through /orders (no product/shipping-
    // zone fixtures in this file) — an INSTAPAY_MANUAL order sitting
    // unverified, exactly the state a real customer order would be in
    // between submitting proof and an admin verifying it.
    const orderNumber = `TEST-INSTAPAY-${randomUUID()}`;
    const [instapayOrder] = await app.db
      .insert(orders)
      .values({
        orderNumber,
        idempotencyKey: randomUUID(),
        customerName: 'InstaPay Collection Bypass Test',
        paymentProvider: 'INSTAPAY_MANUAL',
        paymentStatus: 'PENDING_REVIEW',
        subtotalMinor: 10000,
        totalMinor: 10000,
      })
      .returning();
    if (!instapayOrder) throw new Error('Failed to insert fixture InstaPay order');

    try {
      const collection = await app.inject({
        method: 'POST',
        url: '/admin/finance/collections',
        headers: { cookie },
        payload: { orderId: instapayOrder.id, date: new Date().toISOString(), amountMinor: 10000, method: 'INSTAPAY' },
      });

      expect(collection.statusCode).toBe(409);
      expect(collection.json().error.code).toBe('PAYMENT_STATUS_REQUIRES_VERIFICATION');
      expect(collection.json().error.message).toMatch(/Collections cannot be recorded against an InstaPay order/);

      // The whole transaction rolled back — no collection row exists, and
      // paymentStatus/collectedMinor are untouched, still PENDING_REVIEW
      // rather than the PAID this defect used to produce.
      const rows = await app.db.select().from(collectionsTable).where(eq(collectionsTable.orderId, instapayOrder.id));
      expect(rows).toHaveLength(0);

      const [reloaded] = await app.db.select().from(orders).where(eq(orders.id, instapayOrder.id));
      expect(reloaded?.paymentStatus).toBe('PENDING_REVIEW');
      expect(reloaded?.collectedMinor).toBe(0);
    } finally {
      await app.db.delete(orders).where(eq(orders.id, instapayOrder.id));
    }
  });

  // --- Verifying an InstaPay payment must record the money (was: PAID with an empty ledger) ---

  async function insertAwaitingVerificationOrder(totalMinor: number) {
    const [order] = await app.db
      .insert(orders)
      .values({
        orderNumber: `TEST-VERIFY-${randomUUID()}`,
        idempotencyKey: randomUUID(),
        customerName: 'Verify Collection Test',
        status: 'AWAITING_VERIFICATION',
        paymentProvider: 'INSTAPAY_MANUAL',
        paymentStatus: 'PENDING_REVIEW',
        subtotalMinor: totalMinor,
        totalMinor,
      })
      .returning();
    if (!order) throw new Error('Failed to insert fixture order');
    const [attempt] = await app.db
      .insert(paymentAttempts)
      .values({ orderId: order.id, provider: 'INSTAPAY_MANUAL', status: 'PENDING_REVIEW', amountMinor: totalMinor, reference: 'IP-CUSTOMER-REF' })
      .returning();
    if (!attempt) throw new Error('Failed to insert fixture payment attempt');
    return { order, attempt };
  }

  const dashboard = async () =>
    (await app.inject({ method: 'GET', url: '/admin/finance/dashboard', headers: { cookie } })).json();

  it('verifying an InstaPay payment PAID records a collection, and the dashboard and aging report agree about it', async () => {
    const before = await dashboard();
    const { order, attempt } = await insertAwaitingVerificationOrder(7500);
    try {
      const unpaid = await dashboard();
      expect(unpaid.toCollectMinor).toBe(before.toCollectMinor + 7500);
      expect(unpaid.bookedMinor).toBe(before.bookedMinor + 7500);

      const verify = await app.inject({
        method: 'POST',
        url: `/admin/orders/${order.id}/payment-attempts/${attempt.id}/verify`,
        headers: { cookie },
        payload: { status: 'PAID', reference: 'IP-ADMIN-REF' },
      });
      expect(verify.statusCode).toBe(200);
      expect(verify.json().paymentStatus).toBe('PAID');
      expect(verify.json().collectedMinor).toBe(7500);

      // Exactly one collection: INSTAPAY, the attempt's amount, the reference the admin confirmed.
      const rows = await app.db.select().from(collectionsTable).where(eq(collectionsTable.orderId, order.id));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        amountMinor: 7500,
        method: 'INSTAPAY',
        reference: 'IP-ADMIN-REF',
        recordedByAdminId: adminId,
        voidedAt: null,
      });
      const listed = await app.inject({ method: 'GET', url: `/admin/finance/collections?orderId=${order.id}`, headers: { cookie } });
      expect(listed.json().items).toHaveLength(1);

      // The audit event points at the collection it created.
      const events = await app.db.select().from(orderEvents).where(eq(orderEvents.orderId, order.id));
      const verified = events.find((event) => event.type === 'PAYMENT_VERIFIED');
      expect((verified?.payload as { collectionId?: string })?.collectionId).toBe(rows[0]?.id);

      // A verified InstaPay collection cannot be voided, and the message tells the admin what to do instead.
      const voidAttempt = await app.inject({
        method: 'POST',
        url: `/admin/finance/collections/${rows[0]!.id}/void`,
        headers: { cookie },
        payload: { reason: 'Verified by mistake' },
      });
      expect(voidAttempt.statusCode).toBe(409);
      expect(voidAttempt.json().error.code).toBe('PAYMENT_STATUS_REQUIRES_VERIFICATION');
      expect(voidAttempt.json().error.message).toMatch(/cancel the order and then refund it/);
      expect((await app.db.select().from(collectionsTable).where(eq(collectionsTable.id, rows[0]!.id)))[0]?.voidedAt).toBeNull();

      // The three sources now agree: to-collect back to where it was, collected up, and the
      // aging report (which filters on paymentStatus) does not list it either.
      const paid = await dashboard();
      expect(paid.toCollectMinor).toBe(before.toCollectMinor);
      expect(paid.collectedMinor).toBe(before.collectedMinor + 7500);
      expect(paid.bookedMinor).toBe(before.bookedMinor + 7500);
      expect(paid.awaitingPaymentCount).toBe(before.awaitingPaymentCount);
      const aging = await app.inject({ method: 'GET', url: '/admin/reports/receivables-aging', headers: { cookie } });
      expect(JSON.stringify(aging.json())).not.toContain(order.orderNumber);
    } finally {
      await app.db.delete(orders).where(eq(orders.id, order.id));
    }
  });

  it('rejecting an InstaPay payment records no collection, and a verified one cannot be verified twice', async () => {
    const { order, attempt } = await insertAwaitingVerificationOrder(4500);
    try {
      const reject = await app.inject({
        method: 'POST',
        url: `/admin/orders/${order.id}/payment-attempts/${attempt.id}/verify`,
        headers: { cookie },
        payload: { status: 'FAILED', reason: 'Reference not found' },
      });
      expect(reject.statusCode).toBe(200);
      expect(reject.json().collectedMinor).toBe(0);
      expect(await app.db.select().from(collectionsTable).where(eq(collectionsTable.orderId, order.id))).toHaveLength(0);

      // Customer resubmits; the admin verifies it; a second verify is refused and adds nothing.
      await app.db.update(orders).set({ status: 'AWAITING_VERIFICATION', paymentStatus: 'PENDING_REVIEW' }).where(eq(orders.id, order.id));
      await app.db.update(paymentAttempts).set({ status: 'PENDING_REVIEW' }).where(eq(paymentAttempts.id, attempt.id));
      const url = `/admin/orders/${order.id}/payment-attempts/${attempt.id}/verify`;
      const first = await app.inject({ method: 'POST', url, headers: { cookie }, payload: { status: 'PAID' } });
      const second = await app.inject({ method: 'POST', url, headers: { cookie }, payload: { status: 'PAID' } });
      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(409);
      expect(await app.db.select().from(collectionsTable).where(eq(collectionsTable.orderId, order.id))).toHaveLength(1);
      expect((await app.db.select().from(orders).where(eq(orders.id, order.id)))[0]?.collectedMinor).toBe(4500);
    } finally {
      await app.db.delete(orders).where(eq(orders.id, order.id));
    }
  });

  // --- REFUNDED is terminal for payment status, in both directions ---

  async function refundedOrderWithCollection() {
    const sale = await app.inject({
      method: 'POST',
      url: '/admin/orders/manual',
      headers: { cookie },
      payload: { customer: { name: 'Refund Terminal Test' }, channel: 'INSTAGRAM', items: [{ description: 'Cookies', quantity: 1, unitPriceMinor: 7500 }] },
    });
    const orderId = sale.json().id as string;
    const collection = await app.inject({
      method: 'POST',
      url: '/admin/finance/collections',
      headers: { cookie },
      payload: { orderId, date: new Date().toISOString(), amountMinor: 7500, method: 'CASH' },
    });
    for (const toStatus of ['PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']) {
      await app.inject({ method: 'POST', url: `/admin/orders/${orderId}/status`, headers: { cookie }, payload: { toStatus } });
    }
    const refund = await app.inject({
      method: 'POST',
      url: `/admin/orders/${orderId}/status`,
      headers: { cookie },
      payload: { toStatus: 'REFUNDED', note: 'Cash returned at the booth' },
    });
    expect(refund.json().paymentStatus).toBe('REFUNDED');
    return { orderId, collectionId: collection.json().id as string };
  }

  it('does not let recording a collection move a refunded order out of REFUNDED', async () => {
    const { orderId } = await refundedOrderWithCollection();
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/admin/finance/collections',
        headers: { cookie },
        payload: { orderId, date: new Date().toISOString(), amountMinor: 500, method: 'CASH' },
      });
      expect(response.statusCode).toBe(409);
      expect(response.json().error.code).toBe('ORDER_REFUNDED');

      // Rolled back: no new row, status untouched, collectedMinor untouched.
      expect(await app.db.select().from(collectionsTable).where(eq(collectionsTable.orderId, orderId))).toHaveLength(1);
      const [reloaded] = await app.db.select().from(orders).where(eq(orders.id, orderId));
      expect(reloaded).toMatchObject({ status: 'REFUNDED', paymentStatus: 'REFUNDED', collectedMinor: 7500 });
    } finally {
      await app.db.delete(orders).where(eq(orders.id, orderId));
    }
  });

  it('does not let voiding a collection move a refunded order out of REFUNDED', async () => {
    const { orderId, collectionId } = await refundedOrderWithCollection();
    try {
      const response = await app.inject({
        method: 'POST',
        url: `/admin/finance/collections/${collectionId}/void`,
        headers: { cookie },
        payload: { reason: 'Trying to net the refund' },
      });
      expect(response.statusCode).toBe(409);
      expect(response.json().error.code).toBe('ORDER_REFUNDED');

      // Rolled back: the collection is still active, the order is unchanged.
      const [row] = await app.db.select().from(collectionsTable).where(eq(collectionsTable.id, collectionId));
      expect(row?.voidedAt).toBeNull();
      const [reloaded] = await app.db.select().from(orders).where(eq(orders.id, orderId));
      expect(reloaded).toMatchObject({ status: 'REFUNDED', paymentStatus: 'REFUNDED', collectedMinor: 7500 });
    } finally {
      await app.db.delete(orders).where(eq(orders.id, orderId));
    }
  });

  // --- The three sales figures: Collected / To collect / Booked (owner-approved 2026-09-20) ---

  const figures = async () => {
    const d = await dashboard();
    return {
      collected: d.collectedMinor as number,
      toCollect: d.toCollectMinor as number,
      booked: d.bookedMinor as number,
      awaiting: d.awaitingPaymentCount as number,
      heldMinor: d.heldOnCancelledMinor as number,
      heldCount: d.heldOnCancelledCount as number,
      bookCash: d.bookCashMinor as number,
    };
  };
  const manualSale = async (amount: number) =>
    (
      await app.inject({
        method: 'POST',
        url: '/admin/orders/manual',
        headers: { cookie },
        payload: { customer: { name: 'Figures Test' }, channel: 'INSTAGRAM', items: [{ description: 'Cookies', quantity: 1, unitPriceMinor: amount }] },
      })
    ).json().id as string;
  const collect = (orderId: string, amountMinor: number) =>
    app.inject({
      method: 'POST',
      url: '/admin/finance/collections',
      headers: { cookie },
      payload: { orderId, date: new Date().toISOString(), amountMinor, method: 'CASH' },
    });
  const setStatus = (orderId: string, toStatus: string, note?: string) =>
    app.inject({ method: 'POST', url: `/admin/orders/${orderId}/status`, headers: { cookie }, payload: { toStatus, note } });

  it('books an unpaid order as Booked and To collect, then moves it to Collected as it is paid, and the three always add up', async () => {
    const before = await figures();
    const id = await manualSale(10000);
    try {
      const placed = await figures();
      expect(placed.booked).toBe(before.booked + 10000);
      expect(placed.toCollect).toBe(before.toCollect + 10000);
      expect(placed.collected).toBe(before.collected);
      expect(placed.awaiting).toBe(before.awaiting + 1);

      await collect(id, 4000);
      const part = await figures();
      expect(part.collected).toBe(before.collected + 4000);
      expect(part.toCollect).toBe(before.toCollect + 6000);
      expect(part.booked).toBe(before.booked + 10000);
      expect(part.awaiting).toBe(before.awaiting + 1);

      await collect(id, 6000);
      const paid = await figures();
      expect(paid.collected).toBe(before.collected + 10000);
      expect(paid.toCollect).toBe(before.toCollect);
      expect(paid.awaiting).toBe(before.awaiting);
      // Booked = Collected + To collect for the order, at every step (no over-payment here).
      expect(paid.booked - before.booked).toBe(paid.collected - before.collected + (paid.toCollect - before.toCollect));

      // The aging report lists exactly what "To collect" adds up.
      await manualSale(2500);
      const aging = await app.inject({ method: 'GET', url: '/admin/reports/receivables-aging', headers: { cookie } });
      const owed = (aging.json().items as Array<{ outstandingMinor: number }>).reduce((sum, row) => sum + row.outstandingMinor, 0);
      expect(owed).toBe((await figures()).toCollect);
    } finally {
      await app.db.delete(orders).where(eq(orders.customerName, 'Figures Test'));
    }
  });

  it('drops a refunded order out of Booked, Collected, To collect and Book cash (a refund returns the whole order)', async () => {
    const before = await figures();
    const { orderId } = await refundedOrderWithCollection();
    try {
      const after = await figures();
      expect(after.booked).toBe(before.booked);
      expect(after.collected).toBe(before.collected);
      expect(after.toCollect).toBe(before.toCollect);
      expect(after.awaiting).toBe(before.awaiting);
      // Net of refunds: the 7,500 collected on the refunded order is not in Book cash.
      expect(after.bookCash).toBe(before.bookCash);
    } finally {
      await app.db.delete(orders).where(eq(orders.id, orderId));
    }
  });

  it('shows money held on a cancelled order as a hint, not as Collected, but keeps it in Book cash (it is still in the till)', async () => {
    const before = await figures();
    const id = await manualSale(9000);
    try {
      await collect(id, 9000);
      expect((await setStatus(id, 'CANCELLED')).statusCode).toBe(200);
      const after = await figures();
      expect(after.booked).toBe(before.booked);
      expect(after.collected).toBe(before.collected);
      expect(after.toCollect).toBe(before.toCollect);
      expect(after.heldMinor).toBe(before.heldMinor + 9000);
      expect(after.heldCount).toBe(before.heldCount + 1);
      expect(after.bookCash).toBe(before.bookCash + 9000);
    } finally {
      await app.db.delete(orders).where(eq(orders.customerName, 'Figures Test'));
    }
  });

  it('counts a PAID order as having nothing left to collect, even if its collected total is zero (pre-fix InstaPay orders)', async () => {
    const before = await figures();
    const [order] = await app.db
      .insert(orders)
      .values({
        orderNumber: `TEST-PAID-${randomUUID()}`,
        idempotencyKey: randomUUID(),
        customerName: 'Figures Test',
        status: 'CONFIRMED',
        paymentProvider: 'INSTAPAY_MANUAL',
        paymentStatus: 'PAID',
        subtotalMinor: 5000,
        totalMinor: 5000,
        collectedMinor: 0,
      })
      .returning();
    try {
      const after = await figures();
      expect(after.booked).toBe(before.booked + 5000);
      expect(after.toCollect).toBe(before.toCollect);
      expect(after.awaiting).toBe(before.awaiting);
    } finally {
      await app.db.delete(orders).where(eq(orders.id, order!.id));
    }
  });

  it('computes reconciliation book cash from live funding/collections/expenses totals, not a client-submitted number', async () => {
    const before = await app.inject({ method: 'GET', url: '/admin/finance/dashboard', headers: { cookie } });
    const expectedBookCash = before.json().bookCashMinor;

    const reconciliation = await app.inject({
      method: 'POST',
      url: '/admin/finance/reconciliations',
      headers: { cookie },
      payload: { date: new Date().toISOString(), physicalCashMinor: expectedBookCash + 500 },
    });
    expect(reconciliation.statusCode).toBe(201);
    const body = reconciliation.json();
    expect(body.bookCashMinor).toBe(expectedBookCash);
    expect(body.differenceMinor).toBe(500);
  });
});
