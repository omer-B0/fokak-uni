import { LIVE_ORDER } from '../../lib/live-order.js';
import { and, asc, desc, eq, gt, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import { setLockTimeout } from '../../lib/locks.js';
import { onShopDay } from '../../lib/shop-time.js';
import {
  boxSizes,
  categories,
  flavorVariants,
  orderEvents,
  orderItemComponents,
  orderItems,
  orders,
  paymentAttempts,
  products,
} from '../../db/schema/index.js';
import { formatOrderNumber } from '../../lib/order-number.js';
import type { OrderStatus } from '../../lib/order-status.js';
import { tallyTeams, type TeamRow } from '../../lib/team.js';

// FOKAK OS finance (Phase A) — the channel a sale came through. Derived
// from the schema rather than duplicated as a hand-written union, so it
// can never drift from the DB enum (see db/schema/enums.ts's saleChannelEnum).
export type SaleChannel = (typeof orders.$inferSelect)['channel'];

export async function findVariantsForPricing(db: Queryable, ids: string[]) {
  if (ids.length === 0) return [];
  return db
    .select({
      id: flavorVariants.id,
      priceMinor: flavorVariants.priceMinor,
      status: flavorVariants.status,
      nameEn: flavorVariants.nameEn,
      nameAr: flavorVariants.nameAr,
      isBoxEligible: products.isBoxEligible,
      productNameEn: products.nameEn,
      productNameAr: products.nameAr,
      // The free-sauce rule: `includedSauceCups` is how many cups a line includes (an explicit admin field, not the
      // variant slug); `categorySlug` proves a chosen sauce really is a sauce (categories are not editable in the
      // admin). LEFT join on categories because products.categoryId is nullable.
      includedSauceCups: flavorVariants.includedSauceCups,
      categorySlug: categories.slug,
      boxSurchargeMinor: products.boxSurchargeMinor,
      productStatus: products.status,
    })
    .from(flavorVariants)
    .innerJoin(products, eq(flavorVariants.productId, products.id))
    .leftJoin(categories, eq(products.categoryId, categories.id))
    .where(inArray(flavorVariants.id, ids));
}

// The default sauces (products with a "Default sauce" rank) as flavor-variant ids, in rank order: the prefill
// order is meaningful (a 500g line takes the first two). Explicit rank, not slugs: slugs are hand-edited in the
// admin (2026-09-22). Availability is filtered here so a sold-out default is skipped rather than prefilled and then
// rejected by pricing a moment later. A sauce product has one variant; if it has several, the first by its own order.
//
// Only a sauce a customer could SEE counts (2026-09-28): an ACTIVE product with a priced variant, the same rule as
// the public menu. It used to ignore the product's status, so archiving the white chocolate sauce to replace it
// with Kinder would have gone on prefilling the archived one into every line that chose no sauces.
export async function findDefaultSauceVariantIds(db: Queryable) {
  const rows = await db
    .select({ id: flavorVariants.id, productId: products.id })
    .from(flavorVariants)
    .innerJoin(products, eq(flavorVariants.productId, products.id))
    .where(
      and(
        isNotNull(products.defaultSauceRank),
        eq(products.status, 'ACTIVE'),
        eq(flavorVariants.status, 'AVAILABLE'),
        gt(flavorVariants.priceMinor, 0),
      ),
    )
    .orderBy(asc(products.defaultSauceRank), asc(flavorVariants.sortOrder));
  const seen = new Set<string>();
  return rows.filter((row) => !seen.has(row.productId) && seen.add(row.productId)).map((row) => row.id);
}

export async function findBoxSizesForPricing(db: Queryable, ids: string[]) {
  if (ids.length === 0) return [];
  return db.select().from(boxSizes).where(inArray(boxSizes.id, ids));
}


export async function findOrderByIdempotencyKey(db: Queryable, idempotencyKey: string) {
  const [row] = await db
    .select()
    .from(orders)
    .where(eq(orders.idempotencyKey, idempotencyKey))
    .limit(1);
  return row ?? null;
}

export async function findOrderById(db: Queryable, id: string) {
  const [row] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
  return row ?? null;
}

// Reads the order AND row-locks it until the surrounding transaction ends. Every
// path that decides "this order may change" from its current state must read it
// through this, inside its transaction, so two such paths run one after the other
// instead of both acting on the same stale read (the four payment races). Postgres
// hands a waiting locker the row as last committed, so its re-check is current.
// FOR NO KEY UPDATE, not FOR UPDATE: it serializes against itself exactly the same,
// but does not block a plain insert of a child row (collections, order_events) whose
// foreign-key check only takes a KEY SHARE lock on the order.
//
// A bounded wait (owner, 2026-10-05): `SET LOCAL lock_timeout` for the rest of this transaction. A request
// queued behind a stalled holder gives up after LOCK_TIMEOUT with Postgres error 55P03, which the error
// handler answers as a retryable 503 BUSY_NOTHING_SAVED (lib/dbErrors.ts) — the transaction rolled back,
// so it is true — instead of waiting forever while holding a pool connection. ALWAYS call this with a
// transaction: outside one, SET LOCAL does nothing.
export async function lockOrderById(tx: Queryable, id: string) {
  await setLockTimeout(tx);
  const [row] = await tx.select().from(orders).where(eq(orders.id, id)).limit(1).for('no key update');
  return row ?? null;
}

// The customer's lookup token (migration 0018). A NULL token (an order placed before 0018) never matches: the parameter
// is a validated 22-character string.
export async function findOrderByLookupToken(db: Queryable, token: string) {
  const [row] = await db.select().from(orders).where(eq(orders.lookupToken, token)).limit(1);
  return row ?? null;
}

// FOKAK OS Phase E — resolves a receipt QR/link by EITHER the client-
// generated idempotencyKey (works before the real order number exists,
// i.e. before an offline sale has synced) or the real order number (works
// after). Restricted to BOOTH-channel orders at the call site
// (orders/service.ts's getReceiptByIdentifier), never here — this stays a
// plain lookup-by-either-identifier query.
export async function findOrderByReceiptIdentifier(db: Queryable, identifier: string) {
  const [row] = await db
    .select()
    .from(orders)
    .where(or(eq(orders.idempotencyKey, identifier), eq(orders.orderNumber, identifier)))
    .limit(1);
  return row ?? null;
}

export async function findOrderItemsByOrderId(db: Queryable, orderId: string) {
  return db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
}

export async function findOrderItemComponents(db: Queryable, orderItemIds: string[]) {
  if (orderItemIds.length === 0) return [];
  return db
    .select()
    .from(orderItemComponents)
    .where(inArray(orderItemComponents.orderItemId, orderItemIds));
}

export async function findOrderEventsByOrderId(db: Queryable, orderId: string) {
  return db.select().from(orderEvents).where(eq(orderEvents.orderId, orderId)).orderBy(desc(orderEvents.createdAt));
}

// Allocates the next customer-facing order number from order_number_seq —
// a Postgres sequence is inherently collision-free under concurrency, no
// retry loop needed (the project's design notes decision #6).
export async function nextOrderNumber(tx: Queryable): Promise<string> {
  const rows = await tx.execute<{ value: string }>(sql`select nextval('order_number_seq') as value`);
  const row = Array.isArray(rows) ? rows[0] : undefined;
  if (!row) throw new Error('Failed to allocate order number');
  return formatOrderNumber(Number(row.value));
}

export async function insertOrderRow(tx: Queryable, values: typeof orders.$inferInsert) {
  const [row] = await tx.insert(orders).values(values).returning();
  if (!row) throw new Error('Failed to insert order');
  return row;
}

// Minimal repository primitive for status transitions — full admin
// auth/routes/order_events wiring is Phase 4. Deliberately sets only
// `status` and `updatedAt`: placedAt is immutable and must never appear in
// an orders UPDATE (see the column comment in db/schema/orders.ts and the
// accompanying immutability test).
export async function updateOrderStatus(tx: Queryable, orderId: string, status: OrderStatus) {
  const [row] = await tx
    .update(orders)
    .set({ status, updatedAt: new Date() })
    .where(eq(orders.id, orderId))
    .returning();
  if (!row) throw new Error(`Failed to update order ${orderId}`);
  return row;
}

export async function insertOrderItemRow(tx: Queryable, values: typeof orderItems.$inferInsert) {
  const [row] = await tx.insert(orderItems).values(values).returning();
  if (!row) throw new Error('Failed to insert order item');
  return row;
}

export async function insertOrderItemComponentRows(
  tx: Queryable,
  values: (typeof orderItemComponents.$inferInsert)[],
) {
  if (values.length === 0) return;
  await tx.insert(orderItemComponents).values(values);
}

// Stamped with clock_timestamp() — when the row is WRITTEN — not the column default now(), which is when the
// TRANSACTION STARTED (2026-10-07). Under the order lock a transaction can start first and write second; with now()
// its event sorted BEFORE one written earlier, and the admin's order timeline showed the steps out of order (found
// by the payment-race test: a cancel listed before the proof it followed).
export async function insertOrderEvent(tx: Queryable, values: typeof orderEvents.$inferInsert) {
  await tx.insert(orderEvents).values({ createdAt: sql`clock_timestamp()` as unknown as Date, ...values });
}

export async function insertPaymentAttempt(tx: Queryable, values: typeof paymentAttempts.$inferInsert) {
  const [row] = await tx.insert(paymentAttempts).values(values).returning();
  if (!row) throw new Error('Failed to insert payment attempt');
  return row;
}

// --- Admin ---

export async function findOrdersAdmin(
  db: Queryable,
  options: { status?: OrderStatus; channel?: SaleChannel; limit: number; offset: number },
) {
  const conditions = [];
  if (options.status) conditions.push(eq(orders.status, options.status));
  if (options.channel) conditions.push(eq(orders.channel, options.channel));
  return db
    .select()
    .from(orders)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(orders.placedAt))
    .limit(options.limit)
    .offset(options.offset);
}


