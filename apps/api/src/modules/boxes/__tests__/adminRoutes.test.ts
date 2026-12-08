import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, boxSizes } from '../../../db/schema/index.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('admin box-sizes routes', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const adminEmail = `admin-boxes-test-${suffix}@fokak.com`;
  const adminPassword = 'yet-another-again-horse';
  const boxSlug = `admin-crud-box-${suffix}`;
  let adminId: string;
  let cookie: string;
  let boxSizeId: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Boxes Test Admin', email: adminEmail, passwordHash, role: 'STAFF' })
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
    await app.db.delete(boxSizes).where(eq(boxSizes.slug, boxSlug));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('rejects unauthenticated access', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/box-sizes' });
    expect(response.statusCode).toBe(401);
  });

  it('creates, updates, and deletes a box size', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/admin/box-sizes',
      headers: { cookie },
      payload: {
        nameEn: 'Admin CRUD Box',
        nameAr: 'علبة اختبار الإدارة',
        slug: boxSlug,
        capacity: 4,
        basePriceMinor: 20000,
      },
    });
    expect(created.statusCode).toBe(201);
    boxSizeId = created.json().id;
    expect(created.json().pricingMode).toBe('FIXED');

    const updated = await app.inject({
      method: 'PATCH',
      url: `/admin/box-sizes/${boxSizeId}`,
      headers: { cookie },
      payload: { basePriceMinor: 22000 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().basePriceMinor).toBe(22000);

    const listed = await app.inject({ method: 'GET', url: '/admin/box-sizes', headers: { cookie } });
    expect(listed.json().items.some((item: { id: string }) => item.id === boxSizeId)).toBe(true);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/admin/box-sizes/${boxSizeId}`,
      headers: { cookie },
    });
    expect(deleted.statusCode).toBe(204);
  });
});
