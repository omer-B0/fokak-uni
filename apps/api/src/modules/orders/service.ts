import { randomBytes, randomUUID } from 'node:crypto';
import type {
  CartLineInput,
  CreatePosSaleRequest,
  CreateOrderRequest,
  CreateOrderResponse,
  OrderSummary,
  PaymentStatus,
  PosPaymentMethod,
  PricedLine,
  QuoteRequest,
  QuoteResponse,
} from '@fokak/shared';
import { inPinArea, MAX_ORDER_TOTAL_MINOR, withinOrderTotalBound } from '@fokak/shared';
import { pinAreaForGovernorate } from '../shipping/service.js';
import type { Db, Queryable } from '../../db/client.js';
import { isUniqueViolation } from '../../lib/dbErrors.js';
import { AppError } from '../../lib/errors.js';
import {
  countOrderLinesForVariant,
  findBoxSizesForPricing,
  findDashboardStatsAdmin,
  findOrderById,
  findOrderByIdempotencyKey,
  findOrderByLookupToken,
  findOrderByReceiptIdentifier,
  findOrderEventsByOrderId,
  findOrderItemComponents,
  findOrderItemsByOrderId,
  findOrdersAdmin,
  findOrdersByCustomerId,
  findLatestCustomerNameByCustomerId,
  findPaymentAttemptById,
  findPaymentAttemptsByOrderId,
  findSalesSummaryForFinance,
  findTeamScoreTotals,
  findDefaultSauceVariantIds,
  findVariantsForPricing,
  findVariantTeamInfoByIds,
  type SaleChannel,
  insertOrderEvent,
  insertOrderItemComponentRows,
  insertOrderItemRow,
  insertOrderRow,
  insertPaymentAttempt,
  lockOrderById,
  nextOrderNumber,
  updateOrderCollectedAndPaymentStatus,
  updateOrderPaymentStatus,
  updateOrderStatus,
  updatePaymentAttemptById,
} from './repository.js';
import { getShippingProvider } from '../shipping/registry.js';
import { getPaymentProvider } from '../payments/registry.js';
// IMPORT CYCLE, on purpose: finance/service.ts imports this file too (getSalesSummaryForFinance,
// syncPaymentStatusFromCollections). It is safe because each module only uses the other's exports
// INSIDE function bodies, which run after both modules have finished loading. Do not "fix" it by
// moving this call to module scope, or by capturing the import in a top-level const: that makes
// correctness depend on which module happens to load first, and can throw a ReferenceError at
// startup. The alternative (orders writing to the collections table itself) breaks the module rule
// in the project's design notes §4. See docs/phases/02-fokak-os.md.
import { recordVerifiedPaymentCollection } from '../finance/service.js';
import { getStoreGate } from '../settings/service.js';
import { findOrCreateCustomerByPhone } from '../customers/service.js';
import { getCostSnapshotForVariant } from '../recipes/service.js';
import { checkRateLimit } from '../../lib/rateLimit.js';
import { canTransitionOrderStatus, type OrderStatus } from '../../lib/order-status.js';
import { classifyOrderTeam, tallyTeams } from '../../lib/team.js';
import type { createManualSaleBodySchema } from './adminSchemas.js';
import type { z } from 'zod';
import {
  priceCart,
  type CatalogBoxSize,
  type CatalogLookup,
  type CatalogVariant,
  type ShippingZoneInfo,
} from './priceCart.js';

function collectVariantIds(items: CartLineInput[]): string[] {
  const ids = new Set<string>();
  for (const item of items) {
    if (item.kind === 'PRODUCT') {
      ids.add(item.flavorVariantId);
      // Chosen free sauces are variants like any other and have to be in
      // the same catalog snapshot — priceCart looks each one up to prove
      // it's really a sauce and to snapshot its names. Without this every
      // sauce would resolve to SAUCE_NOT_FOUND.
      for (const sauceVariantId of item.sauceFlavorVariantIds ?? []) ids.add(sauceVariantId);
    } else {
      for (const component of item.items) ids.add(component.flavorVariantId);
    }
  }
  return Array.from(ids);
}

function collectBoxSizeIds(items: CartLineInput[]): string[] {
  return Array.from(new Set(items.filter((item) => item.kind === 'BOX').map((item) => item.boxSizeId)));
}

async function buildPricingInputs(
  db: Queryable,
  items: CartLineInput[],
  governorate: string | undefined,
): Promise<{ catalog: CatalogLookup; shippingZone: ShippingZoneInfo }> {
  // The defaults are resolved FIRST, and their ids go into the variant lookup with the cart's own.
  //
  // They used to be fetched alongside it, which meant a line that omitted `sauceFlavorVariantIds`
  // fell back to defaults that were never loaded — and then failed SAUCE_NOT_FOUND, the exact error
  // collectVariantIds' comment warns about, on the documented fallback path. Live effect: a Cookie
  // Fries line saved in a customer's cart before those variants gained "Free sauce cups"
  // (2026-09-22) carries no sauce array, so the cart showed "This item is no longer available".
  //
  // Sequenced rather than topped up afterwards: one small extra round trip per quote is worth more
  // than a branch that only runs on the path nobody exercises, which is how this got through.
  const defaultSauceVariantIds = await findDefaultSauceVariantIds(db);
  const [variantRows, boxSizeRows, shippingZoneRow] = await Promise.all([
    findVariantsForPricing(db, Array.from(new Set([...collectVariantIds(items), ...defaultSauceVariantIds]))),
    findBoxSizesForPricing(db, collectBoxSizeIds(items)),
    governorate ? getShippingProvider('ZONE_FLAT_RATE').resolve(db, governorate) : Promise.resolve(null),
  ]);

  const variantsById = new Map<string, CatalogVariant>(
    variantRows.map((row) => [
      row.id,
      {
        priceMinor: row.priceMinor,
        status: row.status,
        isBoxEligible: row.isBoxEligible,
        nameEn: row.nameEn,
        nameAr: row.nameAr,
        productNameEn: row.productNameEn,
        productNameAr: row.productNameAr,
        includedSauceCups: row.includedSauceCups,
        categorySlug: row.categorySlug,
        boxSurchargeMinor: row.boxSurchargeMinor,
        productStatus: row.productStatus,
      },
    ]),
  );

  const boxSizesById = new Map<string, CatalogBoxSize>(
    boxSizeRows.map((row) => [
      row.id,
      {
        nameEn: row.nameEn,
        nameAr: row.nameAr,
        capacity: row.capacity,
        minPerVariant: row.minPerVariant,
        maxPerVariant: row.maxPerVariant,
        requireFull: row.requireFull,
        basePriceMinor: row.basePriceMinor,
        pricingMode: row.pricingMode,
        isActive: row.isActive,
      },
    ]),
  );

  const shippingZone: ShippingZoneInfo = shippingZoneRow
    ? {
        id: shippingZoneRow.zoneId,
        nameEn: shippingZoneRow.zoneNameEn,
        nameAr: shippingZoneRow.zoneNameAr,
        feeMinor: shippingZoneRow.feeMinor,
        freeShippingThresholdMinor: shippingZoneRow.freeShippingThresholdMinor,
      }
    : null;

  // The defaults are resolved here, not inside priceCart, so that pricing
  // stays framework- and database-free and remains cheap to unit test.
  return { catalog: { variantsById, boxSizesById, defaultSauceVariantIds }, shippingZone };
}

/**
 * Refuses an order whose money would not fit (2026-09-29): every path that creates an order — website checkout and
 * its quote, the booth POS, the admin manual sale — calls this with each total it is about to write, BEFORE anything
 * is written. See MAX_ORDER_TOTAL_MINOR (packages/shared/src/contracts/checkout.ts). A 422, never a 500.
 */
