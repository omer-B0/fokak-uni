// A RANDOM UUID (v4) ON ANY ORIGIN (owner, 2026-12-04). `crypto.randomUUID()` exists only in a SECURE context (https, or
// localhost): on a LAN address or an http staging host it is undefined, and Checkout crashed on render ("crypto.
// randomUUID is not a function") because its order key is made on mount. `crypto.getRandomValues` exists everywhere and
// is just as random, so the fallback builds the same RFC 4122 v4 string from 16 random bytes — the API's `.uuid()` check
// accepts both. Every random id in the web app comes from here.
export function randomUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // RFC 4122 variant
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
