import type { FastifyInstance } from 'fastify';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';
import { customerAccounts, customerAddresses, customers, otpChallenges } from '../../../db/schema/index.js';
import {
  activeOtpChannel,
  consoleOtpAdapter,
  otpDeliveryWorks,
  otpIsConsoleOnly,
  registerOtpDeliveryAdapter,
  unregisterOtpDeliveryAdapter,
  type OtpDeliveryAdapter,
} from '../lib/delivery.js';
import { OTP_MAX_ATTEMPTS } from '../lib/otp.js';
import { SESSION_COOKIE_NAME } from '../lib/session.js';

// Customer accounts — sign-in by phone and a one-time code (decision #7,
// revised 2026-09-25). No passwords anywhere.
//
// The code is never returned by the API, never logged outside the delivery
// adapter, and stored only as a keyed hash, so the test installs a
// RECORDING adapter in place of CONSOLE. That is the registry's documented
// extension point, not a back door opened for the tests.

const sent: { phone: string; code: string }[] = [];
const recorder: OtpDeliveryAdapter = {
  channel: 'CONSOLE',
  async send({ phone, code }) {
    sent.push({ phone, code });
  },
};

// A phone that no other test file uses, in the canonical 11-digit form.
const PHONE = '01019990001';
const OTHER_PHONE = '01019990002';

