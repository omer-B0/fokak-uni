import { z } from 'zod';
import {
  EGYPTIAN_MOBILE_REGEX,
  MAX_ADDRESS_LINE_LENGTH,
  MAX_CITY_LENGTH,
  MAX_GOVERNORATE_LENGTH,
  normalizeEgyptianPhone, pinSchema } from '@fokak/shared';
import { OTP_CODE_LENGTH } from './lib/otp.js';

// The same normalise-then-validate pipeline checkout and order lookup use,
// so "+20 101 …" and "0101 …" resolve to the one canonical form an account
// is keyed on. A number that reaches here in two shapes would be two
// accounts.
const phoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform(normalizeEgyptianPhone)
  .refine((value) => EGYPTIAN_MOBILE_REGEX.test(value), { message: 'Enter a valid Egyptian mobile number' });

export const requestOtpBodySchema = z.object({
  phone: phoneSchema,
  // Opaque, client-generated, stored only to make abuse more expensive
  // (docs/accounts-foundation-plan.md §3.3). It is not an identity and
  // nothing authorises on it.
  deviceId: z.string().trim().min(8).max(128).optional(),
  locale: z.enum(['en', 'ar']).optional(),
});

export const requestOtpSchema = {
  body: requestOtpBodySchema,
  // Deliberately contentless. The response must not differ between a number
  // that has an account and one that does not.
  response: { 202: z.object({ status: z.literal('sent') }) },
};

export const verifyOtpBodySchema = z.object({
  phone: phoneSchema,
  code: z.string().trim().regex(new RegExp(`^[0-9]{${OTP_CODE_LENGTH}}$`), 'Enter the code we sent you'),
  locale: z.enum(['en', 'ar']).optional(),
});

export const customerSummarySchema = z.object({
  accountId: z.string().uuid(),
  phone: z.string(),
  displayName: z.string().nullable(),
  locale: z.enum(['en', 'ar']),
  // Present ONLY on the bearer path (a native app), because a browser must
  // never hold the token in JavaScript — the website's copy is the HttpOnly
  // cookie and nothing else. See accounts/routes.ts.
  token: z.string().optional(),
  expiresAt: z.string().optional(),
});

export const verifyOtpSchema = {
  body: verifyOtpBodySchema,
  response: { 200: customerSummarySchema },
};

export const addressSchema = z.object({
  id: z.string().uuid(),
  label: z.string().nullable(),
  addressLine: z.string(),
  governorate: z.string(),
  city: z.string().nullable(),
  pin: z.object({ latitude: z.number(), longitude: z.number() }).nullable(),
  isDefault: z.boolean(),
});

export const accountOverviewSchema = z.object({
  accountId: z.string().uuid(),
  phone: z.string(),
  displayName: z.string().nullable(),
  locale: z.enum(['en', 'ar']),
  defaultAddress: addressSchema.nullable(),
  addressCount: z.number().int(),
});

export const accountMeSchema = { response: { 200: accountOverviewSchema } };

export const listAddressesSchema = { response: { 200: z.object({ items: z.array(addressSchema) }) } };

export const createAddressBodySchema = z.object({
  label: z.string().trim().max(60).nullish(),
  addressLine: z.string().trim().min(1).max(MAX_ADDRESS_LINE_LENGTH),
  governorate: z.string().trim().min(1).max(MAX_GOVERNORATE_LENGTH),
  city: z.string().trim().max(MAX_CITY_LENGTH).nullish(),
  // The map pin (maps stage 1): optional; null removes it. Giza only — the service refuses it for other governorates.
  pin: pinSchema.nullish(),
  isDefault: z.boolean().optional(),
});

export const createAddressSchema = {
  body: createAddressBodySchema,
  response: { 201: addressSchema },
};

export const updateAddressSchema = {
  params: z.object({ id: z.string().uuid() }),
  body: createAddressBodySchema.partial(),
  response: { 200: addressSchema },
};

export const deleteAddressSchema = {
  params: z.object({ id: z.string().uuid() }),
};