export function assertOrderTotalWithinBound(...amountsMinor: number[]): void {
  if (amountsMinor.every(withinOrderTotalBound)) return;
  throw new AppError(422, 'ORDER_TOO_LARGE', 'This order is larger than a single order can be — please split it or contact us', {
    maxTotalMinor: MAX_ORDER_TOTAL_MINOR,
  });
}

export async function quoteCart(db: Db, request: QuoteRequest): Promise<QuoteResponse> {
  const [{ catalog, shippingZone }, publicSettings] = await Promise.all([
    buildPricingInputs(db, request.items, request.governorate),
    getStoreGate(db),
  ]);
  const priced = priceCart(request.items, catalog, shippingZone);
  assertOrderTotalWithinBound(priced.subtotalMinor, priced.totalMinor);

  return {
    valid: priced.valid,
    lines: priced.lines,
    lineErrors: priced.lineErrors,
    subtotalMinor: priced.subtotalMinor,
    shippingFeeMinor: priced.shippingFeeMinor,
    shippingZone: shippingZone
      ? {
          id: shippingZone.id,
          nameEn: shippingZone.nameEn,
          nameAr: shippingZone.nameAr,
          freeShippingThresholdMinor: shippingZone.freeShippingThresholdMinor,
        }
      : null,
    minOrderMinor: publicSettings.minOrderMinor,
    totalMinor: priced.totalMinor,
  };
}

// Exported for FOKAK OS Phase E's modules/pos/service.ts, which needs to
// return the freshly built order back to its caller after inserting the
// collection/inventory rows that live outside this module (service ->
// service, the correct direction — pos calls into orders, not the other
// way around).
export async function loadOrderSummary(db: Queryable, orderId: string): Promise<OrderSummary> {
  const [orderRow, itemRows, attemptRows] = await Promise.all([
    findOrderById(db, orderId),
    findOrderItemsByOrderId(db, orderId),
    findPaymentAttemptsByOrderId(db, orderId),
  ]);
  if (!orderRow) throw new Error(`Order ${orderId} not found while loading summary`);
  const componentRows = await findOrderItemComponents(db, itemRows.map((item) => item.id));
  // Most recent attempt first (repository orders by desc(createdAt)) — the
  // one whose rejection reason (if any) is actually current.
  const latestAttempt = attemptRows[0] ?? null;

  // Team Cookie vs Team Brownie (post-Phase-8 redesign) — resolve every
  // flavor variant this order actually touched (PRODUCT-kind lines + BOX
  // components) to its live product/category in one query, then tally
  // real sold units in JS from the rows already fetched above. Keyed on
  // flavorVariantId (not productId — order_items/order_item_components
  // never populate that convenience FK for a real catalog line, only
  // flavorVariantId; see createOrder's insertOrderItemRow calls). Live,
  // not snapshotted: a product's category assignment is current-catalog
  // truth, same trust boundary this system already uses for pricing
  // (decision #8 only protects name/price/cost snapshots, not
  // classification).
  const teamVariantIds = [
    ...itemRows.filter((item) => item.kind === 'PRODUCT' && item.flavorVariantId).map((item) => item.flavorVariantId as string),
    ...componentRows.filter((component) => component.flavorVariantId).map((component) => component.flavorVariantId as string),
  ];
  const teamInfoRows = await findVariantTeamInfoByIds(db, [...new Set(teamVariantIds)]);
  const teamInfoByVariantId = new Map(teamInfoRows.map((row) => [row.flavorVariantId, row]));
  const teamRows = (rows: Array<{ flavorVariantId: string | null; quantity: number }>) =>
    rows.flatMap((row) => {
      const info = row.flavorVariantId ? teamInfoByVariantId.get(row.flavorVariantId) : undefined;
      return info ? [{ team: info.team, units: row.quantity }] : [];
    });
  const { cookieUnits, brownieUnits, bothUnits } = tallyTeams(
    teamRows(itemRows.filter((item) => item.kind === 'PRODUCT')),
    teamRows(componentRows),
  );
  const teamBacked = classifyOrderTeam(cookieUnits, brownieUnits, bothUnits);

  // The id fields below fall back to '' only if the convenience FK was
  // SET NULL by a since-deleted catalog row (decision #8) — snapshot
  // columns are the source of truth for display; no route can currently
  // reach that path since admin delete doesn't exist until Phase 4.
  const lines: PricedLine[] = itemRows.map((item) => {
    const ownComponents = componentRows
      .filter((component) => component.orderItemId === item.id)
      .map((component) => ({
        flavorVariantId: component.flavorVariantId ?? '',
        productNameEn: component.productNameEnSnapshot,
        productNameAr: component.productNameArSnapshot,
        flavorNameEn: component.flavorNameEnSnapshot,
        flavorNameAr: component.flavorNameArSnapshot,
        quantity: component.quantity,
        // A box piece's snapshotted surcharge (0 for a sauce, and for every order before surcharges).
        surchargeMinor: component.unitPriceMinor,
      }));

    if (item.kind === 'PRODUCT') {
      const productSauces = ownComponents;
      return {
        kind: 'PRODUCT',
        // null for a manual sale's free-text line (no catalog linkage at
        // all — createManualSaleAdmin never sets flavorVariantId) or for
        // the since-deleted-variant case the pre-existing comment below
        // already flags.
        flavorVariantId: item.flavorVariantId ?? null,
        nameEn: item.nameEnSnapshot,
        nameAr: item.nameArSnapshot,
        // Omitted, not null, when the order predates migration 0012 or the
        // line is a manual sale's free text — the contract's field is
        // optional and every consumer falls back to the variant name alone.
        // Never resolved from today's catalog (decision #8).
        ...(item.productNameEnSnapshot && item.productNameArSnapshot
          ? { productNameEn: item.productNameEnSnapshot, productNameAr: item.productNameArSnapshot }
          : {}),
        quantity: item.quantity,
        unitPriceMinor: item.unitPriceMinor,
        lineTotalMinor: item.lineTotalMinor,
        // A PRODUCT line's components are its free sauces (a BOX line's are
        // its contents — same table, distinguished by the parent item's
        // kind). Left undefined rather than [] when there are none, so an
        // order placed before sauces existed reads back exactly as it did
        // before instead of gaining an empty array.
        ...(productSauces.length > 0 ? { sauces: productSauces } : {}),
      };
    }
    return {
      kind: 'BOX',
      boxSizeId: item.boxSizeId ?? '',
      nameEn: item.nameEnSnapshot,
      nameAr: item.nameArSnapshot,
      quantity: item.quantity,
      unitPriceMinor: item.unitPriceMinor,
      lineTotalMinor: item.lineTotalMinor,
      components: ownComponents,
    };
  });

  return {
    id: orderRow.id,
    orderNumber: orderRow.orderNumber,
    status: orderRow.status,
    paymentProvider: orderRow.paymentProvider,
    paymentStatus: orderRow.paymentStatus,
    customerPhone: orderRow.customerPhone,
    paymentInstructions: (orderRow.paymentInstructions as OrderSummary['paymentInstructions']) ?? null,
    paymentRejectionReason:
      orderRow.paymentStatus === 'FAILED' ? (latestAttempt?.rejectionReason ?? null) : null,
    subtotalMinor: orderRow.subtotalMinor,
    shippingFeeMinor: orderRow.shippingFeeMinor,
    totalMinor: orderRow.totalMinor,
    createdAt: orderRow.createdAt.toISOString(),
    lines,
    teamBacked,
  };
}

