import { z } from 'zod';

// Public, unauthenticated view of a whitelisted subset of the `settings`
// table (the project's design notes §5) — never the raw key/value list the admin CRUD
// exposes at GET /admin/settings, since not every settings key is meant to
// be world-readable. Whitelisting happens on the API side
// (modules/settings/service.ts); this schema is just the response shape.
export const publicSettingsSchema = z.object({
  storeOpen: z.boolean(),
  storeClosedMessageEn: z.string(),
  storeClosedMessageAr: z.string(),
  storeHoursEn: z.string().nullable(),
  storeHoursAr: z.string().nullable(),
  whatsappNumber: z.string().nullable(),
  // Minor units (decision #1), same as every other money field. null means
  // no minimum is configured.
  minOrderMinor: z.number().int().nullable(),
  // Whether checkout may offer InstaPay: false while instapay.handle is unset or still a placeholder, so nobody
  // reaches a payment screen with no handle on it. Computed live, so a real handle turns it on at once.
  instapayAvailable: z.boolean(),
  // Whether sign-in may be offered at all: false while no real one-time-code delivery channel is
  // configured, because a customer who typed a phone number would then get a 202 and wait forever
  // for a code nobody sent. Computed live from the registered delivery adapter, so configuring a
  // provider turns sign-in back on at the next API start with NO deploy of this app.
  // GUEST CHECKOUT IS UNAFFECTED BY THIS FLAG, always — it gates the way IN to an account, nothing else.
  accountsAvailable: z.boolean(),
});
export type PublicSettings = z.infer<typeof publicSettingsSchema>;

export const legalPageIdSchema = z.enum(['terms', 'refund', 'privacy', 'delivery']);
export type LegalPageId = z.infer<typeof legalPageIdSchema>;

export const legalPageSchema = z.object({
  page: legalPageIdSchema,
  contentEn: z.string(),
  contentAr: z.string(),
});
export type LegalPage = z.infer<typeof legalPageSchema>;
