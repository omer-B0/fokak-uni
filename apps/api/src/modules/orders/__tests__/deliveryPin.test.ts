import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';
import { adminUsers, categories, flavorVariants, orders, products, shippingZones } from '../../../db/schema/index.js';

// MAPS STAGE 1 (owner, 2026-11-28): the customer's delivery PIN rides on the order as a snapshot, beside the address text.
// Optional (no pin = a complete order), inside the chosen governorate's STORED box, rounded to what is stored. Nothing
// else about the order changes. The seeded "Cairo & Giza" and "Alexandria" zones make the three governorates
// deliverable (CI seeds before testing); the boxes are the owner's (2026-12-08), saved on those rows for the run and put
// back after — no box is built in for any governorate, Giza included.
const OWNER_BOXES = {
  Giza: { west: 30.55, south: 29.55, east: 31.55, north: 30.4 },
  Cairo: { west: 31.15, south: 29.8, east: 31.85, north: 30.2 },
  Alexandria: { west: 29.4, south: 30.8, east: 30.25, north: 31.35 },
};
const zoneOf = sql`${shippingZones.governorates}`;

describe('migration 0020 (the pin columns)', () => {
  it('only ADDS nullable columns and CHECK constraints — no data written, nothing existing changed', () => {
    const file = resolve(dirname(fileURLToPath(import.meta.url)), '../../../db/migrations/0020_short_nemesis.sql');
    const statements = readFileSync(file, 'utf-8')
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    expect(statements).toHaveLength(8);
    for (const statement of statements) {
      expect(statement).toMatch(/^ALTER TABLE "(customer_addresses|orders)" ADD (COLUMN|CONSTRAINT) /);
      expect(statement).not.toMatch(/\b(INSERT INTO|DELETE FROM|DROP|ALTER COLUMN|RENAME|DEFAULT|NOT NULL|UPDATE)\b/);
    }
    expect(statements.filter((s) => / ADD COLUMN /.test(s))).toEqual([
      'ALTER TABLE "customer_addresses" ADD COLUMN "latitude" numeric(7, 5);',
      'ALTER TABLE "customer_addresses" ADD COLUMN "longitude" numeric(8, 5);',
      'ALTER TABLE "orders" ADD COLUMN "shipping_latitude" numeric(7, 5);',
      'ALTER TABLE "orders" ADD COLUMN "shipping_longitude" numeric(8, 5);',
    ]);
  });
});