// The public, real-data-only Team Cookie vs Team Brownie tally (GET
// /orders/team-score) — see findTeamScoreTotals for the underlying query.
// MIN_UNITS_FOR_TEAM_SCORE is a display gate only (the project's design notes §1: "if there
// aren't enough orders yet to show a meaningful score, say so rather than
// displaying a fake number") — it never changes the real counts returned,
// only whether the frontend is told it's safe to present them as a
// leaderboard. "Both" units are shown but deliberately excluded from
// leadingTeam — the head-to-head score is Cookie vs Brownie; Zay Ma Teegy
// buyers opted out of picking a side.
const MIN_UNITS_FOR_TEAM_SCORE = 10;

export async function getTeamScore(db: Queryable) {
  const totals = await findTeamScoreTotals(db);
  const totalUnits = totals.cookieUnits + totals.brownieUnits + totals.bothUnits;
  const hasEnoughData = totalUnits >= MIN_UNITS_FOR_TEAM_SCORE;
  const leadingTeam = hasEnoughData
    ? (classifyOrderTeam(totals.cookieUnits, totals.brownieUnits, 0) as 'cookie' | 'brownie' | null)
    : null;
  return { ...totals, hasEnoughData, leadingTeam };
}

// (The personal tally by phone number — getPersonalTeamScore — was REMOVED on 2026-10-25: anyone could ask it about
// any number. It returns behind sign-in, asking who is signed in, never which phone.)

// The customer's lookup token (orders.lookup_token, migration 0018): 16 random bytes, base64url — 22 characters,
// matching LOOKUP_TOKEN_REGEX in @fokak/shared. Unguessable, unlike the counting order number.
export function newLookupToken(): string {
  return randomBytes(16).toString('base64url');
}

