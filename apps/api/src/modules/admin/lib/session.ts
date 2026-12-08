import { generateSessionToken, hashSessionToken, sessionExpiryFromNow as genericSessionExpiryFromNow } from '../../../lib/session.js';

export const SESSION_COOKIE_NAME = 'fokak_admin_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (decision #9)

// Crypto primitives moved to lib/session.ts (FOKAK OS Phase D, shared with
// staff auth) — re-exported here unchanged so every existing call site in
// this module keeps working without modification.
export { generateSessionToken, hashSessionToken };

export function sessionExpiryFromNow(): Date {
  return genericSessionExpiryFromNow(SESSION_TTL_MS);
}