describe('the delivery pin on an order', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const categorySlug = `test-pin-category-${suffix}`;
  const productSlug = `test-pin-product-${suffix}`;
  const adminEmail = `pin-test-${suffix}@fokak.com`;
  const adminPassword = 'pin-test-correct-horse-battery';
  const PHONE = '01055501020';
  let adminId: string;
  let cookie: string;
  let variantId: string;
  let savedZones: { id: string; pinAreas: unknown }[] = [];

  const place = (shippingAddress: Record<string, unknown>) => {
    resetRateLimits();
    return app.inject({
      method: 'POST',
      url: '/orders',
      payload: {
        idempotencyKey: randomUUID(),
        customer: { name: 'Pin Test', phone: PHONE },
        shippingAddress,
        paymentProvider: 'COD',
        locale: 'en',
        items: [{ kind: 'PRODUCT', flavorVariantId: variantId, quantity: 3 }],
      },
    });
  };

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    const [admin] = await app.db.insert(adminUsers).values({ name: 'Pin Test Admin', email: adminEmail, passwordHash, role: 'STAFF' }).returning();
    adminId = admin!.id;
    const login = await app.inject({ method: 'POST', url: '/admin/login', payload: { email: adminEmail, password: adminPassword } });
    cookie = String(login.headers['set-cookie']).split(';')[0]!;
    const [category] = await app.db.insert(categories).values({ nameEn: 'Pin Test', nameAr: 'اختبار', slug: categorySlug }).returning();
    const [product] = await app.db
      .insert(products)
      .values({ categoryId: category!.id, nameEn: 'Pin Test Product', nameAr: 'منتج', slug: productSlug, status: 'ACTIVE', isBoxEligible: false })
      .returning();
    const [variant] = await app.db
      .insert(flavorVariants)
      .values({ productId: product!.id, nameEn: 'Plain', nameAr: 'سادة', slug: 'plain', priceMinor: 4500, status: 'AVAILABLE' })
      .returning();
    variantId = variant!.id;
    const cairoGiza = (await app.db.select().from(shippingZones).where(sql`${zoneOf} @> '["Cairo"]'::jsonb AND ${zoneOf} @> '["Giza"]'::jsonb`))[0]!;
    const alexandria = (await app.db.select().from(shippingZones).where(sql`${zoneOf} @> '["Alexandria"]'::jsonb`))[0]!;
    savedZones = [cairoGiza, alexandria].map((zone) => ({ id: zone.id, pinAreas: zone.pinAreas }));
    await app.db.update(shippingZones).set({ pinAreas: { Cairo: OWNER_BOXES.Cairo, Giza: OWNER_BOXES.Giza } }).where(eq(shippingZones.id, cairoGiza.id));
    await app.db.update(shippingZones).set({ pinAreas: { Alexandria: OWNER_BOXES.Alexandria } }).where(eq(shippingZones.id, alexandria.id));
  });

  afterAll(async () => {
    for (const zone of savedZones) await app.db.update(shippingZones).set({ pinAreas: zone.pinAreas as never }).where(eq(shippingZones.id, zone.id));
    await app.db.delete(orders).where(eq(orders.customerPhone, PHONE));
    await app.db.delete(products).where(eq(products.slug, productSlug));
    await app.db.delete(categories).where(eq(categories.slug, categorySlug));
    await app.db.delete(adminUsers).where(inArray(adminUsers.id, [adminId]));
    await app.close();
  });

  it('stores a Giza pin on the order, rounded to five decimals, and shows it to the admin', async () => {
    const response = await place({ addressLine: 'Behind the mosque, 3rd floor', governorate: 'Giza', pin: { latitude: 30.0131234, longitude: 31.2089876 } });
    expect(response.statusCode).toBe(201);
    const [row] = await app.db.select().from(orders).where(eq(orders.id, response.json().id));
    expect([row!.shippingLatitude, row!.shippingLongitude]).toEqual([30.01312, 31.20899]);
    expect(row!.shippingAddressLine, 'the typed address is kept exactly as typed').toBe('Behind the mosque, 3rd floor');
    const detail = await app.inject({ method: 'GET', url: `/admin/orders/${response.json().id}`, headers: { cookie } });
    expect(detail.json().shippingPin).toEqual({ latitude: 30.01312, longitude: 31.20899 });
  });

  it('an order with NO pin is complete: placed as before, the pin null', async () => {
    for (const address of [{ addressLine: '1 Street', governorate: 'Giza' }, { addressLine: '1 Street', governorate: 'Giza', pin: null }]) {
      const response = await place(address);
      expect(response.statusCode).toBe(201);
      const detail = await app.inject({ method: 'GET', url: `/admin/orders/${response.json().id}`, headers: { cookie } });
      expect(detail.json().shippingPin).toBeNull();
    }
  });

  it('refuses a pin for a governorate with NO box (Cairo, while its row is empty) — nothing is stored', async () => {
    // The state this needs is SET here, not inherited: the database is shared, and a box saved by hand (or by another
    // test) would otherwise make Cairo accept the pin (the gate investigation, docs/open-items.md).
    const [zone] = await app.db.select().from(shippingZones).where(sql`${shippingZones.governorates} @> '["Cairo"]'::jsonb`);
    await app.db.update(shippingZones).set({ pinAreas: null }).where(eq(shippingZones.id, zone!.id));
    try {
      const before = (await app.db.select().from(orders).where(eq(orders.customerPhone, PHONE))).length;
      const response = await place({ addressLine: '1 Street', governorate: 'Cairo', pin: { latitude: 30.0444, longitude: 31.2357 } });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('PIN_NOT_OFFERED');
      expect((await app.db.select().from(orders).where(eq(orders.customerPhone, PHONE))).length).toBe(before);
    } finally {
      await app.db.update(shippingZones).set({ pinAreas: zone!.pinAreas }).where(eq(shippingZones.id, zone!.id));
    }
  });

  it('refuses a pin outside the service area, a non-number, or extra fields', async () => {
    for (const pin of [
      { latitude: 31.2089, longitude: 30.0131 }, // swapped: Mediterranean, not Giza
      { latitude: 29.0, longitude: 31.0 },
      { latitude: '30.01', longitude: 31.2 },
      { latitude: 30.01, longitude: 31.2, accuracy: 5 },
    ]) {
      expect((await place({ addressLine: '1 Street', governorate: 'Giza', pin })).statusCode, JSON.stringify(pin)).toBe(400);
    }
  });

  // ALL THREE ZONES, THROUGH THE SERVER (owner, 2026-12-08): inside accepted, outside refused, ON each edge accepted,
  // one stored step (0.00001°) past each edge refused — with the owner's boxes saved on the zones in beforeAll.
  describe.each(Object.entries(OWNER_BOXES))('the %s box, through POST /orders', (governorate, box) => {
    const midLat = (box.south + box.north) / 2;
    const midLng = (box.west + box.east) / 2;
    const STEP = 0.00001;
    const status = async (latitude: number, longitude: number) => {
      const response = await place({ addressLine: '1 Street', governorate, pin: { latitude, longitude } });
      return response.statusCode === 201 ? 'accepted' : (response.json().error.code as string);
    };

    it('inside → accepted; outside → PIN_OUTSIDE_AREA', async () => {
      expect(await status(midLat, midLng)).toBe('accepted');
      expect(await status(box.north + 0.1, midLng)).toBe('PIN_OUTSIDE_AREA');
    });

    it.each(['west', 'east', 'south', 'north'] as const)('on the %s edge → accepted; one step past it → PIN_OUTSIDE_AREA', async (edge) => {
      const onEdge = edge === 'west' || edge === 'east' ? [midLat, box[edge]] : [box[edge], midLng];
      const out = edge === 'west' ? [midLat, box.west - STEP] : edge === 'east' ? [midLat, box.east + STEP] : edge === 'south' ? [box.south - STEP, midLng] : [box.north + STEP, midLng];
      expect(await status(onEdge[0]!, onEdge[1]!)).toBe('accepted');
      expect(await status(out[0]!, out[1]!)).toBe('PIN_OUTSIDE_AREA');
    });
  });

  // A BOX PER GOVERNORATE (owner, 2026-12-01; migration 0021): if we deliver to a governorate and its zone has a box for
  // it, a pin inside that box is accepted, one outside refused — the server runs the same pinAreaFor as the browser.
  // No box is built in for any governorate (owner, 2026-12-08): Giza with no saved box is offered no pin.
  describe('a box per governorate (migration 0021)', () => {
    const CAIRO_BOX = { west: 31.15, south: 29.8, east: 31.85, north: 30.2 };
    let zoneId: string;
    let original: unknown;
    const setBoxes = (pinAreas: unknown) => app.db.update(shippingZones).set({ pinAreas: pinAreas as never }).where(eq(shippingZones.id, zoneId));

    beforeAll(async () => {
      const [zone] = await app.db.select().from(shippingZones).where(sql`${shippingZones.governorates} @> '["Cairo"]'::jsonb`);
      zoneId = zone!.id;
      original = zone!.pinAreas;
    });
    afterAll(async () => {
      await setBoxes(original ?? null);
    });

    it('accepts a Cairo pin INSIDE the Cairo box (Madinaty) and stores it', async () => {
      await setBoxes({ Cairo: CAIRO_BOX });
      const response = await place({ addressLine: 'Madinaty, B12', governorate: 'Cairo', pin: { latitude: 30.1, longitude: 31.64 } });
      expect(response.statusCode, JSON.stringify(response.json())).toBe(201);
      const [row] = await app.db.select().from(orders).where(eq(orders.orderNumber, response.json().orderNumber));
      expect([Number(row!.shippingLatitude), Number(row!.shippingLongitude)]).toEqual([30.1, 31.64]);
    });

    it('refuses a Cairo pin OUTSIDE the Cairo box (in Giza) with PIN_OUTSIDE_AREA — nothing stored', async () => {
      await setBoxes({ Cairo: CAIRO_BOX });
      const before = (await app.db.select().from(orders).where(eq(orders.customerPhone, PHONE))).length;
      const response = await place({ addressLine: '6th of October', governorate: 'Cairo', pin: { latitude: 29.94, longitude: 30.93 } });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('PIN_OUTSIDE_AREA');
      expect((await app.db.select().from(orders).where(eq(orders.customerPhone, PHONE))).length).toBe(before);
    });

    it('Giza without a saved box is offered NO pin — nothing is built in (owner, 2026-12-08); a saved box decides', async () => {
      await setBoxes({ Cairo: CAIRO_BOX });
      const sixthOfOctober = { latitude: 29.94, longitude: 30.93 };
      const notOffered = await place({ addressLine: 'A', governorate: 'Giza', pin: sixthOfOctober });
      expect(notOffered.statusCode).toBe(400);
      expect(notOffered.json().error.code).toBe('PIN_NOT_OFFERED');
      expect((await place({ addressLine: 'A', governorate: 'Giza' })).statusCode, 'no pin: still a complete order').toBe(201);
      await setBoxes({ Cairo: CAIRO_BOX, Giza: OWNER_BOXES.Giza });
      expect((await place({ addressLine: 'A', governorate: 'Giza', pin: sixthOfOctober })).statusCode).toBe(201);
      await setBoxes({ Cairo: CAIRO_BOX, Giza: { west: 31.1, south: 29.9, east: 31.3, north: 30.1 } });
      const refused = await place({ addressLine: 'A', governorate: 'Giza', pin: sixthOfOctober });
      expect(refused.statusCode).toBe(400);
      expect(refused.json().error.code).toBe('PIN_OUTSIDE_AREA');
    });

    it('refuses a pin outside Egypt before anything else', async () => {
      await setBoxes({ Cairo: CAIRO_BOX });
      expect((await place({ addressLine: 'A', governorate: 'Cairo', pin: { latitude: 48.85, longitude: 2.35 } })).statusCode).toBe(400);
    });

    it('the public zones list carries the boxes, so the browser applies the same rule', async () => {
      await setBoxes({ Cairo: CAIRO_BOX });
      const zones = (await app.inject({ method: 'GET', url: '/shipping-zones' })).json().items as { id: string; pinAreas: unknown }[];
      expect(zones.find((zone) => zone.id === zoneId)!.pinAreas).toEqual({ Cairo: CAIRO_BOX });
    });
  });
});

describe('migration 0021 (a pin box per governorate)', () => {
  it('only ADDS one nullable jsonb column — no default, no data written, nothing existing changed', () => {
    const file = resolve(dirname(fileURLToPath(import.meta.url)), '../../../db/migrations/0021_cool_vindicator.sql');
    expect(readFileSync(file, 'utf-8').trim()).toBe('ALTER TABLE "shipping_zones" ADD COLUMN "pin_areas" jsonb;');
  });
});
