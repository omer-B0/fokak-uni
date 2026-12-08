import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { categories, flavorVariants, orderItems, orders, products } from '../../../db/schema/index.js';
import { loadOrderSummary } from '../service.js';

// Owner, 2026-10-06: "I ordered cookie bites, only cookie, no brownie. Team Cookie won and it told me 'You stayed out of
// it, respect.'" The team is the item's own `team` field, else its category's. Bites holds both kinds and has no
// team; production's bites and cookie-fries products had none set either, so they counted for nobody. These fixtures
// mirror the live shape — a team-less Bites category, a Cookie Fries category — with each item's team set as it
// should be, and the classification is read from a real order through the real code path.
describe('an order backs the team of what was ordered', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const variant: Record<string, string> = {};
  const orderIds: string[] = [];
  const categorySlugs = [`t-bites-${suffix}`, `t-fries-${suffix}`, `t-drinks-${suffix}`];

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const [bites] = await app.db.insert(categories).values({ nameEn: 'Bites', nameAr: 'بايتس', slug: categorySlugs[0]! }).returning();
    const [fries] = await app.db.insert(categories).values({ nameEn: 'Cookie Fries', nameAr: 'فرايز', slug: categorySlugs[1]!, team: 'COOKIE' }).returning();
    const [drinks] = await app.db.insert(categories).values({ nameEn: 'Drinks', nameAr: 'مشروبات', slug: categorySlugs[2]! }).returning();
    const items = [
      ['cookieBites', bites!.id, 'COOKIE'],
      ['brownieBites', bites!.id, 'BROWNIE'],
      ['cookieFries', fries!.id, null], // no own team: the category's (Team Cookie)
      ['water', drinks!.id, null],
    ] as const;
    for (const [key, categoryId, team] of items) {
      const [product] = await app.db
        .insert(products)
        .values({ categoryId, nameEn: key, nameAr: key, slug: `t-${key}-${suffix}`, status: 'ACTIVE', team })
        .returning();
      const [row] = await app.db
        .insert(flavorVariants)
        .values({ productId: product!.id, nameEn: 'One', nameAr: 'واحد', slug: 'one', priceMinor: 1000, status: 'AVAILABLE' })
        .returning();
      variant[key] = row!.id;
    }
  });

  afterAll(async () => {
    if (orderIds.length) await app.db.delete(orders).where(inArray(orders.id, orderIds));
    const rows = await app.db.select({ id: categories.id }).from(categories).where(inArray(categories.slug, categorySlugs));
    for (const { id } of rows) await app.db.delete(products).where(eq(products.categoryId, id));
    await app.db.delete(categories).where(inArray(categories.slug, categorySlugs));
    await app.close();
  });

  const teamOf = async (lines: Array<[string, number]>) => {
    const [order] = await app.db
      .insert(orders)
      .values({ orderNumber: `TEST-TEAM-${randomUUID()}`, idempotencyKey: randomUUID(), customerName: 'Team Test', status: 'CONFIRMED', paymentProvider: 'COD', paymentStatus: 'UNPAID', subtotalMinor: 1000, totalMinor: 1000 })
      .returning();
    orderIds.push(order!.id);
    for (const [key, quantity] of lines) {
      await app.db.insert(orderItems).values({
        orderId: order!.id, kind: 'PRODUCT', flavorVariantId: variant[key]!, nameEnSnapshot: key, nameArSnapshot: key,
        unitPriceMinor: 1000, quantity, lineTotalMinor: 1000 * quantity,
      });
    }
    return (await loadOrderSummary(app.db, order!.id)).teamBacked;
  };

  it('cookie bites → Team Cookie', async () => expect(await teamOf([['cookieBites', 2]])).toBe('cookie'));
  it('brownie bites → Team Brownie', async () => expect(await teamOf([['brownieBites', 1]])).toBe('brownie'));
  it('cookie fries → Team Cookie', async () => expect(await teamOf([['cookieFries', 3]])).toBe('cookie'));
  it('cookie and brownie in equal measure → abstain', async () =>
    expect(await teamOf([['cookieBites', 2], ['brownieBites', 2]])).toBeNull());
  it('neither (a drink only) → abstain', async () => expect(await teamOf([['water', 1]])).toBeNull());
  it('more of one side wins, even mixed with a drink', async () =>
    expect(await teamOf([['cookieBites', 1], ['cookieFries', 1], ['brownieBites', 1], ['water', 4]])).toBe('cookie'));
});

// A fresh database (CI, a new developer) must not reproduce the gap: the seed gives the bites their own teams and
// Cookie Fries the category's.
describe('the seed sets teams by what each item is', () => {
  const seed = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../db/seed.ts'), 'utf-8');
  it('cookie bites COOKIE, brownie bites BROWNIE, cookie fries COOKIE', () => {
    expect(seed).toMatch(/'bel-wa7da': 'COOKIE'/);
    expect(seed).toMatch(/'7etta': 'BROWNIE'/);
    expect(seed).toMatch(/'cookie-fries': 'COOKIE'/);
  });
});
