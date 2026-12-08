import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { categories, flavorVariants, orders, products, shippingZones } from '../../../db/schema/index.js';

// GUEST CHECKOUT IS THE LAUNCH PATH AND MUST NEVER DEPEND ON WHATSAPP (owner, 2026-10-05).
//
// A server built exactly as production runs today: NODE_ENV=production, the sign-in switch OFF, and NOT
// ONE WhatsApp variable present. Sign-in is hidden and refused — and an order is still placed with a
// name, a phone and an address, no account, no code.

describe('guest checkout with sign-in switched off and no WhatsApp credentials at all', () => {
  let app: FastifyInstance;
  const suffix = `${Date.now()}`;
  const categorySlug = `test-guest-no-otp-${suffix}`;
  const productSlug = `test-guest-no-otp-product-${suffix}`;
  const governorate = `GuestNoOtpLand-${suffix}`;
  let variantId: string;
  let orderId: string | null = null;

  beforeAll(async () => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('WHATSAPP_')));
    const loaded = loadEnv({
      ...env,
      NODE_ENV: 'production',
      OTP_SIGN_IN_ENABLED: 'false',
      DB_POOL_MAX: '2',
      SESSION_SECRET: '0'.repeat(64),
    });
    expect(loaded.WHATSAPP_ACCESS_TOKEN).toBeUndefined();
    expect(loaded.WHATSAPP_PHONE_NUMBER_ID).toBeUndefined();
    app = await buildApp(loaded);

    const [category] = await app.db
      .insert(categories)
      .values({ nameEn: 'Guest No OTP', nameAr: 'ضيف', slug: categorySlug })
      .returning();
    const [product] = await app.db
      .insert(products)
      .values({ categoryId: category!.id, nameEn: 'Guest Cookie', nameAr: 'كوكي', slug: productSlug, status: 'ACTIVE' })
      .returning();
    const [variant] = await app.db
      .insert(flavorVariants)
      .values({ productId: product!.id, nameEn: 'Plain', nameAr: 'سادة', slug: 'plain', priceMinor: 4500, status: 'AVAILABLE' })
      .returning();
    variantId = variant!.id;
    await app.db.insert(shippingZones).values({
      nameEn: `Guest No OTP Zone ${suffix}`,
      nameAr: 'منطقة',
      governorates: [governorate],
      feeMinor: 3000,
      freeShippingThresholdMinor: null,
    });
  });

  afterAll(async () => {
    if (orderId) await app.db.delete(orders).where(eq(orders.id, orderId));
    await app.db.delete(products).where(eq(products.slug, productSlug));
    await app.db.delete(categories).where(eq(categories.slug, categorySlug));
    await app.db.delete(shippingZones).where(eq(shippingZones.nameEn, `Guest No OTP Zone ${suffix}`));
    await app.close();
  });

  it('hides sign-in and refuses a code request', async () => {
    const settings = await app.inject({ method: 'GET', url: '/settings/public' });
    expect(settings.json().accountsAvailable).toBe(false);
    const otp = await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: '01019990072' } });
    expect(otp.statusCode).toBe(503);
  });

  it('still takes a guest order: name, phone, address — no account, no code', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/orders',
      payload: {
        idempotencyKey: randomUUID(),
        customer: { name: 'Guest Without Sign-in', phone: '01019990073' },
        shippingAddress: { addressLine: '1 Guest St', governorate },
        paymentProvider: 'COD',
        locale: 'en',
        items: [{ kind: 'PRODUCT', flavorVariantId: variantId, quantity: 1 }],
      },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    orderId = body.id;
    expect(body.orderNumber).toMatch(/^FOKAK-\d{6}$/);
    expect(body.status).toBe('CONFIRMED');
  });
});
