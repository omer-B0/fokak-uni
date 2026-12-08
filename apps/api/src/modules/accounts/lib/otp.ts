import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

// One-time sign-in codes (docs/accounts-foundation-plan.md §5).
//
// The code is the ONLY credential in the customer-facing system — there are
// no passwords anywhere (decision #7, revised) — so it gets password
// treatment: hashed at rest with a server-secret-keyed HMAC, never stored
// in the clear, never logged, and compared in constant time.
//
// HMAC rather than argon2 (which admin passwords and staff PINs use): a
// code lives for five minutes, is one of a million, and is rate limited and
// attempt-capped, so the threat argon2 defends against — offline brute
// force of a long-lived secret — does not apply, while argon2's cost would
// be paid on a public, unauthenticated endpoint that an attacker can call
// at will. The keyed HMAC still means a stolen otp_challenges table alone
// cannot be reversed or rainbow-tabled.

export const OTP_CODE_LENGTH = 6;
export const OTP_TTL_MS = 5 * 60 * 1000;

// How many wrong guesses one challenge tolerates before it is dead. Six
// digits is a million possibilities; five attempts against a five-minute
// window is not a realistic guess, and the cap is per challenge so
// requesting a new code does not reset an attacker's budget (the per-phone
// request limit does that job).
export const OTP_MAX_ATTEMPTS = 5;

// randomInt is CSPRNG-backed and unbiased. Math.random would be neither,
// and this is a credential.
export function generateOtpCode(): string {
  return String(randomInt(0, 10 ** OTP_CODE_LENGTH)).padStart(OTP_CODE_LENGTH, '0');
}

// Keyed on the phone as well as the code, so a hash captured for one number
// cannot be replayed against another.
export function hashOtpCode(phone: string, code: string, secret: string): string {
  return createHmac('sha256', secret).update(`${phone}:${code}`).digest('hex');
}

export function otpCodeMatches(phone: string, code: string, secret: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashOtpCode(phone, code, secret), 'utf-8');
  const stored = Buffer.from(storedHash, 'utf-8');
  if (candidate.length !== stored.length) return false;
  return timingSafeEqual(candidate, stored);
}

export function otpExpiryFromNow(): Date {
  return new Date(Date.now() + OTP_TTL_MS);
}
