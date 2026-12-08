import { ORDER_NUMBER_PREFIX } from '../constants.js';

// --- Field limits, shared by the Zod schemas (server) and the checkout
// form's client-side validation, so the two can never drift. ---
export const MAX_NAME_LENGTH = 120;
export const MAX_EMAIL_LENGTH = 254;
export const MAX_ADDRESS_LINE_LENGTH = 240;
export const MAX_GOVERNORATE_LENGTH = 100;
export const MAX_CITY_LENGTH = 100;
export const MAX_NOTES_LENGTH = 1000;
export const MAX_ORDER_NUMBER_INPUT_LENGTH = 50;

// 11 digits, local format: 01 + operator prefix (0/1/2/5) + 8 digits, e.g.
// 01012345678. This is the CANONICAL stored/compared form — see
// normalizeEgyptianPhone below for turning free-form input into this shape.
// Mirrored as a Postgres CHECK constraint on orders.customer_phone
// (apps/api/src/db/schema/orders.ts) so this can't recur even if some
// future write path bypasses the Zod schema built from this regex.
export const EGYPTIAN_MOBILE_REGEX = /^01[0125][0-9]{8}$/;

// Rejects ASCII digits (0-9) and Arabic-Indic digits (٠-٩) — a name field
// should never contain either in this bilingual app.
export const NO_DIGITS_REGEX = /^[^\d٠-٩]+$/u;

// Turns free-form phone input into the canonical local Egyptian mobile
// form, tolerating spaces/dashes/parens and a +20 or 0020 international
// prefix. Does NOT validate — pair with EGYPTIAN_MOBILE_REGEX for that.
// Examples: "+20 101 234 5678" -> "01012345678"; "0020 101 234 5678" ->
// "01012345678"; "01012345678" -> "01012345678" (already canonical).
export function normalizeEgyptianPhone(input: string): string {
  let digits = input.replace(/[^\d]/g, '');
  if (digits.startsWith('0020')) {
    digits = digits.slice(4);
  } else if (digits.startsWith('20') && digits.length === 12) {
    digits = digits.slice(2);
  }
  if (digits.length === 10 && /^1[0125]/.test(digits)) {
    digits = `0${digits}`;
  }
  return digits;
}

// Turns free-form order-number input into the canonical "FOKAK-000015"
// form, tolerating a missing/mis-cased prefix and missing/extra leading
// zeros. Examples: "15", "000015", "fokak-000015", "FOKAK-000015" all
// normalize to "FOKAK-000015". Non-numeric input passes through
// untouched (trimmed) so it simply fails to match any real order rather
// than being coerced into something misleading.
export function normalizeOrderNumberInput(input: string): string {
  const trimmed = input.trim();
  const digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return trimmed;
  const numeric = String(Number(digits));
  return `${ORDER_NUMBER_PREFIX}${numeric.padStart(6, '0')}`;
}
