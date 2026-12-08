import type { FastifyInstance } from 'fastify';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { customerAccounts, customers, otpChallenges } from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';
import { consoleOtpAdapter, registerOtpDeliveryAdapter, type OtpDeliveryAdapter } from '../lib/delivery.js';

// A DOUBLE TAP ON "SIGN IN" (cloud review, 2026-10-09). The same correct code, submitted twice at once. Both requests
// read the same open challenge; if the first signs in and spends the code before the second takes its attempt, the
// second used to be told "Too many attempts. Request a new code." (429) — wrong: nobody guessed anything. It must be
// "not valid" (401), the same answer as any spent code, and the first sign-in must stand.
//
// The order is forced, not hoped for: whichever tap takes its attempt SECOND waits until the other has answered.
const gate = vi.hoisted(() => ({ calls: 0, firstDone: null as Promise<unknown> | null }));
vi.mock('../repository.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../repository.js')>();
  return {
    ...actual,
    claimOtpAttempt: async (...args: Parameters<typeof actual.claimOtpAttempt>) => {
      gate.calls += 1;
      if (gate.calls === 2 && gate.firstDone) await gate.firstDone;
      return actual.claimOtpAttempt(...args);
    },
  };
});

const PHONES = ['01019990071', '01019990072'];
const sent: Array<{ phone: string; code: string }> = [];
const recorder: OtpDeliveryAdapter = {
  channel: 'CONSOLE',
  async send({ phone, code }) {
    sent.push({ phone, code });
  },
};

describe('the same correct code submitted twice at once', () => {
  let app: FastifyInstance;
  let previous: OtpDeliveryAdapter | null;

  const requestCode = async (phone: string) => {
    await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone } });
    return [...sent].reverse().find((entry) => entry.phone === phone)!.code;
  };
  const verify = (phone: string, code: string) => app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone, code } });

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    previous = registerOtpDeliveryAdapter(recorder);
  });
  beforeEach(() => {
    resetRateLimits();
    gate.calls = 0;
    gate.firstDone = null;
  });
  afterAll(async () => {
    registerOtpDeliveryAdapter(previous ?? consoleOtpAdapter);
    const rows = await app.db.select({ id: customers.id }).from(customers).where(inArray(customers.phone, PHONES));
    if (rows.length) {
      await app.db.delete(customerAccounts).where(inArray(customerAccounts.customerId, rows.map((row) => row.id)));
      await app.db.delete(customers).where(inArray(customers.id, rows.map((row) => row.id)));
    }
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, PHONES));
    await app.close();
  });

  it('the second tap, arriving after the first signed in, is told "not valid" — never "too many attempts"', async () => {
    const phone = PHONES[0]!;
    const code = await requestCode(phone);

    const first = Promise.resolve(verify(phone, code));
    const second = Promise.resolve(verify(phone, code));
    gate.firstDone = Promise.race([first, second]);
    const codes = (await Promise.all([first, second])).map((response) => ({
      status: response.statusCode,
      code: response.statusCode === 200 ? null : response.json().error.code,
    }));

    expect(gate.calls, 'both taps reached the attempt check').toBe(2);
    expect(codes.map((entry) => entry.status).sort()).toEqual([200, 401]);
    expect(codes.find((entry) => entry.status !== 200)!.code).toBe('OTP_INVALID');
  });

  it('the attempt limit still answers "too many attempts" when the code was NOT spent', async () => {
    const phone = PHONES[1]!;
    const code = await requestCode(phone);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await verify(phone, wrong)).statusCode).toBe(401);
    const blocked = await verify(phone, code);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('OTP_TOO_MANY_ATTEMPTS');
  });
});
