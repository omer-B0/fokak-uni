import { z } from 'zod';
import { pinSchema } from '../lib/location.js';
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
} from '../lib/validation.js';
import { boxCompositionErrorCodeSchema, boxSelectionItemSchema } from './boxes.js';

export const orderStatusSchema = z.enum([
  'PENDING_PAYMENT',
  'AWAITING_VERIFICATION',
  'CONFIRMED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
  'REFUNDED',
]);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

// PARTIALLY_PAID is set only by orders/service.ts's
// syncPaymentStatusFromCollections (FOKAK OS finance) — never chosen
// directly by a client request.
export const paymentStatusSchema = z.enum([
  'UNPAID',
  'PENDING_REVIEW',
  'PARTIALLY_PAID',
  'PAID',
  'FAILED',
  'REFUNDED',
]);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

// The full set a stored order can carry, including MANUAL_OTHER (FOKAK OS
// finance's admin-recorded sales) and POS_CASH/POS_INSTAPAY (FOKAK OS
// Phase E's booth POS — see modules/payments/adapters/posCash.ts) — used
// for OUTPUT shapes (OrderSummary, admin schemas). The customer-facing
// checkout INPUT stays restricted to the two real customer choices — see
// checkoutPaymentProviderSchema below.
export const paymentProviderSchema = z.enum([
  'INSTAPAY_MANUAL',
  'COD',
  'MANUAL_OTHER',
  'POS_CASH',
  'POS_INSTAPAY',
]);
export type PaymentProvider = z.infer<typeof paymentProviderSchema>;

export const checkoutPaymentProviderSchema = z.enum(['INSTAPAY_MANUAL', 'COD']);
export type CheckoutPaymentProvider = z.infer<typeof checkoutPaymentProviderSchema>;

export const orderLocaleSchema = z.enum(['en', 'ar']);
export type OrderLocale = z.infer<typeof orderLocaleSchema>;

// --- Cart (client -> server): IDs and quantities only, never prices. The
// server recomputes every price from the database on every quote/order. ---

// A line's quantity is capped (2026-09-28): 900,000,000 of anything overflowed the order's integer money columns
// and came back as a 500 (paging the error channel) instead of a 400. 999 is far above any real bakery order.
export const MAX_LINE_QUANTITY = 999;

// AND THE ORDER TOTAL HAS A BOUND OF ITS OWN (2026-09-29): capping one line's quantity did not bound the order —
// enough lines, or a large enough price, still summed past the integer money columns (int4, at most 2,147,483,647
// piastres) and failed as a 500. EGP 1,000,000 is far above any real bakery order and far below the column's limit,
// so no combination of lines, quantities and prices can reach it. Every path that creates an order refuses a total
// above it with 422 ORDER_TOO_LARGE: website checkout (and its quote), the booth POS and the admin manual sale.
export const MAX_ORDER_TOTAL_MINOR = 100_000_000;

/** True when an order's money is within the bound — a whole, non-negative number no larger than MAX_ORDER_TOTAL_MINOR. */
export function withinOrderTotalBound(amountMinor: number): boolean {
  return Number.isSafeInteger(amountMinor) && amountMinor >= 0 && amountMinor <= MAX_ORDER_TOTAL_MINOR;
}

export const cartProductLineSchema = z.object({
  kind: z.literal('PRODUCT'),
  flavorVariantId: z.string().uuid(),
  quantity: z.number().int().positive().max(MAX_LINE_QUANTITY),
  // The free sauce cups a Bites line comes with (lib/sauces.ts). One entry
  // per cup, so a customer wanting two of the same sauce on a 500g box
  // sends that variant's id twice — the array's LENGTH is the count, which
  // keeps "how many" and "which ones" a single fact rather than two that
  // can disagree.
  //
  // Optional, and it has to stay optional: every non-Bites line omits it,
  // and so do the POS and admin-manual-sale paths that build cart lines
  // without ever touching this flow. The server treats a missing array on
  // a sauce-entitled variant as "not chosen yet" and rejects it there —
  // see the pricing module — rather than the schema rejecting it here,
  // because that produces a usable per-line error the cart can render
  // instead of a flat 400 on the whole request.
  sauceFlavorVariantIds: z.array(z.string().uuid()).optional(),
});
export type CartProductLine = z.infer<typeof cartProductLineSchema>;

