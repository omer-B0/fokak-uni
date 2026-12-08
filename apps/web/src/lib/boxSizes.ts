import { boxPriceMinor, sellableBoxSizes, type BoxSizeSummary, type ProductSummary } from '@fokak/shared';

// What the catalog's "Build a Box" entry advertises. Everything it says about sizes comes from
// the real box list, so the copy ("Pick 4, 8 or 12 pieces…") can never disagree with what the
// builder actually offers.

/**
 * The box capacities worth advertising, ascending — or `[]`, which means "show nothing".
 *
 * A box only counts when it is priced (`sellableBoxSizes`, the same rule every other Build-a-Box
 * entry point and the API use). And the entry says "mix any flavours", which is only true while at least one box-eligible product is visible.
 */
export function boxEntrySizes(boxes: BoxSizeSummary[], products: ProductSummary[]): number[] {
  if (!products.some((product) => product.isBoxEligible)) return [];
  const capacities = sellableBoxSizes(boxes).map((box) => box.capacity);
  return [...new Set(capacities)].sort((a, b) => a - b);
}

/**
 * "4, 8 or 12" in English, "٤ أو ٨ أو ١٢" in Arabic (Eastern Arabic-Indic digits, the same
 * `ar-EG` locale formatMoney uses). Written out by hand rather than with Intl.ListFormat so
 * the wording is exactly the approved copy: ICU's Arabic list pattern and English Oxford comma
 * both differ from it.
 */
export function formatSizeList(sizes: number[], language: 'en' | 'ar'): string {
  const format = new Intl.NumberFormat(language === 'ar' ? 'ar-EG' : 'en-EG', { useGrouping: false });
  const words = sizes.map((size) => format.format(size));
  if (language === 'ar') return words.join(' أو ');
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
}

/**
 * What one box of this size with these contents costs — its fixed price plus each piece's product box
 * surcharge — by the same `boxPriceMinor` the API prices with. For the builder's running total and for
 * the cart and checkout's box lines, which used to show the size's base price alone.
 *
 * A piece whose product is not in `products` (a stale cart line) adds nothing here; the quote, which is
 * authoritative, flags that line anyway.
 */
export function boxUnitPriceMinor(
  box: Pick<BoxSizeSummary, 'basePriceMinor'>,
  items: readonly { flavorVariantId: string; quantity: number }[],
  products: readonly Pick<ProductSummary, 'boxSurchargeMinor' | 'variants'>[],
): number {
  const surchargeByVariant = new Map<string, number>();
  for (const product of products) {
    for (const variant of product.variants) surchargeByVariant.set(variant.id, product.boxSurchargeMinor);
  }
  return boxPriceMinor(
    box.basePriceMinor,
    items.map((item) => ({ quantity: item.quantity, surchargeMinor: surchargeByVariant.get(item.flavorVariantId) ?? 0 })),
  );
}
