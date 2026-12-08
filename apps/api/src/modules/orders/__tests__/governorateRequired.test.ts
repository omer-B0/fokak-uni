import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { categories, flavorVariants, orders, products } from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';

// NO ORDER WITHOUT A GOVERNORATE WE DELIVER TO, WHATEVER THE BROWSER SENDS (owner, 2026-12-08). Posted straight to the
// API: a missing, empty, blank or null governorate is refused by the contract (400) before anything else runs —
// the pin included — and a governorate no zone delivers (the placeholder's own words, a typo, a zone since switched
// off) is refused with 409 UNSERVICEABLE_GOVERNORATE. Nothing is written in any case, and no fee or zone is ever
// guessed for an order without one. (Already true before this branch; this pins it.)

describe('POST /orders refuses an order with no governorate we deliver to', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const slug = `test-governorate-${suffix}`;
  const PHONE = '01055501096';
  const PIN = { latitude: 30.0389, longitude: 31.2126 }; // Dokki
  let variantId: string;

  const place = (shippingAddress: Record<string, unknown>) => {
    resetRateLimits();
    return app.inject({
      method: 'POST',
      url: '/orders',
      payload: {
        idempotencyKey: randomUUID(),
        customer: { name: 'Governorate Test', phone: PHONE },
        shippingAddress,
        paymentProvider: 'COD',
        locale: 'en',
        items: [{ kind: 'PRODUCT', flavorVariantId: variantId, quantity: 1 }],
      },
    });
  };
  const written = async () => (await app.db.select().from(orders).where(eq(orders.customerPhone, PHONE))).length;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const [category] = await app.db.insert(categories).values({ nameEn: 'Gov Test', nameAr: 'اختبار', slug }).returning();
    const [product] = await app.db
      .insert(products)
      .values({ categoryId: category!.id, nameEn: 'Gov Test', nameAr: 'منتج', slug, status: 'ACTIVE', isBoxEligible: false })
      .returning();
    const [variant] = await app.db
      .insert(flavorVariants)
      .values({ productId: product!.id, nameEn: 'One', nameAr: 'واحد', slug: 'one', priceMinor: 50000, status: 'AVAILABLE' })
      .returning();
    variantId = variant!.id;
  });

  afterAll(async () => {
    await app.db.delete(orders).where(eq(orders.customerPhone, PHONE));
    await app.db.delete(products).where(eq(products.slug, slug));
    await app.db.delete(categories).where(eq(categories.slug, slug));
    await app.close();
  });

  it.each([
    ['missing', { addressLine: '1 Street' }],
    ['empty', { addressLine: '1 Street', governorate: '' }],
    ['blank', { addressLine: '1 Street', governorate: '   ' }],
    ['null', { addressLine: '1 Street', governorate: null }],
    ['missing, with a pin', { addressLine: '1 Street', pin: PIN }],
    ['empty, with a pin', { addressLine: '1 Street', governorate: '', pin: PIN }],
  ])('governorate %s → 400 VALIDATION_ERROR on shippingAddress.governorate, nothing written', async (_label, shippingAddress) => {
    const before = await written();
    const response = await place(shippingAddress);
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(response.json().error.details)).toContain('/shippingAddress/governorate');
    expect(await written()).toBe(before);
  });

  it.each([
    ['the placeholder\'s own words', 'Select your governorate'],
    ['a governorate no zone delivers', 'Atlantis'],
  ])('%s → 409 UNSERVICEABLE_GOVERNORATE, nothing written, no fee charged', async (_label, governorate) => {
    const before = await written();
    const response = await place({ addressLine: '1 Street', governorate });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('UNSERVICEABLE_GOVERNORATE');
    expect(await written()).toBe(before);
  });

  it('a pin with a governorate no zone delivers is refused too (PIN_NOT_OFFERED), never accepted unchecked', async () => {
    const before = await written();
    const response = await place({ addressLine: '1 Street', governorate: 'Atlantis', pin: PIN });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('PIN_NOT_OFFERED');
    expect(await written()).toBe(before);
  });

  it('control: a governorate we deliver to is accepted and attached to its zone', async () => {
    const response = await place({ addressLine: '1 Street', governorate: 'Giza' });
    expect(response.statusCode).toBe(201);
    const [row] = await app.db.select().from(orders).where(eq(orders.id, response.json().id));
    expect(row!.shippingGovernorate).toBe('Giza');
    expect(row!.shippingZoneId).not.toBeNull();
  });
});