export const cartBoxLineSchema = z.object({
  kind: z.literal('BOX'),
  boxSizeId: z.string().uuid(),
  quantity: z.number().int().positive().max(MAX_LINE_QUANTITY),
  items: z.array(boxSelectionItemSchema),
});
export type CartBoxLine = z.infer<typeof cartBoxLineSchema>;

export const cartLineInputSchema = z.discriminatedUnion('kind', [
  cartProductLineSchema,
  cartBoxLineSchema,
]);
export type CartLineInput = z.infer<typeof cartLineInputSchema>;

// --- Per-line pricing errors, surfaced both by /checkout/quote (200, so the
// UI can show what's wrong) and by POST /orders (409 STALE_CART, since by
// then it means the client's cart no longer matches the database). ---

export const cartLineErrorCodeSchema = z.union([
  boxCompositionErrorCodeSchema,
  z.literal('BOX_SIZE_NOT_FOUND'),
  // A box size whose price is 0 (or less) is not for sale, whatever else is in the cart. Keyed on the
  // PRICE rather than a launch flag, so it keeps holding after boxes are priced: a size set back to 0
  // later is refused the same way. The storefront hides every box entry point by the same rule
  // (`boxesAreSellable`, packages/shared/src/lib/boxes.ts).
  z.literal('BOX_NOT_PRICED'),
  // The same rule for everything else the storefront never offers (2026-09-28): an inactive box size, a variant
  // priced 0, and any product that is not ACTIVE (DRAFT or ARCHIVED). Reported on the line that carries it — a
  // product line, a piece inside a box, or a chosen sauce — with that variant's id.
  z.literal('BOX_SIZE_INACTIVE'),
  z.literal('VARIANT_NOT_PRICED'),
  z.literal('PRODUCT_NOT_AVAILABLE'),
  // Free-sauce selection on a Bites line (lib/sauces.ts). These are line
  // errors rather than a 400 on the whole request for the same reason box
  // composition errors are: the cart can point at the one line that's
  // wrong and let the customer fix it, instead of rejecting a basket that
  // is otherwise fine.
  // SAUCE_COUNT_MISMATCH reports `capacity` = the number of cups this
  // variant includes, and `actual` = how many were sent.
  z.literal('SAUCE_COUNT_MISMATCH'),
  // A chosen sauce id resolves to no variant at all.
  z.literal('SAUCE_NOT_FOUND'),
  // A chosen sauce id resolves to a real variant that isn't in the Sauces
  // category — e.g. a client sending a cookie's id into the sauce slots to
  // get it for free. Reports `flavorVariantId` so the cart can say which.
  z.literal('SAUCE_NOT_A_SAUCE'),
  // More PAID sauce cups (sauce-category lines) than MAX_PAID_SAUCE_CUPS in one order (2026-12-01). Reported on every
  // sauce line, with `capacity` = the cap and `actual` = the order's total.
  z.literal('SAUCE_LIMIT_EXCEEDED'),
]);
export type CartLineErrorCode = z.infer<typeof cartLineErrorCodeSchema>;

export const cartLineErrorSchema = z.object({
  lineIndex: z.number().int(),
  kind: z.enum(['PRODUCT', 'BOX']),
  flavorVariantId: z.string().uuid().optional(),
  boxSizeId: z.string().uuid().optional(),
  code: cartLineErrorCodeSchema,
  min: z.number().int().optional(),
  max: z.number().int().optional(),
  actual: z.number().int().optional(),
  capacity: z.number().int().optional(),
});
export type CartLineError = z.infer<typeof cartLineErrorSchema>;

// --- Priced lines, as returned by /checkout/quote and embedded in an order
// summary. ---

