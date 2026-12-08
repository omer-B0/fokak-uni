import { randomUUID } from 'node:crypto';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { like } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { loadEnv } from '../../config/env.js';
import { otpChallenges } from '../../db/schema/index.js';
import { resetRateLimits } from '../../lib/rateLimit.js';
import { hashIp } from '../../modules/accounts/lib/ipHash.js';

// THE CLIENT IP IS THE ONE RAILWAY'S EDGE SAW (owner, 2026-10-09). With `trustProxy: true`, request.ip was the LEFTMOST
// X-Forwarded-For entry — whatever the client wrote — so a new fake address on every request walked through every
// per-IP limit (admin login included, since Phase 6). With `trustProxy: 1` it is the entry Railway's edge appended (the
// rightmost); anything the client put to its left is ignored.
//
// Every request below arrives the way production's do: from Railway's proxy (PROXY is the socket address), carrying
// THREE forged addresses — different on every request — ahead of the real one. If a forged address were used, every
// request would look like a new visitor and none would ever be refused.
const PROXY = '10.250.0.9';
const PHONE_PREFIX = '0109887';

let counter = 0;
const forgedHeader = (real: string) => {
  counter += 1;
  const n = counter % 250;
  return `198.18.${n}.1, 203.0.113.${n}, 192.0.2.${n}, ${real}`;
};

describe('per-IP limits ignore a forged X-Forwarded-For', () => {
  let app: FastifyInstance;

  // Fire `count` requests from one real address, each with fresh forged addresses ahead of it.
  const fire = async (count: number, real: string, build: (i: number) => InjectOptions) => {
    const codes: number[] = [];
    for (let i = 0; i < count; i++) {
      const options = build(i);
      const response = await app.inject({
        ...options,
        remoteAddress: PROXY,
        headers: { ...options.headers, 'x-forwarded-for': forgedHeader(real) },
      });
      codes.push(response.statusCode);
    }
    return codes;
  };
  // The first `limit` requests are allowed through (whatever they answer), the next is refused 429 — and a DIFFERENT
  // real address still has its own budget, so the limit is per visitor, not one global bucket.
  const expectLimitedAt = async (limit: number, build: (i: number) => InjectOptions) => {
    const real = `100.64.${(counter % 200) + 1}.${(counter % 7) + 10}`;
    const codes = await fire(limit + 1, real, build);
    expect(codes.slice(0, limit)).not.toContain(429);
    expect(codes[limit]).toBe(429);
    const [other] = await fire(1, `100.65.${(counter % 200) + 1}.1`, (i) => build(limit + 1 + i));
    expect(other).not.toBe(429);
  };

  const clearOtp = () => app.db.delete(otpChallenges).where(like(otpChallenges.phone, `${PHONE_PREFIX}%`));
  const phone = (i: number) => `${PHONE_PREFIX}${String(i).padStart(4, '0')}`;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
  });
  beforeEach(async () => {
    resetRateLimits();
    await clearOtp();
  });
  afterAll(async () => {
    await clearOtp();
    await app.close();
  });

  it('request.ip is the address Railway appended, not any the client wrote', async () => {
    const real = '100.66.1.1';
    const [code] = await fire(1, real, () => ({ method: 'POST', url: '/account/otp/request', payload: { phone: phone(1) } }));
    expect(code).toBe(202);
    const [row] = await app.db.select().from(otpChallenges).where(like(otpChallenges.phone, phone(1)));
    expect(row!.ipHash).toBe(hashIp(real, app.otpIpSalt));
  });

  it('admin login: 20 per IP per 15 minutes', async () => {
    await expectLimitedAt(20, (i) => ({
      method: 'POST',
      url: '/admin/login',
      payload: { email: `nobody-${i}@ip-test.invalid`, password: 'wrong-password' },
    }));
  });

  it('booth staff PIN login: 20 per IP per 15 minutes', async () => {
    await expectLimitedAt(20, () => ({ method: 'POST', url: '/staff/login', payload: { staffUserId: randomUUID(), pin: '0000' } }));
  });

  // By lookup token since 2026-10-25 (the order-number + phone form is gone); a different unknown token each time, so
  // only the per-IP limit can stop it.
  it('payment proof: 10 per IP per minute', async () => {
    await expectLimitedAt(10, (i) => ({
      method: 'POST',
      url: '/orders/track/payment-proof',
      payload: { token: `ip${String(i).padStart(20, '0')}`, reference: 'ip-test' },
    }));
  });

  it('sign-in code request: the 15-minute burst of 10 per IP', async () => {
    await expectLimitedAt(10, (i) => ({ method: 'POST', url: '/account/otp/request', payload: { phone: phone(100 + i) } }));
  });

  it('sign-in code verify: 30 per IP per window', async () => {
    await expectLimitedAt(30, (i) => ({ method: 'POST', url: '/account/otp/verify', payload: { phone: phone(200 + i), code: '000000' } }));
  });

  it('checkout quote: 60 per IP per minute', async () => {
    await expectLimitedAt(60, () => ({
      method: 'POST',
      url: '/checkout/quote',
      payload: { items: [{ kind: 'PRODUCT', flavorVariantId: randomUUID(), quantity: 1 }] },
    }));
  });

  it('order creation: 20 per IP per minute', async () => {
    await expectLimitedAt(20, () => ({
      method: 'POST',
      url: '/orders',
      payload: {
        idempotencyKey: randomUUID(),
        customer: { name: 'IP Test', phone: '01000000000' },
        shippingAddress: { addressLine: '1 Test St', governorate: 'Testland' },
        paymentProvider: 'COD',
        locale: 'en',
        // A variant that does not exist: the order is refused after the limiter, so nothing is written.
        items: [{ kind: 'PRODUCT', flavorVariantId: randomUUID(), quantity: 1 }],
      },
    }));
  });

  // (The personal team score's limit went with the endpoint, 2026-10-25.) Tracking by lookup token: 20 per IP.
  it('order tracking by token: 20 per IP per minute', async () => {
    await expectLimitedAt(20, () => ({ method: 'POST', url: '/orders/track', payload: { token: 'C'.repeat(22) } }));
  });
});