describe('customer accounts: OTP sign-in and sessions', () => {
  let app: FastifyInstance;
  let previousAdapter: OtpDeliveryAdapter | null;

  const requestCode = (phone: string, extra: Record<string, unknown> = {}) =>
    app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone, ...extra } });

  const latestCodeFor = (phone: string) => [...sent].reverse().find((entry) => entry.phone === phone)?.code;

  const signIn = async (phone: string, headers: Record<string, string> = {}) => {
    await requestCode(phone);
    const code = latestCodeFor(phone)!;
    return app.inject({ method: 'POST', url: '/account/otp/verify', headers, payload: { phone, code } });
  };

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    previousAdapter = registerOtpDeliveryAdapter(recorder);
  });

  afterAll(async () => {
    registerOtpDeliveryAdapter(previousAdapter ?? consoleOtpAdapter);
    const rows = await app.db.select({ id: customers.id }).from(customers).where(inArray(customers.phone, [PHONE, OTHER_PHONE]));
    const ids = rows.map((row) => row.id);
    if (ids.length > 0) {
      await app.db.delete(customerAccounts).where(inArray(customerAccounts.customerId, ids));
      await app.db.delete(customers).where(inArray(customers.id, ids));
    }
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, [PHONE, OTHER_PHONE]));
    await app.close();
  });

  beforeEach(async () => {
    resetRateLimits();
    sent.length = 0;
    // The daily caps are counted in the database, so leftover challenges
    // from an earlier case would exhaust them.
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, [PHONE, OTHER_PHONE]));
  });

  it('requesting a code answers the same for a number with an account and one without', async () => {
    const first = await requestCode(PHONE);
    expect(first.statusCode).toBe(202);
    expect(first.json()).toEqual({ status: 'sent' });

    // Now give that number an account, and ask again.
    const code = latestCodeFor(PHONE)!;
    await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: PHONE, code } });

    const second = await requestCode(PHONE);
    expect(second.statusCode).toBe(first.statusCode);
    expect(second.json()).toEqual(first.json());
    // Nothing in the response distinguishes the two — that is the point.
  });

  it('never puts the code in the response, and stores only a hash', async () => {
    await requestCode(PHONE);
    const code = latestCodeFor(PHONE)!;
    const response = await requestCode(PHONE);
    expect(response.body).not.toContain(code);

    const [row] = await app.db.select().from(otpChallenges).where(eq(otpChallenges.phone, PHONE)).limit(1);
    expect(row).toBeDefined();
    expect(row!.codeHash).not.toContain(code);
    expect(row!.codeHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('normalises the phone, so +20 and 0… are ONE account, not two', async () => {
    const first = await signIn(PHONE);
    expect(first.statusCode).toBe(200);

    resetRateLimits();
    await app.db.delete(otpChallenges).where(eq(otpChallenges.phone, PHONE));
    await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: '+20 101 999 0001' } });
    const code = latestCodeFor(PHONE)!;
    const second = await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: '+20 101 999 0001', code } });

    expect(second.statusCode).toBe(200);
    expect(second.json().accountId).toBe(first.json().accountId);
  });

  it('a wrong code is refused, counted, and dead after the attempt cap', async () => {
    await requestCode(PHONE);
    const real = latestCodeFor(PHONE)!;
    const wrong = real === '000000' ? '111111' : '000000';

    for (let i = 0; i < OTP_MAX_ATTEMPTS; i += 1) {
      const response = await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: PHONE, code: wrong } });
      expect(response.statusCode, `attempt ${i + 1}`).toBe(401);
      expect(response.json().error.code).toBe('OTP_INVALID');
    }

    // The cap kills the challenge even for the RIGHT code — otherwise the
    // attempt limit would be a speed bump, not a limit.
    const afterCap = await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: PHONE, code: real } });
    expect(afterCap.statusCode).toBe(429);
    expect(afterCap.json().error.code).toBe('OTP_TOO_MANY_ATTEMPTS');
  });

  it('a code cannot be used twice', async () => {
    await requestCode(PHONE);
    const code = latestCodeFor(PHONE)!;
    expect((await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: PHONE, code } })).statusCode).toBe(200);
    const replay = await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: PHONE, code } });
    expect(replay.statusCode).toBe(401);
  });

  it('a code issued for one number does not work for another', async () => {
    await requestCode(PHONE);
    const code = latestCodeFor(PHONE)!;
    await requestCode(OTHER_PHONE);
    const response = await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: OTHER_PHONE, code } });
    expect(response.statusCode).toBe(401);
  });

  it('throttles repeated code requests for one number', async () => {
    let throttled = false;
    for (let i = 0; i < 12 && !throttled; i += 1) {
      const response = await requestCode(PHONE);
      if (response.statusCode === 429) throttled = true;
    }
    expect(throttled, 'otp/request must throttle — this endpoint costs real money per call').toBe(true);
  });

  // --- the two transports (docs/accounts-foundation-plan.md §3.1) ---

  it('a browser gets an HttpOnly cookie and NO token in the body', async () => {
    const response = await signIn(PHONE);
    expect(response.statusCode).toBe(200);
    const cookie = String(response.headers['set-cookie']);
    expect(cookie).toContain(SESSION_COOKIE_NAME);
    expect(cookie).toContain('HttpOnly');
    expect(response.json().token).toBeUndefined();
  });

  it('an app gets a bearer token and NO cookie, and the same session works on both', async () => {
    const response = await signIn(PHONE, { 'x-fokak-client': 'app' });
    expect(response.statusCode).toBe(200);
    const token = response.json().token;
    expect(typeof token).toBe('string');
    expect(response.headers['set-cookie']).toBeUndefined();

    const me = await app.inject({ method: 'GET', url: '/account/me', headers: { authorization: `Bearer ${token}` } });
    expect(me.statusCode).toBe(200);
    expect(me.json().phone).toBe(PHONE);
  });

  it('a bearer-authenticated WRITE with NO Origin succeeds — the app path the origin guard must never close', async () => {
    const signedIn = await signIn(PHONE, { 'x-fokak-client': 'app' });
    const token = signedIn.json().token as string;
    const response = await app.inject({
      method: 'POST',
      url: '/account/addresses',
      headers: { authorization: `Bearer ${token}` },
      payload: { addressLine: '1 Test Street', governorate: 'Cairo' },
    });
    expect(response.statusCode, 'a native app sends no Origin header').toBe(201);
  });

  it('a write from a foreign origin is refused', async () => {
    const signedIn = await signIn(PHONE);
    const cookie = String(signedIn.headers['set-cookie']).split(';')[0]!;
    const response = await app.inject({
      method: 'POST',
      url: '/account/addresses',
      headers: { cookie, origin: 'https://not-fokak.example' },
      payload: { addressLine: '1 Test Street', governorate: 'Cairo' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('signing out kills the session', async () => {
    const signedIn = await signIn(PHONE);
    const cookie = String(signedIn.headers['set-cookie']).split(';')[0]!;
    expect((await app.inject({ method: 'GET', url: '/account/me', headers: { cookie } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/account/signout', headers: { cookie } })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/account/me', headers: { cookie } })).statusCode).toBe(401);
  });

  it('every /account route refuses an unauthenticated caller', async () => {
    for (const [method, url] of [
      ['GET', '/account/me'],
      ['GET', '/account/orders'],
      ['GET', '/account/addresses'],
      ['POST', '/account/signout'],
    ] as const) {
      const response = await app.inject({ method, url });
      expect(response.statusCode, `${method} ${url}`).toBe(401);
    }
  });

  // --- saved addresses ---

  it('saves addresses, makes the first one the default, and never leaks another account’s', async () => {
    const mine = await signIn(PHONE);
    const myCookie = String(mine.headers['set-cookie']).split(';')[0]!;
    // An earlier case in this file already saved one, so start from empty.
    await app.db.delete(customerAddresses).where(eq(customerAddresses.accountId, mine.json().accountId));
    const created = await app.inject({
      method: 'POST',
      url: '/account/addresses',
      headers: { cookie: myCookie },
      payload: { addressLine: '5 Cookie Lane', governorate: 'Giza', label: 'Home' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().isDefault, 'the first saved address must be the default, or checkout has nothing to prefill').toBe(true);

    resetRateLimits();
    const theirs = await signIn(OTHER_PHONE);
    const theirCookie = String(theirs.headers['set-cookie']).split(';')[0]!;
    const theirList = await app.inject({ method: 'GET', url: '/account/addresses', headers: { cookie: theirCookie } });
    expect(theirList.json().items).toHaveLength(0);

    const steal = await app.inject({
      method: 'PATCH',
      url: `/account/addresses/${created.json().id}`,
      headers: { cookie: theirCookie },
      payload: { addressLine: 'changed' },
    });
    expect(steal.statusCode, 'ownership is checked against the session, not the id in the URL').toBe(404);
  });
});

// The channel the route actually uses. It used to be hardcoded to 'CONSOLE', which was right while
// that was the only adapter and would have been a silent disaster the day an SMS provider was
// configured: credentials set, adapter registered, and every customer still waiting for a message
// nobody sent.
describe('OTP delivery picks the best REGISTERED channel', () => {
  it('falls back to CONSOLE when nothing real is registered — and sends nothing', () => {
    expect(activeOtpChannel()).toBe('CONSOLE');
    expect(otpIsConsoleOnly()).toBe(true);
  });

  it('prefers WhatsApp the moment its adapter is registered, with no route change', () => {
    const whatsapp: OtpDeliveryAdapter = { channel: 'WHATSAPP', async send() {} };
    registerOtpDeliveryAdapter(whatsapp);
    try {
      expect(activeOtpChannel()).toBe('WHATSAPP');
      expect(otpIsConsoleOnly()).toBe(false);
    } finally {
      // Leave the registry as it was — other files in this suite rely on CONSOLE.
      unregisterOtpDeliveryAdapter('WHATSAPP');
    }
    expect(activeOtpChannel()).toBe('CONSOLE');
  });
});

// SIGN-IN IS HIDDEN RATHER THAN SILENTLY BROKEN (2026-10-02).
//
// Before this, POST /account/otp/request answered 202 whatever was configured. With only the CONSOLE
// adapter that meant the code went to a server log and nowhere else: the customer was told a code was
// on its way and waited for a message nobody sent, with no error to act on. One predicate now decides
// it in both places — the storefront hides sign-in on GET /settings/public's `accountsAvailable`, and
// this route refuses — so the two can never disagree.
describe('whether sign-in can deliver a code at all', () => {
  it('with the switch OFF: false on a PRODUCTION server, true in development (CONSOLE)', () => {
    expect(otpIsConsoleOnly()).toBe(true);
    expect(otpDeliveryWorks(true, false)).toBe(false);
    // CONSOLE logs to the developer's own terminal, so the loop genuinely works locally.
    expect(otpDeliveryWorks(false, false)).toBe(true);
  });

  it('with the switch OFF, even a registered real adapter does not offer sign-in in production', () => {
    const whatsapp: OtpDeliveryAdapter = { channel: 'WHATSAPP', async send() {} };
    registerOtpDeliveryAdapter(whatsapp);
    try {
      expect(otpDeliveryWorks(true, false)).toBe(false);
      // ON, with a real adapter (which env.ts guarantees at boot): offered.
      expect(otpDeliveryWorks(true, true)).toBe(true);
    } finally {
      unregisterOtpDeliveryAdapter('WHATSAPP');
    }
    // ON but only CONSOLE (cannot happen past boot — belt and braces): not offered.
    expect(otpDeliveryWorks(true, true)).toBe(false);
  });

  // The real server, built as production would build it: the storefront is told sign-in is off, and
  // a direct call is refused out loud instead of accepted and dropped.
  describe('on a production-configured server with no delivery channel', () => {
    let prodApp: FastifyInstance;
    let previous: OtpDeliveryAdapter | null;

    beforeAll(async () => {
      // A small pool on purpose: this is a SECOND app in a suite already sized for one per file.
      prodApp = await buildApp(
        loadEnv({
          ...process.env,
          NODE_ENV: 'production',
          // A small pool: this is a SECOND app in a suite already sized for one per file.
          DB_POOL_MAX: '2',
          // NODE_ENV=production makes env.ts refuse the .env.example placeholder secret, which is
          // the point of that guard. A throwaway value of the right shape, used by nothing.
          SESSION_SECRET: '0'.repeat(64),
        }),
      );
      // The outer describe has a recording adapter installed on the CONSOLE channel; either way the
      // active channel is CONSOLE, which is the state being tested.
      previous = null;
    });

    afterAll(async () => {
      if (previous) registerOtpDeliveryAdapter(previous);
      await prodApp?.close();
    });

    it('tells the storefront that sign-in is unavailable', async () => {
      const response = await prodApp.inject({ method: 'GET', url: '/settings/public' });
      expect(response.statusCode).toBe(200);
      expect(response.json().accountsAvailable).toBe(false);
    });

    it('refuses the code request with 503 rather than a 202 nobody can act on', async () => {
      const response = await prodApp.inject({
        method: 'POST',
        url: '/account/otp/request',
        payload: { phone: '01019990009' },
      });
      expect(response.statusCode).toBe(503);
      expect(response.json().error.code).toBe('OTP_DELIVERY_UNAVAILABLE');
    });

    it('refuses identically for a number that HAS an account — never an oracle', async () => {
      const known = await prodApp.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: PHONE } });
      const unknown = await prodApp.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: '01019990008' } });
      expect(known.statusCode).toBe(503);
      expect(known.json()).toEqual(unknown.json());
    });
  });
});