// One resolved free sauce cup on a Bites line. Deliberately the same field
// names as pricedBoxLineComponentSchema below (which is declared later and
// so can't simply be reused here without reordering the file) so a single
// UI component can render either.
export const pricedSauceSchema = z.object({
  flavorVariantId: z.string().uuid(),
  productNameEn: z.string(),
  productNameAr: z.string(),
  flavorNameEn: z.string(),
  flavorNameAr: z.string(),
  quantity: z.number().int(),
});
export type PricedSauce = z.infer<typeof pricedSauceSchema>;

export const pricedProductLineSchema = z.object({
  kind: z.literal('PRODUCT'),
  // Nullable as of FOKAK OS finance (Phase A) — a manual sale's line has no
  // catalog-linked flavor variant at all (free-text description + admin-
  // entered price; see orders/service.ts's createManualSaleAdmin). Every
  // website-checkout/quote line still always has a real one.
  flavorVariantId: z.string().uuid().nullable(),
  // The FLAVOR VARIANT's name — "10 pcs", "500g", "60g". On its own it does
  // not identify anything: every Cookie Fries variant is called "10 pcs"
  // and every cookie "60g". Always render it with productNameEn/Ar below.
  nameEn: z.string(),
  nameAr: z.string(),
  // The product the variant belongs to — "Dallamha", "Zay Ma Teegy".
  //
  // Optional, for three distinct reasons, all of which mean "no product
  // name exists", never "look it up somewhere else":
  //   - a manual sale's free-text line has no catalog linkage at all;
  //   - an order placed before order_items carried a product-name snapshot
  //     (migration 0012) has nothing stored to read back;
  //   - decision #8: what an old order displays must not change because the
  //     catalog changed, so these are NOT resolved live from the catalog.
  // `.optional()` rather than `.default(...)`, for the same reason `sauces`
  // below is: a default would make the inferred field REQUIRED and break
  // every existing construction site.
  productNameEn: z.string().optional(),
  productNameAr: z.string().optional(),
  quantity: z.number().int(),
  unitPriceMinor: z.number().int(),
  lineTotalMinor: z.number().int(),
  // Resolved free sauces for a Bites line, in the same shape a box line
  // uses for its contents so the cart, checkout, order-status and admin
  // views can render both with one component. Each carries
  // unitPriceMinor 0 implicitly — sauces are included, never charged, so
  // this array never contributes to lineTotalMinor.
  //
  // Optional rather than defaulted: `.default([])` would make the INFERRED
  // type's field required, which would break every existing place that
  // constructs a PricedProductLine (quote, order read, POS, manual sale).
  sauces: z.array(pricedSauceSchema).optional(),
});
export type PricedProductLine = z.infer<typeof pricedProductLineSchema>;

export const pricedBoxLineComponentSchema = z.object({
  flavorVariantId: z.string().uuid(),
  productNameEn: z.string(),
  productNameAr: z.string(),
  flavorNameEn: z.string(),
  flavorNameAr: z.string(),
  quantity: z.number().int(),
  // What ONE of this piece added to the box's price (its product's box surcharge at the time), snapshotted
  // into order_item_components.unit_price_minor. 0 for every piece of every order placed before surcharges
  // existed, which is what they genuinely cost.
  surchargeMinor: z.number().int(),
});
export type PricedBoxLineComponent = z.infer<typeof pricedBoxLineComponentSchema>;

export const pricedBoxLineSchema = z.object({
  kind: z.literal('BOX'),
  boxSizeId: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  quantity: z.number().int(),
  unitPriceMinor: z.number().int(),
  lineTotalMinor: z.number().int(),
  components: z.array(pricedBoxLineComponentSchema),
});
export type PricedBoxLine = z.infer<typeof pricedBoxLineSchema>;

export const pricedLineSchema = z.discriminatedUnion('kind', [
  pricedProductLineSchema,
  pricedBoxLineSchema,
]);
export type PricedLine = z.infer<typeof pricedLineSchema>;

// --- POST /checkout/quote ---

export const quoteRequestSchema = z.object({
  items: z.array(cartLineInputSchema).min(1),
  // Optional: lets the cart page preview subtotal/lines before the customer
  // has entered a shipping address. No governorate means no shipping zone
  // resolution, so shippingFeeMinor is 0 and shippingZone is null.
  governorate: z.string().min(1).optional(),
});
export type QuoteRequest = z.infer<typeof quoteRequestSchema>;

