import {
  egyptianPhoneSchema,
  MAX_LINE_QUANTITY,
  MAX_ORDER_TOTAL_MINOR,
  orderLocaleSchema,
  orderStatusSchema,
  orderSummarySchema,
  paymentProviderSchema,
  paymentStatusSchema,
  pricedBoxLineComponentSchema,
  pricedBoxLineSchema,
  pricedProductLineSchema,
} from '@fokak/shared';
import { z } from 'zod';

// FOKAK OS Phase B: admin-only line shapes carrying costSnapshotMinor —
// deliberately NOT added to the shared pricedLineSchema (that's also the
// customer-facing OrderSummary's shape; leaking cost data to a customer
// via /orders/lookup would be a real bug, not a style choice).
const adminPricedProductLineSchema = pricedProductLineSchema.extend({
  costSnapshotMinor: z.number().int().nullable(),
});
const adminPricedBoxLineComponentSchema = pricedBoxLineComponentSchema.extend({
  costSnapshotMinor: z.number().int().nullable(),
});
const adminPricedBoxLineSchema = pricedBoxLineSchema.extend({
  costSnapshotMinor: z.number().int().nullable(),
  components: z.array(adminPricedBoxLineComponentSchema),
});
const adminPricedLineSchema = z.discriminatedUnion('kind', [adminPricedProductLineSchema, adminPricedBoxLineSchema]);

// FOKAK OS finance (Phase A): differentiates a website order from every
// other way a sale happens — see db/schema/enums.ts's saleChannelEnum.
export const saleChannelSchema = z.enum([
  'WEBSITE',
  'BOOTH',
  'INSTAGRAM',
  'WHATSAPP',
  'DELIVERY',
  'CORPORATE_EVENT',
  'FRIENDS_PRELAUNCH',
  'OTHER',
]);

// Manual sales are, by definition, everything that ISN'T the real website
// checkout pipeline — WEBSITE stays reserved for orders that actually went
// through it, so it's excluded here rather than offered as a choice.
export const manualSaleChannelSchema = saleChannelSchema.exclude(['WEBSITE']);

export const orderListItemSchema = z.object({
  id: z.string().uuid(),
  orderNumber: z.string(),
  customerName: z.string().nullable(),
  customerPhone: z.string().nullable(),
  channel: saleChannelSchema,
  status: orderStatusSchema,
  paymentProvider: paymentProviderSchema,
  paymentStatus: paymentStatusSchema,
  totalMinor: z.number().int(),
  collectedMinor: z.number().int(),
  placedAt: z.string(),
});

export const listOrdersQuerySchema = z.object({
  status: orderStatusSchema.optional(),
  channel: saleChannelSchema.optional(),
  limit: z.coerce.number().int().positive().max(100).default(50),
  offset: z.coerce.number().int().nonnegative().default(0),
});

export const listOrdersAdminSchema = {
  querystring: listOrdersQuerySchema,
  response: { 200: z.object({ items: z.array(orderListItemSchema) }) },
};

export const orderIdParamsSchema = z.object({ id: z.string().uuid() });