export async function createOrder(db: Db, request: CreateOrderRequest): Promise<CreateOrderResponse> {
  const existing = await findOrderByIdempotencyKey(db, request.idempotencyKey);
  if (existing) {
    // An idempotent retry gets the same token back: it is the same order, and the first answer may never have arrived.
    return { ...(await loadOrderSummary(db, existing.id)), lookupToken: existing.lookupToken };
  }

  // Read once, before the transaction: an idempotent replay above already
  // bypasses this (an order already placed while the store was open must
  // still be returned even if the store has since closed), and settings
  // changing mid-checkout is an acceptable race for a gate like this — the
  // gate is about honesty ("can this order be placed at all"), not the
  // money-safety guarantee STALE_CART provides for prices/availability.
  const publicSettings = await getStoreGate(db);
  if (!publicSettings.storeOpen) {
    throw new AppError(
      409,
      'STORE_CLOSED',
      publicSettings.storeClosedMessageEn || 'The store is not accepting orders right now',
      { messageEn: publicSettings.storeClosedMessageEn, messageAr: publicSettings.storeClosedMessageAr },
    );
  }

  // THE DELIVERY PIN (owner, 2026-12-01): a pin must fall inside the box of the governorate this order is going to —
  // `pinAreaForGovernorate`, the same rule the checkout map uses (shared lib/location.ts pinAreaFor). Checked BEFORE
  // anything is written; the contract has already confirmed it is inside Egypt and rounded it.
  const pin = request.shippingAddress.pin;
  if (pin) {
    const area = await pinAreaForGovernorate(db, request.shippingAddress.governorate);
    if (!area) {
      throw new AppError(400, 'PIN_NOT_OFFERED', `A map pin is not offered for ${request.shippingAddress.governorate}`, { governorate: request.shippingAddress.governorate });
    }
    if (!inPinArea(pin, area)) {
      throw new AppError(400, 'PIN_OUTSIDE_AREA', `The pin is outside ${request.shippingAddress.governorate}`, { governorate: request.shippingAddress.governorate });
    }
  }

  try {
    return await db.transaction(async (tx) => {
      const { catalog, shippingZone } = await buildPricingInputs(
        tx,
        request.items,
        request.shippingAddress.governorate,
      );

      // shippingAddress.governorate is required on this request (unlike
      // QuoteRequest's optional preview governorate), so a null zone here
      // unambiguously means "we don't deliver there" — never write an
      // order that would otherwise get free shipping by accident (the gap
      // this closes: priceCart alone treats a null zone as shippingFeeMinor
      // = 0 without invalidating the cart).
      if (!shippingZone) {
        throw new AppError(
          409,
          'UNSERVICEABLE_GOVERNORATE',
          `We don't currently deliver to ${request.shippingAddress.governorate}`,
          { governorate: request.shippingAddress.governorate },
        );
      }

      const priced = priceCart(request.items, catalog, shippingZone);
      assertOrderTotalWithinBound(priced.subtotalMinor, priced.totalMinor);

      if (!priced.valid) {
        throw new AppError(
          409,
          'STALE_CART',
          'The cart no longer matches current availability or pricing',
          priced.lineErrors,
        );
      }

      if (publicSettings.minOrderMinor !== null && priced.subtotalMinor < publicSettings.minOrderMinor) {
        throw new AppError(
          409,
          'BELOW_MINIMUM_ORDER',
          `Order subtotal is below the minimum order value`,
          { minOrderMinor: publicSettings.minOrderMinor, subtotalMinor: priced.subtotalMinor },
        );
      }

      const orderNumber = await nextOrderNumber(tx);

      // No provider-specific branching here (decision #10) — the adapter
      // alone decides where the order/payment start and what the customer
      // needs to be told.
      const paymentInitiation = await getPaymentProvider(request.paymentProvider).initiate(tx, {
        orderNumber,
        totalMinor: priced.totalMinor,
      });

      // FOKAK OS finance (Phase A): silent linkage only — never surfaced to
      // the guest checkout flow, no accounts, no login (decision #7 stands).
      const customerId = await findOrCreateCustomerByPhone(tx, {
        name: request.customer.name,
        phone: request.customer.phone,
        email: request.customer.email ?? null,
      });

      const orderRow = await insertOrderRow(tx, {
        orderNumber,
        customerName: request.customer.name,
        customerPhone: request.customer.phone,
        customerEmail: request.customer.email ?? null,
        customerId,
        shippingAddressLine: request.shippingAddress.addressLine,
        shippingGovernorate: request.shippingAddress.governorate,
        shippingCity: request.shippingAddress.city ?? null,
        // The delivery pin, when the customer dropped one (checked against its governorate's box above, rounded by the contract).
        shippingLatitude: request.shippingAddress.pin?.latitude ?? null,
        shippingLongitude: request.shippingAddress.pin?.longitude ?? null,
        shippingZoneId: shippingZone?.id ?? null,
        shippingZoneNameEn: shippingZone?.nameEn ?? null,
        shippingZoneNameAr: shippingZone?.nameAr ?? null,
        locale: request.locale,
        status: paymentInitiation.initialOrderStatus,
        paymentProvider: request.paymentProvider,
        paymentStatus: paymentInitiation.initialPaymentStatus,
        paymentInstructions: paymentInitiation.instructions,
        subtotalMinor: priced.subtotalMinor,
        shippingFeeMinor: priced.shippingFeeMinor,
        totalMinor: priced.totalMinor,
        idempotencyKey: request.idempotencyKey,
        lookupToken: newLookupToken(),
        notes: request.notes ?? null,
      });

      // FOKAK OS Phase B: cost snapshot at time of sale (decision #8's
      // snapshot philosophy applied to cost, not just price) — derived live
      // from each flavor variant's current recipe, null when there's no
      // recipe yet (never fabricated). A per-line DB round trip; acceptable
      // at FOKAK's current order volume, not optimized further this phase.
      for (const line of priced.lines) {
        if (line.kind === 'PRODUCT') {
          // line.flavorVariantId is always real here — priceCart only ever
          // builds a PRODUCT line from a resolved catalog variant. The
          // `string | null` type comes from reusing the shared PricedLine
          // shape, whose flavorVariantId went nullable for the (unrelated)
          // manual-sale free-text-line case — see checkout.ts.
          const costSnapshotMinor = line.flavorVariantId
            ? await getCostSnapshotForVariant(tx, line.flavorVariantId)
            : null;
          const productItemRow = await insertOrderItemRow(tx, {
            orderId: orderRow.id,
            kind: 'PRODUCT',
            flavorVariantId: line.flavorVariantId,
            nameEnSnapshot: line.nameEn,
            nameArSnapshot: line.nameAr,
            productNameEnSnapshot: line.productNameEn ?? null,
            productNameArSnapshot: line.productNameAr ?? null,
            unitPriceMinor: line.unitPriceMinor,
            quantity: line.quantity,
            lineTotalMinor: line.lineTotalMinor,
            costSnapshotMinor,
          });
          // Free sauces ride in order_item_components, the same table a
          // box's contents use — no new table and no migration, and the
          // existing per-component cost snapshotting comes along for free.
          // unitPriceMinor is left at its column default of 0: a sauce is
          // included, so its price on the order is genuinely zero rather
          // than an unknown to be filled in later.
          if (line.sauces && line.sauces.length > 0) {
            const sauceCosts = await Promise.all(
              line.sauces.map(async (sauce) => ({
                sauce,
                costSnapshotMinor: await getCostSnapshotForVariant(tx, sauce.flavorVariantId),
              })),
            );
            await insertOrderItemComponentRows(
              tx,
              sauceCosts.map(({ sauce, costSnapshotMinor: sauceCost }) => ({
                orderItemId: productItemRow.id,
                flavorVariantId: sauce.flavorVariantId,
                productNameEnSnapshot: sauce.productNameEn,
                productNameArSnapshot: sauce.productNameAr,
                flavorNameEnSnapshot: sauce.flavorNameEn,
                flavorNameArSnapshot: sauce.flavorNameAr,
                quantity: sauce.quantity,
                costSnapshotMinor: sauceCost,
              })),
            );
          }
        } else {
          const componentCosts = await Promise.all(
            line.components.map(async (component) => ({
              component,
              costSnapshotMinor: await getCostSnapshotForVariant(tx, component.flavorVariantId),
            })),
          );
          // The box's own cost is assembling ONE box (each component's
          // quantity x its per-unit cost). null — not a partial sum — if
          // any component's cost is unknown, since a partial total would
          // silently understate the box's real cost.
          const boxCostSnapshotMinor = componentCosts.some((c) => c.costSnapshotMinor === null)
            ? null
            : componentCosts.reduce((total, c) => total + c.component.quantity * (c.costSnapshotMinor ?? 0), 0);

          const itemRow = await insertOrderItemRow(tx, {
            orderId: orderRow.id,
            kind: 'BOX',
            boxSizeId: line.boxSizeId,
            nameEnSnapshot: line.nameEn,
            nameArSnapshot: line.nameAr,
            unitPriceMinor: line.unitPriceMinor,
            quantity: line.quantity,
            lineTotalMinor: line.lineTotalMinor,
            costSnapshotMinor: boxCostSnapshotMinor,
          });
          await insertOrderItemComponentRows(
            tx,
            componentCosts.map(({ component, costSnapshotMinor }) => ({
              orderItemId: itemRow.id,
              flavorVariantId: component.flavorVariantId,
              productNameEnSnapshot: component.productNameEn,
              productNameArSnapshot: component.productNameAr,
              flavorNameEnSnapshot: component.flavorNameEn,
              flavorNameArSnapshot: component.flavorNameAr,
              quantity: component.quantity,
              // What this piece added to the box, per piece — a snapshot (decision #8), so changing a
              // surcharge later never changes what a past box cost.
              unitPriceMinor: component.surchargeMinor,
              costSnapshotMinor,
            })),
          );
        }
      }

      await insertOrderEvent(tx, {
        orderId: orderRow.id,
        type: 'ORDER_CREATED',
        toStatus: orderRow.status,
      });

      await insertPaymentAttempt(tx, {
        orderId: orderRow.id,
        provider: request.paymentProvider,
        amountMinor: priced.totalMinor,
      });

      return { ...(await loadOrderSummary(tx, orderRow.id)), lookupToken: orderRow.lookupToken };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isUniqueViolation(error, 'idempotency_key')) {
      const recovered = await findOrderByIdempotencyKey(db, request.idempotencyKey);
      if (recovered) return { ...(await loadOrderSummary(db, recovered.id)), lookupToken: recovered.lookupToken };
    }
    throw error;
  }
}

// A guest's lookup by their token — the one way a guest reads an order (2026-10-25). Per-IP limited at the route.
export async function trackOrder(db: Db, token: string): Promise<OrderSummary | null> {
  const orderRow = await findOrderByLookupToken(db, token);
  if (!orderRow) return null;
  return loadOrderSummary(db, orderRow.id);
}

// --- FOKAK OS Phase E: booth POS ---

// Exported for modules/pos/service.ts's idempotent-replay check (the same
// pattern createOrder uses internally above) — service -> service, since
// idempotencyKey lives on the orders table.
export async function getOrderSummaryByIdempotencyKey(db: Queryable, idempotencyKey: string): Promise<OrderSummary | null> {
  const row = await findOrderByIdempotencyKey(db, idempotencyKey);
  if (!row) return null;
  return loadOrderSummary(db, row.id);
}

// Public, unauthenticated (the QR receipt is scanned by the customer's own
// phone, with no session) — but resolves ONLY a BOOTH-channel order.
// Website orders carry real PII (shipping address, a real phone) that the
// phone-gated /orders/lookup flow exists specifically to protect; a booth
// sale by construction has no shipping leg and is usually anonymous, so
// exposing its receipt by identifier alone leaks nothing sensitive.
export async function getReceiptByIdentifier(db: Queryable, identifier: string): Promise<OrderSummary | null> {
  const orderRow = await findOrderByReceiptIdentifier(db, identifier);
  if (!orderRow || orderRow.channel !== 'BOOTH') return null;
  return loadOrderSummary(db, orderRow.id);
}

const POS_PAYMENT_PROVIDER: Record<PosPaymentMethod, 'POS_CASH' | 'POS_INSTAPAY'> = {
  CASH: 'POS_CASH',
  INSTAPAY: 'POS_INSTAPAY',
};

// Builds a booth sale's order + order_items + payment initiation.
// Deliberately does NOT write the inventory SALE_OUT movements or the
// collections ledger row — those belong to modules/inventory and
// modules/finance respectively, and modules/pos/service.ts's recordSale
// (the orchestrator, one direction: pos -> orders/inventory/finance, never
// the reverse) calls all three inside one transaction it owns. Accepts a
// Queryable rather than opening its own transaction for exactly that
// reason — unlike createOrder/createManualSaleAdmin above, this is a piece
// of a larger atomic operation, not the whole of one.
//
// Deliberately does NOT re-price or re-validate the device-submitted lines
// against the live catalog (unlike createOrder's STALE_CART check) — the
// sale already happened at the counter; the device's rung total is
// historical fact by the time this runs, whether it arrives online in the
// same second or hours later from an offline queue (explicit instruction:
// offline-first, never blocking a sale). Only each line's flavor-variant
// NAME is re-read fresh from the DB (cosmetic, deterministic reference
// data, via the same findVariantsForPricing buildPricingInputs already
// uses); unitPriceMinor is trusted verbatim from the device — the same
// trust boundary createManualSaleAdmin already established for an
// admin-entered price, extended here to a staff-authenticated device.
/**
 * When a booth sale happened, for everything that dates it (the order, its collection, its stock movement, its
 * cost snapshot): the device's `soldAt`, unless that is in the FUTURE by more than a minute's clock drift — a
 * device whose clock is wrong must not date a sale tomorrow — in which case the server's own now. Only NEW
 * sales are affected; rows synced before this fix keep the sync time they were written with.
 */
export function posSaleTime(soldAt: string, now: Date = new Date()): Date {
  const at = new Date(soldAt);
  return at.getTime() > now.getTime() + 60_000 ? now : at;
}

export async function buildPosSaleOrder(
  tx: Queryable,
  request: CreatePosSaleRequest,
  staffId: string,
  locationId: string,
): Promise<{ orderId: string; totalMinor: number; soldAt: Date }> {
  const variantIds = Array.from(new Set(request.items.map((item) => item.flavorVariantId)));
  const variantRows = await findVariantsForPricing(tx, variantIds);
  const variantsById = new Map(variantRows.map((row) => [row.id, row]));

  for (const item of request.items) {
    if (!variantsById.has(item.flavorVariantId)) {
      throw new AppError(404, 'VARIANT_NOT_FOUND', `Flavor variant ${item.flavorVariantId} not found`);
    }
  }

  const totalMinor = request.items.reduce((sum, item) => sum + item.quantity * item.unitPriceMinor, 0);
  assertOrderTotalWithinBound(totalMinor);
  const paymentProvider = POS_PAYMENT_PROVIDER[request.paymentMethod];
  // THE SALE'S OWN TIME, not the sync's (2026-09-28). An offline sale rung at 23:50 and synced at 00:10 used to
  // be dated the next day, because placedAt defaulted to now() — while its stock movement and cost snapshot
  // already used soldAt — so it moved revenue between days in every date-based report. See posSaleTime.
  const soldAt = posSaleTime(request.soldAt);
  const orderNumber = await nextOrderNumber(tx);
  // No provider-specific branching here either (decision #10, same as
  // createOrder above) — POS_CASH/POS_INSTAPAY both initiate straight to
  // CONFIRMED/PAID (see the two adapters), but the branching logic itself
  // stays entirely inside the adapter, not here.
  const paymentInitiation = await getPaymentProvider(paymentProvider).initiate(tx, { orderNumber, totalMinor });

  const orderRow = await insertOrderRow(tx, {
    orderNumber,
    // No name captured at the booth (scope: PIN login, product grid,
    // payment, receipt — no customer-detail form) — customerId/customerName
    // stay null rather than fabricating a "Walk-in Customer" placeholder
    // (decision #1's own house rule). customerPhone alone is optional and,
    // when given, lets the printed/shown QR also deep-link into the
    // phone-gated /orders/lookup flow.
    customerPhone: request.customerPhone ?? null,
    locale: request.locale,
    channel: 'BOOTH',
    locationId,
    status: paymentInitiation.initialOrderStatus,
    paymentProvider,
    paymentStatus: paymentInitiation.initialPaymentStatus,
    paymentInstructions: paymentInitiation.instructions,
    subtotalMinor: totalMinor,
    totalMinor,
    // A booth sale is always collected in full at the counter before it's
    // ever recorded — unlike syncPaymentStatusFromCollections' incremental
    // derivation for website/manual orders, this is known outright at
    // creation, not derived from a running collections sum.
    collectedMinor: totalMinor,
    idempotencyKey: request.idempotencyKey,
    localReceiptNumber: request.localReceiptNumber ?? null,
    placedAt: soldAt,
  });

  for (const item of request.items) {
    const variant = variantsById.get(item.flavorVariantId)!;
    const costSnapshotMinor = await getCostSnapshotForVariant(tx, item.flavorVariantId, soldAt);
    await insertOrderItemRow(tx, {
      orderId: orderRow.id,
      kind: 'PRODUCT',
      flavorVariantId: item.flavorVariantId,
      nameEnSnapshot: variant.nameEn,
      nameArSnapshot: variant.nameAr,
      productNameEnSnapshot: variant.productNameEn,
      productNameArSnapshot: variant.productNameAr,
      unitPriceMinor: item.unitPriceMinor,
      quantity: item.quantity,
      lineTotalMinor: item.quantity * item.unitPriceMinor,
      costSnapshotMinor,
    });
  }

  await insertOrderEvent(tx, {
    orderId: orderRow.id,
    type: 'ORDER_CREATED',
    toStatus: orderRow.status,
    note: 'Booth POS sale',
    // actingAdminId stays null — a staff_users id would violate that
    // column's admin_users FK (structurally separate identity tables, see
    // db/schema/staff.ts). Staff attribution lives in payload instead.
    payload: { source: 'POS', staffId, cashSessionId: request.cashSessionId },
  });

  return { orderId: orderRow.id, totalMinor, soldAt };
}

// --- Admin ---

export async function listOrdersAdmin(
  db: Queryable,
  options: { status?: OrderStatus; channel?: SaleChannel; limit: number; offset: number },
) {
  const rows = await findOrdersAdmin(db, options);
  return rows.map((row) => ({
    id: row.id,
    orderNumber: row.orderNumber,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    channel: row.channel,
    status: row.status,
    paymentProvider: row.paymentProvider,
    paymentStatus: row.paymentStatus,
    totalMinor: row.totalMinor,
    collectedMinor: row.collectedMinor,
    placedAt: row.placedAt.toISOString(),
  }));
}

async function loadOrderDetailAdmin(db: Queryable, orderId: string) {
  const orderRow = await findOrderById(db, orderId);
  if (!orderRow) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');

  const [itemRows, attemptRows, eventRows] = await Promise.all([
    findOrderItemsByOrderId(db, orderId),
    findPaymentAttemptsByOrderId(db, orderId),
    findOrderEventsByOrderId(db, orderId),
  ]);
  const componentRows = await findOrderItemComponents(db, itemRows.map((item) => item.id));

  // Admin-only shape — includes costSnapshotMinor (FOKAK OS Phase B), which
  // must never reach the customer-facing OrderSummary/PricedLine type this
  // mirrors (that would leak internal cost data to a customer).
  const lines = itemRows.map((item) =>
    item.kind === 'PRODUCT'
      ? {
          kind: 'PRODUCT' as const,
          // null for a manual sale's free-text line (no catalog linkage at
          // all — createManualSaleAdmin never sets flavorVariantId) or for
          // the since-deleted-variant case the pre-existing comment below
          // already flags.
          flavorVariantId: item.flavorVariantId ?? null,
          nameEn: item.nameEnSnapshot,
          nameAr: item.nameArSnapshot,
          // Same fallback as the customer-facing mapper above: omitted for
          // a pre-0012 order or a manual sale's free-text line, and never
          // resolved from today's catalog (decision #8).
          ...(item.productNameEnSnapshot && item.productNameArSnapshot
            ? { productNameEn: item.productNameEnSnapshot, productNameAr: item.productNameArSnapshot }
            : {}),
          quantity: item.quantity,
          unitPriceMinor: item.unitPriceMinor,
          lineTotalMinor: item.lineTotalMinor,
          costSnapshotMinor: item.costSnapshotMinor,
        }
      : {
          kind: 'BOX' as const,
          boxSizeId: item.boxSizeId ?? '',
          nameEn: item.nameEnSnapshot,
          nameAr: item.nameArSnapshot,
          quantity: item.quantity,
          unitPriceMinor: item.unitPriceMinor,
          lineTotalMinor: item.lineTotalMinor,
          costSnapshotMinor: item.costSnapshotMinor,
          components: componentRows
            .filter((component) => component.orderItemId === item.id)
            .map((component) => ({
              flavorVariantId: component.flavorVariantId ?? '',
              productNameEn: component.productNameEnSnapshot,
              productNameAr: component.productNameArSnapshot,
              flavorNameEn: component.flavorNameEnSnapshot,
              flavorNameAr: component.flavorNameArSnapshot,
              quantity: component.quantity,
              surchargeMinor: component.unitPriceMinor,
              costSnapshotMinor: component.costSnapshotMinor,
            })),
        },
  );

  return {
    id: orderRow.id,
    orderNumber: orderRow.orderNumber,
    placedAt: orderRow.placedAt.toISOString(),
    channel: orderRow.channel,
    status: orderRow.status,
    paymentProvider: orderRow.paymentProvider,
    paymentStatus: orderRow.paymentStatus,
    currency: orderRow.currency,
    locale: orderRow.locale,
    customerName: orderRow.customerName,
    customerPhone: orderRow.customerPhone,
    customerEmail: orderRow.customerEmail,
    shippingAddressLine: orderRow.shippingAddressLine,
    shippingGovernorate: orderRow.shippingGovernorate,
    shippingCity: orderRow.shippingCity,
    // The customer's tracking code (migration 0018), so staff can send the tracking link to a customer who lost it
    // (owner, 2026-12-02). ADMIN ONLY — this function backs GET /admin/orders/:id behind requireAdmin; the public routes
    // never return it (noPublicCustomerData.test.ts). Null for orders placed before tracking codes existed (1–32).
    lookupToken: orderRow.lookupToken ?? null,
    shippingPin:
      orderRow.shippingLatitude !== null && orderRow.shippingLongitude !== null
        ? { latitude: Number(orderRow.shippingLatitude), longitude: Number(orderRow.shippingLongitude) }
        : null,
    shippingZoneNameEn: orderRow.shippingZoneNameEn,
    shippingZoneNameAr: orderRow.shippingZoneNameAr,
    subtotalMinor: orderRow.subtotalMinor,
    shippingFeeMinor: orderRow.shippingFeeMinor,
    discountMinor: orderRow.discountMinor,
    totalMinor: orderRow.totalMinor,
    collectedMinor: orderRow.collectedMinor,
    notes: orderRow.notes,
    lines,
    paymentAttempts: attemptRows.map((attempt) => ({
      id: attempt.id,
      provider: attempt.provider,
      status: attempt.status,
      amountMinor: attempt.amountMinor,
      reference: attempt.reference,
      proofUrl: attempt.proofUrl,
      rejectionReason: attempt.rejectionReason,
      verifiedByAdminId: attempt.verifiedByAdminId,
      verifiedAt: attempt.verifiedAt ? attempt.verifiedAt.toISOString() : null,
      createdAt: attempt.createdAt.toISOString(),
    })),
    events: eventRows.map((event) => ({
      id: event.id,
      type: event.type,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      note: event.note,
      actingAdminId: event.actingAdminId,
      createdAt: event.createdAt.toISOString(),
    })),
  };
}

export async function getOrderAdmin(db: Queryable, orderId: string) {
  return loadOrderDetailAdmin(db, orderId);
}

export async function getDashboardStatsAdmin(db: Queryable) {
  return findDashboardStatsAdmin(db);
}

// Validates against the transition table (lib/order-status.ts) and, within
// one transaction, updates the order's status and writes an order_events
// row recording the acting admin and the from/to status — the project's design notes §8
// Phase 4 requires both to happen atomically, never just one.
export async function transitionOrderStatusAdmin(
  db: Db,
  orderId: string,
  toStatus: OrderStatus,
  actingAdminId: string,
  note: string | undefined,
) {
  return db.transaction(async (tx) => {
    // Locked: a status change racing a payment verification must see the other's result.
    const orderRow = await lockOrderById(tx, orderId);
    if (!orderRow) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');

    const fromStatus = orderRow.status;
    if (!canTransitionOrderStatus(fromStatus, toStatus)) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Cannot transition an order from ${fromStatus} to ${toStatus}`,
      );
    }

    // Refunding money that was never actually collected doesn't make sense
    // (a COD order, or an InstaPay order cancelled before its payment was
    // verified, has paymentStatus UNPAID/PENDING_REVIEW/FAILED, not PAID).
    // Kept here rather than in the transition table itself — it needs the
    // order row's live paymentStatus, which the pure table has no access to.
    if (toStatus === 'REFUNDED' && orderRow.paymentStatus !== 'PAID') {
      throw new AppError(
        409,
        'REFUND_REQUIRES_PAID_STATUS',
        `Cannot refund an order with payment status ${orderRow.paymentStatus}`,
      );
    }

    // This generic endpoint must not be a way to bypass verifyPaymentAdmin.
    // AWAITING_VERIFICATION -> CONFIRMED is the one transition in the table
    // (lib/order-status.ts) that means "we're treating this order as paid
    // and moving it into fulfillment" — for an INSTAPAY_MANUAL order that's
    // only true once its proof has actually been verified PAID. COD (and
    // POS_CASH/POS_INSTAPAY/MANUAL_OTHER) orders never actually reach
    // AWAITING_VERIFICATION in practice — every adapter that isn't
    // INSTAPAY_MANUAL starts an order straight at CONFIRMED (see
    // modules/payments/adapters/) — but the carve-out is kept explicit
    // and defensive rather than relying on that always staying true.
    if (
      fromStatus === 'AWAITING_VERIFICATION' &&
      toStatus === 'CONFIRMED' &&
      orderRow.paymentStatus !== 'PAID' &&
      orderRow.paymentProvider !== 'COD'
    ) {
      throw new AppError(
        409,
        'PAYMENT_NOT_VERIFIED',
        'Cannot confirm this order until its payment has been verified — use the payment verification endpoint instead',
      );
    }

    await updateOrderStatus(tx, orderId, toStatus);
    if (toStatus === 'REFUNDED') {
      // V1 has no refund-provider adapter (decision #10 only covers taking
      // payment in) — the transition's required note is the only record of
      // how the money actually went back, so payment_status is kept in sync
      // with order status here rather than left stale at PAID.
      await updateOrderPaymentStatus(tx, orderId, 'REFUNDED');
    }
    await insertOrderEvent(tx, {
      orderId,
      type: 'STATUS_CHANGE',
      fromStatus,
      toStatus,
      note: note ?? null,
      actingAdminId,
    });

    return loadOrderDetailAdmin(tx, orderId);
  });
}

// Marks the given payment attempt PAID/FAILED, transitions the order
// accordingly (CONFIRMED on approval, back to PENDING_PAYMENT so the
// customer can resubmit on rejection), and records an order_events row —
// all in one transaction. Rejection requires a reason, persisted on the
// payment_attempts row so the customer's next lookup can show it.
export async function verifyPaymentAdmin(
  db: Db,
  orderId: string,
  paymentAttemptId: string,
  status: 'PAID' | 'FAILED',
  reference: string | undefined,
  reason: string | undefined,
  actingAdminId: string,
) {
  return db.transaction(async (tx) => {
    // Locked first, and everything below is decided under that lock. Without it two
    // verifications of one order (a double-click, two admins) both read
    // AWAITING_VERIFICATION, both passed the check, and both wrote a collection: the
    // order showed twice its total collected. The second now waits, then sees CONFIRMED
    // (or PENDING_PAYMENT) and is refused.
    const orderRow = await lockOrderById(tx, orderId);
    if (!orderRow) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');

    const attempt = await findPaymentAttemptById(tx, paymentAttemptId);
    if (!attempt || attempt.orderId !== orderId) {
      throw new AppError(404, 'PAYMENT_ATTEMPT_NOT_FOUND', 'Payment attempt not found');
    }
    // An attempt is decided once. A rejected one is never reused: a resubmitted
    // reference gets a new attempt (submitPaymentProof), so an admin acting on a page
    // that still shows an old attempt is refused here instead of approving a reference
    // they never saw. Same rule as the admin page's "actionable".
    if (attempt.status === 'PAID' || attempt.status === 'FAILED') {
      throw new AppError(
        409,
        'PAYMENT_ATTEMPT_ALREADY_DECIDED',
        `This payment attempt was already marked ${attempt.status} — reload the order to see its current payment`,
      );
    }

    const toOrderStatus: OrderStatus = status === 'PAID' ? 'CONFIRMED' : 'PENDING_PAYMENT';
    const fromStatus = orderRow.status;
    if (!canTransitionOrderStatus(fromStatus, toOrderStatus)) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Cannot transition an order from ${fromStatus} to ${toOrderStatus}`,
      );
    }

    await updatePaymentAttemptById(tx, paymentAttemptId, {
      status,
      reference: reference ?? attempt.reference,
      rejectionReason: status === 'FAILED' ? (reason ?? null) : null,
      verifiedByAdminId: actingAdminId,
      verifiedAt: new Date(),
    });
    // PAID means the money arrived, so it is recorded in the collections ledger
    // in the same transaction (see recordVerifiedPaymentCollection). FAILED
    // collects nothing.
    let collectionId: string | null = null;
    if (status === 'PAID') {
      const { collection, totalCollectedMinor } = await recordVerifiedPaymentCollection(tx, {
        orderId,
        amountMinor: attempt.amountMinor,
        reference: reference ?? attempt.reference ?? null,
        adminId: actingAdminId,
      });
      collectionId = collection.id;
      await updateOrderCollectedAndPaymentStatus(tx, orderId, totalCollectedMinor, 'PAID');
    } else {
      await updateOrderPaymentStatus(tx, orderId, status);
    }
    await updateOrderStatus(tx, orderId, toOrderStatus);
    await insertOrderEvent(tx, {
      orderId,
      type: status === 'PAID' ? 'PAYMENT_VERIFIED' : 'PAYMENT_REJECTED',
      fromStatus,
      toStatus: toOrderStatus,
      note:
        status === 'PAID'
          ? `Payment attempt ${paymentAttemptId} verified as paid`
          : `Payment attempt ${paymentAttemptId} rejected: ${reason ?? ''}`,
      payload: { paymentAttemptId, status, reason: reason ?? null, collectionId },
      actingAdminId,
    });

    return loadOrderDetailAdmin(tx, orderId);
  });
}

