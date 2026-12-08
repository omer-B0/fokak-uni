import { sql } from 'drizzle-orm';
import { check, integer, jsonb, numeric, pgSequence, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { adminUsers } from './admin.js';
import { flavorVariants, products } from './catalog.js';
import {
  localeEnum,
  orderItemKindEnum,
  orderStatusEnum,
  paymentProviderEnum,
  paymentStatusEnum,
  saleChannelEnum,
} from './enums.js';
import { boxSizes } from './boxes.js';
import { shippingZones } from './shipping.js';
import { locations } from './locations.js';
import { customers } from './customers.js';

// Backs the FOKAK-000001 style customer-facing order number. Application
// code calls nextval() and formats the result — see the project's design notes decision #6.
export const orderNumberSeq = pgSequence('order_number_seq', {
  startWith: 1,
  increment: 1,
  minValue: 1,
});

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderNumber: text('order_number').notNull().unique(),
    // Immutable — set once at creation (defaultNow(), like createdAt) and
    // never touched again. updatedAt starts moving once Phase 4 adds status
    // transitions; placedAt is the one column guaranteed to still answer
    // "when was this order placed". The orders repository must never include
    // placedAt in an UPDATE — see updateOrderStatus below and its test.
    placedAt: timestamp('placed_at', { withTimezone: true }).notNull().defaultNow(),
    // Nullable as of FOKAK OS finance (Phase A) — a booth/manual sale can be
    // anonymous (spec's Sale: "Phone optional", and a walk-up cash sale may
    // capture no name at all). Every website-checkout call site still always
    // supplies both (createOrderRequestSchema requires them); this widening
    // only ever matters for the new admin-created-sale path. Per the project's design notes
    // §1's own house rule ("nothing shown is fabricated"), a genuinely
    // anonymous sale stores NULL here rather than a fake "Walk-in Customer"
    // placeholder string.
    customerName: text('customer_name'),
    // Format enforced by both the Zod schema (packages/shared, primary
    // defense — rejects bad requests with a clear error) and the CHECK
    // constraint below (defense in depth for any write path that bypasses
    // the API). Keep the two patterns in sync if this ever changes.
    customerPhone: text('customer_phone'),
    customerEmail: text('customer_email'),
    // UI language the customer was using at checkout (decision #2 territory —
    // needed for any future bilingual confirmation email/SMS).
    locale: localeEnum('locale').notNull().default('ar'),
    // FOKAK OS finance (Phase A): what channel this sale came through — a
    // website order and a manually-recorded sale are the same `orders` row,
    // differentiated only by this column (see the architecture proposal's
    // §1 unification map). Every website-checkout order is WEBSITE.
    channel: saleChannelEnum('channel').notNull().default('WEBSITE'),
    // Which booth/kitchen fulfilled this sale — null for website orders and
    // for manual sales with no particular location. No FOKAK OS POS/booth
    // logic reads this yet (that's Phase E); expenses can already filter by
    // it (spec §7).
    locationId: uuid('location_id').references(() => locations.id, { onDelete: 'set null' }),
    // Convenience-only FK (decision #8 snapshot philosophy) — customerName/
    // Phone/Email above remain the source of truth for what this specific
    // order displays. Silently populated by orders/service.ts's
    // findOrCreateCustomerByPhone; never surfaced to the guest checkout UI.
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    // Nullable for the same reason as customerName/Phone above — a booth/
    // manual sale may have no shipping leg at all.
    shippingAddressLine: text('shipping_address_line'),
    shippingGovernorate: text('shipping_governorate'),
    shippingCity: text('shipping_city'),
    // The delivery PIN (maps stage 1, 2026-11-28): where the customer dropped it on the map, a SNAPSHOT like the address
    // text beside it (decision #8). Optional — an order with no pin is complete — and both or neither (CHECK below).
    // numeric(7,5)/(8,5): five decimals of a degree is ~1.1 m here, finer than a finger on a map; exact, not a float.
    // A coordinate the customer placed — never one from a geocoding API (owner: none is called).
    shippingLatitude: numeric('shipping_latitude', { precision: 7, scale: 5, mode: 'number' }),
    shippingLongitude: numeric('shipping_longitude', { precision: 8, scale: 5, mode: 'number' }),
    // Convenience FK only — orders keep their own shipping fee snapshot below,
    // so this being SET NULL on zone deletion never affects historical totals.
    shippingZoneId: uuid('shipping_zone_id').references(() => shippingZones.id, {
      onDelete: 'set null',
    }),
    // Name snapshot paired with shippingZoneId, same pattern as order_items /
    // order_item_components (decision #8) — a renamed or deleted shipping
    // zone must never change what a past order displays as its shipping
    // method. Nullable because shippingZoneId itself is nullable.
    shippingZoneNameEn: text('shipping_zone_name_en'),
    shippingZoneNameAr: text('shipping_zone_name_ar'),
    status: orderStatusEnum('status').notNull().default('PENDING_PAYMENT'),
    paymentProvider: paymentProviderEnum('payment_provider').notNull(),
    paymentStatus: paymentStatusEnum('payment_status').notNull().default('UNPAID'),
    // Returned by the chosen PaymentProvider adapter's initiate() at order
    // creation (decision #10) — e.g. { handle, amountMinor, reference } for
    // INSTAPAY_MANUAL, null for COD. A snapshot, not a live settings lookup:
    // if the business changes its InstaPay handle later, an order already
    // placed must keep showing what the customer was originally told to pay
    // to (decision #8's snapshot philosophy applied to payment instructions).
    paymentInstructions: jsonb('payment_instructions'),
    // No multi-currency support in V1 (money is always EGP per decision #1) —
    // stored anyway so historical rows are self-describing if that ever changes.
    currency: text('currency').notNull().default('EGP'),
    subtotalMinor: integer('subtotal_minor').notNull(),
    shippingFeeMinor: integer('shipping_fee_minor').notNull().default(0),
    discountMinor: integer('discount_minor').notNull().default(0),
    totalMinor: integer('total_minor').notNull(),
    // FOKAK OS finance (Phase A): the running total of non-voided
    // collections against this order. A deliberate, justified denormalization
    // (unlike every other derived total in this system) — it's written
    // atomically, in the same transaction, by the same code
    // (syncPaymentStatusFromCollections) that computes it from the
    // collections table, so there's no independent-guess drift risk. Exists
    // so orders/repository.ts's finance-summary queries (total sales,
    // outstanding receivables) never need to reach into the finance
    // module's collections table directly, which the module-boundary rule
    // (the project's design notes §4) forbids.
    collectedMinor: integer('collected_minor').notNull().default(0),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    // THE CUSTOMER'S LOOKUP TOKEN (owner, 2026-10-25; migration 0018). An unguessable random value, given to the customer
    // on the confirmation page as their tracking link, and the ONLY way a guest can look an order up or send its payment
    // reference. The counting order number (FOKAK-0000NN) stays the human reference for the shop and the admin; it is
    // guessable, so on its own — even with the phone — it opens nothing (the number + phone lookup let anyone with a
    // phone number step through every order). Nullable: orders placed before 0018 have none, and get no online lookup
    // (owner's decision: their customers ask the shop). Booth sales keep their own receipt key (idempotencyKey).
    lookupToken: text('lookup_token').unique(),
    // FOKAK OS Phase E: a booth device's own client-generated reference,
    // shown/printed at ring time before the real orderNumber exists (an
    // offline sale hasn't been allocated one yet — that only happens at
    // sync, inside the transaction that also writes this row). Purely
    // informational once synced; orderNumber stays the one real identifier.
    localReceiptNumber: text('local_receipt_number'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // 01 + operator prefix (0/1/2/5) + 8 digits — see EGYPTIAN_MOBILE_REGEX
    // in packages/shared/src/contracts/checkout.ts, which this mirrors.
    // NULL is allowed (FOKAK OS finance, Phase A: an anonymous booth/manual
    // sale) — every website-checkout write path still always supplies a
    // real phone, so this only ever matters for the new admin-created-sale
    // path.
    check(
      'orders_customer_phone_eg_mobile',
      sql`${table.customerPhone} IS NULL OR ${table.customerPhone} ~ '^01[0125][0-9]{8}$'`,
    ),
    check('orders_shipping_pin_both_or_neither', sql`(${table.shippingLatitude} IS NULL) = (${table.shippingLongitude} IS NULL)`),
    check(
      'orders_shipping_pin_in_range',
      sql`${table.shippingLatitude} IS NULL OR (${table.shippingLatitude} BETWEEN -90 AND 90 AND ${table.shippingLongitude} BETWEEN -180 AND 180)`,
    ),
  ],
);

