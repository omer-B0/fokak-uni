import type { FastifyInstance } from 'fastify';
import { AppError } from '../lib/errors.js';

// CORS is an allow-list that only BROWSERS enforce: it stops a foreign page reading a
// response, not the server acting on the request. This is the server-side half, for the
// routes that trust a cookie (admin, staff/POS, and both logins).
//
// A state-changing request that carries an `Origin` header not in CORS_ORIGIN is refused
// with 403. A request with NO `Origin` passes: browsers always send one on a cross-origin
// write, so its absence means a non-browser client (curl, a server-to-server integration,
// the test suite), which CORS and this check were never meant to stop. Public routes
// (checkout, receipts, lookup) are deliberately not covered.
//
// /account/* joined this list when customer accounts landed (2026-09-25): those
// routes trust a cookie too, so a foreign page must not be able to make one act.
//
// DO NOT "tighten" this into requiring an Origin. A native app sends none, and the
// customer session is deliberately readable from `Authorization: Bearer` for exactly
// that client (docs/accounts-foundation-plan.md §3.2). Requiring the header would
// kill every app request at once. A test pins the no-Origin bearer write.
//
// Not a CSRF token, and not machine authentication — see docs/open-items.md.
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const COOKIE_AUTH_PATH = /^\/(admin|staff|pos|account)(\/|$)/;

export async function registerOriginGuard(app: FastifyInstance, allowedOrigins: string[]) {
  const allowed = new Set(allowedOrigins.map((origin) => origin.toLowerCase()));

  app.addHook('onRequest', async (request) => {
    if (!UNSAFE_METHODS.has(request.method)) return;
    const origin = request.headers.origin;
    if (origin === undefined) return;
    const path = request.url.split('?')[0] ?? '';
    if (!COOKIE_AUTH_PATH.test(path)) return;
    // `Origin: null` (sandboxed frames, file://) is present-but-unlisted, so it is refused too.
    if (allowed.has(origin.trim().toLowerCase())) return;
    throw new AppError(403, 'FORBIDDEN_ORIGIN', 'This origin is not allowed to make this request');
  });
}