export const paymentAttemptSchema = z.object({
  id: z.string().uuid(),
  provider: paymentProviderSchema,
  status: paymentStatusSchema,
  amountMinor: z.number().int(),
  reference: z.string().nullable(),
  proofUrl: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  verifiedByAdminId: z.string().uuid().nullable(),
  verifiedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const orderEventSchema = z.object({
  id: z.string().uuid(),
  type: z.string(),
  fromStatus: orderStatusSchema.nullable(),
  toStatus: orderStatusSchema.nullable(),
  note: z.string().nullable(),
  actingAdminId: z.string().uuid().nullable(),
  createdAt: z.string(),
});

export const orderDetailAdminSchema = z.object({
  id: z.string().uuid(),
  orderNumber: z.string(),
  placedAt: z.string(),
  channel: saleChannelSchema,
  status: orderStatusSchema,
  paymentProvider: paymentProviderSchema,
  paymentStatus: paymentStatusSchema,
  currency: z.string(),
  locale: orderLocaleSchema,
  customerName: z.string().nullable(),
  customerPhone: z.string().nullable(),
  customerEmail: z.string().nullable(),
  shippingAddressLine: z.string().nullable(),
  shippingGovernorate: z.string().nullable(),
  shippingCity: z.string().nullable(),
  // The customer's delivery pin (maps stage 1) — what a driver uses. Null when none was dropped.
  shippingPin: z.object({ latitude: z.number(), longitude: z.number() }).nullable(),
  /** The tracking code for the customer's link (/orders/track#<code>); null before tracking codes existed. Admin only. */
  lookupToken: z.string().nullable(),
  shippingZoneNameEn: z.string().nullable(),
  shippingZoneNameAr: z.string().nullable(),
  subtotalMinor: z.number().int(),
  shippingFeeMinor: z.number().int(),
  discountMinor: z.number().int(),
  totalMinor: z.number().int(),
  collectedMinor: z.number().int(),
  notes: z.string().nullable(),
  lines: z.array(adminPricedLineSchema),
  paymentAttempts: z.array(paymentAttemptSchema),
  events: z.array(orderEventSchema),
});

export const getOrderAdminSchema = {
  params: orderIdParamsSchema,
  response: { 200: orderDetailAdminSchema },
};

export const transitionStatusBodySchema = z
  .object({
    toStatus: orderStatusSchema,
    note: z.string().trim().max(1000).optional(),
  })
  // V1 has no refund-provider adapter (decision #10 only covers taking
  // payment in) — this note is the only record of how the money actually
  // went back to the customer, so it's mandatory rather than merely
  // recommended. Mirrors verifyPaymentBodySchema's reason-required-for-
  // FAILED refine below.
  .refine((value) => value.toStatus !== 'REFUNDED' || Boolean(value.note?.trim()), {
    message: 'A note is required when refunding an order, describing how the customer was repaid',
    path: ['note'],
  });

export const transitionStatusSchema = {
  params: orderIdParamsSchema,
  body: transitionStatusBodySchema,
  response: { 200: orderDetailAdminSchema },
};

export const paymentAttemptIdParamsSchema = z.object({
  id: z.string().uuid(),
  paymentAttemptId: z.string().uuid(),
});

export const verifyPaymentBodySchema = z
  .object({
    status: z.enum(['PAID', 'FAILED']),
    reference: z.string().trim().max(200).optional(),
    reason: z.string().trim().min(1).max(1000).optional(),
  })
  .refine((value) => value.status !== 'FAILED' || Boolean(value.reason), {
    message: 'A reason is required when rejecting a payment',
    path: ['reason'],
  });

export const verifyPaymentSchema = {
  params: paymentAttemptIdParamsSchema,
  body: verifyPaymentBodySchema,
  response: { 200: orderDetailAdminSchema },
};

export const dashboardStatsSchema = z.object({
  todayOrderCount: z.number().int(),
  awaitingVerificationCount: z.number().int(),
  needingActionCount: z.number().int(),
  bookedThisWeekMinor: z.number().int(),
});

export const getDashboardStatsSchema = {
  response: { 200: dashboardStatsSchema },
};

// --- FOKAK OS finance (Phase A): admin-recorded manual sale ---
// No catalog/recipe linkage yet (that's Phase B) — items are free-text
// description + admin-entered price, matching order_items' existing
// snapshot columns exactly (kind: 'PRODUCT', flavorVariantId left null).

export const createManualSaleBodySchema = z.object({
  customer: z.object({
    name: z.string().trim().min(1).max(200),
    // Same format the CHECK constraint on orders.customer_phone enforces —
    // reused rather than a plain string so a malformed phone 400s here
    // instead of failing as an opaque DB constraint violation.
    phone: egyptianPhoneSchema.optional(),
    email: z.string().trim().email().max(200).optional(),
  }),
  channel: manualSaleChannelSchema,
  locationId: z.string().uuid().optional(),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(300),
        // Bounded like a website line (see MAX_ORDER_TOTAL_MINOR): unbounded, a large enough number reached the
        // integer money columns and failed as a 500.
        quantity: z.number().int().positive().max(MAX_LINE_QUANTITY),
        unitPriceMinor: z.number().int().nonnegative().max(MAX_ORDER_TOTAL_MINOR),
      }),
    )
    .min(1),
  discountMinor: z.number().int().nonnegative().max(MAX_ORDER_TOTAL_MINOR).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const createManualSaleSchema = {
  body: createManualSaleBodySchema,
  response: { 201: orderSummarySchema },
};
