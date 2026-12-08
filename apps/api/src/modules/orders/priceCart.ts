import {
  isBoxSizeSellable,
  MAX_PAID_SAUCE_CUPS,
  SAUCES_CATEGORY_SLUG,
  type CartLineError,
  type CartLineInput,
  type PricedLine,
  type PricedSauce,
} from '@fokak/shared';
import { validateBoxComposition, type VariantLookup } from '../boxes/composition.js';
import { priceBox, type BoxPricingMode } from '../boxes/pricing.js';

export type CatalogVariant = {
  priceMinor: number;
  status: 'AVAILABLE' | 'SOLD_OUT';
  isBoxEligible: boolean;
  nameEn: string;
  nameAr: string;
  productNameEn: string;
  productNameAr: string;
  // "Free sauce cups" for one of this variant (0 = no sauce step): an explicit admin field, not the slug.
  includedSauceCups: number;
  // Proves a chosen sauce is a sauce. `null` is possible (products.categoryId is nullable) and means "not a sauce".
  categorySlug: string | null;
  // Build a Box: what one piece of this variant's product adds to a box (products.box_surcharge_minor).
  boxSurchargeMinor: number;
  // The product's storefront status. Only ACTIVE is for sale online.
  productStatus: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
};

/**
 * Why a variant cannot be sold online, or null. ONE rule, the same one the public menu uses to decide what to show
 * (an ACTIVE product with a variant priced above 0): before 2026-09-28 pricing checked neither, so POST /orders
 * accepted a DRAFT product's unpriced variant (free, riding along with EGP 100 of real items), an ARCHIVED product,
 * and the same inside a box or as a chosen sauce.
 */
function notForSale(variant: CatalogVariant): 'PRODUCT_NOT_AVAILABLE' | 'VARIANT_NOT_PRICED' | null {
  if (variant.productStatus !== 'ACTIVE') return 'PRODUCT_NOT_AVAILABLE';
  if (variant.priceMinor <= 0) return 'VARIANT_NOT_PRICED';
  return null;
}

export type CatalogBoxSize = {
  nameEn: string;
  nameAr: string;
  capacity: number;
  minPerVariant: number;
  maxPerVariant: number | null;
  requireFull: boolean;
  basePriceMinor: number;
  pricingMode: BoxPricingMode;
  isActive: boolean;
};

export type CatalogLookup = {
  variantsById: ReadonlyMap<string, CatalogVariant>;
  boxSizesById: ReadonlyMap<string, CatalogBoxSize>;
  // Flavor-variant ids for the default sauces, already resolved from the
  // shared slug list and already filtered to available ones, in prefill
  // order. Optional so every existing caller and test keeps compiling; an
  // absent list simply means nothing is prefilled, and a line that sent no
  // sauces then fails SAUCE_COUNT_MISMATCH honestly instead of silently
  // recording a sauce nobody picked.
  defaultSauceVariantIds?: readonly string[];
};

export type ShippingZoneInfo = {
  id: string;
  nameEn: string;
  nameAr: string;
  feeMinor: number;
  freeShippingThresholdMinor: number | null;
} | null;

export type PriceCartResult = {
  valid: boolean;
  lines: PricedLine[];
  lineErrors: CartLineError[];
  subtotalMinor: number;
  shippingFeeMinor: number;
  shippingZoneId: string | null;
  totalMinor: number;
};

