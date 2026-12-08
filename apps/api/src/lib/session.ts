import { createHmac, randomBytes } from 'node:crypto';

// Generic opaque-session crypto primitives, shared by admin auth (decision
// #9) and FOKAK OS Phase D's staff auth — the raw token is only ever held
// by the client's cookie; the server persists HMAC-SHA256(token), never the
// token itself, so a leaked sessions table alone can't be replayed. Keying
// the hash with a server secret (rather than a plain sha256) means a
// stolen sessions table alone can't be used to pre-compute/rainbow-table a
// match against a guessed token, and rotating the secret invalidates every
// outstanding session at once if it's ever compromised.
//
// Only the crypto PRIMITIVES are shared — admin and staff deliberately keep
// separate identity tables, separate cookies, and separate preHandlers (see
// modules/staff/ for why: a booth device's session must be structurally
// incapable of resolving to an admin session, not just policy-checked).
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string, secret: string): string {
  return createHmac('sha256', secret).update(token).digest('hex');
}

export function sessionExpiryFromNow(ttlMs: number): Date {
  return new Date(Date.now() + ttlMs);
}
