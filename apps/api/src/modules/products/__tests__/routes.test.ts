import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { categories, flavorVariants, products } from '../../../db/schema/index.js';

// Exercises the real repository/service/route wiring against the local
// Postgres brought up by docker-compose.yml (see TESTING.md).
describe('products routes', () => {
  let app: FastifyInstance;
  const categorySlug = `test-category-${Date.now()}`;
  const productSlug = `test-croissant-${Date.now()}`;
  const unpricedSlug = `test-unpriced-${Date.now()}`;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const [category] = await app.db
      .insert(categories)
      .values({ nameEn: 'Test Category', nameAr: 'فئة اختبار', slug: categorySlug })
      .returning();
    if (!category) throw new Error('Failed to insert fixture category');

    const [product] = await app.db
      .insert(products)
      .values({
        categoryId: category.id,
        nameEn: 'Test Croissant',
        nameAr: 'كرواسون اختبار',
        slug: productSlug,
        status: 'ACTIVE',
        isBoxEligible: true,
      })
      .returning();
    if (!product) throw new Error('Failed to insert fixture product');

    await app.db.insert(flavorVariants).values([
      {
        productId: product.id,
        nameEn: 'Plain',
        nameAr: 'سادة',
        slug: 'plain',
        priceMinor: 4500,
        status: 'AVAILABLE',
      },
      {
        productId: product.id,
        nameEn: 'Chocolate',
        nameAr: 'شوكولاتة',
        slug: 'chocolate',
        priceMinor: 5500,
        status: 'SOLD_OUT',
      },
    ]);

    // ACTIVE but with only a placeholder priceMinor: 0 variant — the exact
    // shape of the "Zay Ma Teegy" production bug (the project's design notes §9): a product
    // must never be publicly visible without a real price, regardless of
    // status.
    const [unpricedProduct] = await app.db
      .insert(products)
      .values({
        categoryId: category.id,
        nameEn: 'Test Unpriced',
        nameAr: 'اختبار بدون سعر',
        slug: unpricedSlug,
        status: 'ACTIVE',
        isBoxEligible: false,
      })
      .returning();
    if (!unpricedProduct) throw new Error('Failed to insert unpriced fixture product');

    await app.db.insert(flavorVariants).values([
      {
        productId: unpricedProduct.id,
        nameEn: 'TBD',
        nameAr: 'قريباً',
        slug: 'tbd',
        priceMinor: 0,
        status: 'AVAILABLE',
      },
    ]);
  });

  afterAll(async () => {
    await app.db.delete(products).where(eq(products.slug, productSlug));
    await app.db.delete(products).where(eq(products.slug, unpricedSlug));
    await app.db.delete(categories).where(eq(categories.slug, categorySlug));
    await app.close();
  });

  it('GET /products includes the fixture product with its variants', async () => {
    const response = await app.inject({ method: 'GET', url: '/products' });

    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ slug: string; variants: unknown[] }> };
    const found = body.items.find((item) => item.slug === productSlug);
    expect(found).toBeDefined();
    expect(found?.variants).toHaveLength(2);
  });

  // The card decorations ride on the SUMMARY, not the detail: a catalog tile shows them, and
  // fetching detail per tile to get them would be one request per product. Both ship empty/false,
  // so a freshly created product must say so rather than omit the fields — a missing field and a
  // null one are different things to a client, and the contract promises they are present.
  it('GET /products carries the corner label and the cutout flag, empty by default', async () => {
    const response = await app.inject({ method: 'GET', url: '/products' });
    const body = response.json() as { items: Array<{ slug: string; labelEn: string | null; labelAr: string | null; imageIsCutout: boolean }> };
    const found = body.items.find((item) => item.slug === productSlug);
    expect(found).toHaveProperty('labelEn');
    expect(found?.labelEn).toBeNull();
    expect(found?.labelAr).toBeNull();
    expect(found?.imageIsCutout, 'defaults to false, so an existing product keeps its zoom hover').toBe(false);
  });

  it('GET /products/:slug returns the fixture product detail', async () => {
    const response = await app.inject({ method: 'GET', url: `/products/${productSlug}` });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.nameEn).toBe('Test Croissant');
    expect(body.category?.slug).toBe(categorySlug);
    expect(body.variants).toHaveLength(2);
  });

  it('GET /products/:slug returns 404 for an unknown slug', async () => {
    const response = await app.inject({ method: 'GET', url: '/products/does-not-exist' });

    expect(response.statusCode).toBe(404);
  });

  it('GET /products excludes an ACTIVE product whose only variant is priceMinor: 0', async () => {
    const response = await app.inject({ method: 'GET', url: '/products' });

    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ slug: string }> };
    expect(body.items.find((item) => item.slug === unpricedSlug)).toBeUndefined();
  });

  it('GET /products/:slug returns 404 for an ACTIVE product whose only variant is priceMinor: 0', async () => {
    const response = await app.inject({ method: 'GET', url: `/products/${unpricedSlug}` });

    expect(response.statusCode).toBe(404);
  });
});
