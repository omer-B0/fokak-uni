import { describe, expect, it } from 'vitest';
import { groupProducts, type ListProduct } from '../productGroups';

// The admin products list, grouped (2026-09-29): by category in menu order, "No category" last, and archived ALWAYS
// last inside a group; filterable by status, hideable, searchable.
const cats = [{ id: 'c1', nameEn: 'Cookies' }, { id: 'c2', nameEn: 'Brownies' }];
const p = (nameEn: string, status: ListProduct['status'], categoryId: string | null, sortOrder = 0): ListProduct => ({
  id: nameEn, nameEn, nameAr: nameEn, slug: nameEn.toLowerCase(), status, isBoxEligible: false, categoryId, sortOrder,
});
const list = [
  p('Danish', 'ARCHIVED', null, -5),
  p('Croissant', 'ARCHIVED', 'c1', -9),
  p('Ya Sater', 'ACTIVE', 'c1', 3),
  p('3ady', 'DRAFT', 'c1', 1),
  p('Ta2eela', 'ACTIVE', 'c2', 0),
  p('Loose', 'ACTIVE', null, 0),
];

describe('groupProducts', () => {
  it('groups by category in menu order, with No category last', () => {
    expect(groupProducts(list, cats).map((g) => g.name)).toEqual(['Cookies', 'Brownies', 'No category']);
  });

  it('puts archived last in its group whatever its sortOrder, after active and draft', () => {
    const cookies = groupProducts(list, cats)[0]!;
    expect(cookies.products.map((x) => x.nameEn)).toEqual(['Ya Sater', '3ady', 'Croissant']);
    expect(groupProducts(list, cats)[2]!.products.map((x) => x.nameEn)).toEqual(['Loose', 'Danish']);
  });

  it('sends a group that holds only archived products to the end, whatever its category order', () => {
    const withPastries = [...list, p('Old Danish', 'ARCHIVED', 'c0')];
    const order = groupProducts(withPastries, [{ id: 'c0', nameEn: 'Pastries' }, ...cats]).map((g) => g.name);
    expect(order[order.length - 1]).toBe('Pastries');
    expect(order[0]).toBe('Cookies');
  });

  it('hides archived on request, filters by status, and searches name and slug', () => {
    const hidden = groupProducts(list, cats, { hideArchived: true }).flatMap((g) => g.products.map((x) => x.nameEn));
    expect(hidden).not.toContain('Croissant');
    expect(hidden).not.toContain('Danish');
    expect(groupProducts(list, cats, { status: 'DRAFT' }).flatMap((g) => g.products.map((x) => x.nameEn))).toEqual(['3ady']);
    expect(groupProducts(list, cats, { search: 'sater' }).flatMap((g) => g.products.map((x) => x.nameEn))).toEqual(['Ya Sater']);
  });
});
