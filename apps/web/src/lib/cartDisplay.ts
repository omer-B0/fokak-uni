import type { BoxSelectionItem, BoxSizeSummary, ProductSummary } from '@fokak/shared';
import type { Language } from '../i18n/provider';

export type VariantLookupEntry = {
  nameEn: string;
  nameAr: string;
  productNameEn: string;
  productNameAr: string;
  priceMinor: number;
  status: 'AVAILABLE' | 'SOLD_OUT';
};

export function buildVariantLookup(products: ProductSummary[]): Map<string, VariantLookupEntry> {
  const map = new Map<string, VariantLookupEntry>();
  for (const product of products) {
    for (const variant of product.variants) {
      map.set(variant.id, {
        nameEn: variant.nameEn,
        nameAr: variant.nameAr,
        productNameEn: product.nameEn,
        productNameAr: product.nameAr,
        priceMinor: variant.priceMinor,
        status: variant.status,
      });
    }
  }
  return map;
}

export function buildBoxSizeLookup(boxSizes: BoxSizeSummary[]): Map<string, BoxSizeSummary> {
  return new Map(boxSizes.map((box) => [box.id, box]));
}

// "3 × Lakhbata, 1 × Ya Sater" — lets two box lines with the same box size
// but different contents be told apart. The box builder now makes one cart
// line per box filled, so several "Box of 4" lines in a row is the normal
// case and this string is the only thing distinguishing them.
//
// The PRODUCT name, not the variant name — the same trap formatSauceSelection
// below documents, and this function fell into it too. Every box-eligible
// variant in the real catalog is named for its size ("60g", "6x6cm"), so
// reading the variant name rendered a whole box as "2 × 60g, 2 × 60g", which
// distinguishes nothing and names nothing.
//
// A product with MORE than one box-eligible variant would then be ambiguous
// the other way, so when two entries in the same box share a product name
// they both get their variant appended ("2 × Ya Sater — 60g"). No product
// has two such variants today; this costs nothing and means the display
// cannot quietly become wrong the day one does.
export function formatBoxComposition(
  items: BoxSelectionItem[],
  variantsById: ReadonlyMap<string, VariantLookupEntry>,
  language: Language,
): string {
  const entries = items.map((item) => {
    const variant = variantsById.get(item.flavorVariantId);
    return {
      quantity: item.quantity,
      product: variant ? (language === 'ar' ? variant.productNameAr : variant.productNameEn) : '?',
      flavor: variant ? (language === 'ar' ? variant.nameAr : variant.nameEn) : '?',
    };
  });
  const productCounts = new Map<string, number>();
  for (const entry of entries) productCounts.set(entry.product, (productCounts.get(entry.product) ?? 0) + 1);
  return entries
    .map((entry) => {
      const name = (productCounts.get(entry.product) ?? 0) > 1 ? `${entry.product} — ${entry.flavor}` : entry.product;
      return `${entry.quantity} × ${name}`;
    })
    .join(', ');
}

// "1 × Ghara2ha, 2 × Ghamma2ha" — the sauce equivalent of
// formatBoxComposition above, and it exists for exactly the same reason:
// two cart lines for the same 1kg Bites with different free sauces are
// otherwise identical on screen, so a customer wanting to remove one has
// no way to tell which is which.
//
// Duplicates are counted rather than repeated, so picking the same sauce
// twice reads "2 × Ghara2ha" instead of listing it twice. The PRODUCT name
// is used, not the variant name: every sauce variant is called "Cup", so
// the variant name would render "1 × Cup, 2 × Cup" and distinguish nothing.
export function formatSauceSelection(
  sauceFlavorVariantIds: string[] | undefined,
  variantsById: ReadonlyMap<string, VariantLookupEntry>,
  language: Language,
): string | null {
  if (!sauceFlavorVariantIds || sauceFlavorVariantIds.length === 0) return null;
  const counts = new Map<string, number>();
  for (const id of sauceFlavorVariantIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  return Array.from(counts, ([id, count]) => {
    const variant = variantsById.get(id);
    const name = variant ? (language === 'ar' ? variant.productNameAr : variant.productNameEn) : '?';
    return `${count} × ${name}`;
  }).join(', ');
}

// "Dallamha — 10 pcs". The ONE place a line's name is assembled, used by the
// cart, the checkout summary, the order confirmation/lookup/receipt and the
// admin order page, so all five read identically.
//
// A flavor variant's name identifies nothing on its own: in the real catalog
// every Cookie Fries variant is called "10 pcs" and every cookie "60g", so
// three different Cookie Fries lines on one order all read "10 pcs" with no
// way to tell them apart — which is exactly what customers saw until
// 2026-09-23.
//
// `productName` is absent for the cases where there genuinely is no product:
// a box line (the name is the box size), a manual sale's free-text line, and
// an order placed before order_items snapshotted a product name (migration
// 0012). Those render the name they have, alone — never a name resolved from
// today's catalog, which decision #8 forbids for a historical order.
//
// The separator is an em dash with spaces, matching the box builder's own
// flavour list ("Ya Sater — 60g") so the same product reads the same way
// wherever it appears.
export function formatItemName(name: string, productName?: string | null): string {
  return productName ? `${productName} — ${name}` : name;
}

// Only append "× N" when there's more than one — "Box of 6 × 1" reads as a
// duplicated label, not a quantity.
export function formatLineLabel(name: string, quantity: number): string {
  return quantity > 1 ? `${name} × ${quantity}` : name;
}