export const shippingZoneSummarySchema = z.object({
  id: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  // The real configured threshold for this zone, straight from
  // shipping_zones.free_shipping_threshold_minor — never a client-side
  // guess or a rounded stand-in. null means the zone has no free-shipping
  // offer at all.
  freeShippingThresholdMinor: z.number().int().nullable(),
});

export const quoteResponseSchema = z.object({
  valid: z.boolean(),
  lines: z.array(pricedLineSchema),
  lineErrors: z.array(cartLineErrorSchema),
  subtotalMinor: z.number().int(),
  shippingFeeMinor: z.number().int(),
  shippingZone: shippingZoneSummarySchema.nullable(),
  // The real configured checkout.minOrderMinor setting, straight from the
  // settings table — never a client-side guess. null means no minimum is
  // configured. Mirrors shippingZone.freeShippingThresholdMinor's "never
  // fabricate a number" rule.
  minOrderMinor: z.number().int().nullable(),
  totalMinor: z.number().int(),
});
export type QuoteResponse = z.infer<typeof quoteResponseSchema>;

// --- POST /orders ---

// Trims, then normalizes to the canonical local form (tolerating spaces
// and a +20/0020 prefix — see normalizeEgyptianPhone), then validates
// against EGYPTIAN_MOBILE_REGEX. Reused by both the write path
// (guestCustomerSchema) and the read path (orderLookupQuerySchema) so a
// phone typed differently at lookup than at checkout still matches —
// this is the fix for order lookup never finding a match on anything but
// a byte-for-byte identical string.
export const egyptianPhoneSchema = z
  .string()
  .trim()
  .min(1, 'Phone number is required')
  .transform(normalizeEgyptianPhone)
  .refine((value) => EGYPTIAN_MOBILE_REGEX.test(value), {
    message: 'Must be a valid Egyptian mobile number, e.g. 01012345678',
  });

export const fullNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(MAX_NAME_LENGTH, `Name must be ${MAX_NAME_LENGTH} characters or fewer`)
  .regex(NO_DIGITS_REGEX, 'Name must not contain digits');

export const guestCustomerSchema = z.object({
  name: fullNameSchema,
  phone: egyptianPhoneSchema,
  email: z
    .string()
    .trim()
    .max(MAX_EMAIL_LENGTH, `Email must be ${MAX_EMAIL_LENGTH} characters or fewer`)
    .email('Must be a valid email address')
    .optional(),
});
export type GuestCustomer = z.infer<typeof guestCustomerSchema>;

export const shippingAddressInputSchema = z.object({
  addressLine: z
    .string()
    .trim()
    .min(1, 'Address is required')
    .max(MAX_ADDRESS_LINE_LENGTH, `Address must be ${MAX_ADDRESS_LINE_LENGTH} characters or fewer`),
  governorate: z
    .string()
    .trim()
    .min(1, 'Governorate is required')
    .max(MAX_GOVERNORATE_LENGTH, `Governorate must be ${MAX_GOVERNORATE_LENGTH} characters or fewer`),
  city: z
    .string()
    .trim()
    .max(MAX_CITY_LENGTH, `City must be ${MAX_CITY_LENGTH} characters or fewer`)
    .optional(),
  // The delivery PIN the customer dropped on the map (lib/location.ts). OPTIONAL — absent or null is a complete address.
  // The schema checks it is inside Egypt; whether it is inside the CHOSEN governorate's box needs the delivery zones,
  // so createOrder checks that (400 PIN_NOT_OFFERED / PIN_OUTSIDE_AREA) — the same pinAreaFor the browser uses.
  pin: pinSchema.nullable().optional(),
});
export type ShippingAddressInput = z.infer<typeof shippingAddressInputSchema>;

