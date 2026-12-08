import {
  EGYPTIAN_MOBILE_REGEX,
  MAX_ADDRESS_LINE_LENGTH,
  MAX_CITY_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_GOVERNORATE_LENGTH,
  MAX_NAME_LENGTH,
  MAX_NOTES_LENGTH,
  NO_DIGITS_REGEX,
  normalizeEgyptianPhone,
} from '@fokak/shared';

// Reuses the same regexes/constants/normalizer the server's Zod schemas are
// built from (packages/shared/src/lib/validation.ts), so the rules
// themselves can't drift between client and server — only the error
// *presentation* (an i18n key, translated by the caller) lives here.
const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type CheckoutErrorKey =
  | 'checkout.errors.nameRequired'
  | 'checkout.errors.nameTooLong'
  | 'checkout.errors.nameDigits'
  | 'checkout.errors.phoneRequired'
  | 'checkout.errors.phoneInvalid'
  | 'checkout.errors.emailTooLong'
  | 'checkout.errors.emailInvalid'
  | 'checkout.errors.addressRequired'
  | 'checkout.errors.addressTooLong'
  | 'checkout.errors.governorateRequired'
  | 'checkout.errors.governorateTooLong'
  | 'checkout.errors.cityTooLong'
  | 'checkout.errors.notesTooLong'
  | 'orderStatus.errors.referenceRequired'
  | 'orderStatus.errors.referenceTooLong';

export type FieldError = CheckoutErrorKey | null;

const MAX_PAYMENT_REFERENCE_LENGTH = 200;

export function validateName(value: string): FieldError {
  const trimmed = value.trim();
  if (!trimmed) return 'checkout.errors.nameRequired';
  if (trimmed.length > MAX_NAME_LENGTH) return 'checkout.errors.nameTooLong';
  if (!NO_DIGITS_REGEX.test(trimmed)) return 'checkout.errors.nameDigits';
  return null;
}

export function validatePhone(value: string): FieldError {
  const trimmed = value.trim();
  if (!trimmed) return 'checkout.errors.phoneRequired';
  if (!EGYPTIAN_MOBILE_REGEX.test(normalizeEgyptianPhone(trimmed))) return 'checkout.errors.phoneInvalid';
  return null;
}

export function validateEmail(value: string): FieldError {
  if (!value.trim()) return null;
  if (value.length > MAX_EMAIL_LENGTH) return 'checkout.errors.emailTooLong';
  if (!EMAIL_FORMAT_REGEX.test(value.trim())) return 'checkout.errors.emailInvalid';
  return null;
}

export function validateAddressLine(value: string): FieldError {
  const trimmed = value.trim();
  if (!trimmed) return 'checkout.errors.addressRequired';
  if (trimmed.length > MAX_ADDRESS_LINE_LENGTH) return 'checkout.errors.addressTooLong';
  return null;
}

/** `delivered`: the governorates we deliver to, once loaded — a value outside it is not a choice (owner, 2026-12-08). */
export function validateGovernorate(value: string, delivered?: readonly string[]): FieldError {
  const trimmed = value.trim();
  if (!trimmed) return 'checkout.errors.governorateRequired';
  if (delivered && delivered.length > 0 && !delivered.some((g) => g.trim().toLowerCase() === trimmed.toLowerCase())) {
    return 'checkout.errors.governorateRequired';
  }
  if (trimmed.length > MAX_GOVERNORATE_LENGTH) return 'checkout.errors.governorateTooLong';
  return null;
}

export function validateCity(value: string): FieldError {
  if (!value.trim()) return null;
  if (value.length > MAX_CITY_LENGTH) return 'checkout.errors.cityTooLong';
  return null;
}

export function validateNotes(value: string): FieldError {
  if (!value.trim()) return null;
  if (value.length > MAX_NOTES_LENGTH) return 'checkout.errors.notesTooLong';
  return null;
}

export function validatePaymentReference(value: string): FieldError {
  const trimmed = value.trim();
  if (!trimmed) return 'orderStatus.errors.referenceRequired';
  if (trimmed.length > MAX_PAYMENT_REFERENCE_LENGTH) return 'orderStatus.errors.referenceTooLong';
  return null;
}
