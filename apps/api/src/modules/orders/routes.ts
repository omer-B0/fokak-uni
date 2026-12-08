import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/errors.js';
import { checkRateLimit } from '../../lib/rateLimit.js';
import {
  createOrder,
  getReceiptByIdentifier,
  getTeamScore,
  quoteCart,
  submitPaymentProofByToken,
  trackOrder,
} from './service.js';
import {
  createOrderSchema,
  quoteCartSchema,
  receiptSchema,
  teamScoreSchema,
  trackOrderSchema,
  trackPaymentProofSchema,
} from './schemas.js';

// Generous but bounded: the checkout page re-quotes on every keystroke in
// the governorate field (no client-side debounce), so this needs headroom
// for legitimate typing while still stopping a scripted flood.
const QUOTE_MAX_PER_MINUTE = 60;
// Real orders are far rarer than quotes for a legitimate customer.
const CREATE_ORDER_MAX_PER_MINUTE = 20;
// Tracking an order by its token: a customer refreshes a few times a visit (the confirmation page polls every 30 s).
const TRACK_MAX_PER_MINUTE = 20;
const RATE_LIMIT_WINDOW_MS = 60_000;

export async function registerOrderRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.post('/checkout/quote', { schema: quoteCartSchema }, async (request) => {
    if (!checkRateLimit(`quote:ip:${request.ip}`, QUOTE_MAX_PER_MINUTE, RATE_LIMIT_WINDOW_MS)) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.');
    }
    return quoteCart(request.server.db, request.body);
  });

  server.post(
    '/orders',
    { schema: createOrderSchema },
    async (request, reply) => {
      if (!checkRateLimit(`create-order:ip:${request.ip}`, CREATE_ORDER_MAX_PER_MINUTE, RATE_LIMIT_WINDOW_MS)) {
        throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.');
      }
      const order = await createOrder(request.server.db, request.body);
      reply.status(201);
      return order;
    },
  );

  // THE GUEST'S KEY: the lookup token (2026-10-25). Limited per IP — tracking is a few requests a visit; this stops a
  // scripted sweep (a token is 128 random bits, so a sweep cannot succeed, but it should not even be cheap to try).
  server.post('/orders/track', { schema: trackOrderSchema }, async (request) => {
    if (!checkRateLimit(`track:ip:${request.ip}`, TRACK_MAX_PER_MINUTE, RATE_LIMIT_WINDOW_MS)) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.');
    }
    const order = await trackOrder(request.server.db, request.body.token);
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }
    return order;
  });

  server.post('/orders/track/payment-proof', { schema: trackPaymentProofSchema }, async (request) => {
    return submitPaymentProofByToken(request.server.db, request.body.token, request.body.reference, request.ip);
  });

  // (The order-number + phone forms — POST /orders/lookup and POST /orders/:orderNumber/payment-proof — were REMOVED on
  // 2026-10-25: numbers count up, so with someone's phone number anyone could step through every order. Orders placed
  // before the token existed have no online lookup, by the owner's decision.)

  // FOKAK OS Phase E — the booth receipt QR target. Public on purpose (see
  // getReceiptByIdentifier's comment for why this is safe for BOOTH-channel
  // orders specifically).
  server.get('/orders/receipt/:identifier', { schema: receiptSchema }, async (request) => {
    const order = await getReceiptByIdentifier(request.server.db, request.params.identifier);
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }
    return order;
  });

  // Team Cookie vs Team Brownie (post-Phase-8 redesign) — see
  // service.ts's getTeamScore for the "never fabricate" data rules.
  server.get('/orders/team-score', { schema: teamScoreSchema }, async (request) => {
    return getTeamScore(request.server.db);
  });

  // (The personal team score — POST /orders/team-score/personal — was REMOVED on 2026-10-25: it told anyone, for any
  // phone number, whether it had ordered and how much. It returns behind sign-in when accounts launch.)
}