// FOKAK OS finance — backs the finance dashboard's three sales figures, side by side, each labelled for
// what it is (owner-approved 2026-09-20): Collected, To collect, Booked. Lives here (not in
// modules/finance) because it only reads orders' own columns; finance calls orders/service.ts's
// getSalesSummaryForFinance rather than querying this table (the project's design notes §4). collectedMinor is the running
// total of active collections that syncPaymentStatusFromCollections / verifyPaymentAdmin / the POS keep on
// each order, so nothing here reaches into the collections table.
//  - booked: total of live orders, paid or not (a COD order is booked the moment it is placed).
//  - collected: money received on live orders.
//  - toCollect / awaitingPayment: live orders not yet PAID, what is still owed / how many. An order marked
//    PAID has nothing left to collect, whatever collectedMinor says (that covers InstaPay orders verified
//    before verification wrote a collection).
//  - heldOnCancelled: money received on CANCELLED orders and not refunded. Not "collected" (the sale did not
//    happen) and not booked, but it is real money still held, so the dashboard says so.
//  - collectedForBookCash: money received on every order that is not REFUNDED, i.e. including cash still held
//    on a cancelled order. Book cash is a cash-in-hand figure, so only a refund (money handed back) removes it.
export async function findSalesSummaryForFinance(db: Queryable) {
  const [row] = await db
    .select({
      bookedMinor: sql<number>`coalesce(sum(${orders.totalMinor}) filter (where ${LIVE_ORDER}), 0)::int`,
      collectedMinor: sql<number>`coalesce(sum(${orders.collectedMinor}) filter (where ${LIVE_ORDER}), 0)::int`,
      toCollectMinor: sql<number>`coalesce(sum(greatest(${orders.totalMinor} - ${orders.collectedMinor}, 0)) filter (where ${LIVE_ORDER} and ${orders.paymentStatus} <> 'PAID'), 0)::int`,
      awaitingPaymentCount: sql<number>`count(*) filter (where ${LIVE_ORDER} and ${orders.paymentStatus} <> 'PAID' and ${orders.totalMinor} > ${orders.collectedMinor})::int`,
      heldOnCancelledMinor: sql<number>`coalesce(sum(${orders.collectedMinor}) filter (where ${orders.status} = 'CANCELLED'), 0)::int`,
      heldOnCancelledCount: sql<number>`count(*) filter (where ${orders.status} = 'CANCELLED' and ${orders.collectedMinor} > 0)::int`,
      collectedForBookCashMinor: sql<number>`coalesce(sum(${orders.collectedMinor}) filter (where ${orders.status} <> 'REFUNDED'), 0)::int`,
    })
    .from(orders);

  return (
    row ?? {
      bookedMinor: 0,
      collectedMinor: 0,
      toCollectMinor: 0,
      awaitingPaymentCount: 0,
      heldOnCancelledMinor: 0,
      heldOnCancelledCount: 0,
      collectedForBookCashMinor: 0,
    }
  );
}

