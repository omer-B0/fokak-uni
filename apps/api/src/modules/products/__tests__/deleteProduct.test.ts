import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, flavorVariants, inventoryMovements, locations, orderItems, orders, products, recipes } from '../../../db/schema/index.js';

// DELETING A PRODUCT (2026-09-29). A product with history — orders, stock or costing — is refused with the counts
// (409 PRODUCT_HAS_HISTORY); before, costing was a raw 500 and orders/stock deleted silently, orphaning them.
// A product with no history is deleted. No constraint changed; no cascade, no force.
describe('deleting a product', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const tag = `del-${suffix}`;
  const email = `${tag}@fokak.com`;
  const password = 'delete-test-password-1';
  let adminId: string;
  let cookie: string;
  let locationId: string;
  let orderId: string;
  const id: Record<string, string> = {};

  const make = async (key: string) => {
    const [p] = await app.db.insert(products).values({ nameEn: key, nameAr: key, slug: `${tag}-${key}`, status: 'ARCHIVED' }).returning();
    const [v] = await app.db.insert(flavorVariants).values({ productId: p!.id, nameEn: 'x', nameAr: 'x', slug: 'x', priceMinor: 1000 }).returning();
    id[key] = p!.id;
    return v!.id;
  };
  const del = (key: string) => app.inject({ method: 'DELETE', url: `/admin/products/${id[key]}`, headers: { cookie } });
  const exists = async (key: string) => (await app.db.select().from(products).where(eq(products.id, id[key]!))).length === 1;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const [admin] = await app.db.insert(adminUsers).values({ name: 'Delete Test', email, passwordHash, role: 'STAFF' }).returning();
    adminId = admin!.id;
    cookie = String((await app.inject({ method: 'POST', url: '/admin/login', payload: { email, password } })).headers['set-cookie']).split(';')[0]!;
    const [loc] = await app.db.insert(locations).values({ name: `${tag} loc`, type: 'BOOTH' }).returning();
    locationId = loc!.id;
    const [order] = await app.db
      .insert(orders)
      .values({
        orderNumber: `ZZ-${suffix}`,
        customerName: 'x',
        customerPhone: '01000000000',
        shippingAddressLine: 'x',
        shippingGovernorate: 'x',
        status: 'DELIVERED',
        paymentProvider: 'COD',
        paymentStatus: 'PAID',
        subtotalMinor: 1000,
        totalMinor: 1000,
        idempotencyKey: `${tag}-order`,
      } as typeof orders.$inferInsert)
      .returning();
    orderId = order!.id;

    await make('clean');
    const recipeProduct = await make('recipe');
    void recipeProduct;
    await app.db.insert(recipes).values({ productId: id.recipe!, name: 'r' });
    const ordered = await make('ordered');
    await app.db.insert(orderItems).values({ orderId, kind: 'PRODUCT', flavorVariantId: ordered, nameEnSnapshot: 'x', nameArSnapshot: 'x', unitPriceMinor: 1000, quantity: 1, lineTotalMinor: 1000 });
    const stocked = await make('stocked');
    await app.db.insert(inventoryMovements).values({ locationId, stockableType: 'FLAVOR_VARIANT', stockableId: stocked, quantityDelta: '5', movementType: 'ADJUSTMENT' } as typeof inventoryMovements.$inferInsert);
  });

  afterAll(async () => {
    await app.db.delete(inventoryMovements).where(eq(inventoryMovements.locationId, locationId));
    await app.db.delete(orders).where(eq(orders.id, orderId));
    for (const key of Object.keys(id)) await app.db.delete(recipes).where(eq(recipes.productId, id[key]!));
    await app.db.delete(products).where(like(products.slug, `${tag}-%`));
    await app.db.delete(locations).where(eq(locations.id, locationId));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('refuses a product with a costing recipe — with the counts, not a raw 500', async () => {
    const response = await del('recipe');
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('PRODUCT_HAS_HISTORY');
    expect(response.json().error.details).toEqual({ orderLines: 0, stockMovements: 0, recipes: 1 });
    expect(await exists('recipe')).toBe(true);
  });

  it('refuses a product with past orders instead of silently unlinking them', async () => {
    const response = await del('ordered');
    expect(response.statusCode).toBe(409);
    expect(response.json().error.details.orderLines).toBe(1);
    expect(await exists('ordered')).toBe(true);
  });

  it('refuses a product with stock movements instead of orphaning its ledger', async () => {
    const response = await del('stocked');
    expect(response.statusCode).toBe(409);
    expect(response.json().error.details.stockMovements).toBe(1);
    expect(await exists('stocked')).toBe(true);
  });

  it('reports the impact up front, and deletes a product with no history at all', async () => {
    const impact = (await app.inject({ method: 'GET', url: `/admin/products/${id.clean}/delete-impact`, headers: { cookie } })).json();
    expect(impact).toMatchObject({ deletable: true, orderLines: 0, stockMovements: 0, recipes: 0, variants: 1 });
    expect((await del('clean')).statusCode).toBe(204);
    expect(await exists('clean')).toBe(false);
  });
});
