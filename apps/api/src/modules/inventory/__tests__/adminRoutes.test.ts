import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import {
  adminUsers,
  inventoryMovements,
  locations,
  stockTransfers,
  supplyItems,
  wasteRecords,
} from '../../../db/schema/index.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('FOKAK OS Phase D — inventory ledger', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const adminEmail = `admin-inventory-test-${suffix}@fokak.com`;
  const adminPassword = 'inventory-test-correct-horse';
  let adminId: string;
  let cookie: string;
  // Fresh, uniquely-named fixture locations per run — deliberately NOT the
  // real seeded "Central Kitchen"/"Booth 1" (mutating those would corrupt
  // real seeded state and make this test non-repeatable across runs, since
  // on-hand quantity is an unbounded sum over every movement ever recorded
  // for a location — this bit a first version of this test file, caught
  // by simply re-running it).
  let kitchenId: string;
  let boothId: string;
  let flourId: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Inventory Test Admin', email: adminEmail, passwordHash, role: 'STAFF' })
      .returning();
    if (!admin) throw new Error('Failed to insert fixture admin');
    adminId = admin.id;

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email: adminEmail, password: adminPassword },
    });
    cookie = extractCookie(loginResponse.headers['set-cookie']);

    const [kitchen] = await app.db
      .insert(locations)
      .values({ name: `Test Kitchen ${suffix}`, type: 'KITCHEN' })
      .returning();
    const [booth] = await app.db.insert(locations).values({ name: `Test Booth ${suffix}`, type: 'BOOTH' }).returning();
    if (!kitchen || !booth) throw new Error('Failed to insert fixture locations');
    kitchenId = kitchen.id;
    boothId = booth.id;

    // Reuse the real seeded "Flour" supply item — read-only, never mutated
    // by this test (only per-location stock levels are).
    const [flour] = await app.db.select().from(supplyItems).where(eq(supplyItems.name, 'Flour')).limit(1);
    if (!flour) throw new Error('Seeded supply item "Flour" not found — was db:seed run?');
    flourId = flour.id;
  });

  afterAll(async () => {
    await app.db.delete(inventoryMovements).where(eq(inventoryMovements.recordedByAdminId, adminId));
    await app.db.delete(stockTransfers).where(eq(stockTransfers.sentByAdminId, adminId));
    await app.db.delete(wasteRecords).where(eq(wasteRecords.recordedByAdminId, adminId));
    await app.db.delete(locations).where(eq(locations.id, kitchenId));
    await app.db.delete(locations).where(eq(locations.id, boothId));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('rejects unauthenticated access', async () => {
    const response = await app.inject({ method: 'GET', url: `/admin/locations/${kitchenId}/stock` });
    expect(response.statusCode).toBe(401);
  });

  it('a founder can credit initial stock, transfer some to a booth, and waste some — on-hand quantities stay correct throughout', async () => {
    // 1. Credit 5000 g of Flour to the kitchen (an ADJUSTMENT — the only way
    // stock enters the ledger in Phase D, no purchasing pipeline yet).
    const adjustment = await app.inject({
      method: 'POST',
      url: '/admin/inventory-movements/adjustment',
      headers: { cookie },
      payload: { locationId: kitchenId, stockableType: 'SUPPLY_ITEM', stockableId: flourId, quantityDelta: 5000 },
    });
    expect(adjustment.statusCode).toBe(201);
    expect(adjustment.json().movementType).toBe('ADJUSTMENT');

    const kitchenStockAfterAdjustment = await app.inject({
      method: 'GET',
      url: `/admin/locations/${kitchenId}/stock`,
      headers: { cookie },
    });
    const flourAtKitchen = kitchenStockAfterAdjustment.json().items.find((i: { stockableId: string }) => i.stockableId === flourId);
    expect(flourAtKitchen.quantityOnHand).toBe(5000);
    expect(flourAtKitchen.name).toBe('Flour');

    // 2. Transferring more than on hand is refused, and writes nothing.
    const overTransfer = await app.inject({
      method: 'POST',
      url: '/admin/stock-transfers',
      headers: { cookie },
      payload: { fromLocationId: kitchenId, toLocationId: boothId, stockableType: 'SUPPLY_ITEM', stockableId: flourId, quantity: 999999 },
    });
    expect(overTransfer.statusCode).toBe(409);
    expect(overTransfer.json().error.code).toBe('INSUFFICIENT_STOCK');

    // 3. Transfer 2000 g kitchen -> booth. Both sides update correctly.
    const transfer = await app.inject({
      method: 'POST',
      url: '/admin/stock-transfers',
      headers: { cookie },
      payload: { fromLocationId: kitchenId, toLocationId: boothId, stockableType: 'SUPPLY_ITEM', stockableId: flourId, quantity: 2000 },
    });
    expect(transfer.statusCode).toBe(201);
    expect(transfer.json().status).toBe('COMPLETED');

    const kitchenStockAfterTransfer = await app.inject({
      method: 'GET',
      url: `/admin/locations/${kitchenId}/stock`,
      headers: { cookie },
    });
    expect(
      kitchenStockAfterTransfer.json().items.find((i: { stockableId: string }) => i.stockableId === flourId).quantityOnHand,
    ).toBe(3000);

    const boothStockAfterTransfer = await app.inject({
      method: 'GET',
      url: `/admin/locations/${boothId}/stock`,
      headers: { cookie },
    });
    expect(
      boothStockAfterTransfer.json().items.find((i: { stockableId: string }) => i.stockableId === flourId).quantityOnHand,
    ).toBe(2000);

    // 4. Wasting more than on hand at the booth is refused.
    const overWaste = await app.inject({
      method: 'POST',
      url: '/admin/waste-records',
      headers: { cookie },
      payload: { locationId: boothId, stockableType: 'SUPPLY_ITEM', stockableId: flourId, quantity: 5000, reason: 'Test over-waste' },
    });
    expect(overWaste.statusCode).toBe(409);

    // 5. Waste 500 g at the booth — on hand drops to 1500.
    const waste = await app.inject({
      method: 'POST',
      url: '/admin/waste-records',
      headers: { cookie },
      payload: { locationId: boothId, stockableType: 'SUPPLY_ITEM', stockableId: flourId, quantity: 500, reason: 'Spilled during setup' },
    });
    expect(waste.statusCode).toBe(201);

    const boothStockAfterWaste = await app.inject({
      method: 'GET',
      url: `/admin/locations/${boothId}/stock`,
      headers: { cookie },
    });
    expect(
      boothStockAfterWaste.json().items.find((i: { stockableId: string }) => i.stockableId === flourId).quantityOnHand,
    ).toBe(1500);

    // 6. The booth's movement log shows TRANSFER_IN then WASTE.
    const boothMovements = await app.inject({
      method: 'GET',
      url: `/admin/locations/${boothId}/movements`,
      headers: { cookie },
    });
    const movementTypes = boothMovements
      .json()
      .items.filter((m: { stockableId: string }) => m.stockableId === flourId)
      .map((m: { movementType: string }) => m.movementType);
    expect(movementTypes).toContain('TRANSFER_IN');
    expect(movementTypes).toContain('WASTE');
  });

  it('rejects a transfer between the same location twice, at the schema level', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/admin/stock-transfers',
      headers: { cookie },
      payload: { fromLocationId: kitchenId, toLocationId: kitchenId, stockableType: 'SUPPLY_ITEM', stockableId: flourId, quantity: 1 },
    });
    expect(response.statusCode).toBe(400);
  });
});
