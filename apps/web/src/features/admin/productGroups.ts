// THE ADMIN PRODUCTS LIST, GROUPED (2026-09-29). At 40-odd products a flat list sorted by `sortOrder` alone made a
// cookie indistinguishable from a brownie or a cookie fry, and put archived products (Danish, Croissant) at the
// top. Grouped by category — in the menu's own category order, "No category" last — and, inside each group:
// Active, then Draft, then Archived (ALWAYS last), then sortOrder, then name. Pure, so it is tested directly.

export type ListProduct = {
  id: string;
  nameEn: string;
  nameAr: string;
  slug: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  isBoxEligible: boolean;
  categoryId: string | null;
  sortOrder: number;
};
export type ListCategory = { id: string; nameEn: string };
export type StatusFilter = 'ALL' | 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
export type ProductGroup = { key: string; name: string; products: ListProduct[] };

const STATUS_RANK: Record<ListProduct['status'], number> = { ACTIVE: 0, DRAFT: 1, ARCHIVED: 2 };

export function groupProducts(
  products: readonly ListProduct[],
  categories: readonly ListCategory[],
  { status = 'ALL', hideArchived = false, search = '' }: { status?: StatusFilter; hideArchived?: boolean; search?: string } = {},
): ProductGroup[] {
  const needle = search.trim().toLowerCase();
  const kept = products.filter(
    (product) =>
      (status === 'ALL' || product.status === status) &&
      !(hideArchived && product.status === 'ARCHIVED') &&
      (needle === '' || `${product.nameEn} ${product.nameAr} ${product.slug}`.toLowerCase().includes(needle)),
  );
  const order = (a: ListProduct, b: ListProduct) =>
    STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn);
  const known = new Set(categories.map((category) => category.id));
  const groups: ProductGroup[] = categories.map((category) => ({
    key: category.id,
    name: category.nameEn,
    products: kept.filter((product) => product.categoryId === category.id).sort(order),
  }));
  groups.push({
    key: 'none',
    name: 'No category',
    products: kept.filter((product) => product.categoryId === null || !known.has(product.categoryId)).sort(order),
  });
  // A group holding nothing but ARCHIVED products (Pastries: Croissant, Danish) goes to the end, whatever its
  // category's own order — retired things never sit on top. Stable, so everything else keeps the menu's order.
  const retired = (group: ProductGroup) => group.products.every((product) => product.status === 'ARCHIVED');
  return groups
    .filter((group) => group.products.length > 0)
    .map((group, index) => ({ group, index }))
    .sort((a, b) => Number(retired(a.group)) - Number(retired(b.group)) || a.index - b.index)
    .map(({ group }) => group);
}
