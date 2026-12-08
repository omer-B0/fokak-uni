import { createHmac } from 'node:crypto';

// THE REQUESTING IP, AS A SALTED HASH — never the address (owner, 2026-10-09). HMAC-SHA256 keyed by OTP_IP_SALT (env,
// never committed). Deterministic, so the per-IP daily cap counts exactly as it would with the address; one-way, so
// what is stored cannot be turned back into an address without the salt.
export function hashIp(ip: string, salt: string): string {
  return createHmac('sha256', salt).update(`otp-ip:${ip}`).digest('hex');
}

/** The salt in use: OTP_IP_SALT, or — if it is unset — a stand-in derived from SESSION_SECRET (also env-only). */
export function resolveIpSalt(otpIpSalt: string | undefined, sessionSecret: string): { salt: string; fromEnv: boolean } {
  if (otpIpSalt) return { salt: otpIpSalt, fromEnv: true };
  return { salt: createHmac('sha256', sessionSecret).update('fokak:otp-ip-salt').digest('hex'), fromEnv: false };
}
