import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { orderSummarySchema } from '@fokak/shared';
import { withoutQuery } from '../../lib/logSafeUrl.js';
import { activeOtpChannel, otpDeliveryWorks, OtpSendError } from './lib/delivery.js';
import { hashIp } from './lib/ipHash.js';
import { AppError } from '../../lib/errors.js';
import { optionalCustomer, requireCustomer } from './hooks.js';
import { readSessionToken, SESSION_COOKIE_NAME, SESSION_TTL_MS } from './lib/session.js';
import {
  accountMeSchema,
  createAddressSchema,
  deleteAddressSchema,
  listAddressesSchema,
  requestOtpSchema,
  updateAddressSchema,
  verifyOtpSchema,
} from './schemas.js';
import {
  createAccountAddress,
  deleteAccountAddress,
  getAccountOverview,
  listAccountAddresses,
  listAccountOrders,
  requestOtp,
  signOutCustomer,
  updateAccountAddress,
  verifyOtp,
} from './service.js';

// Customer accounts (decision #7, revised 2026-09-25). Optional, always:
// nothing here gates checkout, and no route on the storefront requires a
// session to buy anything.
//
// Every route accepts EITHER transport — the website's HttpOnly cookie or a
// native app's `Authorization: Bearer` (accounts/lib/session.ts §3.1).
export async function registerAccountRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  // 202, not 200 with a body: "we have accepted this and will send
  // something" is the honest description, and there is deliberately nothing
  // to report back — see the oracle note in service.ts.
  server.post('/account/otp/request', { schema: requestOtpSchema }, async (request, reply) => {
    // REFUSED OUT LOUD RATHER THAN ACCEPTED AND DROPPED. With no real delivery channel the only
    // honest answer is that this cannot be done — the 202 below would otherwise promise a code that
    // is written to a server log and nowhere else, which is the single worst failure shape here: a
    // customer with no error to act on, waiting.
    //
    // It is NOT an oracle: the refusal is identical for every phone number, known or not, because it
    // is decided before the number is looked at. The storefront hides sign-in on the same predicate
    // (GET /settings/public's `accountsAvailable`), so reaching this at all means a direct call.
    if (!otpDeliveryWorks(request.server.isProduction, request.server.otpSignInEnabled)) {
      throw new AppError(503, 'OTP_DELIVERY_UNAVAILABLE', 'Sign-in is unavailable: no one-time-code delivery channel is configured.');
    }
    try {
      await requestOtp(
        request.server.db,
        {
          phone: request.body.phone,
          // The best REGISTERED channel, never a client input — letting a caller pick one would let
          // them pick the one that logs the code. With no provider credentials set this resolves to
          // CONSOLE and nothing is sent to a real phone; with them set it resolves to WhatsApp and this
          // route does not change.
          channel: activeOtpChannel(),
          // The sign-in page sends the language it is showing. Arabic when absent: FOKAK's default (orders.locale).
          locale: request.body.locale ?? 'ar',
          deviceId: request.body.deviceId ?? null,
          ip: request.ip,
          // Stored and counted as a salted hash, never the address (accounts/lib/ipHash.ts).
          ipHash: hashIp(request.ip, request.server.otpIpSalt),
          logger: request.log,
        },
        request.server.sessionSecret,
      );
    } catch (error) {
      // THE SILENT FAILURE, CLOSED (2026-10-05). A provider that refused or never answered used to look
      // like success to the customer. Now it goes to the error channel (it pages someone) AND the
      // customer gets an error they can act on, on the phone step, instead of a code screen for a
      // code that is not coming. The response names no number and no provider detail.
      if (error instanceof OtpSendError) {
        // REFUSED is about one recipient (no WhatsApp on that number, a rate limit) and any anonymous caller can cause
        // it at will, so it is logged, never paged (review #7, 2026-10-07) — otherwise a script requesting codes for
        // numbers without WhatsApp floods the alert channel and buries the real ones. MISCONFIGURED and UNREACHABLE
        // are our setup or the provider being down: those page.
        if (error.kind === 'REFUSED') {
          request.log.warn({ err: error, channel: error.channel, kind: error.kind }, 'OTP send refused by the provider for this recipient');
        } else {
          request.log.error({ err: error, channel: error.channel, kind: error.kind }, 'OTP send failed');
          request.server.reportError(error, { url: withoutQuery(request.url), method: request.method, channel: error.channel, kind: error.kind });
        }
        // `reason` lets the page say the TRUE thing: our setup, this number, or the provider not answering —
        // never "check your connection" when the customer's connection was fine.
        throw new AppError(502, 'OTP_SEND_FAILED', 'We could not send your code.', { reason: error.kind });
      }
      throw error;
    }
    reply.status(202);
    return { status: 'sent' as const };
  });

  server.post('/account/otp/verify', { schema: verifyOtpSchema }, async (request, reply) => {
    // Which transport asked decides which transport is answered. A browser
    // gets a cookie and no token in the body; an app gets the token and no
    // cookie it cannot read.
    const wantsBearer = Boolean(request.headers.authorization) || request.headers['x-fokak-client'] === 'app';

    const { customer, token, expiresAt } = await verifyOtp(
      request.server.db,
      {
        phone: request.body.phone,
        code: request.body.code,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
        kind: wantsBearer ? 'APP' : 'WEB',
      },
      request.server.sessionSecret,
      // The language on screen (the sign-in page sends it). Arabic when absent — FOKAK's default, the same as the code
      // request (review #3, 2026-10-07: this said 'en', and the page sent nothing, so every web account became English).
      request.body.locale ?? 'ar',
    );

    if (wantsBearer) {
      return { ...customer, token, expiresAt: expiresAt.toISOString() };
    }

    // HttpOnly so no script on the page can read it; SameSite=Lax hardcoded,
    // the same as admin and staff since the real domain landed (Phase 7).
    reply.setCookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      // Secure everywhere but explicit development/test — server config only (lib/sessionCookie.ts).
      secure: request.server.sessionCookieSecure,
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
      maxAge: SESSION_TTL_MS / 1000,
    });
    return customer;
  });

  server.post('/account/signout', { preHandler: requireCustomer }, async (request, reply) => {
    const carried = readSessionToken(request);
    if (carried) {
      await signOutCustomer(request.server.db, carried.token, request.server.sessionSecret);
    }
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/', sameSite: 'lax', secure: request.server.sessionCookieSecure });
    reply.status(204);
  });

  server.get('/account/me', { schema: accountMeSchema, preHandler: requireCustomer }, async (request) =>
    getAccountOverview(request.server.db, request.customer!),
  );

  // The same OrderSummary shape /orders/lookup returns — one component
  // renders both, and a signed-in customer sees what a guest sees.
  server.get(
    '/account/orders',
    { schema: { response: { 200: z.object({ items: z.array(orderSummarySchema) }) } }, preHandler: requireCustomer },
    async (request) => ({ items: await listAccountOrders(request.server.db, request.customer!) }),
  );

  server.get('/account/addresses', { schema: listAddressesSchema, preHandler: requireCustomer }, async (request) => ({
    items: await listAccountAddresses(request.server.db, request.customer!),
  }));

  server.post('/account/addresses', { schema: createAddressSchema, preHandler: requireCustomer }, async (request, reply) => {
    const row = await createAccountAddress(request.server.db, request.customer!, {
      label: request.body.label ?? null,
      addressLine: request.body.addressLine,
      governorate: request.body.governorate,
      city: request.body.city ?? null,
      isDefault: request.body.isDefault ?? false,
      pin: request.body.pin ?? null,
    });
    reply.status(201);
    return row;
  });

  server.patch('/account/addresses/:id', { schema: updateAddressSchema, preHandler: requireCustomer }, async (request) =>
    updateAccountAddress(request.server.db, request.customer!, request.params.id, {
      ...(request.body.label !== undefined ? { label: request.body.label ?? null } : {}),
      ...(request.body.addressLine !== undefined ? { addressLine: request.body.addressLine } : {}),
      ...(request.body.governorate !== undefined ? { governorate: request.body.governorate } : {}),
      ...(request.body.city !== undefined ? { city: request.body.city ?? null } : {}),
      ...(request.body.isDefault !== undefined ? { isDefault: request.body.isDefault } : {}),
      ...(request.body.pin !== undefined ? { pin: request.body.pin ?? null } : {}),
    }),
  );

  server.delete('/account/addresses/:id', { schema: deleteAddressSchema, preHandler: requireCustomer }, async (request, reply) => {
    await deleteAccountAddress(request.server.db, request.customer!, request.params.id);
    reply.status(204);
  });
}

// Re-exported so app.ts and the checkout route can attach an optional
// session without importing the hooks file directly.
export { optionalCustomer };
