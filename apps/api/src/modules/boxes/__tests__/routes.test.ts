import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { boxSizes, categories, flavorVariants, products } from '../../../db/schema/index.js';

describe('boxes routes', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const categorySlug = `test-box-category-${suffix}`;
  const productSlug = `test-box-product-${suffix}`;
  const boxSlug = `test-box-size-${suffix}`;
  let plainVariantId: string;
  let boxSizeId: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const [category] = await app.db
      .insert(categories)
      .values({ nameEn: 'Test Box Category', nameAr: 'فئة اختبار', slug: categorySlug })
      .returning();
    if (!category) throw new Error('Failed to insert fixture category');

    const [product] = await app.db
      .insert(products)
      .values({
        categoryId: category.id,
        nameEn: 'Test Box Product',
        nameAr: 'منتج اختبار',
        slug: productSlug,
        status: 'ACTIVE',
        isBoxEligible: true,
      })
      .returning();
    if (!product) throw new Error('Failed to insert fixture product');

    const [variant] = await app.db
      .insert(flavorVariants)
      .values({
        productId: product.id,
        nameEn: 'Plain',
        nameAr: 'سادة',
        slug: 'plain',
        priceMinor: 4500,
        status: 'AVAILABLE',
      })
      .returning();
    if (!variant) throw new Error('Failed to insert fixture variant');
    plainVariantId = variant.id;

    const [boxSize] = await app.db
      .insert(boxSizes)
      .values({
        nameEn: 'Test Box of 6',
        nameAr: 'صندوق اختبار من ٦',
        slug: boxSlug,
        capacity: 6,
        basePriceMinor: 30000,
        minPerVariant: 1,
        maxPerVariant: 6,
        requireFull: true,
      })
      .returning();
    if (!boxSize) throw new Error('Failed to insert fixture box size');
    boxSizeId = boxSize.id;
  });

  afterAll(async () => {
    await app.db.delete(boxSizes).where(eq(boxSizes.slug, boxSlug));
    await app.db.delete(products).where(eq(products.slug, productSlug));
    await app.db.delete(categories).where(eq(categories.slug, categorySlug));
    await app.close();
  });

  it('GET /boxes includes the fixture box size', async () => {
    const response = await app.inject({ method: 'GET', url: '/boxes' });

    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ slug: string }> };
    expect(body.items.some((item) => item.slug === boxSlug)).toBe(true);
  });

  it('POST /boxes/validate returns a priced, valid result for a full box', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/boxes/validate',
      payload: {
        boxSizeId,
        items: [{ flavorVariantId: plainVariantId, quantity: 6 }],
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.valid).toBe(true);
    expect(body.priceMinor).toBe(30000);
    expect(body.totalQuantity).toBe(6);
  });

  it('POST /boxes/validate reports CAPACITY_NOT_FULL for an under-filled box', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/boxes/validate',
      payload: {
        boxSizeId,
        items: [{ flavorVariantId: plainVariantId, quantity: 3 }],
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.valid).toBe(false);
    expect(body.priceMinor).toBeNull();
    expect(body.errors).toContainEqual({ code: 'CAPACITY_NOT_FULL', capacity: 6, actual: 3 });
  });

  it('POST /boxes/validate returns 404 for an unknown boxSizeId', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/boxes/validate',
      payload: {
        boxSizeId: '00000000-0000-0000-0000-000000000000',
        items: [{ flavorVariantId: plainVariantId, quantity: 6 }],
      },
    });

    expect(response.statusCode).toBe(404);
  });
});
