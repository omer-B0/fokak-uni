import type { FastifyRequest } from 'fastify';
import {
  generateSessionToken,
  hashSessionToken,
  sessionExpiryFromNow as genericSessionExpiryFromNow,
} from '../../../lib/session.js';

export const SESSION_COOKIE_NAME = 'fokak_customer_session';

// 90 days, sliding (docs/accounts-foundation-plan.md §8.2). A bakery, not a
// bank: the account holds an order history and a saved address, and being
// signed out every week is the kind of friction that makes people check out
// as a guest forever. Deliberately much longer than admin's 7 days and
// staff's 16 hours, both of which guard real privileges.
export const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;

// Refresh the expiry at most once a day. Sliding without a floor would mean
// an UPDATE on every authenticated request.
export const SESSION_SLIDE_AFTER_MS = 24 * 60 * 60 * 1000;

export { generateSessionToken, hashSessionToken };

export function sessionExpiryFromNow(): Date {
  return genericSessionExpiryFromNow(SESSION_TTL_MS);
}

export type SessionTransport = 'WEB' | 'APP';

// ONE session, TWO transports (docs/accounts-foundation-plan.md §3.1).
//
// The website carries the token in an HttpOnly cookie, exactly as admin and
// POS do. A native app cannot use one, so it carries the SAME token in
// `Authorization: Bearer`. Verification does not branch: both end in one
// HMAC lookup in customer_sessions.
//
// The bearer header is read FIRST. If an app ever runs inside a webview
// that also happens to hold a cookie, the explicit header is the one it
// meant. `kind` is recorded for a future "signed in on…" screen and is
// never a permission.
//
// This is the whole cost of being app-ready, and it is paid here, now.
// Retrofitting it would mean a second auth path, a second set of tests, and
// a migration to tell the two kinds of session apart.
export function readSessionToken(request: FastifyRequest): { token: string; kind: SessionTransport } | null {
  const header = request.headers.authorization;
  if (header) {
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (match?.[1]) return { token: match[1].trim(), kind: 'APP' };
  }
  const cookie = request.cookies[SESSION_COOKIE_NAME];
  if (cookie) return { token: cookie, kind: 'WEB' };
  return null;
}