// FOKAK OS finance (Phase A) — the only orders-table mutation triggered by
// a collection being recorded/voided. Owned here (not in modules/finance)
// per the module-boundary rule; finance/service.ts calls
// orders/service.ts's syncPaymentStatusFromCollections, which calls this.
export async function updateOrderCollectedAndPaymentStatus(
  tx: Queryable,
  orderId: string,
  collectedMinor: number,
  paymentStatus: typeof orders.$inferInsert.paymentStatus,
) {
  const [row] = await tx
    .update(orders)
    .set({ collectedMinor, paymentStatus, updatedAt: new Date() })
    .where(eq(orders.id, orderId))
    .returning();
  return row ?? null;
}

// Backs the admin dashboard landing page. Definitions (documented again in
// the project's design notes' settings/dashboard notes since they're not obvious from the
// column names alone):
//  - today: placed_at falls on the current CAIRO calendar day (lib/shop-time.ts; was the UTC day until
//    2026-10-21, which put every order from midnight to 2am/3am Cairo on the previous day).
//  - awaitingVerification: status = AWAITING_VERIFICATION — payment proof
//    submitted, needs an admin to approve/reject.
//  - needingAction: status in (CONFIRMED, PREPARING, OUT_FOR_DELIVERY) —
//    payment is settled (or COD, which never needs verification) and the
//    order is not yet DELIVERED; staff owe the next step. Deliberately
//    excludes AWAITING_VERIFICATION (counted separately above) and
//    PENDING_PAYMENT (waiting on the customer, not staff).
//  - bookedThisWeek: sum of total_minor for LIVE orders (not cancelled, not refunded; see LIVE_ORDER)
//    placed in the last rolling 7 days, paid or not. Same definition as the finance dashboard's
//    "Booked", so the two cannot disagree. (Called "revenue" until 2026-09-20; it never was: it counted
//    unpaid cash on delivery.) It now also counts orders still awaiting payment.
// `asOf` exists for tests (a fixed instant in summer and in winter); the dashboard always passes nothing.
export async function findDashboardStatsAdmin(db: Queryable, asOf?: Date) {
  const [[todayRow], [awaitingRow], [needingActionRow], [revenueRow]] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(orders)
      .where(onShopDay(orders.placedAt, asOf)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.status, 'AWAITING_VERIFICATION')),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(orders)
      .where(inArray(orders.status, ['CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY'])),
    db
      .select({ total: sql<number>`coalesce(sum(${orders.totalMinor}), 0)::int` })
      .from(orders)
      .where(and(sql`${orders.placedAt} >= now() - interval '7 days'`, LIVE_ORDER)),
  ]);

  return {
    todayOrderCount: todayRow?.count ?? 0,
    awaitingVerificationCount: awaitingRow?.count ?? 0,
    needingActionCount: needingActionRow?.count ?? 0,
    bookedThisWeekMinor: revenueRow?.total ?? 0,
  };
}

