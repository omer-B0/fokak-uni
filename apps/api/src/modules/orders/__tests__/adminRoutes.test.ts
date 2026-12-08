import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import {
  adminUsers,
  categories,
  flavorVariants,
  orderEvents,
  orders,
  products,
  settings,
  shippingZones,
} from '../../../db/schema/index.js';
import { INSTAPAY_HANDLE_SETTING_KEY } from '../../payments/adapters/instapayManual.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

// This file's fixture orders are EGP 45 — assume checkout.minOrderMinor/
// store.open are absent; see tests/globalSetup.ts, which clears them once
// for the entire suite (not per file — two files each doing their own
// beforeAll/afterAll around the same live global settings rows raced).

describe('admin orders routes', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const categorySlug = `test-admin-order-category-${suffix}`;
  const productSlug = `test-admin-order-product-${suffix}`;
  const adminEmail = `admin-orders-test-${suffix}@fokak.com`;
  const adminPassword = 'another-correct-horse-battery';
  let adminId: string;
  let cookie: string;
  let variantId: string;
  let orderId: string;
  let orderNumber: string;
  let lookupToken: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Orders Test Admin', email: adminEmail, passwordHash, role: 'STAFF' })
      .returning();
    if (!admin) throw new Error('Failed to insert fixture admin');
    adminId = admin.id;

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email: adminEmail, password: adminPassword },
    });
    cookie = extractCookie(loginResponse.headers['set-cookie']);

    const [category] = await app.db
      .insert(categories)
      .values({ nameEn: 'Admin Order Test Category', nameAr: 'فئة اختبار', slug: categorySlug })
      .returning();
    if (!category) throw new Error('Failed to insert fixture category');

    const [product] = await app.db
      .insert(products)
      .values({
        categoryId: category.id,
        nameEn: 'Admin Order Test Product',
        nameAr: 'منتج اختبار',
        slug: productSlug,
        status: 'ACTIVE',
        isBoxEligible: false,
      })
      .returning();
    if (!product) throw new Error('Failed to insert fixture product');

    const [variant] = await app.db
      .insert(flavorVariants)
      .values({
        productId: product.id,
        nameEn: 'Plain',
        nameAr: 'سادة',
        slug: 'plain',
        priceMinor: 4500,
        status: 'AVAILABLE',
      })
      .returning();
    if (!variant) throw new Error('Failed to insert fixture variant');
    variantId = variant.id;

    await app.db
      .insert(settings)
      .values({ key: INSTAPAY_HANDLE_SETTING_KEY, value: '@fokak-admin-test' })
      .onConflictDoUpdate({ target: settings.key, set: { value: '@fokak-admin-test' } });

    // Without a matching zone, createOrder now rejects the governorate
    // below with 409 UNSERVICEABLE_GOVERNORATE (delivery-area enforcement)
    // — this fixture zone is what makes it a servicable address.
    await app.db.insert(shippingZones).values({
      nameEn: `Admin Test Zone ${suffix}`,
      nameAr: 'منطقة اختبار الأدمن',
      governorates: [`Adminland-${suffix}`],
      feeMinor: 3000,
      freeShippingThresholdMinor: null,
    });

    const orderResponse = await app.inject({
      method: 'POST',
      url: '/orders',
      payload: {
        idempotencyKey: randomUUID(),
        customer: { name: 'Admin Order Test', phone: '01098765436' },
        // Not 'Testland': orders/__tests__/routes.test.ts cleans up by
        // `WHERE shipping_governorate = 'Testland'`, which would delete
        // this fixture out from under this file when the two run
        // concurrently (separate test files, same live database).
        shippingAddress: { addressLine: '1 Test St', governorate: `Adminland-${suffix}` },
        // INSTAPAY_MANUAL, not COD: COD now initiates straight to CONFIRMED
        // (decision #10 adapter behaviour), and the tests below exercise the
        // PENDING_PAYMENT -> AWAITING_VERIFICATION -> verify flow.
        paymentProvider: 'INSTAPAY_MANUAL',
        locale: 'en',
        items: [{ kind: 'PRODUCT', flavorVariantId: variantId, quantity: 1 }],
      },
    });
    const created = orderResponse.json();
    orderId = created.id;
    orderNumber = created.orderNumber;
    lookupToken = created.lookupToken;
  });

  afterAll(async () => {
    await app.db.delete(orders).where(eq(orders.id, orderId));
    await app.db.delete(products).where(eq(products.slug, productSlug));
    await app.db.delete(categories).where(eq(categories.slug, categorySlug));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.db.delete(shippingZones).where(eq(shippingZones.nameEn, `Admin Test Zone ${suffix}`));
    // Deliberately not deleting the instapay.handle settings row: it's a
    // single shared global key, and other test files running concurrently
    // against the same live database may still need it to exist.
    await app.close();
  });

  it('rejects admin order routes without a session', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/orders' });
    expect(response.statusCode).toBe(401);
  });

  it('lists orders for an authenticated admin', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/orders', headers: { cookie } });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.items.some((item: { id: string }) => item.id === orderId)).toBe(true);
  });

  it('gets order detail including lines, payment attempts, and events', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/admin/orders/${orderId}`,
      headers: { cookie },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.orderNumber).toBe(orderNumber);
    expect(body.lines).toHaveLength(1);
    expect(body.paymentAttempts).toHaveLength(1);
  });

  // THE TRACKING CODE FOR STAFF (owner, 2026-12-02): the admin order shows the customer's tracking code so staff can
  // send the link to a customer who lost it — and an order from before tracking codes says so with null, never "".
  it('gives the admin the order\'s tracking code, and null for an order placed before codes existed', async () => {
    const withCode = (await app.inject({ method: 'GET', url: `/admin/orders/${orderId}`, headers: { cookie } })).json();
    expect(withCode.lookupToken).toBe(lookupToken);
    const [before] = await app.db.select({ token: orders.lookupToken }).from(orders).where(eq(orders.id, orderId));
    await app.db.update(orders).set({ lookupToken: null }).where(eq(orders.id, orderId));
    try {
      const old = (await app.inject({ method: 'GET', url: `/admin/orders/${orderId}`, headers: { cookie } })).json();
      expect(old.lookupToken).toBeNull();
    } finally {
      await app.db.update(orders).set({ lookupToken: before!.token }).where(eq(orders.id, orderId));
    }
    // A signed-out caller gets nothing — the code stays behind requireAdmin.
    expect((await app.inject({ method: 'GET', url: `/admin/orders/${orderId}` })).statusCode).toBe(401);
  });

  // ORDER NUMBERS STILL OPEN NOTHING (owner, 2026-12-02, restating 2026-10-25): the public tracking route takes only the
  // private code. An order number — as itself, as a "token", with or without a phone — is refused, and the old
  // number + phone lookup stays gone.
  it('the public tracking route refuses an order number in every shape, and the old lookup is gone', async () => {
    for (const payload of [{ orderNumber }, { token: orderNumber }, { token: orderNumber.replace('FOKAK-', '') }, { orderNumber, phone: '01012345678' }]) {
      const response = await app.inject({ method: 'POST', url: '/orders/track', payload });
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
      expect(response.body).not.toContain(orderNumber.replace('FOKAK-', '') + '"customer');
    }
    expect((await app.inject({ method: 'POST', url: '/orders/lookup', payload: { orderNumber, phone: '01012345678' } })).statusCode).toBe(404);
  });

  it('rejects an invalid status transition and writes no additional order_events row', async () => {
    // A freshly created order is PENDING_PAYMENT; DELIVERED is unreachable
    // in one hop per the transition table (lib/order-status.ts). Order
    // creation itself already wrote one ORDER_CREATED event, so the
    // assertion is "no new row", not "zero rows".
    const before = await app.db.select().from(orderEvents).where(eq(orderEvents.orderId, orderId));

    const response = await app.inject({
      method: 'POST',
      url: `/admin/orders/${orderId}/status`,
      headers: { cookie },
      payload: { toStatus: 'DELIVERED' },
    });

    expect(response.statusCode).toBe(409);
    const after = await app.db.select().from(orderEvents).where(eq(orderEvents.orderId, orderId));
    expect(after).toHaveLength(before.length);
  });

  it('applies a valid status transition and records who did it', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/admin/orders/${orderId}/status`,
      headers: { cookie },
      payload: { toStatus: 'AWAITING_VERIFICATION', note: 'Customer submitted proof' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe('AWAITING_VERIFICATION');

    const events = await app.db
      .select()
      .from(orderEvents)
      .where(eq(orderEvents.orderId, orderId));
    const event = events.find((e) => e.type === 'STATUS_CHANGE');
    expect(event).toMatchObject({
      type: 'STATUS_CHANGE',
      fromStatus: 'PENDING_PAYMENT',
      toStatus: 'AWAITING_VERIFICATION',
      actingAdminId: adminId,
      note: 'Customer submitted proof',
    });
  });

  it('refuses to confirm an unverified InstaPay order via the generic status endpoint — the bypass this defect allowed', async () => {
    // `orderId` is sitting at AWAITING_VERIFICATION / paymentStatus UNPAID
    // from the previous test (verification hasn't happened yet — that's
    // the next test below). Going straight to CONFIRMED here is exactly
    // the bypass verifyPaymentAdmin exists to prevent.
    const before = await app.db.select().from(orderEvents).where(eq(orderEvents.orderId, orderId));

    const response = await app.inject({
      method: 'POST',
      url: `/admin/orders/${orderId}/status`,
      headers: { cookie },
      payload: { toStatus: 'CONFIRMED' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('PAYMENT_NOT_VERIFIED');

    // No order_events row, and the order itself never moved.
    const after = await app.db.select().from(orderEvents).where(eq(orderEvents.orderId, orderId));
    expect(after).toHaveLength(before.length);
    const detail = await app.inject({ method: 'GET', url: `/admin/orders/${orderId}`, headers: { cookie } });
    expect(detail.json().status).toBe('AWAITING_VERIFICATION');
    expect(detail.json().paymentStatus).toBe('UNPAID');
  });

  it('allows the generic status endpoint to confirm an AWAITING_VERIFICATION order once paymentStatus is already PAID', async () => {
    // Inserted directly rather than through POST /orders — this file's
    // orders all share one rate-limited fixture IP with every other test
    // file's order-creation calls (the project's design notes §9's documented shared
    // rate-limiter flakiness), and this test only needs a specific
    // precondition row to exist, not to exercise order creation itself.
    // In practice verifyPaymentAdmin (tested below) sets paymentStatus and
    // status together in one step — this isolates the generic endpoint's
    // own guard condition instead of relying on that other code path.
    const [paidOrder] = await app.db
      .insert(orders)
      .values({
        orderNumber: `TEST-PAID-${randomUUID()}`,
        idempotencyKey: randomUUID(),
        customerName: 'Already Paid Test',
        status: 'AWAITING_VERIFICATION',
        paymentProvider: 'INSTAPAY_MANUAL',
        paymentStatus: 'PAID',
        subtotalMinor: 4500,
        totalMinor: 4500,
      })
      .returning();
    if (!paidOrder) throw new Error('Failed to insert fixture order');

    try {
      const response = await app.inject({
        method: 'POST',
        url: `/admin/orders/${paidOrder.id}/status`,
        headers: { cookie },
        payload: { toStatus: 'CONFIRMED' },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().status).toBe('CONFIRMED');
    } finally {
      await app.db.delete(orders).where(eq(orders.id, paidOrder.id));
    }
  });

  it('allows the generic status endpoint to confirm a COD order at AWAITING_VERIFICATION even though paymentStatus is UNPAID', async () => {
    // Inserted directly for the same reason as the test above. COD orders
    // never actually reach AWAITING_VERIFICATION in normal use (the COD
    // adapter initiates straight to CONFIRMED) — this forces the state
    // directly to prove the explicit provider carve-out itself works,
    // independent of whether today's adapters ever produce it.
    const [codOrder] = await app.db
      .insert(orders)
      .values({
        orderNumber: `TEST-COD-${randomUUID()}`,
        idempotencyKey: randomUUID(),
        customerName: 'COD Bypass Guard Test',
        status: 'AWAITING_VERIFICATION',
        paymentProvider: 'COD',
        paymentStatus: 'UNPAID',
        subtotalMinor: 4500,
        totalMinor: 4500,
      })
      .returning();
    if (!codOrder) throw new Error('Failed to insert fixture order');

    try {
      const response = await app.inject({
        method: 'POST',
        url: `/admin/orders/${codOrder.id}/status`,
        headers: { cookie },
        payload: { toStatus: 'CONFIRMED' },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().status).toBe('CONFIRMED');
      expect(response.json().paymentStatus).toBe('UNPAID');
    } finally {
      await app.db.delete(orders).where(eq(orders.id, codOrder.id));
    }
  });

  it('verifies a payment attempt, updates order paymentStatus, and records an event', async () => {
    const detail = await app.inject({ method: 'GET', url: `/admin/orders/${orderId}`, headers: { cookie } });
    const paymentAttemptId = detail.json().paymentAttempts[0].id;

    const response = await app.inject({
      method: 'POST',
      url: `/admin/orders/${orderId}/payment-attempts/${paymentAttemptId}/verify`,
      headers: { cookie },
      payload: { status: 'PAID', reference: 'manual-check' },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.paymentStatus).toBe('PAID');
    expect(body.paymentAttempts[0].status).toBe('PAID');
    expect(body.paymentAttempts[0].verifiedByAdminId).toBe(adminId);

    const paymentEvent = body.events.find((event: { type: string }) => event.type === 'PAYMENT_VERIFIED');
    expect(paymentEvent).toBeDefined();
    expect(paymentEvent.actingAdminId).toBe(adminId);
  });

  it('rejects a payment attempt with a reason, returns the order to PENDING_PAYMENT', async () => {
    const orderResponse = await app.inject({
      method: 'POST',
      url: '/orders',
      payload: {
        idempotencyKey: randomUUID(),
        customer: { name: 'Reject Test', phone: '01098765443' },
        shippingAddress: { addressLine: '1 Test St', governorate: `Adminland-${suffix}` },
        paymentProvider: 'INSTAPAY_MANUAL',
        locale: 'en',
        items: [{ kind: 'PRODUCT', flavorVariantId: variantId, quantity: 1 }],
      },
    });
    const rejectOrderId = orderResponse.json().id;

    try {
      await app.inject({
        method: 'POST',
        url: `/admin/orders/${rejectOrderId}/status`,
        headers: { cookie },
        payload: { toStatus: 'AWAITING_VERIFICATION' },
      });
      const detail = await app.inject({
        method: 'GET',
        url: `/admin/orders/${rejectOrderId}`,
        headers: { cookie },
      });
      const paymentAttemptId = detail.json().paymentAttempts[0].id;

      const missingReason = await app.inject({
        method: 'POST',
        url: `/admin/orders/${rejectOrderId}/payment-attempts/${paymentAttemptId}/verify`,
        headers: { cookie },
        payload: { status: 'FAILED' },
      });
      expect(missingReason.statusCode).toBe(400);

      const response = await app.inject({
        method: 'POST',
        url: `/admin/orders/${rejectOrderId}/payment-attempts/${paymentAttemptId}/verify`,
        headers: { cookie },
        payload: { status: 'FAILED', reason: 'Amount does not match' },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.status).toBe('PENDING_PAYMENT');
      expect(body.paymentStatus).toBe('FAILED');
      expect(body.paymentAttempts[0].rejectionReason).toBe('Amount does not match');

      const rejectedEvent = body.events.find((event: { type: string }) => event.type === 'PAYMENT_REJECTED');
      expect(rejectedEvent).toMatchObject({
        fromStatus: 'AWAITING_VERIFICATION',
        toStatus: 'PENDING_PAYMENT',
        actingAdminId: adminId,
      });
    } finally {
      await app.db.delete(orders).where(eq(orders.id, rejectOrderId));
    }
  });

  it('refunds a CANCELLED order once paymentStatus is PAID, requires a note, and syncs payment_status', async () => {
    const orderResponse = await app.inject({
      method: 'POST',
      url: '/orders',
      payload: {
        idempotencyKey: randomUUID(),
        customer: { name: 'Refund Test', phone: '01098765444' },
        shippingAddress: { addressLine: '1 Test St', governorate: `Adminland-${suffix}` },
        paymentProvider: 'INSTAPAY_MANUAL',
        locale: 'en',
        items: [{ kind: 'PRODUCT', flavorVariantId: variantId, quantity: 1 }],
      },
    });
    const refundOrderId = orderResponse.json().id;

    try {
      await app.inject({
        method: 'POST',
        url: `/admin/orders/${refundOrderId}/status`,
        headers: { cookie },
        payload: { toStatus: 'AWAITING_VERIFICATION' },
      });
      const detail = await app.inject({
        method: 'GET',
        url: `/admin/orders/${refundOrderId}`,
        headers: { cookie },
      });
      const paymentAttemptId = detail.json().paymentAttempts[0].id;
      await app.inject({
        method: 'POST',
        url: `/admin/orders/${refundOrderId}/payment-attempts/${paymentAttemptId}/verify`,
        headers: { cookie },
        payload: { status: 'PAID', reference: 'manual-check' },
      });
      // Now CONFIRMED / paymentStatus PAID.
      const cancel = await app.inject({
        method: 'POST',
        url: `/admin/orders/${refundOrderId}/status`,
        headers: { cookie },
        payload: { toStatus: 'CANCELLED' },
      });
      expect(cancel.statusCode).toBe(200);

      const missingNote = await app.inject({
        method: 'POST',
        url: `/admin/orders/${refundOrderId}/status`,
        headers: { cookie },
        payload: { toStatus: 'REFUNDED' },
      });
      expect(missingNote.statusCode).toBe(400);

      const refund = await app.inject({
        method: 'POST',
        url: `/admin/orders/${refundOrderId}/status`,
        headers: { cookie },
        payload: { toStatus: 'REFUNDED', note: 'Refunded via InstaPay to customer, ref MANUAL-001' },
      });
      expect(refund.statusCode).toBe(200);
      const body = refund.json();
      expect(body.status).toBe('REFUNDED');
      expect(body.paymentStatus).toBe('REFUNDED');

      const refundEvent = body.events.find(
        (event: { fromStatus: string; toStatus: string }) =>
          event.fromStatus === 'CANCELLED' && event.toStatus === 'REFUNDED',
      );
      expect(refundEvent).toMatchObject({
        type: 'STATUS_CHANGE',
        actingAdminId: adminId,
        note: 'Refunded via InstaPay to customer, ref MANUAL-001',
      });
    } finally {
      await app.db.delete(orders).where(eq(orders.id, refundOrderId));
    }
  });

  it('refuses CANCELLED -> REFUNDED when paymentStatus is not PAID', async () => {
    const orderResponse = await app.inject({
      method: 'POST',
      url: '/orders',
      payload: {
        idempotencyKey: randomUUID(),
        customer: { name: 'Unpaid Refund Test', phone: '01098765445' },
        shippingAddress: { addressLine: '1 Test St', governorate: `Adminland-${suffix}` },
        // COD initiates straight to CONFIRMED / paymentStatus UNPAID — cash
        // is never tracked through payment_status in this system, so this
        // order's paymentStatus stays UNPAID all the way through.
        paymentProvider: 'COD',
        locale: 'en',
        items: [{ kind: 'PRODUCT', flavorVariantId: variantId, quantity: 1 }],
      },
    });
    // Body as the message: a non-201 here is an error envelope, and `expected
    // undefined to be 'UNPAID'` alone hides which error.
    expect(orderResponse.statusCode, orderResponse.body).toBe(201);
    const unpaidOrderId = orderResponse.json().id;
    expect(orderResponse.json().paymentStatus).toBe('UNPAID');

    try {
      const cancel = await app.inject({
        method: 'POST',
        url: `/admin/orders/${unpaidOrderId}/status`,
        headers: { cookie },
        payload: { toStatus: 'CANCELLED' },
      });
      expect(cancel.statusCode).toBe(200);

      const before = await app.db.select().from(orderEvents).where(eq(orderEvents.orderId, unpaidOrderId));

      const refund = await app.inject({
        method: 'POST',
        url: `/admin/orders/${unpaidOrderId}/status`,
        headers: { cookie },
        payload: { toStatus: 'REFUNDED', note: 'Attempted refund of an unpaid order' },
      });
      expect(refund.statusCode).toBe(409);
      expect(refund.json().error.code).toBe('REFUND_REQUIRES_PAID_STATUS');

      const after = await app.db.select().from(orderEvents).where(eq(orderEvents.orderId, unpaidOrderId));
      expect(after).toHaveLength(before.length);

      const detail = await app.inject({
        method: 'GET',
        url: `/admin/orders/${unpaidOrderId}`,
        headers: { cookie },
      });
      expect(detail.json().status).toBe('CANCELLED');
      expect(detail.json().paymentStatus).toBe('UNPAID');
    } finally {
      await app.db.delete(orders).where(eq(orders.id, unpaidOrderId));
    }
  });

  it('GET /admin/dashboard counts this fixture order among today/needing-action/revenue', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/dashboard', headers: { cookie } });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    // The order created in beforeAll is INSTAPAY_MANUAL and was moved to
    // CONFIRMED by the earlier "applies a valid status transition" +
    // "verifies a payment attempt" tests above (this describe block's tests
    // share fixture state and run in file order) — it counts as both
    // "placed today" and "needing action" (CONFIRMED, not yet DELIVERED),
    // and its total contributes to this week's revenue.
    expect(body.todayOrderCount).toBeGreaterThanOrEqual(1);
    expect(body.needingActionCount).toBeGreaterThanOrEqual(1);
    expect(body.bookedThisWeekMinor).toBeGreaterThanOrEqual(4500);
    expect(typeof body.awaitingVerificationCount).toBe('number');
  });

  it('the fast sold-out toggle flips a variant status', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/admin/variants/${variantId}/status`,
      headers: { cookie },
      payload: { status: 'SOLD_OUT' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe('SOLD_OUT');

    const [row] = await app.db.select().from(flavorVariants).where(eq(flavorVariants.id, variantId));
    expect(row?.status).toBe('SOLD_OUT');
  });

  // Regression test for a real production bug: the customer-facing
  // tracking page was reading a one-time snapshot of the order (taken at
  // checkout) and never refetching it, so an admin's later status change
  // never reached it — GET /orders/lookup itself was always correct. This
  // pins the actual server-side contract the frontend fix depends on: an
  // admin transition must be immediately visible through the public
  // lookup route, end to end through a real database round trip.
  it('reflects an admin status transition through the public tracking route', async () => {
    // Placed last in this file deliberately — by this point the shared
    // fixture order has already been walked to CONFIRMED by the earlier
    // "applies a valid status transition" + "verifies a payment attempt"
    // tests above (see the dashboard test's comment), so CONFIRMED ->
    // PREPARING here is a valid single-hop transition per
    // lib/order-status.ts.
    const before = await app.inject({
      method: 'POST', url: '/orders/track', payload: { token: lookupToken },
    });
    expect(before.statusCode).toBe(200);
    expect(before.json().status).toBe('CONFIRMED');

    const transition = await app.inject({
      method: 'POST',
      url: `/admin/orders/${orderId}/status`,
      headers: { cookie },
      payload: { toStatus: 'PREPARING' },
    });
    expect(transition.statusCode).toBe(200);
    expect(transition.json().status).toBe('PREPARING');

    const after = await app.inject({
      method: 'POST', url: '/orders/track', payload: { token: lookupToken },
    });
    expect(after.statusCode).toBe(200);
    expect(after.json().status).toBe('PREPARING');
  });
});