// Customer-facing: attaches a payment reference to their own INSTAPAY_MANUAL
// order and moves it into review. Requires the same order-number + phone
// pair as lookup (never just the order number) so one customer cannot
// attach a reference to another's order. Rate-limited per caller IP and per
// order number so a script can't hammer either a single order or spray
// references across many.
// A guest sends their InstaPay payment reference with the order's lookup token (2026-10-25) — their only key to it.
// Limited per IP and per order.
export async function submitPaymentProofByToken(db: Db, token: string, reference: string, ip: string): Promise<OrderSummary> {
  if (!checkRateLimit(`payment-proof:ip:${ip}`, 10, 60_000)) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many attempts — please wait a moment and try again');
  }
  const orderRow = await findOrderByLookupToken(db, token);
  if (!orderRow) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
  if (!checkRateLimit(`payment-proof:order:${orderRow.orderNumber}`, 5, 60_000)) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many attempts — please wait a moment and try again');
  }
  return recordPaymentProof(db, orderRow, reference);
}

type OrderRow = NonNullable<Awaited<ReturnType<typeof findOrderByLookupToken>>>;

async function recordPaymentProof(db: Db, orderRow: OrderRow, reference: string): Promise<OrderSummary> {

  if (orderRow.paymentProvider !== 'INSTAPAY_MANUAL') {
    throw new AppError(400, 'NOT_INSTAPAY_ORDER', 'This order does not accept a payment reference');
  }

  if (!canTransitionOrderStatus(orderRow.status, 'AWAITING_VERIFICATION')) {
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Cannot submit a payment reference while the order is ${orderRow.status}`,
    );
  }

  return db.transaction(async (tx) => {
    // The check above ran on a read taken before this transaction; between them an
    // admin may have cancelled the order, or a second submission (double tap, second
    // tab) may have moved it into review and an admin verified it. Writing on the stale
    // read put a cancelled or paid order back into review. So: lock, re-read, re-check.
    const locked = await lockOrderById(tx, orderRow.id);
    if (!locked) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    if (!canTransitionOrderStatus(locked.status, 'AWAITING_VERIFICATION')) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Cannot submit a payment reference while the order is ${locked.status}`,
      );
    }

    const attempts = await findPaymentAttemptsByOrderId(tx, locked.id);
    const attempt = attempts[0];
    if (!attempt) throw new Error(`Order ${locked.id} has no payment attempt row`);

    // A REFERENCE IS NEVER REPLACED IN PLACE. Only the order's first attempt — still UNPAID, never given a reference —
    // is filled in. Any other submission is a NEW attempt. (Until 2026-10-07 only a rejected attempt got a new one:
    // after an admin sent an order back to Pending payment with "Change status", its attempt stayed PENDING_REVIEW, a
    // resubmission overwrote that attempt's reference, and a second admin's stale "Mark PAID" approved a reference
    // nobody had seen.) An earlier attempt still awaiting review is closed as superseded, so exactly one attempt is
    // ever actionable and a stale page's buttons on the old one are refused (verifyPaymentAdmin: decided).
    if (attempt.status === 'UNPAID' && attempt.reference === null) {
      await updatePaymentAttemptById(tx, attempt.id, {
        status: 'PENDING_REVIEW',
        reference,
        rejectionReason: null,
      });
    } else {
      for (const open of attempts) {
        if (open.status !== 'PAID' && open.status !== 'FAILED') {
          await updatePaymentAttemptById(tx, open.id, {
            status: 'FAILED',
            rejectionReason: 'Replaced by a newer payment reference from the customer.',
          });
        }
      }
      await insertPaymentAttempt(tx, {
        orderId: locked.id,
        provider: attempt.provider,
        amountMinor: attempt.amountMinor,
        status: 'PENDING_REVIEW',
        reference,
      });
    }
    await updateOrderPaymentStatus(tx, locked.id, 'PENDING_REVIEW');
    await updateOrderStatus(tx, locked.id, 'AWAITING_VERIFICATION');
    await insertOrderEvent(tx, {
      orderId: locked.id,
      type: 'STATUS_CHANGE',
      fromStatus: locked.status,
      toStatus: 'AWAITING_VERIFICATION',
      note: 'Customer submitted payment proof',
      payload: { reference },
      actingAdminId: null,
    });

    return loadOrderSummary(tx, locked.id);
  });
}

