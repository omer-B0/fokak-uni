import { describe, expect, it } from 'vitest';
import type { ProductRow, VariantRow } from '../repository.js';
import { toProductDetail, toProductSummary } from '../service.js';

function makeProductRow(overrides: Partial<ProductRow> = {}): ProductRow {
  return {
    id: 'product-1',
    nameEn: 'Croissant',
    nameAr: 'كرواسون',
    slug: 'croissant',
    subtitleEn: null,
    subtitleAr: null,
    descriptionEn: 'Buttery and flaky',
    descriptionAr: 'زبدة وطبقات',
    detailsEn: null,
    detailsAr: null,
    imageUrl: 'https://example.com/croissant.jpg',
    labelEn: null,
    labelAr: null,
    imageIsCutout: false,
    isBoxEligible: true,
    boxSurchargeMinor: 0,
    sauceArt: null,
    team: null,
    defaultSauceRank: null,
    sortOrder: 0,
    categoryId: 'category-1',
    categoryNameEn: 'Pastries',
    categoryNameAr: 'معجنات',
    categorySlug: 'pastries',
    categoryTeam: null,
    ...overrides,
  };
}

function makeVariantRow(overrides: Partial<VariantRow> = {}): VariantRow {
  return {
    id: 'variant-1',
    productId: 'product-1',
    nameEn: 'Plain',
    nameAr: 'سادة',
    slug: 'plain',
    priceMinor: 4500,
    sku: null,
    status: 'AVAILABLE',
    includedSauceCups: 0,
    sortOrder: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('toProductSummary', () => {
  it('maps a product row and its variants into a summary', () => {
    const row = makeProductRow();
    const variants = [
      makeVariantRow(),
      makeVariantRow({ id: 'variant-2', slug: 'chocolate', status: 'SOLD_OUT' }),
      // A variant belonging to a different product must be excluded.
      makeVariantRow({ id: 'variant-3', productId: 'product-2' }),
    ];

    const summary = toProductSummary(row, variants);

    expect(summary.id).toBe('product-1');
    expect(summary.category).toEqual({
      id: 'category-1',
      nameEn: 'Pastries',
      nameAr: 'معجنات',
      slug: 'pastries',
    });
    expect(summary.variants).toHaveLength(2);
    expect(summary.variants.map((v) => v.id)).toEqual(['variant-1', 'variant-2']);
    expect(summary.variants[1]?.status).toBe('SOLD_OUT');
  });

  it('returns a null category when the product has none', () => {
    const row = makeProductRow({
      categoryId: null,
      categoryNameEn: null,
      categoryNameAr: null,
      categorySlug: null,
    });

    const summary = toProductSummary(row, []);

    expect(summary.category).toBeNull();
  });
});

describe('toProductDetail', () => {
  it('includes descriptions on top of the summary fields', () => {
    const row = makeProductRow();
    const detail = toProductDetail(row, [makeVariantRow()]);

    expect(detail.descriptionEn).toBe('Buttery and flaky');
    expect(detail.descriptionAr).toBe('زبدة وطبقات');
    expect(detail.variants).toHaveLength(1);
  });
});

describe('details — the fuller "what is it" text', () => {
  it('is null on a detail until something deliberately writes it', () => {
    const detail = toProductDetail(makeProductRow(), []);
    expect(detail.detailsEn).toBeNull();
    expect(detail.detailsAr).toBeNull();
  });

  it('is returned on the detail when present', () => {
    const detail = toProductDetail(makeProductRow({ detailsEn: 'FIXTURE EN', detailsAr: 'FIXTURE AR' }), []);
    expect(detail.detailsEn).toBe('FIXTURE EN');
    expect(detail.detailsAr).toBe('FIXTURE AR');
  });

  it('never appears on the summary the public list is built from', () => {
    const summary = toProductSummary(makeProductRow({ detailsEn: 'FIXTURE EN', detailsAr: 'FIXTURE AR' }), []);
    expect(summary).not.toHaveProperty('detailsEn');
    expect(summary).not.toHaveProperty('detailsAr');
  });
});


describe("team: an explicit field, the product's own or else its category's", () => {
  it("inherits the category's team", () => {
    expect(toProductSummary(makeProductRow({ categoryTeam: 'COOKIE' }), []).team).toBe('COOKIE');
  });
  it("a product's own team overrides its category's (Zay Ma Teegy is BOTH inside Bites)", () => {
    expect(toProductSummary(makeProductRow({ team: 'BOTH', categoryTeam: null }), []).team).toBe('BOTH');
    expect(toProductSummary(makeProductRow({ team: 'BROWNIE', categoryTeam: 'COOKIE' }), []).team).toBe('BROWNIE');
  });
  it("carries each variant's free sauce cups and the product's default-sauce rank", () => {
    const summary = toProductSummary(makeProductRow({ defaultSauceRank: 2 }), [makeVariantRow({ includedSauceCups: 3 })]);
    expect(summary.defaultSauceRank).toBe(2);
    expect(summary.variants[0]?.includedSauceCups).toBe(3);
  });
});