export const createOrderRequestSchema = z.object({
  idempotencyKey: z.string().uuid(),
  customer: guestCustomerSchema,
  shippingAddress: shippingAddressInputSchema,
  paymentProvider: checkoutPaymentProviderSchema,
  // The customer's active UI language at checkout — persisted on the order
  // for any future bilingual confirmation email/SMS.
  locale: orderLocaleSchema,
  items: z.array(cartLineInputSchema).min(1),
  notes: z
    .string()
    .trim()
    .max(MAX_NOTES_LENGTH, `Notes must be ${MAX_NOTES_LENGTH} characters or fewer`)
    .optional(),
});
export type CreateOrderRequest = z.infer<typeof createOrderRequestSchema>;

// Returned by the INSTAPAY_MANUAL adapter's initiate() and snapshotted on
// the order (decision #8) — null for COD orders.
export const paymentInstructionsSchema = z
  .object({
    handle: z.string(),
    amountMinor: z.number().int(),
    reference: z.string(),
  })
  .nullable();
export type PaymentInstructions = z.infer<typeof paymentInstructionsSchema>;

export const orderTeamSchema = z.enum(['cookie', 'brownie', 'both']);
export type OrderTeam = z.infer<typeof orderTeamSchema>;

export const orderSummarySchema = z.object({
  id: z.string().uuid(),
  orderNumber: z.string(),
  status: orderStatusSchema,
  paymentProvider: paymentProviderSchema,
  paymentStatus: paymentStatusSchema,
  // Nullable as of FOKAK OS finance (Phase A) — an admin-recorded manual
  // sale can be anonymous. Every website-checkout order still always has a
  // real phone (createOrderRequestSchema requires it).
  customerPhone: z.string().nullable(),
  paymentInstructions: paymentInstructionsSchema,
  paymentRejectionReason: z.string().nullable(),
  subtotalMinor: z.number().int(),
  shippingFeeMinor: z.number().int(),
  totalMinor: z.number().int(),
  createdAt: z.string(),
  lines: z.array(pricedLineSchema),
  // Team Cookie vs Team Brownie (post-Phase-8 redesign) — which side this
  // order's real line items backed, computed live from cookie-/brownie-
  // category unit counts (see apps/api/src/lib/team.ts's classifyOrderTeam).
  // null when the order has no cookie/brownie/"both" line at all, or when
  // it's a genuine tie — never a fabricated pick.
  teamBacked: orderTeamSchema.nullable(),
});
export type OrderSummary = z.infer<typeof orderSummarySchema>;

export const staleCartDetailsSchema = z.array(cartLineErrorSchema);

// (The order-number + phone lookup and payment-reference forms — orderLookupQuerySchema, paymentProofParamsSchema,
// submitPaymentProofRequestSchema — were REMOVED on 2026-10-25: order numbers count up, so with someone's phone number
// anyone could step through every order. A guest's key is the lookup token below.)

// THE CUSTOMER'S LOOKUP TOKEN (owner, 2026-10-25). 16 random bytes, base64url: 22 characters of [A-Za-z0-9_-]. Given
// to the customer once, on the confirmation page, as a tracking link (the token after '#', which a browser never sends
// to any server); every guest lookup and payment-reference submission carries it in a POST body. The counting order
// number is the shop's reference and opens nothing on its own.
export const LOOKUP_TOKEN_REGEX = /^[A-Za-z0-9_-]{22}$/;
export const lookupTokenSchema = z.string().trim().regex(LOOKUP_TOKEN_REGEX, 'Not a valid tracking code');

export const trackOrderRequestSchema = z.object({ token: lookupTokenSchema });
export type TrackOrderRequest = z.infer<typeof trackOrderRequestSchema>;

export const trackPaymentProofRequestSchema = z.object({
  token: lookupTokenSchema,
  reference: z
    .string()
    .trim()
    .min(1, 'Payment reference is required')
    .max(200, 'Payment reference must be 200 characters or fewer'),
});
export type TrackPaymentProofRequest = z.infer<typeof trackPaymentProofRequestSchema>;

// POST /orders answers with the order AND its lookup token — the one moment the customer is given it. Null only when an
// idempotent retry finds an order placed before the token existed (migration 0018).
export const createOrderResponseSchema = orderSummarySchema.extend({ lookupToken: z.string().nullable() });
export type CreateOrderResponse = z.infer<typeof createOrderResponseSchema>;
