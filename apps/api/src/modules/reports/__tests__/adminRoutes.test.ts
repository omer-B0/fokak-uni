import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers } from '../../../db/schema/index.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('FOKAK OS Phase C — reports, against the real seeded data', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const adminEmail = `admin-reports-test-${suffix}@fokak.com`;
  const adminPassword = 'reports-test-correct-horse';
  let adminId: string;
  let cookie: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Reports Test Admin', email: adminEmail, passwordHash, role: 'STAFF' })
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
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('rejects unauthenticated access', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/reports/product-profitability' });
    expect(response.statusCode).toBe(401);
  });

  // "Full Cookie" was merged into the real catalog's "3ady" (same recipe/
  // flavorVariantId, just renamed) — see the project's design notes' matching §8 entry.
  it('product profitability report includes the seeded 3ady (merged from Full Cookie) with a real computed margin', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/admin/reports/product-profitability',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(200);
    const items = response.json().items;
    const cookie_ = items.find((item: { nameEn: string; productNameEn: string }) => item.productNameEn === '3ady');
    expect(cookie_).toBeDefined();
    expect(cookie_.hasRecipe).toBe(true);
    expect(cookie_.ingredientCostMinor).toBe(1646);
    expect(cookie_.costError).toBeNull();
  });

  it('expenses-by-category report includes the seeded Ingredients category with a non-zero total', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/admin/reports/expenses-by-category',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(200);
    const ingredients = response.json().items.find((item: { categoryName: string }) => item.categoryName === 'Ingredients');
    expect(ingredients).toBeDefined();
    expect(ingredients.totalMinor).toBeGreaterThan(0);
  });

  it('receivables aging report includes the seeded Neblas sale, fully outstanding', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/admin/reports/receivables-aging',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(200);
    const neblas = response.json().items.find((item: { customerName: string }) => item.customerName === 'Neblas');
    expect(neblas).toBeDefined();
    expect(neblas.totalMinor).toBe(30000);
    expect(neblas.collectedMinor).toBe(0);
    expect(neblas.outstandingMinor).toBe(30000);
    expect(neblas.daysOutstanding).toBeGreaterThanOrEqual(0);
  });

  it('cash flow report has at least one month with the seeded historical funding/expenses', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/reports/cash-flow', headers: { cookie } });
    expect(response.statusCode).toBe(200);
    const items = response.json().items;
    expect(items.length).toBeGreaterThan(0);
    const totalFunding = items.reduce((sum: number, row: { fundingMinor: number }) => sum + row.fundingMinor, 0);
    expect(totalFunding).toBeGreaterThanOrEqual(814000); // EGP 8,140 historical funding, at minimum
  });
});