export async function findPaymentAttemptsByOrderId(db: Queryable, orderId: string) {
  return db
    .select()
    .from(paymentAttempts)
    .where(eq(paymentAttempts.orderId, orderId))
    .orderBy(desc(paymentAttempts.createdAt));
}

export async function findPaymentAttemptById(db: Queryable, id: string) {
  const [row] = await db.select().from(paymentAttempts).where(eq(paymentAttempts.id, id)).limit(1);
  return row ?? null;
}

export async function updatePaymentAttemptById(
  db: Queryable,
  id: string,
  values: Partial<typeof paymentAttempts.$inferInsert>,
) {
  const [row] = await db
    .update(paymentAttempts)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(paymentAttempts.id, id))
    .returning();
  return row ?? null;
}

export async function updateOrderPaymentStatus(
  db: Queryable,
  orderId: string,
  paymentStatus: typeof orders.$inferInsert.paymentStatus,
) {
  const [row] = await db
    .update(orders)
    .set({ paymentStatus, updatedAt: new Date() })
    .where(eq(orders.id, orderId))
    .returning();
  return row ?? null;
}

// Team Cookie vs Team Brownie (post-Phase-8 redesign) — resolves each
// flavor variant id's product category slug + product slug in one query,
// for orders/service.ts's loadOrderSummary to classify a single order's
// team from data it already fetched (itemRows/componentRows), without a
// second per-order aggregate query. Keyed on flavorVariantId, not
// productId: order_items/order_item_components only ever populate the
// flavorVariantId convenience FK for a real catalog line (see
// createOrder's insertOrderItemRow calls) — productId is left null there.
// The team a product counts for: its own (Zay Ma Teegy is BOTH), else its category's. Explicit fields, not slugs.
const effectiveTeam = sql<TeamRow['team']>`coalesce(${products.team}, ${categories.team})`;

