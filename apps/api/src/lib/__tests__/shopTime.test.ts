import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { loadEnv } from '../../config/env.js';
import { collections, expenseCategories, expenses, fundingEntries, orders } from '../../db/schema/index.js';
import { findDashboardStatsAdmin } from '../../modules/orders/repository.js';
import { listExpensesAdmin } from '../../modules/finance/service.js';
import { getCashFlowReportAdmin } from '../../modules/reports/service.js';

// The dashboard's "today" and the cash-flow report's months are CAIRO days and months (lib/shop-time.ts), in both of
// Egypt's offsets: winter UTC+2 and summer UTC+3 (summer time runs from the last Friday of April to the last Thursday
// of October). Every fixture is in 2031 so nothing else in the shared test database falls in these windows. Each
// expectation also differs from what the old UTC buckets or a fixed +2 or +3 offset would give, so none of them passes.
describe('Cairo calendar days and months, not the UTC session zone', () => {
  let app: FastifyInstance;
  const orderIds: string[] = [];
  const fundingIds: string[] = [];
  const expenseIds: string[] = [];
  let categoryId = '';

  async function orderAt(iso: string, totalMinor = 1000) {
    const [order] = await app.db
      .insert(orders)
      .values({
        orderNumber: `TEST-CAIRO-${randomUUID()}`,
        idempotencyKey: randomUUID(),
        customerName: 'Cairo Time Test',
        customerPhone: '01000000000',
        paymentProvider: 'COD',
        subtotalMinor: totalMinor,
        totalMinor,
        placedAt: new Date(iso),
      })
      .returning();
    if (!order) throw new Error('Failed to insert fixture order');
    orderIds.push(order.id);
    return order;
  }

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const [category] = await app.db
      .insert(expenseCategories)
      .values({ name: `Cairo time test ${randomUUID()}` })
      .returning();
    if (!category) throw new Error('Failed to insert fixture expense category');
    categoryId = category.id;
  });

  afterAll(async () => {
    if (orderIds.length) await app.db.delete(orders).where(inArray(orders.id, orderIds)); // cascades to collections
    if (fundingIds.length) await app.db.delete(fundingEntries).where(inArray(fundingEntries.id, fundingIds));
    if (expenseIds.length) await app.db.delete(expenses).where(inArray(expenses.id, expenseIds));
    if (categoryId) await app.db.delete(expenseCategories).where(eq(expenseCategories.id, categoryId));
    await app.close();
  });

  it('"today" in winter (UTC+2) starts at 22:00 UTC the evening before and ends at the next Cairo midnight', async () => {
    // Cairo day 2031-01-15 = [2031-01-14T22:00Z, 2031-01-15T22:00Z).
    await orderAt('2031-01-14T21:30:00Z'); // 23:30 on the 14th: yesterday
    await orderAt('2031-01-14T22:30:00Z'); // 00:30 on the 15th: today (UTC still says the 14th)
    await orderAt('2031-01-14T23:30:00Z'); // 01:30: today (UTC still says the 14th)
    await orderAt('2031-01-15T00:30:00Z'); // 02:30: today
    await orderAt('2031-01-15T21:30:00Z'); // 23:30: today
    await orderAt('2031-01-15T21:45:00Z'); // 23:45: today (a fixed +3 offset would call it the 16th)
    await orderAt('2031-01-15T22:30:00Z'); // 00:30 on the 16th: tomorrow

    // 02:45 Cairo, inside the after-midnight rush. The old UTC bucket counted 4 here, and so did a fixed +3 offset.
    const stats = await findDashboardStatsAdmin(app.db, new Date('2031-01-15T00:45:00Z'));
    expect(stats.todayOrderCount).toBe(5);
  });

  it('"today" in summer (UTC+3) starts at 21:00 UTC the evening before', async () => {
    // Cairo day 2031-07-15 = [2031-07-14T21:00Z, 2031-07-15T21:00Z).
    await orderAt('2031-07-14T19:00:00Z'); // 22:00 on the 14th: yesterday (and the UTC day of `asOf` below)
    await orderAt('2031-07-14T20:30:00Z'); // 23:30 on the 14th: yesterday
    await orderAt('2031-07-14T21:30:00Z'); // 00:30 on the 15th: today
    await orderAt('2031-07-14T21:45:00Z'); // 00:45: today (a fixed +2 offset would call it the 14th)
    await orderAt('2031-07-14T23:30:00Z'); // 02:30: today
    await orderAt('2031-07-15T20:30:00Z'); // 23:30: today
    await orderAt('2031-07-15T21:30:00Z'); // 00:30 on the 16th: tomorrow (a fixed +2 offset would count it)

    // 02:45 Cairo, but still the 14th in UTC. The old query counted 7 here, a UTC day 5, a fixed +2 offset 3.
    const stats = await findDashboardStatsAdmin(app.db, new Date('2031-07-14T23:45:00Z'));
    expect(stats.todayOrderCount).toBe(4);
  });

  it('cash-flow months cut at Cairo midnight on the 1st, in winter and in summer, and are labelled in Cairo time', async () => {
    // Each pair straddles a month boundary: 23:30 Cairo on the last day, then 00:30 Cairo on the 1st.
    const instants = {
      winterLastDay: '2031-03-31T21:30:00Z', // 23:30 31 Mar (UTC+2) -> 2031-03
      winterFirst: '2031-03-31T22:30:00Z', //   00:30  1 Apr          -> 2031-04 (UTC said March)
      summerLastDay: '2031-07-31T20:30:00Z', // 23:30 31 Jul (UTC+3) -> 2031-07
      summerFirst: '2031-07-31T21:30:00Z', //   00:30  1 Aug          -> 2031-08 (UTC and a fixed +2 said July)
    };
    // Distinct amounts per instant, so a row in the wrong month changes a total.
    const amounts = { winterLastDay: 100, winterFirst: 200, summerLastDay: 400, summerFirst: 800 };

    const collectionOrder = await orderAt('2031-03-01T10:00:00Z');
    for (const key of Object.keys(instants) as (keyof typeof instants)[]) {
      const date = new Date(instants[key]);
      const amountMinor = amounts[key];
      const [funding] = await app.db
        .insert(fundingEntries)
        .values({ date, amountMinor, source: 'Cairo time test', fundingType: 'FOUNDER_CONTRIBUTION' })
        .returning();
      fundingIds.push(funding!.id);
      // Collections at 10x and expenses at 100x, so each column is checked on its own.
      await app.db
        .insert(collections)
        .values({ orderId: collectionOrder.id, date, amountMinor: amountMinor * 10, method: 'CASH' });
      const [expense] = await app.db
        .insert(expenses)
        .values({ date, categoryId, description: 'Cairo time test', amountMinor: amountMinor * 100, paymentMethod: 'CASH' })
        .returning();
      expenseIds.push(expense!.id);
    }

    const rows = await getCashFlowReportAdmin(app.db);
    const month = (m: string) => {
      const row = rows.find((r) => r.month === m);
      return row && { fundingMinor: row.fundingMinor, collectionsMinor: row.collectionsMinor, expensesMinor: row.expensesMinor };
    };

    expect(month('2031-03')).toEqual({ fundingMinor: 100, collectionsMinor: 1000, expensesMinor: 10000 });
    expect(month('2031-04')).toEqual({ fundingMinor: 200, collectionsMinor: 2000, expensesMinor: 20000 });
    expect(month('2031-07')).toEqual({ fundingMinor: 400, collectionsMinor: 4000, expensesMinor: 40000 });
    expect(month('2031-08')).toEqual({ fundingMinor: 800, collectionsMinor: 8000, expensesMinor: 80000 });
  });

  // GET /admin/expenses?dateFrom=&dateTo= — what a person typing a date range means: from Cairo midnight at the start
  // of dateFrom THROUGH the end of dateTo's Cairo day. Includes both 2031 summer-time changes, which Postgres's tz data
  // puts on Friday 25 April (00:00 -> 01:00: a 23-hour day, [24 Apr 22:00Z, 25 Apr 21:00Z)) and Thursday 30 October
  // (24:00 -> 23:00: a 25-hour day, [29 Oct 21:00Z, 30 Oct 22:00Z)).
  describe('expense list date range', () => {
    let rangeCategoryId = '';
    const expenseAt: Record<string, string> = {
      winterBefore: '2031-01-14T21:30:00Z', //       23:30 14 Jan (UTC+2)
      winterFirst: '2031-01-14T22:30:00Z', //        00:30 15 Jan
      winterLast: '2031-01-15T21:30:00Z', //         23:30 15 Jan
      winterAfter: '2031-01-15T22:30:00Z', //        00:30 16 Jan
      springBefore: '2031-04-24T21:30:00Z', //       23:30 24 Apr (UTC+2)
      springFirst: '2031-04-24T22:30:00Z', //        01:30 25 Apr (UTC+3: 00:00-01:00 does not exist)
      springLast: '2031-04-25T20:30:00Z', //         23:30 25 Apr
      springAfter: '2031-04-25T21:30:00Z', //        00:30 26 Apr (24 h after the day began: a +24 h bound counts it)
      summerBefore: '2031-07-14T20:30:00Z', //       23:30 14 Jul (UTC+3)
      summerFirst: '2031-07-14T21:30:00Z', //        00:30 15 Jul
      summerLast: '2031-07-15T20:30:00Z', //         23:30 15 Jul
      summerAfter: '2031-07-15T21:30:00Z', //        00:30 16 Jul
      autumnBefore: '2031-10-29T20:30:00Z', //       23:30 29 Oct (UTC+3)
      autumnFirst: '2031-10-29T21:30:00Z', //        00:30 30 Oct
      autumnSecond2330: '2031-10-30T21:30:00Z', //   23:30 30 Oct, the SECOND time (UTC+2; a +24 h bound misses it)
      autumnAfter: '2031-10-30T22:30:00Z', //        00:30 31 Oct
    };

    beforeAll(async () => {
      const [category] = await app.db
        .insert(expenseCategories)
        .values({ name: `Cairo range test ${randomUUID()}` })
        .returning();
      if (!category) throw new Error('Failed to insert fixture expense category');
      rangeCategoryId = category.id;
      for (const [label, iso] of Object.entries(expenseAt)) {
        const [expense] = await app.db
          .insert(expenses)
          .values({ date: new Date(iso), categoryId: rangeCategoryId, description: label, amountMinor: 100, paymentMethod: 'CASH' })
          .returning();
        expenseIds.push(expense!.id);
      }
    });

    afterAll(async () => {
      // Runs before the outer afterAll, so the expenses (restrict FK) go first.
      await app.db.delete(expenses).where(eq(expenses.categoryId, rangeCategoryId));
      await app.db.delete(expenseCategories).where(eq(expenseCategories.id, rangeCategoryId));
    });

    const listed = async (dateFrom: string, dateTo: string) =>
      (await listExpensesAdmin(app.db, { categoryId: rangeCategoryId, dateFrom, dateTo })).map((e) => e.description).sort();

    it('one winter day (UTC+2): 00:30 through 23:30 Cairo, nothing either side', async () => {
      expect(await listed('2031-01-15', '2031-01-15')).toEqual(['winterFirst', 'winterLast']);
    });

    it('one summer day (UTC+3): 00:30 through 23:30 Cairo, nothing either side', async () => {
      expect(await listed('2031-07-15', '2031-07-15')).toEqual(['summerFirst', 'summerLast']);
    });

    it('the 23-hour day summer time starts (25 Apr 2031)', async () => {
      expect(await listed('2031-04-25', '2031-04-25')).toEqual(['springFirst', 'springLast']);
    });

    it('the 25-hour day summer time ends (30 Oct 2031), including its second 23:30', async () => {
      expect(await listed('2031-10-30', '2031-10-30')).toEqual(['autumnFirst', 'autumnSecond2330']);
    });

    it('a range across both changes includes both end days whole and nothing outside them', async () => {
      expect(await listed('2031-04-25', '2031-10-30')).toEqual(
        [
          'springFirst',
          'springLast',
          'springAfter',
          'summerBefore',
          'summerFirst',
          'summerLast',
          'summerAfter',
          'autumnBefore',
          'autumnFirst',
          'autumnSecond2330',
        ].sort(),
      );
    });

    it('a full timestamp is an exact instant, dateTo inclusive', async () => {
      expect(await listed('2031-01-14T22:30:00Z', '2031-01-15T21:30:00Z')).toEqual(['winterFirst', 'winterLast']);
      expect(await listed('2031-01-14T22:30:01Z', '2031-01-15T21:29:59Z')).toEqual([]);
    });
  });
});
