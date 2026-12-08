import type { FastifyInstance } from 'fastify';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { customerAccounts, customers, otpChallenges } from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';
import { consoleOtpAdapter, registerOtpDeliveryAdapter, type OtpDeliveryAdapter } from '../lib/delivery.js';

// Owner, 2026-10-06: a successful sign-in writes several rows (the code spent, the customer, the account, the
// session, the account update). A failure part-way must leave NONE of them — and the same correct code must not be
// usable twice at once.

const PHONES = ['01019990081', '01019990082', '01019990083', '01019990084', '01019990085', '01019990086'];
const AGENT = 'verify-atomic-test-agent';
const sent: Array<{ phone: string; code: string }> = [];
const recorder: OtpDeliveryAdapter = {
  channel: 'CONSOLE',
  async send({ phone, code }) {
    sent.push({ phone, code });
  },
};

describe('a sign-in is all-or-nothing', () => {
  let app: FastifyInstance;
  let previous: OtpDeliveryAdapter | null;

  const requestCode = async (phone: string) => {
    await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone } });
    return [...sent].reverse().find((entry) => entry.phone === phone)!.code;
  };
  const verify = (phone: string, code: string) =>
    app.inject({ method: 'POST', url: '/account/otp/verify', headers: { 'user-agent': AGENT }, payload: { phone, code } });

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    previous = registerOtpDeliveryAdapter(recorder);
  });
  beforeEach(() => resetRateLimits());

  afterAll(async () => {
    await app.db.execute(sql.raw('DROP TRIGGER IF EXISTS verify_atomic_fail ON customer_sessions'));
    await app.db.execute(sql.raw('DROP FUNCTION IF EXISTS verify_atomic_fail()'));
    registerOtpDeliveryAdapter(previous ?? consoleOtpAdapter);
    const rows = await app.db.select({ id: customers.id }).from(customers).where(inArray(customers.phone, PHONES));
    if (rows.length) {
      await app.db.delete(customerAccounts).where(inArray(customerAccounts.customerId, rows.map((row) => row.id)));
      await app.db.delete(customers).where(inArray(customers.id, rows.map((row) => row.id)));
    }
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, PHONES));
    await app.close();
  });

  it('a failure on the session write leaves no spent code, no customer, no account', async () => {
    const phone = PHONES[0]!;
    const code = await requestCode(phone);
    await app.db.execute(
      sql.raw(`CREATE OR REPLACE FUNCTION verify_atomic_fail() RETURNS trigger AS $$
        BEGIN IF NEW.user_agent = '${AGENT}' THEN RAISE EXCEPTION 'injected failure on the session write'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`),
    );
    await app.db.execute(sql.raw('CREATE TRIGGER verify_atomic_fail BEFORE INSERT ON customer_sessions FOR EACH ROW EXECUTE FUNCTION verify_atomic_fail()'));
    try {
      expect((await verify(phone, code)).statusCode).toBe(500);
    } finally {
      await app.db.execute(sql.raw('DROP TRIGGER IF EXISTS verify_atomic_fail ON customer_sessions'));
    }

    const [challenge] = await app.db.select().from(otpChallenges).where(eq(otpChallenges.phone, phone));
    expect(challenge!.consumedAt, 'the code must not be spent by a sign-in that did not happen').toBeNull();
    expect(await app.db.select().from(customers).where(eq(customers.phone, phone))).toHaveLength(0);

    // The customer's code still works once the fault is gone — they did not have to ask for a new one.
    expect((await verify(phone, code)).statusCode).toBe(200);
  });

  it('the same correct code sent twice at once signs in ONCE', async () => {
    const phone = PHONES[1]!;
    const code = await requestCode(phone);
    const [a, b] = await Promise.all([verify(phone, code), verify(phone, code)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 401]);
  });

  it('a wrong code is still COUNTED (kept outside the transaction, so a rollback cannot un-count it)', async () => {
    const phone = PHONES[1]!;
    await requestCode(phone);
    expect((await verify(phone, '000000')).statusCode).toBe(401);
    const [challenge] = await app.db
      .select()
      .from(otpChallenges)
      .where(eq(otpChallenges.phone, phone))
      .orderBy(sql`${otpChallenges.createdAt} desc`)
      .limit(1);
    expect(challenge!.attemptCount).toBe(1);
  });

  // Review #9 (2026-10-07): the transaction above made ACCOUNT_DISABLED roll back the spent code, so a disabled
  // account's code could be replayed until it expired. It must be spent once, like any other.
  it('a disabled account is refused, and its code is SPENT — a replay is "not valid", not another 403', async () => {
    const phone = PHONES[2]!;
    expect((await verify(phone, await requestCode(phone))).statusCode).toBe(200); // creates the account
    const [customer] = await app.db.select().from(customers).where(eq(customers.phone, phone));
    await app.db.update(customerAccounts).set({ isActive: false }).where(eq(customerAccounts.customerId, customer!.id));

    resetRateLimits();
    const code = await requestCode(phone);
    const first = await verify(phone, code);
    expect(first.statusCode).toBe(403);
    expect(first.json().error.code).toBe('ACCOUNT_DISABLED');
    const replay = await verify(phone, code);
    expect(replay.statusCode).toBe(401);
    expect(replay.json().error.code).toBe('OTP_INVALID');
  });


  // Review #6 (2026-10-07): the 5-try limit was read-then-increment, so guesses sent at the same moment all passed
  // the check — up to 10 per code. Ten wrong guesses at once must be exactly five compared and five refused.
  it('ten wrong guesses sent at once: exactly 5 are compared, 5 refused, attempts stop at 5', async () => {
    const phone = PHONES[3]!;
    const code = await requestCode(phone);
    resetRateLimits();
    const wrong = code === '000000' ? '111111' : '000000';
    const results = await Promise.all(Array.from({ length: 10 }, () => verify(phone, wrong)));
    const statuses = results.map((r) => r.statusCode).sort();
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429, 429, 429, 429]);
    const [challenge] = await app.db.select().from(otpChallenges).where(eq(otpChallenges.phone, phone));
    expect(challenge!.attemptCount).toBe(5);
    // And the right code is refused now too: the budget for this code is spent.
    expect((await verify(phone, code)).statusCode).toBe(429);
  });


  // Review #3 (2026-10-07): the verify step defaulted the account's language to English and the page sent none, so
  // every web account was saved as English.
  it('saves the account in the language the sign-in page is showing, Arabic when none is sent', async () => {
    const languageOf = async (phone: string) => {
      const [customer] = await app.db.select().from(customers).where(eq(customers.phone, phone));
      const [account] = await app.db.select().from(customerAccounts).where(eq(customerAccounts.customerId, customer!.id));
      return account!.locale;
    };
    const english = PHONES[4]!;
    const plain = PHONES[5]!;
    const r1 = await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: english, code: await requestCode(english), locale: 'en' } });
    expect(r1.statusCode).toBe(200);
    expect(await languageOf(english)).toBe('en');
    const r2 = await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: plain, code: await requestCode(plain) } });
    expect(r2.statusCode).toBe(200);
    expect(await languageOf(plain)).toBe('ar');
  });

});
