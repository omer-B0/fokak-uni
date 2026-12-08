import { z } from 'zod';
import { egyptianPhoneSchema, MAX_LINE_QUANTITY, MAX_ORDER_TOTAL_MINOR, orderLocaleSchema, orderSummarySchema } from './checkout.js';

// FOKAK OS Phase E — the booth POS.

export const cashSessionStatusSchema = z.enum(['OPEN', 'CLOSED']);
export type CashSessionStatus = z.infer<typeof cashSessionStatusSchema>;

export const cashSessionSchema = z.object({
  id: z.string().uuid(),
  locationId: z.string().uuid(),
  status: cashSessionStatusSchema,
  openingFloatMinor: z.number().int(),
  closingCountedMinor: z.number().int().nullable(),
  expectedCashMinor: z.number().int().nullable(),
  varianceMinor: z.number().int().nullable(),
  note: z.string().nullable(),
  openedAt: z.string(),
  closedAt: z.string().nullable(),
});
export type CashSession = z.infer<typeof cashSessionSchema>;

export const openCashSessionRequestSchema = z.object({
  locationId: z.string().uuid(),
  openingFloatMinor: z.number().int().nonnegative(),
});
export type OpenCashSessionRequest = z.infer<typeof openCashSessionRequestSchema>;

export const closeCashSessionRequestSchema = z.object({
  closingCountedMinor: z.number().int().nonnegative(),
  note: z.string().trim().max(1000).optional(),
});
export type CloseCashSessionRequest = z.infer<typeof closeCashSessionRequestSchema>;

// --- Sale recording / offline sync ---

export const posPaymentMethodSchema = z.enum(['CASH', 'INSTAPAY']);
export type PosPaymentMethod = z.infer<typeof posPaymentMethodSchema>;

// Device-submitted, trusted verbatim at sync (never re-priced against the
// live catalog) — same trust boundary createManualSaleAdmin already
// established for an admin-entered price, extended here to a
// staff-authenticated device. See orders/service.ts's createPosSale.
export const posSaleLineInputSchema = z.object({
  flavorVariantId: z.string().uuid(),
  // Bounded like a website line (checkout.ts): an unbounded number here reached the integer columns as a 500.
  quantity: z.number().int().positive().max(MAX_LINE_QUANTITY),
  unitPriceMinor: z.number().int().nonnegative().max(MAX_ORDER_TOTAL_MINOR),
});
export type PosSaleLineInput = z.infer<typeof posSaleLineInputSchema>;

export const createPosSaleRequestSchema = z.object({
  // Client-generated — the one identifier that exists before any network
  // call, so it's what the offline queue keys retries on AND what the
  // receipt QR code encodes (see GET /orders/receipt/:identifier).
  idempotencyKey: z.string().uuid(),
  cashSessionId: z.string().uuid(),
  locale: orderLocaleSchema,
  paymentMethod: posPaymentMethodSchema,
  items: z.array(posSaleLineInputSchema).min(1),
  // Optional — a booth sale is normally anonymous (decision #1 territory:
  // nothing shown is fabricated, so no placeholder name/phone is invented
  // when the customer doesn't offer one). Supplying it lets the printed/
  // shown QR deep-link into the phone-gated /orders/lookup flow too.
  customerPhone: egyptianPhoneSchema.optional(),
  // The device's own display reference, generated at ring time — never the
  // real orderNumber (that's allocated server-side, at sync).
  localReceiptNumber: z.string().trim().max(60).optional(),
  // When the sale actually happened on the device, not when this request
  // reached the server — matters for a late-synced offline sale's cost
  // snapshot (getCostSnapshotForVariant's asOf) and inventory movement
  // occurredAt.
  soldAt: z.string().datetime(),
});
export type CreatePosSaleRequest = z.infer<typeof createPosSaleRequestSchema>;

export const createPosSaleResponseSchema = z.object({
  order: orderSummarySchema,
  // true if any line's SALE_OUT movement drove that location's on-hand for
  // that item negative — surfaced for immediate staff visibility, never
  // used to block the sale (oversell is flagged, not prevented).
  stockWarning: z.boolean(),
});
export type CreatePosSaleResponse = z.infer<typeof createPosSaleResponseSchema>;

// --- GET /orders/receipt/:identifier ---

export const receiptParamsSchema = z.object({
  // Either the client-generated idempotencyKey (works before/after sync)
  // or the real order number (works once synced) — see
  // orders/repository.ts's findOrderByReceiptIdentifier.
  identifier: z.string().trim().min(1).max(100),
});
export type ReceiptParams = z.infer<typeof receiptParamsSchema>;
