import type { ProductSummary } from '@fokak/shared';

// "BUILD YOUR BOX" FROM A PRODUCT CARD OPENS THE BUILDER WITH THAT PRODUCT ALREADY IN THE BOX (owner, 2026-11-28).
//
// No new box state: the builder already initialises its draft ONCE, when the catalogue first loads (that is how editing
// a cart line pre-fills it). This only gives that initialisation one more input — a size of a product, named in the URL
// — so the link is shareable and the back button works. The builder starts on the 4-piece box with ONE of that piece in
// it; the size stays changeable, and a size change keeps the contents whenever they still fit (BoxBuilderPage).
export const BOX_SEED_PARAM = 'add';

/** The builder link for a product card: with the product's first AVAILABLE size as the seed, when it has one. */
export function boxSeedHref(product: Pick<ProductSummary, 'variants'>): string {
  const available = product.variants.find((variant) => variant.status === 'AVAILABLE');
  return available ? `/build-a-box?${BOX_SEED_PARAM}=${encodeURIComponent(available.id)}` : '/build-a-box';
}

/** The size a seeded builder starts on: the 4-piece box when it is on sale, else the smallest on sale. */
export const SEEDED_START_CAPACITY = 4;
