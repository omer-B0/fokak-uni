import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { boxSizes, categories, flavorVariants, orderItemComponents, orderItems, orders, products, settings, shippingZones } from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';
import { INSTAPAY_HANDLE_SETTING_KEY } from '../../payments/adapters/instapayManual.js';
import { updateOrderStatus } from '../repository.js';
import { LOOKUP_TOKEN_REGEX, MAX_ORDER_TOTAL_MINOR, MAX_PAID_SAUCE_CUPS } from '@fokak/shared';

// This whole file is written assuming store.open/checkout.minOrderMinor
// are absent by default (the "operational gates" describe block below
// inserts them itself, transiently, per test) — see tests/globalSetup.ts,
// which clears them once for the entire suite specifically so files like
// this one don't each need their own beforeAll/afterAll around the same
// live global settings rows (two files doing that independently raced).

describe('orders routes', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const categorySlug = `test-order-category-${suffix}`;
  const productSlug = `test-order-product-${suffix}`;
  const zoneNameEn = `Test Zone ${suffix}`;
  let plainVariantId: string;
  let chocolateVariantId: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const [category] = await app.db
      .insert(categories)
      .values({ nameEn: 'Test Order Category', nameAr: 'فئة اختبار', slug: categorySlug })
      .returning();
    if (!category) throw new Error('Failed to insert fixture category');

    const [product] = await app.db
      .insert(products)
      .values({
        categoryId: category.id,
        nameEn: 'Test Order Product',
        nameAr: 'منتج اختبار',
        slug: productSlug,
        status: 'ACTIVE',
        isBoxEligible: false,
      })
      .returning();
    if (!product) throw new Error('Failed to insert fixture product');

    const [plainVariant] = await app.db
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
    if (!plainVariant) throw new Error('Failed to insert fixture variant');
    plainVariantId = plainVariant.id;

    const [chocolateVariant] = await app.db
      .insert(flavorVariants)
      .values({
        productId: product.id,
        nameEn: 'Chocolate',
        nameAr: 'شوكولاتة',
        slug: 'chocolate',
        priceMinor: 5500,
        status: 'AVAILABLE',
      })
      .returning();
    if (!chocolateVariant) throw new Error('Failed to insert fixture variant');
    chocolateVariantId = chocolateVariant.id;

    await app.db.insert(shippingZones).values({
      nameEn: zoneNameEn,
      nameAr: 'منطقة اختبار',
      governorates: ['Testland'],
      feeMinor: 3000,
      freeShippingThresholdMinor: null,
    });

    await app.db
      .insert(settings)
      .values({ key: INSTAPAY_HANDLE_SETTING_KEY, value: '@fokak-test' })
      .onConflictDoUpdate({ target: settings.key, set: { value: '@fokak-test' } });
  });

  // This file alone creates well more than CREATE_ORDER_MAX_PER_MINUTE
  // orders across its `it` blocks — reset between tests so the Phase 6
  // per-IP order-creation rate limit doesn't fail an otherwise-passing test.
  afterEach(() => {
    resetRateLimits();
  });

  afterAll(async () => {
    await app.db.delete(orders).where(eq(orders.shippingGovernorate, 'Testland'));
    // flavorVariants cascade-delete with their product (catalog.ts onDelete: 'cascade').
    await app.db.delete(products).where(eq(products.slug, productSlug));
    await app.db.delete(categories).where(eq(categories.slug, categorySlug));
    await app.db.delete(shippingZones).where(eq(shippingZones.nameEn, zoneNameEn));
    // Deliberately not deleting the instapay.handle settings row: it's a
    // single shared global key, and other test files running concurrently
    // against the same live database may still need it to exist.
    await app.close();
  });

  function orderPayload(overrides: Partial<Record<string, unknown>> = {}) {
    return {
      idempotencyKey: randomUUID(),
      customer: { name: 'Test Customer', phone: '01000000000' },
      shippingAddress: { addressLine: '1 Test St', governorate: 'Testland' },
      paymentProvider: 'COD',
      locale: 'en',
      items: [{ kind: 'PRODUCT', flavorVariantId: plainVariantId, quantity: 2 }],
      ...overrides,
    };
  }

  // A line whose variant includes free sauce cups, quoted with NO
  // sauceFlavorVariantIds at all. That is the documented fallback path — "an
  // old cached bundle, the POS, a script" (priceCart.ts) — and it is the live
  // shape of any Cookie Fries line saved in a customer's cart before those
  // variants gained "Free sauce cups" on 2026-09-22.
  //
  // It used to fail SAUCE_NOT_FOUND: buildPricingInputs resolved the default
  // sauce ids but never put them in the variant lookup, so priceCart fell back
  // to ids it could not resolve. In a cart that reads "This item is no longer
  // available".
  describe('a line with free sauce cups and no sauces chosen', () => {
    const sauceProductSlug = `test-default-sauce-${suffix}`;
    let saucyVariantId: string;

    beforeAll(async () => {
      // A real sauce, in the real `sauces` category (its slug is what proves a
      // chosen sauce IS a sauce, and the category is unique, so this reuses
      // whatever is there rather than making a second one). Rank 9 keeps it out
      // of the way of the seeded ranks 1-3 — the point is that SOME default
      // resolves, not which one.
      const [sauceCategory] = await app.db.select().from(categories).where(eq(categories.slug, 'sauces'));
      const categoryId = sauceCategory
        ? sauceCategory.id
        : (
            await app.db
              .insert(categories)
              .values({ nameEn: 'Sauces', nameAr: 'صوصات', slug: 'sauces' })
              .returning()
          )[0]!.id;

      const [sauceProduct] = await app.db
        .insert(products)
        .values({
          categoryId,
          nameEn: 'Test Default Sauce',
          nameAr: 'صوص اختبار',
          slug: sauceProductSlug,
          status: 'ACTIVE',
          isBoxEligible: false,
          defaultSauceRank: 9,
        })
        .returning();
      await app.db
        .insert(flavorVariants)
        .values({
          productId: sauceProduct!.id,
          nameEn: 'Cup',
          nameAr: 'كوب',
          slug: 'cup',
          priceMinor: 2000,
          status: 'AVAILABLE',
        });

      // The line that entitles: one free cup, like a Cookie Fries portion.
      const [saucyVariant] = await app.db
        .insert(flavorVariants)
        .values({
          productId: (await app.db.select().from(products).where(eq(products.slug, productSlug)))[0]!.id,
          nameEn: 'Portion',
          nameAr: 'حصة',
          slug: 'portion',
          priceMinor: 3800,
          status: 'AVAILABLE',
          includedSauceCups: 1,
        })
        .returning();
      saucyVariantId = saucyVariant!.id;
    });

    afterAll(async () => {
      await app.db.delete(products).where(eq(products.slug, sauceProductSlug));
    });

    it('quotes it using the default sauces instead of failing SAUCE_NOT_FOUND', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/checkout/quote',
        payload: { items: [{ kind: 'PRODUCT', flavorVariantId: saucyVariantId, quantity: 1 }], governorate: 'Testland' },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.lineErrors).toEqual([]);
      expect(body.valid).toBe(true);
      // Exactly the entitlement, resolved from the defaults and priced at zero.
      const sauces = body.lines[0].sauces;
      expect(sauces.reduce((total: number, sauce: { quantity: number }) => total + sauce.quantity, 0)).toBe(1);
      expect(sauces[0].productNameEn).toBeTruthy();
      expect(body.subtotalMinor).toBe(3800);
    });

    // Replacing a sauce means archiving the old one (the Kinder switch, 2026-09-28). An archived default must
    // stop being prefilled at once — before this it kept being snapshotted onto every line that chose none.
    it('never prefills an ARCHIVED default sauce, even one ranked first', async () => {
      const archivedSlug = `test-archived-sauce-${suffix}`;
      const [sauceCategory] = await app.db.select().from(categories).where(eq(categories.slug, 'sauces'));
      const [archived] = await app.db
        .insert(products)
        .values({
          categoryId: sauceCategory!.id,
          nameEn: 'Archived Sauce',
          nameAr: 'صوص قديم',
          slug: archivedSlug,
          status: 'ARCHIVED',
          // Ranked AHEAD of every real default, so if status were ignored it would be the one chosen.
          defaultSauceRank: 0,
        })
        .returning();
      await app.db
        .insert(flavorVariants)
        .values({ productId: archived!.id, nameEn: 'Cup', nameAr: 'كوب', slug: 'cup', priceMinor: 2000, status: 'AVAILABLE' });
      try {
        const response = await app.inject({
          method: 'POST',
          url: '/checkout/quote',
          payload: { items: [{ kind: 'PRODUCT', flavorVariantId: saucyVariantId, quantity: 1 }] },
        });
        const sauces = response.json().lines[0].sauces;
        expect(sauces).toHaveLength(1);
        expect(sauces[0].productNameEn).not.toBe('Archived Sauce');
      } finally {
        await app.db.delete(products).where(eq(products.slug, archivedSlug));
      }
    });

    it('creates the order and snapshots those default sauces on it', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/orders',
        payload: orderPayload({ items: [{ kind: 'PRODUCT', flavorVariantId: saucyVariantId, quantity: 1 }] }),
      });

      expect(response.statusCode).toBe(201);
      const line = response.json().lines[0];
      expect(line.sauces).toHaveLength(1);
      expect(line.sauces[0].quantity).toBe(1);
      expect(line.productNameEn).toBe('Test Order Product');
    });
  });

  it('rejects a malformed phone number before it ever reaches the database', async () => {
    const payload = orderPayload({ customer: { name: 'Bad Phone', phone: '123' } });

    const response = await app.inject({ method: 'POST', url: '/orders', payload });

    expect(response.statusCode).toBe(400);
    const rows = await app.db.select().from(orders).where(eq(orders.customerName, 'Bad Phone'));
    expect(rows).toHaveLength(0);
  });

  it('creates an order with server-recomputed prices, snapshots, and shipping fee', async () => {
    const payload = orderPayload();

    const response = await app.inject({ method: 'POST', url: '/orders', payload });

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.orderNumber).toMatch(/^FOKAK-\d{6,}$/);
    // COD initiates straight to CONFIRMED/UNPAID (decision #10 adapter
    // behaviour) — no payment verification step needed for cash on delivery.
    expect(body.status).toBe('CONFIRMED');
    expect(body.paymentStatus).toBe('UNPAID');
    // 2 * 4500 (server-side price, never trusting a client-sent price) + 3000 shipping
    expect(body.subtotalMinor).toBe(9000);
    expect(body.shippingFeeMinor).toBe(3000);
    expect(body.totalMinor).toBe(12000);
    expect(body.lines).toHaveLength(1);
    expect(body.lines[0]).toMatchObject({
      kind: 'PRODUCT',
      flavorVariantId: plainVariantId,
      quantity: 2,
      unitPriceMinor: 4500,
      lineTotalMinor: 9000,
      // BOTH names are snapshotted (migration 0012). The variant name on
      // its own says nothing: in the real catalog every Cookie Fries
      // variant is called "10 pcs" and every cookie "60g", so an order
      // with three different Cookie Fries lines showed "10 pcs" three
      // times on the confirmation, the lookup, the receipt and the admin
      // page, with no way to tell them apart.
      nameEn: 'Plain',
      productNameEn: 'Test Order Product',
      productNameAr: 'منتج اختبار',
    });
  });

  it('ignores a client-submitted price and recomputes it from the database', async () => {
    const payload = orderPayload({
      // priceMinor here is not part of the request schema at all — this
      // asserts the server never even looks for one, only IDs/quantities.
      items: [
        { kind: 'PRODUCT', flavorVariantId: plainVariantId, quantity: 1, priceMinor: 1 },
      ],
    });

    const response = await app.inject({ method: 'POST', url: '/orders', payload });

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.lines[0].unitPriceMinor).toBe(4500);
    expect(body.subtotalMinor).toBe(4500);
  });

  it('is idempotent: replaying the same idempotencyKey returns the same order without creating a duplicate', async () => {
    const payload = orderPayload();

    const first = await app.inject({ method: 'POST', url: '/orders', payload });
    const second = await app.inject({ method: 'POST', url: '/orders', payload });

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    const firstBody = first.json();
    const secondBody = second.json();
    expect(secondBody.id).toBe(firstBody.id);
    expect(secondBody.orderNumber).toBe(firstBody.orderNumber);

    const rows = await app.db
      .select()
      .from(orders)
      .where(eq(orders.idempotencyKey, payload.idempotencyKey));
    expect(rows).toHaveLength(1);
  });

  // 2026-11-06: two submissions with one key AT THE SAME TIME (a double tap, a retry that overtook the first). The second
  // hits the unique idempotency_key index; the recovery must find that violation through Drizzle's wrapper (the
  // SQLSTATE is on error.cause) and return the first's order — it used to 500.
  it('two submissions with the same idempotencyKey at once both resolve to the SAME order, and neither is a 500', async () => {
    for (let round = 0; round < 3; round++) {
      const payload = orderPayload();
      const responses = await Promise.all([1, 2, 3].map(() => app.inject({ method: 'POST', url: '/orders', payload })));
      expect(responses.map((r) => r.statusCode), responses.map((r) => r.body).join('\n')).toEqual([201, 201, 201]);
      const ids = new Set(responses.map((r) => r.json().id));
      expect(ids.size).toBe(1);
      const rows = await app.db.select().from(orders).where(eq(orders.idempotencyKey, payload.idempotencyKey));
      expect(rows).toHaveLength(1);
      expect(rows[0]!.id).toBe([...ids][0]);
    }
  });

  it('returns 409 STALE_CART with the offending line when a variant sells out between quote and order', async () => {
    await app.db
      .update(flavorVariants)
      .set({ status: 'SOLD_OUT' })
      .where(eq(flavorVariants.id, chocolateVariantId));

    try {
      const payload = orderPayload({
        items: [{ kind: 'PRODUCT', flavorVariantId: chocolateVariantId, quantity: 1 }],
      });

      const response = await app.inject({ method: 'POST', url: '/orders', payload });

      expect(response.statusCode).toBe(409);
      const body = response.json();
      expect(body.error.code).toBe('STALE_CART');
      expect(body.error.details).toContainEqual({
        lineIndex: 0,
        kind: 'PRODUCT',
        flavorVariantId: chocolateVariantId,
        code: 'VARIANT_SOLD_OUT',
      });

      // No partial order should have been committed.
      const rows = await app.db
        .select()
        .from(orders)
        .where(eq(orders.idempotencyKey, payload.idempotencyKey));
      expect(rows).toHaveLength(0);
    } finally {
      await app.db
        .update(flavorVariants)
        .set({ status: 'AVAILABLE' })
        .where(eq(flavorVariants.id, chocolateVariantId));
    }
  });

  it('returns 409 STALE_CART when a box in the cart no longer exists', async () => {
    const payload = orderPayload({
      items: [
        {
          kind: 'BOX',
          boxSizeId: '00000000-0000-0000-0000-000000000000',
          quantity: 1,
          items: [{ flavorVariantId: plainVariantId, quantity: 6 }],
        },
      ],
    });

    const response = await app.inject({ method: 'POST', url: '/orders', payload });

    expect(response.statusCode).toBe(409);
    const body = response.json();
    expect(body.error.code).toBe('STALE_CART');
    expect(body.error.details).toContainEqual({
      lineIndex: 0,
      kind: 'BOX',
      boxSizeId: '00000000-0000-0000-0000-000000000000',
      code: 'BOX_SIZE_NOT_FOUND',
    });
  });

  // All three production box sizes were priced 0 on 2026-09-28. Before this guard, a box line at
  // 0 priced cleanly, so any cart that cleared the minimum order with other lines was written as
  // an order carrying a free box. The rule is on the PRICE, not on a launch flag, so it still
  // holds after the boxes are priced: a size someone later sets back to 0 is refused the same way.
  describe('a box priced 0', () => {
    const eligibleSlug = `test-box-eligible-${suffix}`;
    const freeBoxSlug = `test-box-free-${suffix}`;
    const pricedBoxSlug = `test-box-priced-${suffix}`;
    let eligibleVariantId: string;
    let freeBoxId: string;
    let pricedBoxId: string;

    beforeAll(async () => {
      const [product] = await app.db
        .insert(products)
        .values({ nameEn: 'Box Cookie', nameAr: 'كوكي', slug: eligibleSlug, status: 'ACTIVE', isBoxEligible: true })
        .returning();
      if (!product) throw new Error('Failed to insert box-eligible product');
      const [variant] = await app.db
        .insert(flavorVariants)
        .values({ productId: product.id, nameEn: '60g', nameAr: '60 جرام', slug: '60g', priceMinor: 5000 })
        .returning();
      if (!variant) throw new Error('Failed to insert box-eligible variant');
      eligibleVariantId = variant.id;

      const [freeBox] = await app.db
        .insert(boxSizes)
        .values({ nameEn: 'Free Box', nameAr: 'علبة', slug: freeBoxSlug, capacity: 2, basePriceMinor: 0 })
        .returning();
      const [pricedBox] = await app.db
        .insert(boxSizes)
        .values({ nameEn: 'Priced Box', nameAr: 'علبة', slug: pricedBoxSlug, capacity: 2, basePriceMinor: 9000 })
        .returning();
      if (!freeBox || !pricedBox) throw new Error('Failed to insert box sizes');
      freeBoxId = freeBox.id;
      pricedBoxId = pricedBox.id;
    });

    afterAll(async () => {
      await app.db.delete(orders).where(eq(orders.shippingGovernorate, 'Testland'));
      await app.db.delete(boxSizes).where(inArray(boxSizes.slug, [freeBoxSlug, pricedBoxSlug]));
      await app.db.delete(products).where(eq(products.slug, eligibleSlug));
    });

    const boxLine = (boxSizeId: string) => ({
      kind: 'BOX',
      boxSizeId,
      quantity: 1,
      items: [{ flavorVariantId: eligibleVariantId, quantity: 2 }],
    });

    it('refuses the order with BOX_NOT_PRICED and writes no row, even when other lines make it worth ordering', async () => {
      const payload = orderPayload({
        items: [{ kind: 'PRODUCT', flavorVariantId: plainVariantId, quantity: 3 }, boxLine(freeBoxId)],
      });

      const response = await app.inject({ method: 'POST', url: '/orders', payload });

      expect(response.statusCode).toBe(409);
      const body = response.json();
      expect(body.error.code).toBe('STALE_CART');
      expect(body.error.details).toContainEqual({
        lineIndex: 1,
        kind: 'BOX',
        boxSizeId: freeBoxId,
        code: 'BOX_NOT_PRICED',
      });
      const rows = await app.db.select().from(orders).where(eq(orders.idempotencyKey, payload.idempotencyKey));
      expect(rows).toHaveLength(0);
    });

    it('marks the same line invalid on the quote, so the cart can say so before checkout', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/checkout/quote',
        payload: { items: [boxLine(freeBoxId)] },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.valid).toBe(false);
      expect(body.lineErrors).toContainEqual({ lineIndex: 0, kind: 'BOX', boxSizeId: freeBoxId, code: 'BOX_NOT_PRICED' });
    });

    it('adds each piece\'s box surcharge, snapshots it, and a later change to the surcharge never rewrites the order', async () => {
      await app.db.update(products).set({ boxSurchargeMinor: 1000 }).where(eq(products.slug, eligibleSlug));
      try {
        const quote = await app.inject({ method: 'POST', url: '/checkout/quote', payload: { items: [boxLine(pricedBoxId)] } });
        expect(quote.json().subtotalMinor).toBe(9000 + 2 * 1000);

        const created = await app.inject({ method: 'POST', url: '/orders', payload: orderPayload({ items: [boxLine(pricedBoxId)] }) });
        expect(created.statusCode).toBe(201);
        const order = created.json();
        expect(order.subtotalMinor).toBe(11000);
        expect(order.lines[0].unitPriceMinor).toBe(11000);
        expect(order.lines[0].components).toEqual([expect.objectContaining({ quantity: 2, surchargeMinor: 1000 })]);

        // Decision #8: the order keeps what it cost. Raise the surcharge and read it back.
        await app.db.update(products).set({ boxSurchargeMinor: 5000 }).where(eq(products.slug, eligibleSlug));
        const lookup = await app.inject({ method: 'POST', url: '/orders/track', payload: { token: order.lookupToken } });
        expect(lookup.json().subtotalMinor).toBe(11000);
        expect(lookup.json().lines[0].components[0].surchargeMinor).toBe(1000);
      } finally {
        await app.db.update(products).set({ boxSurchargeMinor: 0 }).where(eq(products.slug, eligibleSlug));
      }
    });

    // Decision #8, checked for the exact change the owner is about to make (white chocolate → Kinder,
    // 2026-09-28): renaming a product, and its variant, never changes a past order — neither a product line
    // nor a piece inside a box. The admin's product PATCH is this same UPDATE (products/repository.ts).
    it('renaming a product afterwards leaves every past order reading the old name', async () => {
      const created = await app.inject({
        method: 'POST',
        url: '/orders',
        payload: orderPayload({ items: [{ kind: 'PRODUCT', flavorVariantId: eligibleVariantId, quantity: 1 }, boxLine(pricedBoxId)] }),
      });
      expect(created.statusCode).toBe(201);
      const order = created.json();
      await app.db.update(products).set({ nameEn: 'Kinder', nameAr: 'كيندر' }).where(eq(products.slug, eligibleSlug));
      await app.db.update(flavorVariants).set({ nameEn: 'Renamed size' }).where(eq(flavorVariants.id, eligibleVariantId));
      try {
        const lookup = (
          await app.inject({ method: 'POST', url: '/orders/track', payload: { token: order.lookupToken } })
        ).json();
        expect(lookup.lines[0].productNameEn).toBe('Box Cookie');
        expect(lookup.lines[0].nameEn).toBe('60g');
        expect(lookup.lines[1].components[0].productNameEn).toBe('Box Cookie');
        expect(lookup.lines[1].components[0].flavorNameEn).toBe('60g');
      } finally {
        await app.db.update(products).set({ nameEn: 'Box Cookie', nameAr: 'كوكي' }).where(eq(products.slug, eligibleSlug));
        await app.db.update(flavorVariants).set({ nameEn: '60g' }).where(eq(flavorVariants.id, eligibleVariantId));
      }
    });

    it('still accepts a priced box, and refuses it again the moment its price goes back to 0', async () => {
      const accepted = await app.inject({ method: 'POST', url: '/orders', payload: orderPayload({ items: [boxLine(pricedBoxId)] }) });
      expect(accepted.statusCode).toBe(201);
      expect(accepted.json().subtotalMinor).toBe(9000);

      await app.db.update(boxSizes).set({ basePriceMinor: 0 }).where(eq(boxSizes.id, pricedBoxId));
      try {
        const refused = await app.inject({ method: 'POST', url: '/orders', payload: orderPayload({ items: [boxLine(pricedBoxId)] }) });
        expect(refused.statusCode).toBe(409);
        expect(refused.json().error.details[0].code).toBe('BOX_NOT_PRICED');
      } finally {
        await app.db.update(boxSizes).set({ basePriceMinor: 9000 }).where(eq(boxSizes.id, pricedBoxId));
      }
    });
  });

  // THE REST OF WHAT THE STOREFRONT NEVER OFFERS (2026-09-28). A probe found POST /orders returning 201 for all of
  // these; each is now refused the way a box at 0 is — a line error inside 409 STALE_CART, and no row.
  describe('lines the storefront never offers', () => {
    const tag = `nfs-${suffix}`;
    const ids: Record<string, string> = {};

    beforeAll(async () => {
      const [sauceCategory] = await app.db.select().from(categories).where(eq(categories.slug, 'sauces'));
      const mk = async (key: string, status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED', priceMinor: number, extra: Partial<typeof products.$inferInsert> = {}) => {
        const [p] = await app.db.insert(products).values({ nameEn: key, nameAr: key, slug: `${tag}-${key}`, status, ...extra }).returning();
        const [v] = await app.db
          .insert(flavorVariants)
          .values({ productId: p!.id, nameEn: 'x', nameAr: 'x', slug: 'x', priceMinor, includedSauceCups: key === 'bites' ? 1 : 0 })
          .returning();
        ids[key] = v!.id;
      };
      await mk('draftFree', 'DRAFT', 0);
      await mk('activeFree', 'ACTIVE', 0);
      await mk('archived', 'ARCHIVED', 5000);
      await mk('piece', 'ACTIVE', 5000, { isBoxEligible: true });
      await mk('archivedPiece', 'ARCHIVED', 5000, { isBoxEligible: true });
      await mk('bites', 'ACTIVE', 9000);
      await mk('archivedSauce', 'ARCHIVED', 2500, { categoryId: sauceCategory?.id ?? null });
      await mk('liveSauce', 'ACTIVE', 2500, { categoryId: sauceCategory?.id ?? null });
      const [inactive] = await app.db
        .insert(boxSizes)
        .values({ nameEn: 'Old', nameAr: 'قديم', slug: `${tag}-old`, capacity: 2, basePriceMinor: 7000, isActive: false })
        .returning();
      const [live] = await app.db
        .insert(boxSizes)
        .values({ nameEn: 'Live', nameAr: 'علبة', slug: `${tag}-live`, capacity: 2, basePriceMinor: 9000 })
        .returning();
      ids.inactiveBox = inactive!.id;
      ids.liveBox = live!.id;
    });

    afterAll(async () => {
      await app.db.delete(orders).where(eq(orders.shippingGovernorate, 'Testland'));
      await app.db.delete(boxSizes).where(inArray(boxSizes.slug, [`${tag}-old`, `${tag}-live`]));
      for (const key of ['draftFree', 'activeFree', 'archived', 'piece', 'archivedPiece', 'bites', 'archivedSauce', 'liveSauce']) {
        await app.db.delete(products).where(eq(products.slug, `${tag}-${key}`));
      }
    });

    // Each case rides along with a real, priced line, so the minimum order is never what refuses it.
    const refuse = async (line: Record<string, unknown>, code: string) => {
      const payload = orderPayload({ items: [{ kind: 'PRODUCT', flavorVariantId: plainVariantId, quantity: 3 }, line] });
      const response = await app.inject({ method: 'POST', url: '/orders', payload });
      expect(response.statusCode, JSON.stringify(response.json())).toBe(409);
      expect(response.json().error.code).toBe('STALE_CART');
      expect(response.json().error.details).toEqual([expect.objectContaining({ lineIndex: 1, code })]);
      const rows = await app.db.select().from(orders).where(eq(orders.idempotencyKey, payload.idempotencyKey));
      expect(rows).toHaveLength(0);
    };

    it("refuses a DRAFT product's variant priced 0", () =>
      refuse({ kind: 'PRODUCT', flavorVariantId: ids.draftFree, quantity: 5 }, 'PRODUCT_NOT_AVAILABLE'));
    it('refuses an ACTIVE product whose variant is priced 0', () =>
      refuse({ kind: 'PRODUCT', flavorVariantId: ids.activeFree, quantity: 5 }, 'VARIANT_NOT_PRICED'));
    it('refuses an ARCHIVED product, priced or not', () =>
      refuse({ kind: 'PRODUCT', flavorVariantId: ids.archived, quantity: 1 }, 'PRODUCT_NOT_AVAILABLE'));
    it('refuses an INACTIVE box size, even one with a price', () =>
      refuse({ kind: 'BOX', boxSizeId: ids.inactiveBox, quantity: 1, items: [{ flavorVariantId: ids.piece, quantity: 2 }] }, 'BOX_SIZE_INACTIVE'));
    it('refuses an ARCHIVED product inside an otherwise good box', () =>
      refuse(
        { kind: 'BOX', boxSizeId: ids.liveBox, quantity: 1, items: [{ flavorVariantId: ids.piece, quantity: 1 }, { flavorVariantId: ids.archivedPiece, quantity: 1 }] },
        'PRODUCT_NOT_AVAILABLE',
      ));
    // A BOX NEVER EXCEEDS ITS CAPACITY (owner, 2026-11-30: the builder let a box of 4 hold 8). The SERVER refuses it on
    // its own, whatever a client sends — in one line or split across two, and at the quote as well as the order.
    it('refuses a box holding more pieces than its capacity, and writes nothing', () =>
      refuse({ kind: 'BOX', boxSizeId: ids.liveBox, quantity: 1, items: [{ flavorVariantId: ids.piece, quantity: 4 }] }, 'CAPACITY_EXCEEDED'));
    it('refuses an over-capacity box whose pieces are split into several entries of the same variant', () =>
      refuse(
        { kind: 'BOX', boxSizeId: ids.liveBox, quantity: 1, items: [{ flavorVariantId: ids.piece, quantity: 2 }, { flavorVariantId: ids.piece, quantity: 1 }] },
        'CAPACITY_EXCEEDED',
      ));
    it('refuses an over-capacity box at the quote too', async () => {
      const quote = await app.inject({
        method: 'POST',
        url: '/checkout/quote',
        payload: { items: [{ kind: 'BOX', boxSizeId: ids.liveBox, quantity: 1, items: [{ flavorVariantId: ids.piece, quantity: 3 }] }] },
      });
      const body = quote.json();
      expect(body.valid, JSON.stringify(body)).toBe(false);
      expect(body.lineErrors).toEqual([expect.objectContaining({ lineIndex: 0, code: 'CAPACITY_EXCEEDED', capacity: 2, actual: 3 })]);
    });
    // PAID SAUCE CUPS PER ORDER (owner, 2026-12-01; shared MAX_PAID_SAUCE_CUPS): the server enforces the same cap the
    // quick view does, at the order and at the quote — like box capacity.
    it(`refuses more than ${MAX_PAID_SAUCE_CUPS} paid sauce cups in one order, and writes nothing`, () =>
      refuse({ kind: 'PRODUCT', flavorVariantId: ids.liveSauce, quantity: MAX_PAID_SAUCE_CUPS + 1 }, 'SAUCE_LIMIT_EXCEEDED'));
    it(`accepts exactly ${MAX_PAID_SAUCE_CUPS}`, async () => {
      const payload = orderPayload({ items: [{ kind: 'PRODUCT', flavorVariantId: plainVariantId, quantity: 3 }, { kind: 'PRODUCT', flavorVariantId: ids.liveSauce, quantity: MAX_PAID_SAUCE_CUPS }] });
      const response = await app.inject({ method: 'POST', url: '/orders', payload });
      expect(response.statusCode, JSON.stringify(response.json())).toBe(201);
    });
    // THE MONEY ON A FREE-CUP LINE PLUS PAID SAUCES (review of PR #9's pricing path, 2026-12-02). A tampering client
    // sends a price in every field it could think of; the server charges the catalogue: the size at its price, each paid
    // cup at the sauce's price, the free cup at NOTHING — and stores exactly that (the free cup as a 0-priced component).
    it('charges the catalogue, never a client-sent price, for a size with a free cup plus paid sauce cups — and stores it', async () => {
      const tamper = { priceMinor: 1, unitPriceMinor: 1, lineTotalMinor: 1, surchargeMinor: 1 };
      const payload = orderPayload({
        items: [
          { kind: 'PRODUCT', flavorVariantId: ids.bites, quantity: 1, sauceFlavorVariantIds: [ids.liveSauce], ...tamper },
          { kind: 'PRODUCT', flavorVariantId: ids.liveSauce, quantity: 3, ...tamper },
        ],
        subtotalMinor: 1,
        shippingFeeMinor: 0,
        totalMinor: 1,
      });
      const quote = await app.inject({ method: 'POST', url: '/checkout/quote', payload: { items: payload.items, governorate: 'Testland', subtotalMinor: 1 } });
      const response = await app.inject({ method: 'POST', url: '/orders', payload });
      expect(response.statusCode, response.body).toBe(201);
      const body = response.json();
      // 1 × the size at 90.00 (its free cup included) + 3 × the paid sauce at 25.00 = 165.00.
      const expected = 9000 + 3 * 2500;
      expect(body.subtotalMinor).toBe(expected);
      expect(quote.json().subtotalMinor).toBe(expected); // the quote the browser shows = what the order charges
      expect(quote.json().totalMinor).toBe(body.totalMinor);
      expect(body.totalMinor).toBe(expected + body.shippingFeeMinor);
      const [sizeLine, sauceLine] = body.lines;
      expect([sizeLine.unitPriceMinor, sizeLine.lineTotalMinor]).toEqual([9000, 9000]);
      expect([sauceLine.unitPriceMinor, sauceLine.lineTotalMinor]).toEqual([2500, 7500]);
      // What was STORED: the order's money, each line, and the free cup as a component priced at 0.
      const [row] = await app.db.select().from(orders).where(eq(orders.orderNumber, body.orderNumber));
      expect([row!.subtotalMinor, row!.totalMinor]).toEqual([expected, body.totalMinor]);
      const lines = await app.db.select().from(orderItems).where(eq(orderItems.orderId, row!.id));
      expect(lines.map((l) => [l.unitPriceMinor, l.lineTotalMinor]).sort()).toEqual([[2500, 7500], [9000, 9000]].sort());
      const freeCups = await app.db.select().from(orderItemComponents).where(inArray(orderItemComponents.orderItemId, lines.map((l) => l.id)));
      expect(freeCups).toHaveLength(1);
      expect(freeCups[0]!.unitPriceMinor).toBe(0);
    });

    it('a paid sauce priced 0 is refused, never given away', async () => {
      await app.db.update(flavorVariants).set({ priceMinor: 0 }).where(eq(flavorVariants.id, ids.liveSauce!));
      try {
        const payload = orderPayload({ items: [{ kind: 'PRODUCT', flavorVariantId: plainVariantId, quantity: 3 }, { kind: 'PRODUCT', flavorVariantId: ids.liveSauce, quantity: 1 }] });
        const response = await app.inject({ method: 'POST', url: '/orders', payload });
        expect(response.statusCode).toBe(409);
        expect(response.json().error.details).toEqual([expect.objectContaining({ lineIndex: 1, code: 'VARIANT_NOT_PRICED' })]);
        expect(await app.db.select().from(orders).where(eq(orders.idempotencyKey, payload.idempotencyKey))).toHaveLength(0);
      } finally {
        await app.db.update(flavorVariants).set({ priceMinor: 2500 }).where(eq(flavorVariants.id, ids.liveSauce!));
      }
    });

    it('refuses too many paid sauce cups at the quote too, naming the cap and the total', async () => {
      const quote = await app.inject({ method: 'POST', url: '/checkout/quote', payload: { items: [{ kind: 'PRODUCT', flavorVariantId: ids.liveSauce, quantity: MAX_PAID_SAUCE_CUPS + 2 }] } });
      const body = quote.json();
      expect(body.valid, JSON.stringify(body)).toBe(false);
      expect(body.lineErrors).toEqual([expect.objectContaining({ lineIndex: 0, code: 'SAUCE_LIMIT_EXCEEDED', capacity: MAX_PAID_SAUCE_CUPS, actual: MAX_PAID_SAUCE_CUPS + 2 })]);
    });
    it('refuses an ARCHIVED sauce chosen by id', () =>
      refuse({ kind: 'PRODUCT', flavorVariantId: ids.bites, quantity: 1, sauceFlavorVariantIds: [ids.archivedSauce] }, 'PRODUCT_NOT_AVAILABLE'));

    // Found by the re-probe: a huge quantity overflowed the integer money columns and returned 500.
    it('refuses an absurd quantity with a 400, not a 500', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/orders',
        payload: orderPayload({ items: [{ kind: 'PRODUCT', flavorVariantId: plainVariantId, quantity: 900_000_000 }] }),
      });
      expect(response.statusCode).toBe(400);
    });

    // THE TOTAL HAS ITS OWN BOUND (2026-09-29). With every line capped at 999, enough lines still summed past the
    // integer money columns: 500 lines × 999 × EGP 45 = 2,247,750,000 piastres > 2,147,483,647 — a 500 before this.
    it('refuses an order whose TOTAL would overflow, with 422 ORDER_TOO_LARGE, and writes nothing', async () => {
      const items = Array.from({ length: 500 }, () => ({ kind: 'PRODUCT', flavorVariantId: plainVariantId, quantity: 999 }));
      const payload = orderPayload({ items });
      const response = await app.inject({ method: 'POST', url: '/orders', payload });
      expect(response.statusCode, JSON.stringify(response.json()).slice(0, 300)).toBe(422);
      expect(response.json().error.code).toBe('ORDER_TOO_LARGE');
      expect(response.json().error.details).toEqual({ maxTotalMinor: MAX_ORDER_TOTAL_MINOR });
      const rows = await app.db.select().from(orders).where(eq(orders.idempotencyKey, payload.idempotencyKey));
      expect(rows).toHaveLength(0);
    });

    it('refuses the same order over the bound but under the column limit (23 lines ≈ EGP 1.03M), and the quote too', async () => {
      const items = Array.from({ length: 23 }, () => ({ kind: 'PRODUCT', flavorVariantId: plainVariantId, quantity: 999 }));
      const order = await app.inject({ method: 'POST', url: '/orders', payload: orderPayload({ items }) });
      expect(order.statusCode).toBe(422);
      expect(order.json().error.code).toBe('ORDER_TOO_LARGE');
      const quote = await app.inject({ method: 'POST', url: '/checkout/quote', payload: { items } });
      expect(quote.statusCode).toBe(422);
      expect(quote.json().error.code).toBe('ORDER_TOO_LARGE');
      // 22 lines (EGP 989,010) is under the bound and prices normally.
      const under = await app.inject({ method: 'POST', url: '/checkout/quote', payload: { items: items.slice(1) } });
      expect(under.statusCode, JSON.stringify(under.json()).slice(0, 300)).toBe(200);
      expect(under.json().subtotalMinor).toBe(22 * 999 * 4500);
    });

    it('still accepts the good versions of the same lines', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/orders',
        payload: orderPayload({
          items: [{ kind: 'BOX', boxSizeId: ids.liveBox, quantity: 1, items: [{ flavorVariantId: ids.piece, quantity: 2 }] }],
        }),
      });
      expect(response.statusCode, JSON.stringify(response.json())).toBe(201);
    });
  });

  // INSTAPAY IS REFUSED WHILE ITS HANDLE IS A PLACEHOLDER (2026-09-28), and lifts by itself once a real one is set.
  it('refuses InstaPay while the handle is a placeholder, writes no row, and allows it again once a real handle is set', async () => {
    const setHandle = (value: string) =>
      app.db.insert(settings).values({ key: INSTAPAY_HANDLE_SETTING_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
    try {
      await setHandle('@fokak-REPLACE-ME');
      const refused = orderPayload({ paymentProvider: 'INSTAPAY_MANUAL' });
      const response = await app.inject({ method: 'POST', url: '/orders', payload: refused });
      expect(response.statusCode).toBe(409);
      expect(response.json().error.code).toBe('INSTAPAY_UNAVAILABLE');
      expect(await app.db.select().from(orders).where(eq(orders.idempotencyKey, refused.idempotencyKey))).toHaveLength(0);
      expect((await app.inject({ method: 'GET', url: '/settings/public' })).json().instapayAvailable).toBe(false);

      await setHandle('@fokak-real');
      expect((await app.inject({ method: 'GET', url: '/settings/public' })).json().instapayAvailable).toBe(true);
      const accepted = await app.inject({ method: 'POST', url: '/orders', payload: orderPayload({ paymentProvider: 'INSTAPAY_MANUAL' }) });
      expect(accepted.statusCode).toBe(201);
      expect(accepted.json().paymentInstructions.handle).toBe('@fokak-real');
    } finally {
      await setHandle('@fokak-test');
    }
  });

  it('updateOrderStatus changes status and updatedAt but never placedAt', async () => {
    const response = await app.inject({ method: 'POST', url: '/orders', payload: orderPayload() });
    const created = response.json();

    const [before] = await app.db.select().from(orders).where(eq(orders.id, created.id));
    if (!before) throw new Error('Order not found after creation');

    // Guarantee a measurable time gap so a flaky sub-millisecond race can't
    // make updatedAt appear unchanged.
    await new Promise((resolve) => setTimeout(resolve, 10));
    await updateOrderStatus(app.db, created.id, 'AWAITING_VERIFICATION');

    const [after] = await app.db.select().from(orders).where(eq(orders.id, created.id));
    if (!after) throw new Error('Order not found after update');

    expect(after.status).toBe('AWAITING_VERIFICATION');
    expect(after.placedAt.toISOString()).toBe(before.placedAt.toISOString());
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  });

  // 2026-10-25: THE LOOKUP TOKEN — unguessable, given once at checkout, the guest's only key to their order.
  describe('the lookup token', () => {
    it('every new order gets a 22-character random token, returned once by POST /orders and again on an idempotent retry', async () => {
      const payload = orderPayload({ customer: { name: 'Token Issue', phone: '01098765456' } });
      const first = await app.inject({ method: 'POST', url: '/orders', payload });
      expect(first.statusCode).toBe(201);
      const token = first.json().lookupToken as string;
      expect(token).toMatch(LOOKUP_TOKEN_REGEX);
      const retry = await app.inject({ method: 'POST', url: '/orders', payload });
      expect(retry.json().lookupToken).toBe(token);
      const other = await app.inject({ method: 'POST', url: '/orders', payload: orderPayload({ customer: { name: 'Token Issue 2', phone: '01098765456' } }) });
      expect(other.json().lookupToken).not.toBe(token);
    });

    it('POST /orders/track finds the order by its token alone; an unknown token is 404, a malformed one 400', async () => {
      const created = (await app.inject({ method: 'POST', url: '/orders', payload: orderPayload({ customer: { name: 'Token Track', phone: '01098765457' } }) })).json();
      const found = await app.inject({ method: 'POST', url: '/orders/track', payload: { token: created.lookupToken } });
      expect(found.statusCode).toBe(200);
      expect(found.json().id).toBe(created.id);
      expect(found.json().lookupToken).toBeUndefined(); // only POST /orders hands it out
      expect((await app.inject({ method: 'POST', url: '/orders/track', payload: { token: 'B'.repeat(22) } })).statusCode).toBe(404);
      expect((await app.inject({ method: 'POST', url: '/orders/track', payload: { token: 'short' } })).statusCode).toBe(400);
    });

    it('migration 0018 adds only the nullable unique column — no data written', () => {
      const sql = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../db/migrations/0018_wonderful_luminals.sql'), 'utf-8');
      const statements = sql.split('--> statement-breakpoint').map((st) => st.trim()).filter(Boolean);
      expect(statements).toEqual([
        'ALTER TABLE "orders" ADD COLUMN "lookup_token" text;',
        'ALTER TABLE "orders" ADD CONSTRAINT "orders_lookup_token_unique" UNIQUE("lookup_token");',
      ]);
    });
  });

  // 2026-10-25: the GET forms, which carried the phone in the query string, are gone.
  describe('the phone-in-the-URL forms are gone', () => {
    it('GET /orders/lookup and GET /orders/team-score/personal no longer exist', async () => {
      for (const url of ['/orders/lookup?orderNumber=FOKAK-000001&phone=01000000000', '/orders/team-score/personal?phone=01000000000']) {
        const response = await app.inject({ method: 'GET', url });
        expect(response.statusCode, url).toBe(404);
        expect(response.json().error.code, url).toBe('NOT_FOUND');
      }
    });

    // Owner, 2026-10-25: the personal tally is gone entirely (it answered for any phone number). Site-wide stays.
    // Owner, 2026-10-25: order numbers count up, so the order-number + phone forms let anyone with a phone number step
    // through every order. Both are gone; a guest's key is the lookup token.
    it('the order-number + phone lookup and payment-reference forms are gone', async () => {
      const lookup = await app.inject({ method: 'POST', url: '/orders/lookup', payload: { orderNumber: 'FOKAK-000001', phone: '01000000000' } });
      expect(lookup.statusCode).toBe(404);
      expect(lookup.json().error.code).toBe('NOT_FOUND');
      const proof = await app.inject({ method: 'POST', url: '/orders/FOKAK-000001/payment-proof', payload: { phone: '01000000000', reference: 'X' } });
      expect(proof.statusCode).toBe(404);
      expect(proof.json().error.code).toBe('NOT_FOUND');
    });

    it('the personal team score is gone in every form; the site-wide score stays', async () => {
      const personal = await app.inject({ method: 'POST', url: '/orders/team-score/personal', payload: { phone: '01000000000' } });
      expect(personal.statusCode).toBe(404);
      expect(personal.json().error.code).toBe('NOT_FOUND');
      const site = await app.inject({ method: 'GET', url: '/orders/team-score' });
      expect(site.statusCode).toBe(200);
      expect(Object.keys(site.json()).sort()).toEqual(['bothUnits', 'brownieUnits', 'cookieUnits', 'hasEnoughData', 'leadingTeam']);
    });
  });

  // Reading an order back (by its lookup token since 2026-10-25; the order-number + phone lookup and its number/phone
  // normalisation tests went with it).
  describe('POST /orders/track — reading an order back', () => {
    it('still reads an order placed before the product name was snapshotted, without inventing one', async () => {
      const payload = orderPayload({ customer: { name: 'Legacy Line', phone: '01098765430' } });
      const created = await app.inject({ method: 'POST', url: '/orders', payload });
      const order = created.json();

      // Make it look like an order placed before migration 0012: the
      // product-name snapshot columns simply did not exist, so its rows
      // have nothing in them.
      await app.db
        .update(orderItems)
        .set({ productNameEnSnapshot: null, productNameArSnapshot: null })
        .where(eq(orderItems.orderId, order.id));

      const response = await app.inject({ method: 'POST', url: '/orders/track', payload: { token: order.lookupToken } });

      expect(response.statusCode).toBe(200);
      const line = response.json().lines[0];
      // The variant name it was stored with is still there...
      expect(line.nameEn).toBe('Plain');
      // ...and the product name is ABSENT rather than resolved from today's
      // catalog. Decision #8: a historical order displays what it displayed,
      // and the catalog it pointed at may since have been renamed or
      // deleted. Filling this in live would be that decision's exact
      // failure mode, and it would be invisible.
      expect(line.productNameEn).toBeUndefined();
      expect(line.productNameAr).toBeUndefined();
    });
  });

  // Payment references, sent with the order's lookup token since 2026-10-25 (the order-number + phone form is gone).
  describe('payment references (POST /orders/track/payment-proof)', () => {
    it('COD orders start CONFIRMED/UNPAID with no payment instructions', async () => {
      const payload = orderPayload({ customer: { name: 'COD Test', phone: '01098765437' } });
      const response = await app.inject({ method: 'POST', url: '/orders', payload });

      expect(response.statusCode).toBe(201);
      const body = response.json();
      expect(body.status).toBe('CONFIRMED');
      expect(body.paymentStatus).toBe('UNPAID');
      expect(body.paymentInstructions).toBeNull();
    });

    it('INSTAPAY_MANUAL orders start PENDING_PAYMENT/UNPAID and return the seeded handle', async () => {
      const payload = orderPayload({
        customer: { name: 'InstaPay Test', phone: '01098765438' },
        paymentProvider: 'INSTAPAY_MANUAL',
      });
      const response = await app.inject({ method: 'POST', url: '/orders', payload });

      expect(response.statusCode).toBe(201);
      const body = response.json();
      expect(body.status).toBe('PENDING_PAYMENT');
      expect(body.paymentStatus).toBe('UNPAID');
      // Not asserting the exact handle string: this settings row is a single
      // shared global key, and adminRoutes.test.ts's beforeAll writes to the
      // same key concurrently in the same test run.
      expect(typeof body.paymentInstructions.handle).toBe('string');
      expect(body.paymentInstructions).toMatchObject({
        amountMinor: body.totalMinor,
        reference: body.orderNumber,
      });
    });

    it('accepts a reference with the order\'s lookup token and moves the order to AWAITING_VERIFICATION/PENDING_REVIEW', async () => {
      const payload = orderPayload({
        customer: { name: 'Proof Happy Path', phone: '01098765439' },
        paymentProvider: 'INSTAPAY_MANUAL',
      });
      const created = await app.inject({ method: 'POST', url: '/orders', payload });
      const order = created.json();

      const response = await app.inject({
        method: 'POST',
        url: '/orders/track/payment-proof',
        payload: { token: order.lookupToken, reference: 'IPY-TEST-REF-1' },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.status).toBe('AWAITING_VERIFICATION');
      expect(body.paymentStatus).toBe('PENDING_REVIEW');
    });

    // 2026-10-25: the lookup token is the guest's key for sending a payment reference too.
    it('accepts a reference by the order\'s lookup token, and refuses an unknown token with 404', async () => {
      const created = await app.inject({ method: 'POST', url: '/orders', payload: orderPayload({ customer: { name: 'Proof By Token', phone: '01098765455' }, paymentProvider: 'INSTAPAY_MANUAL' }) });
      const order = created.json();
      const response = await app.inject({ method: 'POST', url: '/orders/track/payment-proof', payload: { token: order.lookupToken, reference: 'IPY-TOKEN-REF' } });
      expect(response.statusCode).toBe(200);
      expect(response.json().status).toBe('AWAITING_VERIFICATION');
      const unknown = await app.inject({ method: 'POST', url: '/orders/track/payment-proof', payload: { token: 'A'.repeat(22), reference: 'IPY-NOPE' } });
      expect(unknown.statusCode).toBe(404);
    });

    it('returns 404 for a token that is not this order\'s, never attaching a reference to someone else\'s order', async () => {
      const payload = orderPayload({
        customer: { name: 'Proof Mismatch', phone: '01098765440' },
        paymentProvider: 'INSTAPAY_MANUAL',
      });
      const created = await app.inject({ method: 'POST', url: '/orders', payload });
      const order = created.json();

      const response = await app.inject({
        method: 'POST',
        url: '/orders/track/payment-proof',
        payload: { token: 'Z'.repeat(22), reference: 'IPY-TEST-REF-2' },
      });

      expect(response.statusCode).toBe(404);
      // And the real order is untouched: still awaiting payment, no reference attached.
      const untouched = (await app.inject({ method: 'POST', url: '/orders/track', payload: { token: order.lookupToken } })).json();
      expect(untouched.status).toBe('PENDING_PAYMENT');
      expect(untouched.paymentStatus).toBe('UNPAID');
    });

    it('returns 400 for a COD order, which has no payment reference to submit', async () => {
      const payload = orderPayload({ customer: { name: 'Proof Wrong Provider', phone: '01098765441' } });
      const created = await app.inject({ method: 'POST', url: '/orders', payload });
      const order = created.json();

      const response = await app.inject({
        method: 'POST',
        url: '/orders/track/payment-proof',
        payload: { token: order.lookupToken, reference: 'IPY-TEST-REF-3' },
      });

      expect(response.statusCode).toBe(400);
    });

    it('returns 409 when the order is not in a state that accepts a payment reference', async () => {
      const payload = orderPayload({
        customer: { name: 'Proof Bad Transition', phone: '01098765442' },
        paymentProvider: 'INSTAPAY_MANUAL',
      });
      const created = await app.inject({ method: 'POST', url: '/orders', payload });
      const order = created.json();

      const first = await app.inject({
        method: 'POST',
        url: '/orders/track/payment-proof',
        payload: { token: order.lookupToken, reference: 'IPY-TEST-REF-4' },
      });
      expect(first.statusCode).toBe(200);

      const second = await app.inject({
        method: 'POST',
        url: '/orders/track/payment-proof',
        payload: { token: order.lookupToken, reference: 'IPY-TEST-REF-5' },
      });
      expect(second.statusCode).toBe(409);
    });
  });

  describe('operational gates (store status, minimum order, delivery area)', () => {
    it('rejects an unserviceable governorate with 409 and never writes a row', async () => {
      const payload = orderPayload({
        customer: { name: 'Unserviceable Test', phone: '01098765444' },
        shippingAddress: { addressLine: '1 Test St', governorate: `Nowhereland-${suffix}` },
      });

      const response = await app.inject({ method: 'POST', url: '/orders', payload });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.code).toBe('UNSERVICEABLE_GOVERNORATE');
      const rows = await app.db
        .select()
        .from(orders)
        .where(eq(orders.idempotencyKey, payload.idempotencyKey));
      expect(rows).toHaveLength(0);
    });

    it('quote has no minimum-order figure to show when none is configured', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/checkout/quote',
        payload: { items: [{ kind: 'PRODUCT', flavorVariantId: plainVariantId, quantity: 1 }] },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().minOrderMinor).toBeNull();
    });

    // store.open and checkout.minOrderMinor are single shared global settings
    // keys (like instapay.handle above) — set, assert, and restore within one
    // `it`, mirroring the sold-out-variant flip test's accepted race window,
    // so a concurrently-running file's order creation is affected for as
    // short a time as possible.
    it('rejects order creation with 409 STORE_CLOSED while store.open is false', async () => {
      await app.db.insert(settings).values([
        { key: 'store.open', value: false },
        { key: 'store.closedMessageEn', value: 'Test: closed' },
        { key: 'store.closedMessageAr', value: 'اختبار: مقفول' },
      ]);

      try {
        const payload = orderPayload({ customer: { name: 'Store Closed Test', phone: '01098765445' } });
        const response = await app.inject({ method: 'POST', url: '/orders', payload });

        expect(response.statusCode).toBe(409);
        const body = response.json();
        expect(body.error.code).toBe('STORE_CLOSED');
        expect(body.error.details).toMatchObject({ messageEn: 'Test: closed', messageAr: 'اختبار: مقفول' });
      } finally {
        await app.db.delete(settings).where(eq(settings.key, 'store.open'));
        await app.db.delete(settings).where(eq(settings.key, 'store.closedMessageEn'));
        await app.db.delete(settings).where(eq(settings.key, 'store.closedMessageAr'));
      }
    });

    it('rejects order creation with 409 BELOW_MINIMUM_ORDER, and the quote reflects the configured minimum', async () => {
      await app.db.insert(settings).values({ key: 'checkout.minOrderMinor', value: 100000 });

      try {
        const quote = await app.inject({
          method: 'POST',
          url: '/checkout/quote',
          payload: { items: [{ kind: 'PRODUCT', flavorVariantId: plainVariantId, quantity: 1 }] },
        });
        expect(quote.json().minOrderMinor).toBe(100000);

        const payload = orderPayload({ customer: { name: 'Below Minimum Test', phone: '01098765446' } });
        const response = await app.inject({ method: 'POST', url: '/orders', payload });

        expect(response.statusCode).toBe(409);
        const body = response.json();
        expect(body.error.code).toBe('BELOW_MINIMUM_ORDER');
        expect(body.error.details).toMatchObject({ minOrderMinor: 100000, subtotalMinor: 9000 });
      } finally {
        await app.db.delete(settings).where(eq(settings.key, 'checkout.minOrderMinor'));
      }
    });
  });

  // Team Cookie vs Team Brownie (post-Phase-8 redesign) — deliberately
  // attaches its own fixture product to the REAL seeded "cookies" category
  // (not this file's own test-only category above), since classification is
  // keyed on that exact slug — see apps/api/src/lib/team.ts.
  describe('Team Cookie vs Team Brownie', () => {
    let cookieProductSlug: string;
    let cookieVariantId: string;

    beforeAll(async () => {
      const [cookiesCategory] = await app.db
        .select()
        .from(categories)
        .where(eq(categories.slug, 'cookies'))
        .limit(1);
      if (!cookiesCategory) throw new Error('Real seeded "cookies" category not found — was db:seed run?');

      cookieProductSlug = `test-team-cookie-${suffix}`;
      const [cookieProduct] = await app.db
        .insert(products)
        .values({
          categoryId: cookiesCategory.id,
          nameEn: 'Test Team Cookie',
          nameAr: 'كوكي اختبار',
          slug: cookieProductSlug,
          status: 'ACTIVE',
          isBoxEligible: false,
        })
        .returning();
      if (!cookieProduct) throw new Error('Failed to insert fixture cookie product');

      const [cookieVariant] = await app.db
        .insert(flavorVariants)
        .values({
          productId: cookieProduct.id,
          nameEn: 'Plain',
          nameAr: 'سادة',
          slug: 'plain',
          priceMinor: 5000,
          status: 'AVAILABLE',
        })
        .returning();
      if (!cookieVariant) throw new Error('Failed to insert fixture cookie variant');
      cookieVariantId = cookieVariant.id;
    });

    afterAll(async () => {
      await app.db.delete(products).where(eq(products.slug, cookieProductSlug));
    });

    it('an order made entirely of real "cookies"-category items backs Team Cookie', async () => {
      const payload = orderPayload({
        customer: { name: 'Team Cookie Test', phone: '01098765447' },
        items: [{ kind: 'PRODUCT', flavorVariantId: cookieVariantId, quantity: 3 }],
      });

      const response = await app.inject({ method: 'POST', url: '/orders', payload });

      expect(response.statusCode).toBe(201);
      expect(response.json().teamBacked).toBe('cookie');
    });

    it('an order made of neither cookie- nor brownie-category items, nor Zay Ma Teegy, backs no team', async () => {
      const payload = orderPayload({ customer: { name: 'No Team Test', phone: '01098765448' } });

      const response = await app.inject({ method: 'POST', url: '/orders', payload });

      expect(response.statusCode).toBe(201);
      expect(response.json().teamBacked).toBeNull();
    });

    it('GET /orders/team-score returns real, live totals — never fabricated', async () => {
      const before = await app.inject({ method: 'GET', url: '/orders/team-score' });
      expect(before.statusCode).toBe(200);
      const beforeBody = before.json();

      const payload = orderPayload({
        customer: { name: 'Team Score Test', phone: '01098765449' },
        items: [{ kind: 'PRODUCT', flavorVariantId: cookieVariantId, quantity: 2 }],
      });
      const orderResponse = await app.inject({ method: 'POST', url: '/orders', payload });
      expect(orderResponse.statusCode).toBe(201);

      const after = await app.inject({ method: 'GET', url: '/orders/team-score' });
      const afterBody = after.json();

      expect(afterBody.cookieUnits).toBe(beforeBody.cookieUnits + 2);
      expect(typeof afterBody.hasEnoughData).toBe('boolean');
      expect(['cookie', 'brownie', null]).toContain(afterBody.leadingTeam);
    });

    it('a cancelled or refunded order stops counting toward the site-wide team score', async () => {
      const phone = '01098765452';
      const site = async () => (await app.inject({ method: 'GET', url: '/orders/team-score' })).json().cookieUnits as number;
      const siteBefore = await site();

      const created = await app.inject({
        method: 'POST',
        url: '/orders',
        payload: orderPayload({
          customer: { name: 'Team Score Live Test', phone },
          items: [{ kind: 'PRODUCT', flavorVariantId: cookieVariantId, quantity: 2 }],
        }),
      });
      expect(created.statusCode).toBe(201);
      const id = created.json().id as string;
      expect(await site()).toBe(siteBefore + 2);

      for (const status of ['CANCELLED', 'REFUNDED'] as const) {
        await app.db.update(orders).set({ status }).where(eq(orders.id, id));
        expect(await site(), `${status}: site-wide`).toBe(siteBefore);
      }

      // The check can fail: a live status brings the units straight back.
      await app.db.update(orders).set({ status: 'DELIVERED' }).where(eq(orders.id, id));
      expect(await site()).toBe(siteBefore + 2);
    });

  });
});
