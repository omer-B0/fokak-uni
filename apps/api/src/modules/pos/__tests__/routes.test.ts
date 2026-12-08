import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import {
  adminUsers,
  cashSessions,
  collections,
  flavorVariants,
  inventoryMovements,
  locations,
  orders,
  products,
  staffUsers,
} from '../../../db/schema/index.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('FOKAK OS Phase E — booth POS', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const pin = '4321';
  let staffId: string;
  let staffCookie: string;
  let boothId: string;
  let variantId: string;
  let variantPriceMinor: number;
  const createdOrderIds: string[] = [];

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const pinHash = await argon2.hash(pin, { type: argon2.argon2id });
    const [staff] = await app.db
      .insert(staffUsers)
      .values({ name: `Test Booth Staff ${suffix}`, pinHash })
      .returning();
    if (!staff) throw new Error('Failed to insert fixture staff user');
    staffId = staff.id;

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/staff/login',
      payload: { staffUserId: staffId, pin },
    });
    expect(loginResponse.statusCode).toBe(200);
    staffCookie = extractCookie(loginResponse.headers['set-cookie']);

    const [booth] = await app.db.insert(locations).values({ name: `Test Booth ${suffix}`, type: 'BOOTH' }).returning();
    if (!booth) throw new Error('Failed to insert fixture booth location');
    boothId = booth.id;

    // Reuse the real seeded "Plain" croissant variant (read-only).
    const [variant] = await app.db.select().from(flavorVariants).where(eq(flavorVariants.slug, 'plain')).limit(1);
    if (!variant) throw new Error('Seeded flavor variant "plain" not found — was db:seed run?');
    variantId = variant.id;
    variantPriceMinor = variant.priceMinor;
  });

  afterAll(async () => {
    if (createdOrderIds.length > 0) {
      await app.db.delete(orders).where(inArray(orders.id, createdOrderIds));
    }
    await app.db.delete(inventoryMovements).where(eq(inventoryMovements.locationId, boothId));
    await app.db.delete(cashSessions).where(eq(cashSessions.locationId, boothId));
    await app.db.delete(locations).where(eq(locations.id, boothId));
    await app.db.delete(staffUsers).where(eq(staffUsers.id, staffId));
    await app.close();
  });

  it('rejects unauthenticated access to every /pos route', async () => {
    const response = await app.inject({ method: 'GET', url: '/pos/locations' });
    expect(response.statusCode).toBe(401);
  });

  it('an admin session cannot satisfy requireStaff — structurally separate identity tables', async () => {
    const passwordHash = await argon2.hash('pos-test-password', { type: argon2.argon2id });
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'POS Test Admin', email: `pos-admin-${suffix}@fokak.com`, passwordHash, role: 'STAFF' })
      .returning();
    if (!admin) throw new Error('Failed to insert fixture admin');
    try {
      const loginResponse = await app.inject({
        method: 'POST',
        url: '/admin/login',
        payload: { email: `pos-admin-${suffix}@fokak.com`, password: 'pos-test-password' },
      });
      const adminCookie = extractCookie(loginResponse.headers['set-cookie']);
      const response = await app.inject({ method: 'GET', url: '/pos/locations', headers: { cookie: adminCookie } });
      expect(response.statusCode).toBe(401);
    } finally {
      await app.db.delete(adminUsers).where(eq(adminUsers.id, admin.id));
    }
  });

  it('lists the fixture booth in the staff-facing location list', async () => {
    const response = await app.inject({ method: 'GET', url: '/pos/locations', headers: { cookie: staffCookie } });
    expect(response.statusCode).toBe(200);
    expect(response.json().items.map((item: { id: string }) => item.id)).toContain(boothId);
  });

  let cashSessionId: string;

  it('opens a cash session with a counted opening float', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/pos/cash-sessions',
      headers: { cookie: staffCookie },
      payload: { locationId: boothId, openingFloatMinor: 10000 },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.status).toBe('OPEN');
    expect(body.openingFloatMinor).toBe(10000);
    cashSessionId = body.id;
  });

  it('refuses to open a second cash session at a location that already has one open', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/pos/cash-sessions',
      headers: { cookie: staffCookie },
      payload: { locationId: boothId, openingFloatMinor: 5000 },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('CASH_SESSION_ALREADY_OPEN');
  });

  it('GET /pos/cash-sessions/current resumes the already-open session (the shift-swap case)', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/pos/cash-sessions/current?locationId=${boothId}`,
      headers: { cookie: staffCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().session.id).toBe(cashSessionId);
  });

  // A booth sale's prices come from the device, so its total needs the same bound as a website order (2026-09-29).
  // 30 lines × 999 × EGP 50,000 is under every per-field cap and 1.5e11 piastres in total: a 500 before this.
  it('refuses a sale whose total would overflow with 422 ORDER_TOO_LARGE, and absurd single numbers with 400', async () => {
    const sale = (items: Array<{ quantity: number; unitPriceMinor: number }>) =>
      app.inject({
        method: 'POST',
        url: '/pos/sales',
        headers: { cookie: staffCookie },
        payload: {
          idempotencyKey: randomUUID(),
          cashSessionId,
          locale: 'en',
          paymentMethod: 'CASH',
          items: items.map((item) => ({ flavorVariantId: variantId, ...item })),
          soldAt: new Date().toISOString(),
        },
      });
    const tooLarge = await sale(Array.from({ length: 30 }, () => ({ quantity: 999, unitPriceMinor: 5_000_000 })));
    expect(tooLarge.statusCode, tooLarge.body.slice(0, 300)).toBe(422);
    expect(tooLarge.json().error.code).toBe('ORDER_TOO_LARGE');
    expect((await sale([{ quantity: 1000, unitPriceMinor: 100 }])).statusCode).toBe(400);
    expect((await sale([{ quantity: 1, unitPriceMinor: 100_000_001 }])).statusCode).toBe(400);
  });

  it('rejects a sale for a flavor variant that does not exist', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/pos/sales',
      headers: { cookie: staffCookie },
      payload: {
        idempotencyKey: randomUUID(),
        cashSessionId,
        locale: 'en',
        paymentMethod: 'CASH',
        items: [{ flavorVariantId: randomUUID(), quantity: 1, unitPriceMinor: 100 }],
        soldAt: new Date().toISOString(),
      },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('VARIANT_NOT_FOUND');
  });

  let idempotencyKey: string;

  it('records a cash sale — order created, cost-agnostic price trusted from the device, stock oversold and flagged (not blocked)', async () => {
    idempotencyKey = randomUUID();
    const response = await app.inject({
      method: 'POST',
      url: '/pos/sales',
      headers: { cookie: staffCookie },
      payload: {
        idempotencyKey,
        cashSessionId,
        locale: 'en',
        paymentMethod: 'CASH',
        items: [{ flavorVariantId: variantId, quantity: 1, unitPriceMinor: variantPriceMinor }],
        localReceiptNumber: 'LR-TEST-1',
        soldAt: new Date().toISOString(),
      },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    createdOrderIds.push(body.order.id);

    expect(body.order.status).toBe('CONFIRMED');
    expect(body.order.paymentStatus).toBe('PAID');
    expect(body.order.paymentProvider).toBe('POS_CASH');
    expect(body.order.totalMinor).toBe(variantPriceMinor);
    expect(body.order.lines).toHaveLength(1);
    // This fresh booth location has never had stock credited to it — the
    // very first sale against it necessarily drives on-hand negative.
    // Confirms the explicit instruction: oversell is FLAGGED, not
    // prevented — the sale still succeeded (201) above.
    expect(body.stockWarning).toBe(true);
  });

  it('is idempotent — replaying the same idempotencyKey returns the same order without double-selling stock', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/pos/sales',
      headers: { cookie: staffCookie },
      payload: {
        idempotencyKey,
        cashSessionId,
        locale: 'en',
        paymentMethod: 'CASH',
        items: [{ flavorVariantId: variantId, quantity: 1, unitPriceMinor: variantPriceMinor }],
        soldAt: new Date().toISOString(),
      },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.order.id).toBe(createdOrderIds[0]);
    expect(body.stockWarning).toBe(false);

    const stockResponse = await app.inject({
      method: 'GET',
      url: `/pos/stock?locationId=${boothId}`,
      headers: { cookie: staffCookie },
    });
    const stockRow = stockResponse
      .json()
      .items.find((item: { stockableId: string }) => item.stockableId === variantId);
    // Exactly -1 (one real SALE_OUT movement), not -2 — the replay above
    // must not have written a second movement.
    expect(stockRow.quantityOnHand).toBe(-1);
  });

  // 2026-11-06: the same queued sale synced twice AT ONCE (a flaky connection retried mid-flight). Both must get the
  // same order back — the second through the unique-violation recovery, which used to 500 — and stock moves once.
  it('two syncs of the same sale at once both resolve to the SAME order, neither is a 500, and stock moves once', async () => {
    const stockOf = async () =>
      (await app.inject({ method: 'GET', url: `/pos/stock?locationId=${boothId}`, headers: { cookie: staffCookie } }))
        .json()
        .items.find((item: { stockableId: string }) => item.stockableId === variantId).quantityOnHand as number;
    for (let round = 0; round < 3; round++) {
      const before = await stockOf();
      const payload = {
        idempotencyKey: randomUUID(),
        cashSessionId,
        locale: 'en',
        // INSTAPAY, not CASH: a booth InstaPay sale is not cash in the till, so the till-close test below still counts
        // only its own one cash sale.
        paymentMethod: 'INSTAPAY',
        items: [{ flavorVariantId: variantId, quantity: 1, unitPriceMinor: variantPriceMinor }],
        soldAt: new Date().toISOString(),
      };
      const responses = await Promise.all(
        [1, 2, 3].map(() => app.inject({ method: 'POST', url: '/pos/sales', headers: { cookie: staffCookie }, payload })),
      );
      expect(responses.map((r) => r.statusCode), responses.map((r) => r.body).join('\n')).toEqual([201, 201, 201]);
      const ids = new Set(responses.map((r) => r.json().order.id));
      expect(ids.size).toBe(1);
      createdOrderIds.push(...ids);
      expect(await stockOf()).toBe(before - 1);
    }
  });

  it('refuses a sale against a closed cash session', async () => {
    const closeResponse = await app.inject({
      method: 'POST',
      url: `/pos/cash-sessions/${cashSessionId}/close`,
      headers: { cookie: staffCookie },
      payload: { closingCountedMinor: 10000 + variantPriceMinor },
    });
    expect(closeResponse.statusCode).toBe(200);
    const closed = closeResponse.json();
    expect(closed.status).toBe('CLOSED');
    // expectedCashMinor = openingFloat (10000) + the one CASH collection
    // (variantPriceMinor) — closingCountedMinor matched it exactly above.
    expect(closed.expectedCashMinor).toBe(10000 + variantPriceMinor);
    expect(closed.varianceMinor).toBe(0);

    const saleAfterClose = await app.inject({
      method: 'POST',
      url: '/pos/sales',
      headers: { cookie: staffCookie },
      payload: {
        idempotencyKey: randomUUID(),
        cashSessionId,
        locale: 'en',
        paymentMethod: 'CASH',
        items: [{ flavorVariantId: variantId, quantity: 1, unitPriceMinor: variantPriceMinor }],
        soldAt: new Date().toISOString(),
      },
    });
    expect(saleAfterClose.statusCode).toBe(409);
    expect(saleAfterClose.json().error.code).toBe('CASH_SESSION_CLOSED');
  });

  it('refuses to close an already-closed cash session', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/pos/cash-sessions/${cashSessionId}/close`,
      headers: { cookie: staffCookie },
      payload: { closingCountedMinor: 0 },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('CASH_SESSION_ALREADY_CLOSED');
  });

  it('a second cash session at the same location can now be opened, and correctly reports a counting variance', async () => {
    const open = await app.inject({
      method: 'POST',
      url: '/pos/cash-sessions',
      headers: { cookie: staffCookie },
      payload: { locationId: boothId, openingFloatMinor: 2000 },
    });
    expect(open.statusCode).toBe(201);
    const secondSessionId = open.json().id;

    const close = await app.inject({
      method: 'POST',
      url: `/pos/cash-sessions/${secondSessionId}/close`,
      headers: { cookie: staffCookie },
      // No sales this session — expected is just the opening float (2000).
      // Counting 1800 short by 200.
      payload: { closingCountedMinor: 1800, note: 'Short by 200 — test fixture' },
    });
    expect(close.statusCode).toBe(200);
    const closed = close.json();
    expect(closed.expectedCashMinor).toBe(2000);
    expect(closed.varianceMinor).toBe(-200);
  });

  it('GET /orders/receipt/:identifier resolves by idempotencyKey and by order number, for a BOOTH order', async () => {
    const byKey = await app.inject({ method: 'GET', url: `/orders/receipt/${idempotencyKey}` });
    expect(byKey.statusCode).toBe(200);
    const orderNumber = byKey.json().orderNumber;

    const byNumber = await app.inject({ method: 'GET', url: `/orders/receipt/${orderNumber}` });
    expect(byNumber.statusCode).toBe(200);
    expect(byNumber.json().orderNumber).toBe(orderNumber);
  });

  it('GET /orders/receipt/:identifier refuses a WEBSITE-channel order number (no phone gate would otherwise protect it)', async () => {
    // Its own ACTIVE product: the seeded "plain" variant belongs to the archived placeholder catalog, which the
    // website no longer sells (2026-09-28) — the booth tests above still ring it up, as a till may.
    const [webProduct] = await app.db
      .insert(products)
      .values({ nameEn: 'Receipt Test', nameAr: 'اختبار', slug: `receipt-web-${suffix}`, status: 'ACTIVE' })
      .returning();
    // Removed in `finally`: left behind by a failed run, this ACTIVE, uncategorised product appears on the local menu
    // under "More from FOKAK" and fails the browser audit (it did, twice, 2026-10-24/25).
    let websiteOrderId: string | undefined;
    try {
      const [webVariant] = await app.db
        .insert(flavorVariants)
        .values({ productId: webProduct!.id, nameEn: 'x', nameAr: 'x', slug: 'x', priceMinor: 4500 })
        .returning();
      const websiteOrder = await app.inject({
        method: 'POST',
        url: '/orders',
        payload: {
          idempotencyKey: randomUUID(),
          customer: { name: 'Receipt Test Customer', phone: '01011112222' },
          shippingAddress: { addressLine: '1 Test St', governorate: 'Cairo' },
          paymentProvider: 'COD',
          locale: 'en',
          // Quantity 3 to clear the seeded checkout.minOrderMinor (10000) —
          // a single unit of this variant (4500) would fall below it.
          items: [{ kind: 'PRODUCT', flavorVariantId: webVariant!.id, quantity: 3 }],
        },
      });
      expect(websiteOrder.statusCode, websiteOrder.body).toBe(201);
      websiteOrderId = websiteOrder.json().id;
      createdOrderIds.push(websiteOrderId!);

      const receipt = await app.inject({ method: 'GET', url: `/orders/receipt/${websiteOrder.json().orderNumber}` });
      expect(receipt.statusCode).toBe(404);
    } finally {
      if (websiteOrderId) await app.db.delete(orders).where(eq(orders.id, websiteOrderId));
      await app.db.delete(products).where(eq(products.id, webProduct!.id));
    }
  });

  describe('when an offline sale is dated', () => {
    let nightBoothId: string;
    let nightSessionId: string;

    // Its own booth and cash session, so these sales never change the shared session's expected cash.
    beforeAll(async () => {
      const [booth] = await app.db.insert(locations).values({ name: `Night Booth ${suffix}`, type: 'BOOTH' }).returning();
      nightBoothId = booth!.id;
      const opened = await app.inject({
        method: 'POST',
        url: '/pos/cash-sessions',
        headers: { cookie: staffCookie },
        payload: { locationId: nightBoothId, openingFloatMinor: 1000 },
      });
      expect(opened.statusCode, JSON.stringify(opened.json())).toBe(201);
      nightSessionId = opened.json().id;
    });

    afterAll(async () => {
      await app.db.delete(inventoryMovements).where(eq(inventoryMovements.locationId, nightBoothId));
      await app.db.delete(orders).where(eq(orders.locationId, nightBoothId));
      await app.db.delete(cashSessions).where(eq(cashSessions.locationId, nightBoothId));
      await app.db.delete(locations).where(eq(locations.id, nightBoothId));
    });

    // AN OFFLINE SALE IS DATED WHEN IT WAS RUNG, NOT WHEN IT SYNCED (2026-09-28). A sale rung at 23:50 Cairo time
    // and synced after midnight used to land on the NEXT day: placedAt defaulted to the sync time (and so did its
    // collection), while its stock movement already used soldAt — moving revenue between days in every date-based
    // report. The order, its collection and its movement must all carry the sale's own time.
    it('dates a sale rung before midnight and synced after it on the day it was rung — order, collection and stock', async () => {
      // 23:50 on the PREVIOUS Cairo calendar day, relative to now (which stands in for "synced after midnight").
      const cairoDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
      const today = cairoDay(new Date());
      const cairoMidnight = new Date(`${today}T00:00:00`);
      const offsetMs = new Date(cairoMidnight.toLocaleString('en-US', { timeZone: 'Africa/Cairo' })).getTime() - cairoMidnight.getTime();
      const soldAt = new Date(cairoMidnight.getTime() - offsetMs - 10 * 60_000);
      expect(cairoDay(soldAt)).not.toBe(today); // really the day before, in Cairo

      const response = await app.inject({
        method: 'POST',
        url: '/pos/sales',
        headers: { cookie: staffCookie },
        payload: {
          idempotencyKey: randomUUID(),
          cashSessionId: nightSessionId,
          locale: 'en',
          paymentMethod: 'CASH',
          items: [{ flavorVariantId: variantId, quantity: 1, unitPriceMinor: variantPriceMinor }],
          soldAt: soldAt.toISOString(),
        },
      });
      expect(response.statusCode).toBe(201);
      const orderId = response.json().order.id as string;
      createdOrderIds.push(orderId);

      const [order] = await app.db.select().from(orders).where(eq(orders.id, orderId));
      expect(order!.placedAt.toISOString()).toBe(soldAt.toISOString());
      expect(cairoDay(order!.placedAt)).not.toBe(cairoDay(order!.createdAt)); // rung one day, synced the next
      const [collection] = await app.db.select().from(collections).where(eq(collections.orderId, orderId));
      expect(collection!.date.toISOString()).toBe(soldAt.toISOString());
      const [movement] = await app.db.select().from(inventoryMovements).where(eq(inventoryMovements.referenceId, orderId));
      expect(movement!.occurredAt.toISOString()).toBe(soldAt.toISOString());
    });

    it('never dates a sale in the future when the device clock is ahead', async () => {
      const tomorrow = new Date(Date.now() + 24 * 60 * 60_000);
      const before = Date.now();
      const response = await app.inject({
        method: 'POST',
        url: '/pos/sales',
        headers: { cookie: staffCookie },
        payload: {
          idempotencyKey: randomUUID(),
          cashSessionId: nightSessionId,
          locale: 'en',
          paymentMethod: 'CASH',
          items: [{ flavorVariantId: variantId, quantity: 1, unitPriceMinor: variantPriceMinor }],
          soldAt: tomorrow.toISOString(),
        },
      });
      expect(response.statusCode).toBe(201);
      const orderId = response.json().order.id as string;
      createdOrderIds.push(orderId);
      const [order] = await app.db.select().from(orders).where(eq(orders.id, orderId));
      expect(order!.placedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(order!.placedAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    });
  });

  it('GET /orders/receipt/:identifier 404s for an unknown identifier', async () => {
    const response = await app.inject({ method: 'GET', url: `/orders/receipt/${randomUUID()}` });
    expect(response.statusCode).toBe(404);
  });
});