// --- FOKAK OS finance (Phase A) ---

// The only orders-table mutation triggered by a collection being
// recorded/voided — owned here per the module-boundary rule (the project's design notes §4:
// cross-module calls go service -> service, never repository -> foreign
// table). modules/finance/service.ts computes the new collected total
// (it owns the collections table) and calls this, inside the same
// transaction, to keep orders.paymentStatus/collectedMinor in sync.
// Deliberately not gated by canTransitionOrderStatus — this never changes
// order.status, only payment_status, which (as elsewhere in this module,
// e.g. the REFUNDED path in transitionOrderStatusAdmin) moves independently
// of the status transition table.
// For modules/finance: lock the order before writing a collection AND before summing
// them. recordCollectionAdmin used to insert, sum, then write the sum onto the order;
// two at once each summed without the other's uncommitted row, and the last to commit
// wrote a total short by the other's amount (ledger 300, order "150 still to collect").
// Taken first, the lock makes the second wait until the first commits, so its sum sees
// both. Throws 404 like the paths it guards.
export async function lockOrderForPaymentChange(tx: Queryable, orderId: string): Promise<void> {
  const row = await lockOrderById(tx, orderId);
  if (!row) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
}

export async function syncPaymentStatusFromCollections(
  tx: Queryable,
  orderId: string,
  totalCollectedMinor: number,
  actingAdminId: string,
  operation: 'record' | 'void',
): Promise<void> {
  // CALLERS MUST ALREADY HOLD THE ORDER LOCK (lockOrderForPaymentChange, taken before they summed the collections) —
  // both do (finance recordCollectionAdmin / voidCollectionAdmin). A plain read here: re-locking cost two extra
  // round trips per collection for nothing (review #11, 2026-10-07).
  const orderRow = await findOrderById(tx, orderId);
  if (!orderRow) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');

  // REFUNDED is terminal for payment status. A refund has no amount and leaves the
  // collections untouched, so recomputing from them would flip a refunded order back
  // to UNPAID or PAID (it did, before this guard) while its status stayed REFUNDED.
  // Blocking the whole operation, not just the status change, keeps the ledger and
  // the order agreeing: nothing can be recorded or voided against a refunded order.
  if (orderRow.paymentStatus === 'REFUNDED') {
    throw new AppError(
      409,
      'ORDER_REFUNDED',
      'This order has been refunded — collections can no longer be recorded or voided against it',
    );
  }

  // An INSTAPAY_MANUAL order's paymentStatus may only ever be set by
  // verifyPaymentAdmin, off a verified payment_attempts row — never
  // derived from a manually recorded collection. Without this, recording
  // a collection against an order still sitting at
  // AWAITING_VERIFICATION/PENDING_REVIEW could drive paymentStatus
  // straight to PAID with the InstaPay proof never actually verified
  // (and order.status left stuck at AWAITING_VERIFICATION, since nothing
  // else advances it). COD/MANUAL_OTHER/POS_CASH/POS_INSTAPAY orders have
  // no separate proof-verification step by design (see their payment
  // adapters under modules/payments/adapters/) — collection-driven sync
  // is the *only* way their paymentStatus is ever set, so it stays
  // allowed for every provider except this one.
  if (orderRow.paymentProvider === 'INSTAPAY_MANUAL') {
    // Same code for both, but the message says what an admin can actually do: the only
    // collection an InstaPay order has was written by its verification, so a void here is
    // really "undo a verification", which is a cancel-then-refund, not a ledger edit.
    throw new AppError(
      409,
      'PAYMENT_STATUS_REQUIRES_VERIFICATION',
      operation === 'void'
        ? 'This collection was recorded when the InstaPay payment was verified, so it cannot be voided. ' +
            'If the verification was a mistake, cancel the order and then refund it (a refund needs a note explaining what happened).'
        : "Collections cannot be recorded against an InstaPay order: its payment is settled by verifying the customer's payment proof.",
    );
  }

  const newPaymentStatus: PaymentStatus =
    totalCollectedMinor <= 0
      ? 'UNPAID'
      : totalCollectedMinor >= orderRow.totalMinor
        ? 'PAID'
        : 'PARTIALLY_PAID';

  await updateOrderCollectedAndPaymentStatus(tx, orderId, totalCollectedMinor, newPaymentStatus);
  await insertOrderEvent(tx, {
    orderId,
    type: 'COLLECTION_RECORDED',
    note: `Collected total is now ${totalCollectedMinor} minor units — payment status ${newPaymentStatus}`,
    payload: { collectedMinor: totalCollectedMinor, paymentStatus: newPaymentStatus },
    actingAdminId,
  });
}

