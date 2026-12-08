// The free-sauce rule.
//
// Which items come with free sauce cups, and how many, is an EXPLICIT FIELD on each flavor variant
// ("Free sauce cups", `includedSauceCups`: Bites 250g=1, 500g=2, 1kg=3; Cookie Fries 1), and the default sauces are
// an explicit "Default sauce" rank on the sauce products. Until 2026-09-22 both were keyed on slugs (the Bites
// variant slugs and the sauce product slugs). Slugs turned out to be hand-edited in the admin: editing them removed
// the Bites sauce picker without any error. Slugs are now web addresses only. See docs/brand.md and docs/open-items.md.
//
// Which products ARE sauces is still the category (`sauces`): categories cannot be edited from the admin at all.
export const SAUCES_CATEGORY_SLUG = 'sauces';

/**
 * PAID SAUCE CUPS PER ORDER (owner, 2026-12-01). Every cart line whose product is a sauce is a PAID cup, and so is every
 * sauce piece inside a box (× the box quantity; 2026-12-02) — the free
 * cups ride on their Bites or Cookie Fries line as components and are not counted. Ten covers a sharing order with
 * room to spare (the largest size already includes three free); it stops an accidental 99 on a stepper. ONE number,
 * checked by the quick view before it adds and by priceCart on the server (quote and order alike), like box capacity.
 */
export const MAX_PAID_SAUCE_CUPS = 10;

// WHICH POT A SAUCE IS DRAWN IN (2026-09-28): an explicit admin field, `products.sauceArt` ("Pot drawing").
// It was keyed on the product SLUG, the exact failure mode that removed the free-sauce picker on 2026-09-22 —
// renaming the white chocolate sauce to Kinder would have kept, or lost, its drawing by accident. Each value is a
// drawing in apps/web/src/components/ui/SauceCup.tsx; adding one is a new value here plus its look there.
export const SAUCE_ART_VALUES = ['DARK_CHOCOLATE', 'MILK_CHOCOLATE', 'HAZELNUT', 'WHITE_CHOCOLATE', 'KINDER', 'SALTED_CARAMEL'] as const;
export type SauceArt = (typeof SAUCE_ART_VALUES)[number];

/**
 * The sauce cups to prefill: cup N gets the Nth default sauce (by rank), and any cup without a default gets the
 * first sauce offered. Always exactly `count` entries, so a selection can never be short and trip the server's own
 * count check. Empty only when there are no sauces at all.
 */
export function defaultSauceSelection<T extends { variantId: string; defaultSauceRank: number | null }>(
  count: number,
  options: readonly T[],
): string[] {
  if (options.length === 0) return [];
  const defaults = options
    .filter((option) => option.defaultSauceRank !== null)
    .sort((a, b) => a.defaultSauceRank! - b.defaultSauceRank!)
    .map((option) => option.variantId);
  return Array.from({ length: count }, (_, cup) => defaults[cup] ?? options[0]!.variantId);
}