// Framework-free by design, mirroring validateBoxComposition (see boxes
// module): the caller resolves catalog/shipping data from the database and
// passes it in, so pricing/validation logic itself is cheap to unit test
// and has no way to trust client-submitted prices — every priceMinor here
// comes from `catalog`, never from `items`.
export function priceCart(
  items: CartLineInput[],
  catalog: CatalogLookup,
  shippingZone: ShippingZoneInfo,
): PriceCartResult {
  const lines: PricedLine[] = [];
  const lineErrors: CartLineError[] = [];

  items.forEach((item, lineIndex) => {
    if (item.kind === 'PRODUCT') {
      const variant = catalog.variantsById.get(item.flavorVariantId);
      if (!variant) {
        lineErrors.push({
          lineIndex,
          kind: 'PRODUCT',
          flavorVariantId: item.flavorVariantId,
          code: 'VARIANT_NOT_FOUND',
        });
        return;
      }
      const blocked = notForSale(variant);
      if (blocked) {
        lineErrors.push({ lineIndex, kind: 'PRODUCT', flavorVariantId: item.flavorVariantId, code: blocked });
        return;
      }
      if (variant.status === 'SOLD_OUT') {
        lineErrors.push({
          lineIndex,
          kind: 'PRODUCT',
          flavorVariantId: item.flavorVariantId,
          code: 'VARIANT_SOLD_OUT',
        });
        return;
      }
      // --- Free sauces (packages/shared/src/lib/sauces.ts) ---
      // `entitlement` is the variant's "Free sauce cups": 0 for everything without free sauce, which takes the
      // `undefined` branch below and prices exactly as before.
      const entitlement = variant.includedSauceCups;
      let sauces: PricedSauce[] | undefined;

      if (entitlement > 0) {
        // An omitted array means the client never showed a picker (an old
        // cached bundle, the POS, a script) rather than that the customer
        // chose nothing, so it falls back to the defaults. An array that IS
        // present is taken literally, including an explicitly empty one —
        // that's a client that did show the picker and sent a wrong length,
        // and quietly "fixing" it with defaults would record sauces the
        // customer didn't ask for.
        const chosen = item.sauceFlavorVariantIds ?? catalog.defaultSauceVariantIds?.slice(0, entitlement) ?? [];

        if (chosen.length !== entitlement) {
          lineErrors.push({
            lineIndex,
            kind: 'PRODUCT',
            flavorVariantId: item.flavorVariantId,
            code: 'SAUCE_COUNT_MISMATCH',
            capacity: entitlement,
            actual: chosen.length,
          });
          return;
        }

        // Counted, not de-duplicated away: two cups of the same sauce is a
        // legitimate choice on a 500g line, and the customer should get two.
        const countsByVariantId = new Map<string, number>();
        for (const sauceVariantId of chosen) {
          countsByVariantId.set(sauceVariantId, (countsByVariantId.get(sauceVariantId) ?? 0) + 1);
        }

        sauces = [];
        for (const [sauceVariantId, count] of countsByVariantId) {
          const sauceVariant = catalog.variantsById.get(sauceVariantId);
          if (!sauceVariant) {
            lineErrors.push({
              lineIndex,
              kind: 'PRODUCT',
              flavorVariantId: sauceVariantId,
              code: 'SAUCE_NOT_FOUND',
            });
            return;
          }
          // The one check that actually matters for trust: without it a
          // client could send any variant id into these slots and receive a
          // cookie for free, since sauces are never added to the line total.
          if (sauceVariant.categorySlug !== SAUCES_CATEGORY_SLUG) {
            lineErrors.push({
              lineIndex,
              kind: 'PRODUCT',
              flavorVariantId: sauceVariantId,
              code: 'SAUCE_NOT_A_SAUCE',
            });
            return;
          }
          const sauceBlocked = notForSale(sauceVariant);
          if (sauceBlocked) {
            lineErrors.push({ lineIndex, kind: 'PRODUCT', flavorVariantId: sauceVariantId, code: sauceBlocked });
            return;
          }
          sauces.push({
            flavorVariantId: sauceVariantId,
            productNameEn: sauceVariant.productNameEn,
            productNameAr: sauceVariant.productNameAr,
            flavorNameEn: sauceVariant.nameEn,
            flavorNameAr: sauceVariant.nameAr,
            quantity: count,
          });
        }
      }

      lines.push({
        kind: 'PRODUCT',
        flavorVariantId: item.flavorVariantId,
        nameEn: variant.nameEn,
        nameAr: variant.nameAr,
        // Carried beside the variant name, not concatenated into it: the
        // variant name alone identifies nothing ("10 pcs", "60g"), and the
        // two are snapshotted separately on the order so every surface can
        // format them the same way the cart does.
        productNameEn: variant.productNameEn,
        productNameAr: variant.productNameAr,
        quantity: item.quantity,
        unitPriceMinor: variant.priceMinor,
        // Sauces are included, never charged — they contribute nothing here
        // and nothing to subtotalMinor further down.
        lineTotalMinor: variant.priceMinor * item.quantity,
        ...(sauces ? { sauces } : {}),
      });
      return;
    }

    const boxSize = catalog.boxSizesById.get(item.boxSizeId);
    if (!boxSize) {
      lineErrors.push({
        lineIndex,
        kind: 'BOX',
        boxSizeId: item.boxSizeId,
        code: 'BOX_SIZE_NOT_FOUND',
      });
      return;
    }

    if (!boxSize.isActive) {
      lineErrors.push({ lineIndex, kind: 'BOX', boxSizeId: item.boxSizeId, code: 'BOX_SIZE_INACTIVE' });
      return;
    }
    if (!isBoxSizeSellable(boxSize)) {
      lineErrors.push({ lineIndex, kind: 'BOX', boxSizeId: item.boxSizeId, code: 'BOX_NOT_PRICED' });
      return;
    }
    // Every piece must be for sale on its own too: an ARCHIVED or unpriced product is no more orderable in a box.
    for (const piece of item.items) {
      const pieceVariant = catalog.variantsById.get(piece.flavorVariantId);
      const pieceBlocked = pieceVariant ? notForSale(pieceVariant) : null;
      if (pieceBlocked) {
        lineErrors.push({ lineIndex, kind: 'BOX', boxSizeId: item.boxSizeId, flavorVariantId: piece.flavorVariantId, code: pieceBlocked });
        return;
      }
    }

    const variantsForComposition = new Map<string, VariantLookup>(
      Array.from(catalog.variantsById, ([id, v]) => [
        id,
        { isBoxEligible: v.isBoxEligible, status: v.status },
      ]),
    );
    const composition = validateBoxComposition(
      {
        capacity: boxSize.capacity,
        minPerVariant: boxSize.minPerVariant,
        maxPerVariant: boxSize.maxPerVariant,
        requireFull: boxSize.requireFull,
      },
      item.items,
      variantsForComposition,
    );

    if (!composition.valid) {
      for (const error of composition.errors) {
        lineErrors.push({ lineIndex, kind: 'BOX', boxSizeId: item.boxSizeId, ...error });
      }
      return;
    }

    const surchargeOf = (flavorVariantId: string) => catalog.variantsById.get(flavorVariantId)?.boxSurchargeMinor ?? 0;
    const unitPriceMinor = priceBox(
      boxSize.pricingMode,
      { basePriceMinor: boxSize.basePriceMinor },
      composition,
      surchargeOf,
    );

    const components = composition.mergedItems.map((merged) => {
      // Guaranteed present: validateBoxComposition already confirmed every
      // mergedItems entry resolved to a known variant.
      const variant = catalog.variantsById.get(merged.flavorVariantId);
      if (!variant) throw new Error(`Unreachable: variant ${merged.flavorVariantId} disappeared`);
      return {
        flavorVariantId: merged.flavorVariantId,
        productNameEn: variant.productNameEn,
        productNameAr: variant.productNameAr,
        flavorNameEn: variant.nameEn,
        flavorNameAr: variant.nameAr,
        quantity: merged.quantity,
        surchargeMinor: variant.boxSurchargeMinor,
      };
    });

    lines.push({
      kind: 'BOX',
      boxSizeId: item.boxSizeId,
      nameEn: boxSize.nameEn,
      nameAr: boxSize.nameAr,
      quantity: item.quantity,
      unitPriceMinor,
      lineTotalMinor: unitPriceMinor * item.quantity,
      components,
    });
  });

  // PAID SAUCE CUPS PER ORDER (packages/shared/src/lib/sauces.ts MAX_PAID_SAUCE_CUPS): every PRODUCT line whose product
  // is a sauce is a paid cup, AND every sauce piece inside a box (× that box line's quantity) — a sauce is not
  // box-eligible today, but one admin tick would make it so, and uncounted box cups would make the cap no cap (owner,
  // 2026-12-02). Free cups are components of their own line and are not counted. Over the cap, EVERY line holding a
  // paid cup is flagged — the cart points at them and the customer lowers whichever they like; the order is refused
  // (STALE_CART) and the quote invalid, exactly as an over-full box is.
  const isSauce = (flavorVariantId: string) =>
    catalog.variantsById.get(flavorVariantId)?.categorySlug === SAUCES_CATEGORY_SLUG;
  const sauceCupsByLine = items.flatMap((item, lineIndex) => {
    const cups =
      item.kind === 'PRODUCT'
        ? isSauce(item.flavorVariantId) ? item.quantity : 0
        : item.items.reduce((sum, piece) => sum + (isSauce(piece.flavorVariantId) ? piece.quantity : 0), 0) * item.quantity;
    return cups > 0 ? [{ lineIndex, cups }] : [];
  });
  const paidSauceCups = sauceCupsByLine.reduce((sum, line) => sum + line.cups, 0);
  if (paidSauceCups > MAX_PAID_SAUCE_CUPS) {
    for (const { lineIndex } of sauceCupsByLine) {
      const item = items[lineIndex]!;
      lineErrors.push({
        lineIndex,
        ...(item.kind === 'PRODUCT'
          ? { kind: 'PRODUCT' as const, flavorVariantId: item.flavorVariantId }
          : { kind: 'BOX' as const, boxSizeId: item.boxSizeId }),
        code: 'SAUCE_LIMIT_EXCEEDED',
        capacity: MAX_PAID_SAUCE_CUPS,
        actual: paidSauceCups,
      });
    }
  }

  const subtotalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);

  let shippingFeeMinor = 0;
  if (shippingZone) {
    const freeThreshold = shippingZone.freeShippingThresholdMinor;
    shippingFeeMinor =
      freeThreshold !== null && subtotalMinor >= freeThreshold ? 0 : shippingZone.feeMinor;
  }

  return {
    valid: lineErrors.length === 0,
    lines,
    lineErrors,
    subtotalMinor,
    shippingFeeMinor,
    shippingZoneId: shippingZone?.id ?? null,
    totalMinor: subtotalMinor + shippingFeeMinor,
  };
}