// Backs the finance dashboard's Total Sales / unpaid-order-count /
// Outstanding Receivables figures — see repository.ts's
// findSalesSummaryForFinance for why this lives here rather than being
// queried directly by modules/finance.
export async function getSalesSummaryForFinance(db: Queryable) {
  return findSalesSummaryForFinance(db);
}

// An admin-recorded sale that never went through the website checkout
// adapters — a friend sale logged after the fact, a WhatsApp/Instagram
// order, a booth sale before Phase E's real POS exists. Reuses the exact
// same order_items/order_events primitives website checkout uses (decision
// #8's snapshot pattern: nameEnSnapshot/nameArSnapshot carry the free-text
// line description, since a manual sale has no catalog/recipe linkage yet —
// that's Phase B). Starts CONFIRMED/UNPAID immediately (the business
// already knows this sale happened; "collected" is tracked separately via
// modules/finance's collections ledger, never assumed to equal the sale
// value — spec's core accounting rule).
export async function createManualSaleAdmin(
  db: Db,
  request: z.infer<typeof createManualSaleBodySchema>,
  actingAdminId: string,
): Promise<OrderSummary> {
  return db.transaction(async (tx) => {
    const subtotalMinor = request.items.reduce((sum, item) => sum + item.quantity * item.unitPriceMinor, 0);
    assertOrderTotalWithinBound(subtotalMinor);
    const discountMinor = request.discountMinor ?? 0;
    if (discountMinor > subtotalMinor) {
      throw new AppError(400, 'DISCOUNT_EXCEEDS_SUBTOTAL', 'Discount cannot exceed the sale subtotal');
    }
    const totalMinor = subtotalMinor - discountMinor;

    const customerId = await findOrCreateCustomerByPhone(tx, {
      name: request.customer.name,
      phone: request.customer.phone ?? null,
      email: request.customer.email ?? null,
    });

    const orderRow = await insertOrderRow(tx, {
      orderNumber: await nextOrderNumber(tx),
      customerName: request.customer.name,
      customerPhone: request.customer.phone ?? null,
      customerEmail: request.customer.email ?? null,
      customerId,
      locale: 'en',
      channel: request.channel,
      locationId: request.locationId ?? null,
      status: 'CONFIRMED',
      paymentProvider: 'MANUAL_OTHER',
      paymentStatus: 'UNPAID',
      subtotalMinor,
      discountMinor,
      totalMinor,
      idempotencyKey: randomUUID(),
      notes: request.notes ?? null,
    });

    for (const item of request.items) {
      await insertOrderItemRow(tx, {
        orderId: orderRow.id,
        kind: 'PRODUCT',
        nameEnSnapshot: item.description,
        nameArSnapshot: item.description,
        unitPriceMinor: item.unitPriceMinor,
        quantity: item.quantity,
        lineTotalMinor: item.quantity * item.unitPriceMinor,
      });
    }

    await insertOrderEvent(tx, {
      orderId: orderRow.id,
      type: 'ORDER_CREATED',
      toStatus: orderRow.status,
      note: `Manual sale recorded via channel ${request.channel}`,
      actingAdminId,
    });

    return loadOrderSummary(tx, orderRow.id);
  });
}

