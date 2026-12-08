import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, productPriceHistory, products } from '../../../db/schema/index.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('admin products routes', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const adminEmail = `admin-products-test-${suffix}@fokak.com`;
  const adminPassword = 'yet-another-correct-horse';
  const productSlug = `admin-crud-product-${suffix}`;
  let adminId: string;
  let cookie: string;
  let productId: string;
  let variantId: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Products Test Admin', email: adminEmail, passwordHash, role: 'STAFF' })
      .returning();
    if (!admin) throw new Error('Failed to insert fixture admin');
    adminId = admin.id;

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email: adminEmail, password: adminPassword },
    });
    cookie = extractCookie(loginResponse.headers['set-cookie']);
  });

  afterAll(async () => {
    await app.db.delete(products).where(eq(products.slug, productSlug));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('rejects unauthenticated access', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/products' });
    expect(response.statusCode).toBe(401);
  });

  it('creates a product', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/admin/products',
      headers: { cookie },
      payload: {
        nameEn: 'Admin CRUD Product',
        nameAr: 'منتج اختبار الإدارة',
        slug: productSlug,
        status: 'ACTIVE',
        isBoxEligible: false,
      },
    });

    expect(response.statusCode).toBe(201);
    productId = response.json().id;
    expect(response.json().slug).toBe(productSlug);
  });

  it('updates the product', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/admin/products/${productId}`,
      headers: { cookie },
      payload: { nameEn: 'Renamed Product' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().nameEn).toBe('Renamed Product');
  });

  it('creates a variant under the product', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/admin/products/${productId}/variants`,
      headers: { cookie },
      payload: { nameEn: 'Regular', nameAr: 'عادي', slug: 'regular', priceMinor: 1000 },
    });

    expect(response.statusCode).toBe(201);
    variantId = response.json().id;
  });

  it('gets product detail including its variants', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/admin/products/${productId}`,
      headers: { cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().variants).toHaveLength(1);
  });

  it('edits a variant: both names, the price and the display order, recording the price change', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/admin/variants/${variantId}`,
      headers: { cookie },
      payload: { nameEn: 'Large', nameAr: 'كبير', priceMinor: 2500, sortOrder: 3 },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ nameEn: 'Large', nameAr: 'كبير', priceMinor: 2500, sortOrder: 3, slug: 'regular' });
    const [row] = await app.db.select().from(productPriceHistory).where(eq(productPriceHistory.flavorVariantId, variantId)).orderBy(desc(productPriceHistory.effectiveFrom)).limit(1);
    expect(row?.priceMinor).toBe(2500);
  });

  it('refuses a zero or negative price and an empty name', async () => {
    for (const payload of [{ priceMinor: 0 }, { priceMinor: -5 }, { nameEn: '   ' }]) {
      const response = await app.inject({ method: 'PATCH', url: `/admin/variants/${variantId}`, headers: { cookie }, payload });
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
    }
  });

  it('reports what deleting a variant would affect: here the product leaves the menu, and its price history goes', async () => {
    const response = await app.inject({ method: 'GET', url: `/admin/variants/${variantId}/delete-impact`, headers: { cookie } });
    expect(response.statusCode).toBe(200);
    const impact = response.json();
    expect(impact.removesProductFromMenu).toBe(true); // it is the product's only priced variant
    expect(impact.priceHistory).toBeGreaterThanOrEqual(2); // created, then re-priced
    expect(impact).toMatchObject({ orderLines: 0, recipes: 0, packagingItems: 0, stockMovements: 0 });
  });

  it('a variant with a priced sibling does not take the product off the menu', async () => {
    const sibling = await app.inject({
      method: 'POST',
      url: `/admin/products/${productId}/variants`,
      headers: { cookie },
      payload: { nameEn: 'Small', nameAr: 'صغير', slug: 'small', priceMinor: 900 },
    });
    expect(sibling.statusCode).toBe(201);
    const response = await app.inject({ method: 'GET', url: `/admin/variants/${variantId}/delete-impact`, headers: { cookie } });
    expect(response.json().removesProductFromMenu).toBe(false);
    await app.inject({ method: 'DELETE', url: `/admin/variants/${sibling.json().id}`, headers: { cookie } });
  });

  it('delete-impact for an unknown variant is 404, and needs a login', async () => {
    const unknown = await app.inject({ method: 'GET', url: '/admin/variants/00000000-0000-4000-8000-000000000000/delete-impact', headers: { cookie } });
    expect(unknown.statusCode).toBe(404);
    const anonymous = await app.inject({ method: 'GET', url: `/admin/variants/${variantId}/delete-impact` });
    expect(anonymous.statusCode).toBe(401);
  });

  it('deletes the variant then the product', async () => {
    const deleteVariant = await app.inject({
      method: 'DELETE',
      url: `/admin/variants/${variantId}`,
      headers: { cookie },
    });
    expect(deleteVariant.statusCode).toBe(204);

    const deleteProduct = await app.inject({
      method: 'DELETE',
      url: `/admin/products/${productId}`,
      headers: { cookie },
    });
    expect(deleteProduct.statusCode).toBe(204);

    const rows = await app.db.select().from(products).where(eq(products.id, productId));
    expect(rows).toHaveLength(0);
  });
});
