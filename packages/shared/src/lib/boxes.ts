import type { BoxSizeSummary } from '../contracts/boxes.js';

// "Is this box for sale?" — ONE rule, used by the API's pricing (a box line at price 0 is refused with
// BOX_NOT_PRICED) and by every storefront entry point to Build a Box (the header link, the mobile nav,
// the mascot buddy's menu, the catalog band, and the builder page itself). It used to be written once,
// in the catalog band, so production's three boxes at EGP 0 were hidden on the menu and offered for
// EGP 0.00 everywhere else.
//
// Keyed on the PRICE, never a launch flag or a slug: it keeps holding after the boxes are priced, and a
// size someone later sets back to 0 disappears again on its own.

export function isBoxSizeSellable(box: Pick<BoxSizeSummary, 'basePriceMinor'>): boolean {
  return box.basePriceMinor > 0;
}

export function sellableBoxSizes<T extends Pick<BoxSizeSummary, 'basePriceMinor'>>(boxes: readonly T[]): T[] {
  return boxes.filter(isBoxSizeSellable);
}

/** True when at least one box size can be sold, i.e. when Build a Box should be offered at all. */
export function boxesAreSellable(boxes: readonly Pick<BoxSizeSummary, 'basePriceMinor'>[]): boolean {
  return boxes.some(isBoxSizeSellable);
}

// --- What a box costs ------------------------------------------------------------------------------
//
// The size's fixed price, plus each piece's product "box surcharge" (products.box_surcharge_minor,
// default 0) times how many of it are in the box. ONE function, so the API's price, the builder's
// running total, the cart and the checkout can never disagree about what a box costs.
//
// With every surcharge at 0 this is exactly the original FIXED price (decision #3): the box costs the
// same whatever is in it.

export type BoxPiece = { quantity: number; surchargeMinor: number };

export function boxPriceMinor(basePriceMinor: number, pieces: readonly BoxPiece[]): number {
  return basePriceMinor + pieces.reduce((sum, piece) => sum + piece.quantity * piece.surchargeMinor, 0);
}

/**
 * How much a box of `capacity` saves against buying the same number of pieces one by one, AT LEAST:
 * measured against the cheapest box-eligible piece, so the figure is never larger than the saving a
 * customer actually gets, whatever they pick. `null` when there is no saving to claim (or nothing to
 * compare with), so a caller shows nothing rather than "save EGP 0.00".
 */
export function minimumBoxSavingMinor(
  box: Pick<BoxSizeSummary, 'basePriceMinor' | 'capacity'>,
  eligiblePieces: readonly { priceMinor: number; surchargeMinor: number }[],
): number | null {
  const priced = eligiblePieces.filter((piece) => piece.priceMinor > 0);
  if (priced.length === 0) return null;
  // A piece's saving is its retail price minus what it adds to the box; the least of those is the floor.
  const leastPerPiece = Math.min(...priced.map((piece) => piece.priceMinor - piece.surchargeMinor));
  const saving = box.capacity * leastPerPiece - box.basePriceMinor;
  return saving > 0 ? saving : null;
}

// --- "One more and it's a box" (owner, 2026-12-02) -------------------------------------------------
//
// With box-eligible single pieces in the cart ONE short of a box on sale (3 → a box of 4, 5 → a box of
// 6), the cart offers to make them a box. THE SAVING MUST BE REAL: it is computed from THIS cart —
//   what the singles cost now + the piece added, at retail
//   − what the box costs with exactly those pieces (`boxPriceMinor`: base + every surcharge)
// — and since the customer picks the added piece, the figure is the LEAST over every piece they could
// add (a floor: "save at least"). A piece that would break the size's per-flavour limits is not a
// choice. `null` — show nothing — when no box is one short, the singles break a limit, or the floor
// is zero or less. Never a figure that was not calculated.

export type UpsellSingle = { variantId: string; quantity: number; priceMinor: number; surchargeMinor: number };
export type UpsellCandidate = { variantId: string; priceMinor: number; surchargeMinor: number };
export type BoxUpsell<B> = { box: B; addCount: 1; savingMinor: number };

export function boxUpsell<B extends Pick<BoxSizeSummary, 'capacity' | 'basePriceMinor' | 'minPerVariant' | 'maxPerVariant'>>(
  singles: readonly UpsellSingle[],
  candidates: readonly UpsellCandidate[],
  boxes: readonly B[],
): BoxUpsell<B> | null {
  const count = singles.reduce((sum, single) => sum + single.quantity, 0);
  if (count === 0 || singles.some((single) => single.priceMinor <= 0)) return null;
  const box = sellableBoxSizes(boxes).find((size) => size.capacity === count + 1);
  if (!box) return null;
  const perVariant = new Map<string, number>();
  for (const single of singles) perVariant.set(single.variantId, (perVariant.get(single.variantId) ?? 0) + single.quantity);
  const retailNow = singles.reduce((sum, single) => sum + single.priceMinor * single.quantity, 0);
  const savings = candidates
    .filter((candidate) => candidate.priceMinor > 0)
    .flatMap((candidate) => {
      const counts = new Map(perVariant);
      counts.set(candidate.variantId, (counts.get(candidate.variantId) ?? 0) + 1);
      const fits = [...counts.values()].every((n) => n >= box.minPerVariant && (box.maxPerVariant === null || n <= box.maxPerVariant));
      if (!fits) return [];
      const boxMinor = boxPriceMinor(box.basePriceMinor, [
        ...singles.map((single) => ({ quantity: single.quantity, surchargeMinor: single.surchargeMinor })),
        { quantity: 1, surchargeMinor: candidate.surchargeMinor },
      ]);
      return [retailNow + candidate.priceMinor - boxMinor];
    });
  if (savings.length === 0) return null;
  const savingMinor = Math.min(...savings);
  return savingMinor > 0 ? { box, addCount: 1, savingMinor } : null;
}