/** Past order lines (and box contents) that reference a variant — for the admin's delete confirmation. */
export async function countVariantOrderLines(db: Queryable, flavorVariantId: string): Promise<number> {
  return countOrderLinesForVariant(db, flavorVariantId);
}

// --- Customer accounts (2026-09-25) ---

// How many past orders an account page shows. A bakery customer's history
// is short; a cap keeps one query from loading a lifetime of orders (and
// each one costs a loadOrderSummary round trip).
export const ACCOUNT_ORDER_HISTORY_LIMIT = 50;

// Read-side for GET /account/orders. Returns the SAME OrderSummary shape
// /orders/lookup returns, deliberately: one component renders both, and a
// signed-in customer sees exactly what a guest sees, never more.
//
// Called service -> service from modules/accounts/service.ts. accounts does
// NOT read the orders tables itself, and orders does not import accounts —
// the one deliberate import cycle in this codebase is orders <-> finance
// and this is not being added to it.
export async function listOrderSummariesForCustomer(
  db: Db,
  customerId: string,
  limit = ACCOUNT_ORDER_HISTORY_LIMIT,
): Promise<OrderSummary[]> {
  const rows = await findOrdersByCustomerId(db, customerId, limit);
  return Promise.all(rows.map((row) => loadOrderSummary(db, row.id)));
}

// Seeds a new account's display name from the name this person last typed
// at checkout. Never writes back: the order's own snapshot is the source of
// truth for what that order displays (decision #8).
export async function getLatestCheckoutNameForCustomer(db: Queryable, customerId: string): Promise<string | null> {
  return findLatestCustomerNameByCustomerId(db, customerId);
}
