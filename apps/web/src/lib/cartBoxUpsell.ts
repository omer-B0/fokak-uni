import { boxUpsell, type BoxSizeSummary, type BoxUpsell, type ProductSummary, type UpsellCandidate, type UpsellSingle } from '@fokak/shared';
import type { CartLine, CartProductLine } from '../stores/cart';

// "ONE MORE AND IT'S A BOX" FROM THE CART (owner, 2026-12-02). The rule and the saving are `boxUpsell` (packages/shared/
// src/lib/boxes.ts); this only reads the cart and the catalogue into it. A SINGLE is a product line with no sauces whose
// size is available and whose product the catalogue marks box-eligible (the flag Build a Box filters on) — exactly the
// pieces that could go in a box. Prices and surcharges come from the catalogue the API serves, never from the cart.
export const BOX_FROM_CART_PARAM = 'from';
export const BOX_FROM_CART_VALUE = 'cart';
export const BOX_FROM_CART_HREF = `/build-a-box?${BOX_FROM_CART_PARAM}=${BOX_FROM_CART_VALUE}`;

type Piece = { priceMinor: number; surchargeMinor: number };

function eligiblePieces(products: readonly ProductSummary[]): Map<string, Piece> {
  const pieces = new Map<string, Piece>();
  for (const product of products) {
    if (!product.isBoxEligible) continue;
    for (const variant of product.variants) {
      if (variant.status === 'AVAILABLE') pieces.set(variant.id, { priceMinor: variant.priceMinor, surchargeMinor: product.boxSurchargeMinor });
    }
  }
  return pieces;
}

/** The cart's single box-eligible pieces, line by line. */
export function cartSingles(lines: readonly CartLine[], products: readonly ProductSummary[]): Array<CartProductLine & Piece> {
  const pieces = eligiblePieces(products);
  return lines.flatMap((line) => {
    if (line.kind !== 'PRODUCT' || line.sauceFlavorVariantIds?.length) return [];
    const piece = pieces.get(line.flavorVariantId);
    return piece ? [{ ...line, ...piece }] : [];
  });
}

export function cartBoxUpsell(
  lines: readonly CartLine[],
  products: readonly ProductSummary[],
  boxSizes: readonly BoxSizeSummary[],
): BoxUpsell<BoxSizeSummary> | null {
  const singles: UpsellSingle[] = cartSingles(lines, products).map((line) => ({
    variantId: line.flavorVariantId,
    quantity: line.quantity,
    priceMinor: line.priceMinor,
    surchargeMinor: line.surchargeMinor,
  }));
  const candidates: UpsellCandidate[] = [...eligiblePieces(products)].map(([variantId, piece]) => ({ variantId, ...piece }));
  return boxUpsell(singles, candidates, boxSizes);
}
