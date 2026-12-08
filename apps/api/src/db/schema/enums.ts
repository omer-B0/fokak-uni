import { pgEnum } from 'drizzle-orm/pg-core';

export const variantStatusEnum = pgEnum('variant_status', ['AVAILABLE', 'SOLD_OUT']);

export const productStatusEnum = pgEnum('product_status', ['DRAFT', 'ACTIVE', 'ARCHIVED']);

// Team Cookie vs Team Brownie (the cosmetic team score). On a category it says which team the whole category
// counts for; on a product it overrides its category (Zay Ma Teegy is BOTH). An explicit field, not a slug:
// slugs turned out to be hand-edited in the admin, and a rule keyed on one broke silently (2026-09-22).
export const teamEnum = pgEnum('team', ['COOKIE', 'BROWNIE', 'BOTH']);

export const orderStatusEnum = pgEnum('order_status', [
  'PENDING_PAYMENT',
  'AWAITING_VERIFICATION',
  'CONFIRMED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
  'REFUNDED',
]);

export const paymentStatusEnum = pgEnum('payment_status', [
  'UNPAID',
  'PENDING_REVIEW',
  // FOKAK OS finance (Phase A): a sale can be collected in more than one
  // partial payment (spec's own example — EGP 500 today, EGP 1000 later).
  // Set by orders/service.ts's syncPaymentStatusFromCollections, never
  // chosen directly by a client.
  'PARTIALLY_PAID',
  'PAID',
  'FAILED',
  'REFUNDED',
]);

export const paymentProviderEnum = pgEnum('payment_provider', [
  'INSTAPAY_MANUAL',
  'COD',
  // FOKAK OS finance (Phase A): an admin-recorded sale that didn't go
  // through the website checkout adapters at all (a friend sale logged
  // after the fact, a WhatsApp/Instagram order, etc.) — see
  // orders/service.ts's createManualSaleAdmin. Never chosen by the
  // customer-facing checkout flow (createOrderRequestSchema restricts that
  // input to INSTAPAY_MANUAL/COD directly, not this full enum).
  'MANUAL_OTHER',
  // FOKAK OS Phase E: booth POS payment methods. Unlike INSTAPAY_MANUAL,
  // there is no proof-submission/admin-verification workflow — the staff
  // member visually confirms the InstaPay transfer on their own phone
  // before completing the sale at the counter, so both POS_CASH and
  // POS_INSTAPAY initiate straight to CONFIRMED/PAID (see
  // modules/payments/adapters/posCash.ts / posInstapay.ts), same shape as
  // COD's "no verification needed" pattern.
  'POS_CASH',
  'POS_INSTAPAY',
]);

export const orderItemKindEnum = pgEnum('order_item_kind', ['PRODUCT', 'BOX']);

// V1 only supports FIXED. Extend via `ALTER TYPE ... ADD VALUE` plus a new
// pricing strategy in the registry (see the project's design notes decision #3) — do not add
// SUM_OF_ITEMS / BASE_PLUS_ITEMS here until the strategy is implemented.
export const boxPricingModeEnum = pgEnum('box_pricing_mode', ['FIXED']);

export const adminRoleEnum = pgEnum('admin_role', ['OWNER', 'STAFF']);

// The UI language the customer was using when they placed the order.
export const localeEnum = pgEnum('locale', ['en', 'ar']);

// --- FOKAK OS finance (Phase A) ---

// Differentiates a website order from every other way a sale happens —
// "Sale" is not a separate entity, it's an orders row with a channel
// (see the project's design notes' FOKAK OS architecture proposal, §1's unification map).
export const saleChannelEnum = pgEnum('sale_channel', [
  'WEBSITE',
  'BOOTH',
  'INSTAGRAM',
  'WHATSAPP',
  'DELIVERY',
  'CORPORATE_EVENT',
  'FRIENDS_PRELAUNCH',
  'OTHER',
]);

export const locationTypeEnum = pgEnum('location_type', ['KITCHEN', 'BOOTH', 'WAREHOUSE']);

export const fundingTypeEnum = pgEnum('funding_type', [
  'FOUNDER_CONTRIBUTION',
  'SHAREHOLDER_CONTRIBUTION',
  'LOAN',
  'REIMBURSEMENT',
  'OTHER',
]);

// Who paid an expense (owner, 2026-11-06): the business pot, or a partner personally (then
// expenses.paid_by_partner_id says which). NULL on the column = not recorded — every expense before
// this existed — which Book cash keeps counting as paid from the pot.
export const expensePaidFromEnum = pgEnum('expense_paid_from', ['POT', 'PARTNER']);

// What instrument a specific collection/expense payment used — distinct
// from payment_provider above, which answers a different question (which
// adapter governs how an order's payment is initiated/verified).
export const paymentMethodEnum = pgEnum('payment_method', [
  'CASH',
  'INSTAPAY',
  'BANK_TRANSFER',
  'CARD',
  'WALLET',
  'OTHER',
]);

