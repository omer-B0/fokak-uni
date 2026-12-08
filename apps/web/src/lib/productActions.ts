import type { ProductSummary } from '@fokak/shared';

// WHAT A PRODUCT CARD'S CART BUTTON DOES (owner, 2026-11-27). One rule, so a button never sometimes-adds and
// sometimes-navigates under the same label:
//
//   - ADD: exactly one AVAILABLE size, and that size comes with no free-sauce choice (`includedSauceCups` 0). The card
//     adds it straight to the cart through the EXISTING path — `useCart().addProductLine(variantId)`, the same call the
//     product page's own "Add to cart" makes for such a size. No new cart logic.
//   - CHOOSE SIZE: several sizes available. CHOOSE SAUCE: one size, whose only choice is its free sauce cups (Cookie
//     Fries). Two labels for two situations — never one word for both (owner, 2026-12-01). Either OPENS THE QUICK VIEW
//     (the same flight and URL as clicking the card), where the size and sauces are picked and added; it never adds by
//     itself.
//   - SOLD OUT: nothing available. A disabled button that says so.
export type CartAction = { kind: 'add'; variantId: string } | { kind: 'chooseSize' } | { kind: 'chooseSauce' } | { kind: 'soldOut' };

export function cartActionFor(product: Pick<ProductSummary, 'variants'>): CartAction {
  const available = product.variants.filter((variant) => variant.status === 'AVAILABLE');
  if (available.length === 0) return { kind: 'soldOut' };
  if (available.length === 1 && available[0]!.includedSauceCups === 0) return { kind: 'add', variantId: available[0]!.id };
  return available.length > 1 ? { kind: 'chooseSize' } : { kind: 'chooseSauce' };
}
