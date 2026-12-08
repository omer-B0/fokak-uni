import { LOOKUP_TOKEN_REGEX } from '@fokak/shared';

// THE CUSTOMER'S TRACKING LINK (owner, 2026-10-25). The lookup token rides AFTER '#': a browser never sends that part to
// any server, so the token never lands in a request log — not Cloudflare's, not Railway's. The page reads it from
// location.hash and sends it to the API in a POST body.
export function trackingUrl(token: string): string {
  return `${window.location.origin}/orders/track#${token}`;
}

/** The token from whatever the customer pastes: the whole link, '#token', or the bare 22-character code. */
export function parseTrackingInput(input: string): string | null {
  const raw = input.trim();
  const candidate = raw.includes('#') ? raw.slice(raw.lastIndexOf('#') + 1) : raw;
  const token = candidate.trim();
  return LOOKUP_TOKEN_REGEX.test(token) ? token : null;
}

/**
 * Did the customer type their ORDER NUMBER instead of the tracking link? (owner, 2026-12-02; widened 2026-12-08.) Returns
 * the full number (`FOKAK-000041`) so the page can SAY it is their order number and where their tracking link is; null
 * for anything else.
 *
 * Recognised: bare digits or `#41` on their own; and `FOKAK-000041` ANYWHERE in what was pasted — with words around it
 * ("Order FOKAK-000041", "رقم الطلب: FOKAK-000041"), any dash or none, a trailing full stop, Arabic-Indic digits, extra
 * leading zeros. On 2026-12-08 the owner pasted an order number and got the generic "not a tracking link" error: the
 * old pattern accepted only the number on its own with an ASCII hyphen.
 *
 * It NEVER opens an order: nothing is looked up by order number, with or without a phone (owner, 2026-10-25 — the numbers
 * are sequential, so anyone could count from FOKAK-000001 and read every customer's details). This only chooses the
 * message.
 */
export function orderNumberFromInput(input: string): string | null {
  const text = input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g, '-');
  const named = /(?:^|[^a-z0-9])fokak\s*-?\s*#?\s*(\d{1,9})(?!\d)/i.exec(text);
  const bare = named ? null : /^\s*#?\s*(\d{1,6})\s*\.?\s*$/.exec(text);
  const digits = (named ?? bare)?.[1]?.replace(/^0+/, '');
  return digits && digits.length <= 6 ? `FOKAK-${digits.padStart(6, '0')}` : null;
}
