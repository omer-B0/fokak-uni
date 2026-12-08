import { generateSessionToken, hashSessionToken, sessionExpiryFromNow as genericSessionExpiryFromNow } from '../../../lib/session.js';

export const SESSION_COOKIE_NAME = 'fokak_staff_session';
// A work shift, not admin's 7 days (decision #9) — a shared booth device
// shouldn't stay logged in as one staff member indefinitely. 16 hours
// comfortably covers a long shift with some slack; deliberately shorter
// than admin's TTL, not copied from it.
export const SESSION_TTL_MS = 16 * 60 * 60 * 1000;

export { generateSessionToken, hashSessionToken };

export function sessionExpiryFromNow(): Date {
  return genericSessionExpiryFromNow(SESSION_TTL_MS);
}