export async function findVariantTeamInfoByIds(db: Queryable, flavorVariantIds: string[]) {
  if (flavorVariantIds.length === 0) return [];
  return db
    .select({ flavorVariantId: flavorVariants.id, team: effectiveTeam })
    .from(flavorVariants)
    .innerJoin(products, eq(flavorVariants.productId, products.id))
    .leftJoin(categories, eq(products.categoryId, categories.id))
    .where(inArray(flavorVariants.id, flavorVariantIds));
}

// The site-wide, real-data-only Team Cookie vs Team Brownie tally (GET
// /orders/team-score) — sums real sold quantities straight from
// order_items/order_item_components, joined live to each flavor variant's
// current product/category (never a cached or snapshotted classification,
// since a product's category could change after an order was placed).
// Cancelled AND refunded orders are excluded (LIVE_ORDER, above): a cancelled order was never really sold,
// and a refunded one was given back, so neither counts toward a team's public score. Box
// components can never carry the "both" (Zay Ma Teegy) product, since it
// is deliberately not box-eligible — see the project's design notes' catalog seed entry.
export async function findTeamScoreTotals(db: Queryable) {
  const productRows = await db
    .select({
      team: effectiveTeam,
      units: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(flavorVariants, eq(orderItems.flavorVariantId, flavorVariants.id))
    .innerJoin(products, eq(flavorVariants.productId, products.id))
    .leftJoin(categories, eq(products.categoryId, categories.id))
    .where(and(eq(orderItems.kind, 'PRODUCT'), LIVE_ORDER))
    .groupBy(effectiveTeam);

  const componentRows = await db
    .select({
      team: effectiveTeam,
      units: sql<number>`coalesce(sum(${orderItemComponents.quantity}), 0)::int`,
    })
    .from(orderItemComponents)
    .innerJoin(orderItems, eq(orderItemComponents.orderItemId, orderItems.id))
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(flavorVariants, eq(orderItemComponents.flavorVariantId, flavorVariants.id))
    .innerJoin(products, eq(flavorVariants.productId, products.id))
    .leftJoin(categories, eq(products.categoryId, categories.id))
    .where(LIVE_ORDER)
    .groupBy(effectiveTeam);

  return tallyTeams(productRows, componentRows);
}

// How many past order lines reference a flavor variant (standalone lines and box contents), for the admin's
// delete confirmation. Past orders keep their own snapshot names and prices, so this is information, not a block.
export async function countOrderLinesForVariant(db: Queryable, flavorVariantId: string) {
  const [lines] = await db.select({ n: sql<number>`count(*)::int` }).from(orderItems).where(eq(orderItems.flavorVariantId, flavorVariantId));
  const [components] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(orderItemComponents)
    .where(eq(orderItemComponents.flavorVariantId, flavorVariantId));
  return (lines?.n ?? 0) + (components?.n ?? 0);
}

// --- Customer accounts (2026-09-25) ---

// Every order silently linked to this person, newest first. The link is the
// customers row the guest checkout already creates from the phone number
// (customers/service.ts's findOrCreateCustomerByPhone), which is why a new
// account sees its owner's past GUEST orders immediately, with no backfill
// and without touching a single orders row (decision #8).
//
// BOOTH orders are excluded: a booth sale is usually anonymous and is only
// attached to a customer when staff typed a phone, so showing one in a
// website account would be surprising at best.
export async function findOrdersByCustomerId(db: Queryable, customerId: string, limit: number) {
  return db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.customerId, customerId), ne(orders.channel, 'BOOTH')))
    .orderBy(desc(orders.placedAt))
    .limit(limit);
}

// The name this person last gave at checkout, used to seed a new account's
// display name. Read-only: it never writes back to the order.
export async function findLatestCustomerNameByCustomerId(db: Queryable, customerId: string) {
  const [row] = await db
    .select({ customerName: orders.customerName })
    .from(orders)
    .where(eq(orders.customerId, customerId))
    .orderBy(desc(orders.placedAt))
    .limit(1);
  return row?.customerName ?? null;
}