// --- FOKAK OS Phase B: ingredients, recipes, suppliers, product costing ---

// Unifies "Ingredients" (spec §10) and packaging/consumables (Layer 2 cost)
// into one supply_items table — both are "things bought from a supplier and
// consumed into a product," differing only in this.
export const supplyItemTypeEnum = pgEnum('supply_item_type', ['INGREDIENT', 'PACKAGING', 'CONSUMABLE']);

// Canonical storage/costing unit for a supply item, and the unit a recipe
// records a quantity in. Only G<->ML conversion is supported (via
// supplyItems.densityGPerMl) — the exact scope gap #2 of the FOKAK OS
// architecture proposal asked for, not a general unit-conversion graph.
export const unitEnum = pgEnum('unit', ['G', 'ML', 'PCS']);

export const apInvoiceStatusEnum = pgEnum('ap_invoice_status', ['OPEN', 'PARTIALLY_PAID', 'PAID', 'VOID']);

// Internal-ops lifecycle, deliberately separate from the existing
// product_status enum above (which gates ONLY public storefront
// visibility). A product can be ACTIVE on the storefront while internally
// PAUSED, or vice versa during testing.
export const productLifecycleStageEnum = pgEnum('product_lifecycle_stage', [
  'TESTING',
  'PRE_LAUNCH',
  'ACTIVE',
  'PAUSED',
  'DISCONTINUED',
]);

// --- FOKAK OS Phase D: staff auth, inventory foundation ---

// Room to grow (KITCHEN, MANAGER, ...) — v1 only ever creates BOOTH_STAFF.
export const staffRoleEnum = pgEnum('staff_role', ['BOOTH_STAFF']);

// What kind of thing an inventory_movements/stock_transfers/waste_records
// row is tracking — a raw ingredient/packaging item, or a finished sellable
// unit. Polymorphic on purpose (stockableId points into supply_items or
// flavor_variants depending on this), same pattern order_items already
// uses for its own convenience FKs.
export const stockableTypeEnum = pgEnum('stockable_type', ['SUPPLY_ITEM', 'FLAVOR_VARIANT']);

// The append-only ledger's vocabulary. PURCHASE_IN/PRODUCTION_IN/SALE_OUT
// are reserved for later phases (Phase B's supply chain and Phase E's POS
// aren't wired to inventory_movements yet) — Phase D only ever writes
// ADJUSTMENT, TRANSFER_OUT/TRANSFER_IN, and WASTE.
export const movementTypeEnum = pgEnum('movement_type', [
  'PURCHASE_IN',
  'PRODUCTION_IN',
  'TRANSFER_IN',
  'TRANSFER_OUT',
  'SALE_OUT',
  'WASTE',
  'ADJUSTMENT',
]);

// --- FOKAK OS Phase E: booth POS ---

// A cash session anchors a physical till at one location — opening one is
// how a booth device establishes "which location am I selling from" for
// every subsequent stock read/sale sync in that shift (see
// modules/pos/service.ts). Deliberately a location-level state, not a
// staff-level one: a shift-swap just means a second staff login finds the
// same OPEN session already there (GET /pos/cash-sessions/current) rather
// than opening a second one.
export const cashSessionStatusEnum = pgEnum('cash_session_status', ['OPEN', 'CLOSED']);

// --- Customer accounts foundation (2026-09-25) ---

// Which transport carried the session that created this row. Recorded so a
// customer can later be shown "signed in on…"; nothing reads it today. The
// SESSION ITSELF is transport-agnostic (one table, one HMAC lookup, cookie
// or bearer) — this column is a label, never a permission.
export const customerSessionKindEnum = pgEnum('customer_session_kind', ['WEB', 'APP']);

// How a one-time code was delivered. CONSOLE logs the code instead of
// sending it, so the whole sign-in flow is testable end to end before a
// paid SMS provider is chosen (docs/accounts-foundation-plan.md §8.1).
export const otpChannelEnum = pgEnum('otp_channel', ['SMS', 'WHATSAPP', 'CONSOLE']);

// Only SIGN_IN exists. The column is here so a later purpose (say
// PHONE_CHANGE) cannot be smuggled into the same challenges without a
// deliberate ALTER TYPE.
export const otpPurposeEnum = pgEnum('otp_purpose', ['SIGN_IN']);

// INERT (docs/accounts-foundation-plan.md §4.2) — the loyalty ledger's
// vocabulary. Created so the shape is settled; no code reads or writes it,
// and accountsInert.test.ts fails if a row ever appears.
export const loyaltyEntryKindEnum = pgEnum('loyalty_entry_kind', [
  'EARN',
  'REDEEM',
  'EXPIRE',
  'ADJUST',
  'REVERSAL',
]);

// INERT — what a consent record covers, and how it would be delivered.
export const consentPurposeEnum = pgEnum('consent_purpose', ['MARKETING', 'ORDER_NOTIFICATIONS']);
export const consentChannelEnum = pgEnum('consent_channel', ['SMS', 'WHATSAPP', 'EMAIL', 'PUSH']);
