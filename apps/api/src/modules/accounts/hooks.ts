import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../../lib/errors.js';
import { readSessionToken } from './lib/session.js';
import { verifyCustomerSessionToken, type AuthenticatedCustomer } from './service.js';

declare module 'fastify' {
  interface FastifyRequest {
    customer?: AuthenticatedCustomer;
  }
}

// A customer session is structurally incapable of satisfying requireAdmin
// or requireStaff: it lives in its own table and is read by its own cookie
// name, exactly the split modules/staff explains at length. A signed-in
// customer has no admin surface at all.
//
// Accepts either transport (accounts/lib/session.ts): the cookie the
// website sends, or the bearer header a native app sends.
export async function requireCustomer(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const carried = readSessionToken(request);
  if (!carried) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  }
  const customer = await verifyCustomerSessionToken(request.server.db, carried.token, request.server.sessionSecret);
  if (!customer) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue');
  }
  request.customer = customer;
}

// For routes that behave the same signed in or not, and only use the
// account to be helpful — checkout, above all. It must NEVER throw:
// decision #7 (revised) says guest checkout is never gated and never made
// the slower path, and a checkout that 401s because a session expired would
// be exactly that.
export async function optionalCustomer(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const carried = readSessionToken(request);
  if (!carried) return;
  try {
    const customer = await verifyCustomerSessionToken(request.server.db, carried.token, request.server.sessionSecret);
    if (customer) request.customer = customer;
  } catch {
    // Swallowed on purpose. A guest must never be blocked by a problem with
    // somebody's stale session.
  }
}
