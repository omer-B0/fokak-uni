import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import {
  categories,
  customerAccounts,
  customers,
  flavorVariants,
  orders,
  otpChallenges,
  products,
  shippingZones,
} from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';
import { consoleOtpAdapter, registerOtpDeliveryAdapter, type OtpDeliveryAdapter } from '../lib/delivery.js';

// Guest-order linking (docs/accounts-foundation-plan.md §7, step 3).
//
// The promise: someone who has been checking out as a guest for months
// signs in for the first time and their history is simply there. No
// backfill, no migration, and NOT ONE orders row rewritten — the link is
// the customers row the guest checkout already creates from the phone
// number, and the account is a second record pointing at the same person.
//
// Decision #8 is the thing to protect here: the order's own name/address/
// price snapshots are what that order displays, forever. Signing in must
// not touch them.

const sent: { phone: string; code: string }[] = [];
const recorder: OtpDeliveryAdapter = {
  channel: 'CONSOLE',
  async send({ phone, code }) {
    sent.push({ phone, code });
  },
};

const PHONE = '01019990101';

describe('a first sign-in finds the past guest orders', () => {
  let app: FastifyInstance;
  let previousAdapter: OtpDeliveryAdapter | null;
  const suffix = Date.now();
  const categorySlug = `acct-link-category-${suffix}`;
  const productSlug = `acct-link-product-${suffix}`;
  const zoneNameEn = `Acct Link Zone ${suffix}`;
  const governorate = `AcctLinkland${suffix}`;
  let variantId: string;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    previousAdapter = registerOtpDeliveryAdapter(recorder);

    const [category] = await app.db
      .insert(categories)
      .values({ nameEn: 'Account Link Category', nameAr: 'فئة', slug: categorySlug })
      .returning();
    const [product] = await app.db
      .insert(products)
      .values({ categoryId: category!.id, nameEn: 'Account Link Product', nameAr: 'منتج', slug: productSlug, status: 'ACTIVE', isBoxEligible: false })
      .returning();
    const [variant] = await app.db
      .insert(flavorVariants)
      .values({ productId: product!.id, nameEn: 'Plain', nameAr: 'سادة', slug: 'plain', priceMinor: 4500, status: 'AVAILABLE' })
      .returning();
    variantId = variant!.id;

    await app.db.insert(shippingZones).values({
      nameEn: zoneNameEn,
      nameAr: 'منطقة',
      governorates: [governorate],
      feeMinor: 3000,
      freeShippingThresholdMinor: null,
    });
  });

  afterEach(() => {
    resetRateLimits();
  });

  afterAll(async () => {
    registerOtpDeliveryAdapter(previousAdapter ?? consoleOtpAdapter);
    await app.db.delete(orders).where(eq(orders.shippingGovernorate, governorate));
    await app.db.delete(products).where(eq(products.slug, productSlug));
    await app.db.delete(categories).where(eq(categories.slug, categorySlug));
    await app.db.delete(shippingZones).where(eq(shippingZones.nameEn, zoneNameEn));
    const rows = await app.db.select({ id: customers.id }).from(customers).where(inArray(customers.phone, [PHONE]));
    const ids = rows.map((row) => row.id);
    if (ids.length > 0) {
      await app.db.delete(customerAccounts).where(inArray(customerAccounts.customerId, ids));
      await app.db.delete(customers).where(inArray(customers.id, ids));
    }
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, [PHONE]));
    await app.close();
  });

  const placeGuestOrder = (name: string) =>
    app.inject({
      method: 'POST',
      url: '/orders',
      payload: {
        idempotencyKey: randomUUID(),
        customer: { name, phone: PHONE },
        shippingAddress: { addressLine: '1 Guest Street', governorate },
        paymentProvider: 'COD',
        locale: 'en',
        items: [{ kind: 'PRODUCT', flavorVariantId: variantId, quantity: 1 }],
      },
    });

  it('shows the guest orders placed before the account existed, without rewriting them', async () => {
    const first = await placeGuestOrder('Guest Name One');
    expect(first.statusCode).toBe(201);
    const second = await placeGuestOrder('Guest Name Two');
    expect(second.statusCode).toBe(201);
    const orderNumbers = [first.json().orderNumber, second.json().orderNumber];

    // The rows as the guest left them, captured BEFORE the account exists.
    const before = await app.db.select().from(orders).where(inArray(orders.orderNumber, orderNumbers));
    expect(before).toHaveLength(2);

    // ... now sign in for the first time on that number.
    resetRateLimits();
    await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: PHONE } });
    const code = [...sent].reverse().find((entry) => entry.phone === PHONE)!.code;
    const verified = await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: PHONE, code } });
    expect(verified.statusCode).toBe(200);
    const cookie = String(verified.headers['set-cookie']).split(';')[0]!;

    const history = await app.inject({ method: 'GET', url: '/account/orders', headers: { cookie } });
    expect(history.statusCode).toBe(200);
    const returned = history.json().items.map((item: { orderNumber: string }) => item.orderNumber);
    expect(returned).toEqual(expect.arrayContaining(orderNumbers));

    // Decision #8: not one byte of those orders changed.
    const after = await app.db.select().from(orders).where(inArray(orders.orderNumber, orderNumbers));
    expect(after).toEqual(before);
  });

  it('seeds the display name from the last checkout name, and never invents one', async () => {
    const me = await app.inject({
      method: 'POST',
      url: '/account/otp/request',
      payload: { phone: PHONE },
    });
    expect(me.statusCode).toBe(202);
    const [account] = await app.db
      .select()
      .from(customerAccounts)
      .innerJoin(customers, eq(customerAccounts.customerId, customers.id))
      .where(eq(customers.phone, PHONE));
    expect(account!.customer_accounts.displayName).toBe('Guest Name Two');
  });
});
