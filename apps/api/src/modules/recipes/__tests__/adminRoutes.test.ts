import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, recipeVersions, supplyItems } from '../../../db/schema/index.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('FOKAK OS Phase B — recipe costing against the real seeded data', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const adminEmail = `admin-recipes-test-${suffix}@fokak.com`;
  const adminPassword = 'recipe-test-correct-horse';
  let adminId: string;
  let cookie: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Recipes Test Admin', email: adminEmail, passwordHash, role: 'STAFF' })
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
    const response = await app.inject({ method: 'GET', url: '/admin/recipes' });
    expect(response.statusCode).toBe(401);
  });

  // This is the acceptance test from the project's design notes' FOKAK OS Phase B entry,
  // run against the real seeded data via the actual API (not just the pure
  // costing.ts unit tests) — GET .../cost re-derives everything live from
  // supply_item_price_history, nothing here is a stored/cached figure.
  it('cookie recipe costs EGP 197.54/batch and EGP 16.46/cookie from the real seeded ingredient data', async () => {
    const list = await app.inject({ method: 'GET', url: '/admin/recipes', headers: { cookie } });
    expect(list.statusCode).toBe(200);
    const cookieRecipe = list.json().items.find((item: { name: string }) => item.name === 'Cookie Recipe');
    expect(cookieRecipe).toBeDefined();

    const detail = await app.inject({ method: 'GET', url: `/admin/recipes/${cookieRecipe.id}`, headers: { cookie } });
    expect(detail.statusCode).toBe(200);
    const currentVersion = detail.json().currentVersion;
    expect(currentVersion.isCurrent).toBe(true);
    expect(currentVersion.batchYield).toBe(12);

    const cost = await app.inject({
      method: 'GET',
      url: `/admin/recipes/${cookieRecipe.id}/versions/${currentVersion.id}/cost`,
      headers: { cookie },
    });
    expect(cost.statusCode).toBe(200);
    expect(cost.json().batchCostMinor).toBe(19754); // EGP 197.54
    expect(cost.json().unitCostMinor).toBe(1646); // EGP 16.46
    expect(cost.json().lines).toHaveLength(10);
  });

  // The batch figure here is the itemized-table-derived EGP 170.51, not the
  // spec's stated approximate EGP 170.55 — see the project's design notes' FOKAK OS Phase B
  // entry for the full explanation (confirmed as a source-document
  // discrepancy, not seeded/computed incorrectly).
  it('brownie recipe costs EGP 170.51/batch and EGP 10.66/brownie from the real seeded ingredient data', async () => {
    const list = await app.inject({ method: 'GET', url: '/admin/recipes', headers: { cookie } });
    const brownieRecipe = list.json().items.find((item: { name: string }) => item.name === 'Brownie Recipe');
    expect(brownieRecipe).toBeDefined();

    const detail = await app.inject({ method: 'GET', url: `/admin/recipes/${brownieRecipe.id}`, headers: { cookie } });
    const currentVersion = detail.json().currentVersion;
    expect(currentVersion.batchYield).toBe(16);

    const cost = await app.inject({
      method: 'GET',
      url: `/admin/recipes/${brownieRecipe.id}/versions/${currentVersion.id}/cost`,
      headers: { cookie },
    });
    expect(cost.statusCode).toBe(200);
    expect(cost.json().batchCostMinor).toBe(17051); // EGP 170.51
    expect(cost.json().unitCostMinor).toBe(1066); // EGP 10.66
  });

  // "Full Cookie"/"Full Brownie" were merged into the real catalog's
  // "3ady"/"Ta2eela" (same recipe/flavorVariantId, just renamed) — this
  // test only ever looked up the recipe by its own name and then the
  // variant by id, never by product name, so no assertion below needed
  // to change, only this description.
  it('3ady (merged from Full Cookie) and Ta2eela (merged from Full Brownie) show a real computed margin', async () => {
    const list = await app.inject({ method: 'GET', url: '/admin/recipes', headers: { cookie } });
    const cookieRecipe = list.json().items.find((item: { name: string }) => item.name === 'Cookie Recipe');

    const margin = await app.inject({
      method: 'GET',
      url: `/admin/products/variants/${cookieRecipe.flavorVariantId}/margin`,
      headers: { cookie },
    });
    expect(margin.statusCode).toBe(200);
    const body = margin.json();
    expect(body.hasRecipe).toBe(true);
    expect(body.sellingPriceMinor).toBe(5000); // EGP 50 (spec §13 pre-launch price)
    expect(body.ingredientCostMinor).toBe(1646);
    expect(body.totalCostMinor).toBe(1646); // no packaging items seeded yet
    expect(body.grossProfitMinor).toBe(5000 - 1646);
  });

  it('versioning: creating a new current version un-flags the old one, and never overwrites it', async () => {
    const list = await app.inject({ method: 'GET', url: '/admin/recipes', headers: { cookie } });
    const cookieRecipe = list.json().items.find((item: { name: string }) => item.name === 'Cookie Recipe');

    const beforeDetail = await app.inject({ method: 'GET', url: `/admin/recipes/${cookieRecipe.id}`, headers: { cookie } });
    const originalVersionId = beforeDetail.json().currentVersion.id;

    const [flourItem] = await app.db.select().from(supplyItems).where(eq(supplyItems.name, 'Flour')).limit(1);
    if (!flourItem) throw new Error('Supply item "Flour" not found — was db:seed run?');

    const newVersion = await app.inject({
      method: 'POST',
      url: `/admin/recipes/${cookieRecipe.id}/versions`,
      headers: { cookie },
      payload: {
        batchName: 'Test experimental version',
        batchYield: 10,
        yieldUnit: 'PCS',
        ingredients: [{ supplyItemId: flourItem.id, quantity: 100, unit: 'G' }],
      },
    });
    expect(newVersion.statusCode).toBe(201);
    expect(newVersion.json().versionNumber).toBe(2);
    expect(newVersion.json().isCurrent).toBe(true);

    try {
      const afterDetail = await app.inject({
        method: 'GET',
        url: `/admin/recipes/${cookieRecipe.id}`,
        headers: { cookie },
      });
      const afterBody = afterDetail.json();
      expect(afterBody.currentVersion.id).toBe(newVersion.json().id);
      expect(afterBody.versions).toHaveLength(2);
      const oldVersion = afterBody.versions.find((v: { id: string }) => v.id === originalVersionId);
      expect(oldVersion).toBeDefined();
      expect(oldVersion.isCurrent).toBe(false); // un-flagged, not deleted — "never silently overwrite" (spec §11)
    } finally {
      // Restore the real seeded version as current and remove the
      // throwaway test one — this test must not permanently leave the
      // seeded Cookie Recipe pointed at a fake 10-yield version for every
      // later test run / manual check against this dev database.
      await app.db.delete(recipeVersions).where(eq(recipeVersions.id, newVersion.json().id));
      await app.db.update(recipeVersions).set({ isCurrent: true }).where(eq(recipeVersions.id, originalVersionId));
    }
  });
});
