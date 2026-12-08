import type { ProductSummary } from '@fokak/shared';

// THE MENU'S CATEGORIES, as the landing page filters by them (owner, 2026-11-27: the per-category bands became ONE
// selector + ONE grid). Derived from the catalogue every time — nothing here is a list of products.
//
//   - The six known categories, in menu order, each shown only while it holds a product.
//   - Every product with no category, or a category not in that list, is "More from FOKAK" (`MORE_SLUG`), its own
//     entry at the end — the old trailing band, now a selectable category.
//   - Selection lives in the URL (`?category=<slug>`): linkable, crawlable (the selector's entries are real links),
//     and a cold load of a deep link lands on it. No parameter, or one that names nothing on the menu, is the
//     DEFAULT — Cookies, or the first category when there are no cookies.
//
// Category slugs are web addresses — which is exactly what they are used for here (the project's design notes §8).
export const MENU_ORDER = ['cookies', 'brownies', 'bites', 'cookie-fries', 'sauces', 'drinks'] as const;
export const MORE_SLUG = 'more';
export const DEFAULT_CATEGORY = 'cookies';
/** The query parameter that carries the selected category. */
export const CATEGORY_PARAM = 'category';

export interface MenuCategory {
  slug: string;
  /** The category's own name (from the catalogue), or null for "More from FOKAK" — the caller supplies that label. */
  nameEn: string | null;
  nameAr: string | null;
  products: ProductSummary[];
  /** The photo that shows what is in it: the first product that has one. Null when none does (sauces and drinks). */
  image: { src: string; cutout: boolean } | null;
}

export function menuCategories(products: readonly ProductSummary[]): MenuCategory[] {
  const known = new Map<string, ProductSummary[]>(MENU_ORDER.map((slug) => [slug, []]));
  const more: ProductSummary[] = [];
  for (const product of products) {
    const slug = product.category?.slug;
    if (slug && known.has(slug)) known.get(slug)!.push(product);
    else more.push(product);
  }
  const out: MenuCategory[] = [];
  for (const [slug, list] of known) {
    if (list.length === 0) continue;
    out.push({ slug, nameEn: list[0]!.category!.nameEn, nameAr: list[0]!.category!.nameAr, products: list, image: imageOf(list) });
  }
  if (more.length > 0) out.push({ slug: MORE_SLUG, nameEn: null, nameAr: null, products: more, image: imageOf(more) });
  return out;
}

function imageOf(list: readonly ProductSummary[]): MenuCategory['image'] {
  const withPhoto = list.find((product) => product.imageUrl);
  return withPhoto ? { src: withPhoto.imageUrl!, cutout: withPhoto.imageIsCutout } : null;
}

/** The category the URL selects, or the default when it names nothing on the menu. Null only for an empty menu. */
export function selectedCategory(categories: readonly MenuCategory[], requested: string | null): MenuCategory | null {
  return (
    categories.find((category) => category.slug === requested) ??
    categories.find((category) => category.slug === DEFAULT_CATEGORY) ??
    categories[0] ??
    null
  );
}

/** The link a selector entry points at. */
export function categoryHref(slug: string): string {
  return `/?${CATEGORY_PARAM}=${encodeURIComponent(slug)}`;
}