export const orderItems = pgTable('order_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  kind: orderItemKindEnum('kind').notNull(),
  // Convenience FKs only — this row's snapshot columns below are the source
  // of truth for what the customer actually ordered (decision #8).
  productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
  flavorVariantId: uuid('flavor_variant_id').references(() => flavorVariants.id, {
    onDelete: 'set null',
  }),
  boxSizeId: uuid('box_size_id').references(() => boxSizes.id, { onDelete: 'set null' }),
  // The flavor variant's name for a PRODUCT line ("10 pcs", "500g"), the box
  // size's for a BOX line, the free-text description for a manual sale.
  nameEnSnapshot: text('name_en_snapshot').notNull(),
  nameArSnapshot: text('name_ar_snapshot').notNull(),
  // The PRODUCT's name, snapshotted beside the variant's — "Dallamha",
  // "Zay Ma Teegy". Added 2026-09-23 (migration 0012) because the variant
  // name alone identifies nothing: every Cookie Fries variant is called
  // "10 pcs", so three different Cookie Fries lines on one order all read
  // "10 pcs" and could not be told apart on the confirmation, the lookup,
  // the receipt or the admin order page.
  //
  // Nullable and deliberately NOT backfilled. A BOX line and a manual
  // sale's free-text line genuinely have no product; and for orders placed
  // before this column existed there is nothing to snapshot — decision #8
  // says an order displays what it displayed, so resolving the name live
  // from today's catalog would be the exact thing that decision forbids.
  // Consumers render the variant name alone when this is null.
  productNameEnSnapshot: text('product_name_en_snapshot'),
  productNameArSnapshot: text('product_name_ar_snapshot'),
  unitPriceMinor: integer('unit_price_minor').notNull(),
  quantity: integer('quantity').notNull(),
  lineTotalMinor: integer('line_total_minor').notNull(),
  // FOKAK OS Phase B — per-unit ingredient+packaging cost at the moment
  // this line was sold (decision #8's snapshot philosophy applied to cost,
  // not just price), derived live from the flavor variant's current recipe
  // via modules/recipes/service.ts's getCostSnapshotForVariant and rounded
  // to the nearest piastre exactly once, here. Nullable: most flavor
  // variants have no recipe yet, and no cost can be fabricated for those.
  // Per-unit like unitPriceMinor (not multiplied by quantity) — for a BOX
  // line this is the cost of assembling ONE box, summed from its
  // order_item_components below.
  costSnapshotMinor: integer('cost_snapshot_minor'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const orderItemComponents = pgTable('order_item_components', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderItemId: uuid('order_item_id')
    .notNull()
    .references(() => orderItems.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
  flavorVariantId: uuid('flavor_variant_id').references(() => flavorVariants.id, {
    onDelete: 'set null',
  }),
  productNameEnSnapshot: text('product_name_en_snapshot').notNull(),
  productNameArSnapshot: text('product_name_ar_snapshot').notNull(),
  flavorNameEnSnapshot: text('flavor_name_en_snapshot').notNull(),
  flavorNameArSnapshot: text('flavor_name_ar_snapshot').notNull(),
  quantity: integer('quantity').notNull(),
  // For a BOX piece: what one of it added to the box's price — its product's box surcharge when the
  // order was placed (decision #3 as revised 2026-09-28). 0 for sauces, and for every box piece
  // ordered before surcharges existed.
  unitPriceMinor: integer('unit_price_minor').notNull().default(0),
  // FOKAK OS Phase B — per-unit cost of this specific flavor variant (not
  // multiplied by this component's own quantity, same per-unit convention
  // as unitPriceMinor above). Nullable, same reasoning as order_items'
  // costSnapshotMinor.
  costSnapshotMinor: integer('cost_snapshot_minor'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const orderEvents = pgTable('order_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  fromStatus: orderStatusEnum('from_status'),
  toStatus: orderStatusEnum('to_status'),
  note: text('note'),
  payload: jsonb('payload'),
  actingAdminId: uuid('acting_admin_id').references(() => adminUsers.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
