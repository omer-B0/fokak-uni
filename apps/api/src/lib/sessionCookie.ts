import type { Env } from '../config/env.js';

// WHETHER A SESSION COOKIE IS `Secure` (owner, 2026-12-01). All three session cookies — admin, booth staff, customer
// account — were hard-coded as always Secure. Browsers refuse to keep a Secure cookie over plain `http` except on
// `localhost`, so local development at the LAN address (http://192.168.1.16:5173, the address `VITE_API_URL` points at)
// could never hold a session: sign-in "worked" and the next request was signed out.
//
// THE RULE: Secure unless the server is EXPLICITLY `development` or `test`. Production — and anything else — is Secure.
//   - Decided ONCE, at startup, from SERVER CONFIGURATION ONLY (`NODE_ENV`, config/env.ts). Never from a request: not
//     the Host, not X-Forwarded-Proto, not the Origin — a client must not be able to talk a server out of Secure.
//   - `lib/__tests__/sessionCookie.test.ts` fails if production is anything but Secure, and if any session cookie in
//     the source sets `secure:` from anything other than `server.sessionCookieSecure`.
export function sessionCookieSecure(nodeEnv: Env['NODE_ENV']): boolean {
  return !(nodeEnv === 'development' || nodeEnv === 'test');
}
