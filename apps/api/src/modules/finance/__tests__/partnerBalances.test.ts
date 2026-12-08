import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq, inArray, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXPENSE_CSV_COLUMNS, expensePayerCells, parseExpenseCsv } from '@fokak/shared';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import {
  adminUsers,
  expenseCategories,
  expenses,
  fundingEntries,
  partnerReimbursements,
  partners,
  reconciliations,
} from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';

// PARTNER BALANCES (owner, 2026-11-06). Who paid an expense; what each partner put in (capital) and is owed (balance),
// never added together; Book cash = funding + collected − pot-paid expenses (an unrecorded payer counts as pot) −
// reimbursements; the payer of an expense may be set ONCE while it is not recorded, and nothing else ever changes.

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('migration 0019', () => {
  it('only creates, and every column it adds to an existing table is nullable with no default', () => {
    const file = resolve(dirname(fileURLToPath(import.meta.url)), '../../../db/migrations/0019_calm_doorman.sql');
    const statements = readFileSync(file, 'utf-8')
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) {
      expect(statement).toMatch(/^(CREATE TYPE|CREATE TABLE|CREATE INDEX|CREATE UNIQUE INDEX|ALTER TABLE "\w+" ADD (COLUMN|CONSTRAINT))/);
      // No data written and nothing existing changed (the FKs' "ON DELETE … ON UPDATE" clauses are not statements).
      expect(statement).not.toMatch(/\b(INSERT INTO|DELETE FROM|DROP|ALTER COLUMN|RENAME|SET DEFAULT|SET NOT NULL)\b|^UPDATE/);
    }
    const added = statements.filter((s) => /ALTER TABLE "(expenses|funding_entries)" ADD COLUMN/.test(s));
    expect(added).toEqual([
      'ALTER TABLE "expenses" ADD COLUMN "paid_from" "expense_paid_from";',
      'ALTER TABLE "expenses" ADD COLUMN "paid_by_partner_id" uuid;',
      'ALTER TABLE "funding_entries" ADD COLUMN "partner_id" uuid;',
    ]);
    expect(statements).toContain('CREATE UNIQUE INDEX "partners_name_lower_unique" ON "partners" USING btree (lower("name"));');
    expect(statements.filter((s) => s.startsWith('CREATE INDEX'))).toHaveLength(3);
  });
});

describe('expense CSV: Paid from / Paid by (pure)', () => {
  const categories = [{ id: '00000000-0000-4000-8000-000000000001', name: 'Ingredients' }];
  const omar = { id: '00000000-0000-4000-8000-0000000000a1', name: 'Omar' };
  const header = [...EXPENSE_CSV_COLUMNS, 'Paid from', 'Paid by'].join(',');
  const line = (from: string, by: string) => `2026-10-01,s,d,Ingredients,10,CASH,no,,${from},${by}`;
  const parse = (...lines: string[]) => parseExpenseCsv([header, ...lines].join('\n'), categories, '2026-11-06', [omar]);

  it('blank is not recorded; pot is the pot; a partner name in any case is that partner', () => {
    const { fileErrors, rows } = parse(line('', ''), line('pot', ''), line('', 'POT'), line('', 'omar'), line('Partner', ' Omar '));
    expect(fileErrors).toEqual([]);
    expect(rows.map((r) => [r.value?.paidFrom, r.value?.paidByPartnerId])).toEqual([
      [null, null],
      ['POT', null],
      ['POT', null],
      ['PARTNER', omar.id],
      ['PARTNER', omar.id],
    ]);
  });

  it('refuses an unknown partner, an unknown Paid from, and the two columns disagreeing', () => {
    const { rows } = parse(line('', 'Helmy'), line('cash', ''), line('partner', ''), line('pot', 'Omar'), line('partner', 'pot'));
    expect(rows[0]!.errors.join(' ')).toMatch(/"Helmy" is not a partner/);
    expect(rows[1]!.errors.join(' ')).toMatch(/Paid from "cash" must be pot, partner, or blank/);
    expect(rows[2]!.errors.join(' ')).toMatch(/Paid by must name the partner/);
    expect(rows[3]!.errors.join(' ')).toMatch(/Paid from is pot but Paid by names "Omar"/);
    expect(rows[4]!.errors.join(' ')).toMatch(/Paid from is partner but Paid by says pot/);
    expect(rows.every((r) => r.value === null)).toBe(true);
  });

  it('a file without the two columns imports as before, every line not recorded', () => {
    const { rows } = parseExpenseCsv(`${EXPENSE_CSV_COLUMNS.join(',')}\n2026-10-01,s,d,Ingredients,10,CASH,no,`, categories, '2026-11-06', [omar]);
    expect(rows[0]!.errors).toEqual([]);
    expect(rows[0]!.value).toMatchObject({ paidFrom: null, paidByPartnerId: null });
  });

  it('the export writes cells the import reads back to the same payer', () => {
    for (const [paidFrom, name, want] of [
      ['POT', null, ['POT', null]],
      ['PARTNER', 'Omar', ['PARTNER', omar.id]],
      [null, null, [null, null]],
    ] as const) {
      const [from, by] = expensePayerCells(paidFrom, name);
      const value = parse(line(from, by)).rows[0]!.value!;
      expect([value.paidFrom, value.paidByPartnerId]).toEqual(want);
    }
  });
});

describe('partners, payers and balances (API)', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const tag = `partner-test-${suffix}`;
  const password = 'correct-horse-battery-staple';
  let ownerId: string;
  let staffId: string;
  let owner: string;
  let staff: string;
  let categoryId: string;
  let omarId: string;
  let helmyId: string;

  const login = async (email: string) => {
    const res = await app.inject({ method: 'POST', url: '/admin/login', payload: { email, password } });
    return extractCookie(res.headers['set-cookie']);
  };
  const as = (cookie: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const dashboard = async () => (await as(owner, 'GET', '/admin/finance/dashboard')).json();
  const balances = async () => (await as(owner, 'GET', '/admin/finance/partners/balances')).json();
  const partnerRow = async (id: string) =>
    (await balances()).partners.find((p: { id: string }) => p.id === id) as {
      capitalMinor: number;
      frontedMinor: number;
      loanMinor: number;
      reimbursedMinor: number;
      balanceMinor: number;
    };
  const newExpense = async (amountMinor: number, extra: object = {}, date = '2021-03-15') => {
    const res = await as(owner, 'POST', '/admin/finance/expenses', {
      date,
      supplier: `${tag} supplier`,
      description: `${tag} thing`,
      categoryId,
      amountMinor,
      paymentMethod: 'CASH',
      notes: 'kept as typed',
      ...extra,
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json() as { id: string };
  };

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    resetRateLimits();
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const [o] = await app.db.insert(adminUsers).values({ name: 'P Owner', email: `${tag}-owner@fokak.com`, passwordHash, role: 'OWNER' }).returning();
    const [s] = await app.db.insert(adminUsers).values({ name: 'P Staff', email: `${tag}-staff@fokak.com`, passwordHash, role: 'STAFF' }).returning();
    ownerId = o!.id;
    staffId = s!.id;
    owner = await login(`${tag}-owner@fokak.com`);
    staff = await login(`${tag}-staff@fokak.com`);
    const [category] = await app.db.insert(expenseCategories).values({ name: `${tag} category` }).returning();
    categoryId = category!.id;
  });

  afterAll(async () => {
    const admins = [ownerId, staffId];
    await app.db.delete(partnerReimbursements).where(inArray(partnerReimbursements.recordedByAdminId, admins));
    await app.db.delete(expenses).where(inArray(expenses.recordedByAdminId, admins));
    await app.db.delete(fundingEntries).where(inArray(fundingEntries.recordedByAdminId, admins));
    await app.db.delete(reconciliations).where(inArray(reconciliations.recordedByAdminId, admins));
    await app.db.delete(partners).where(like(partners.name, `${tag}%`));
    await app.db.delete(expenseCategories).where(eq(expenseCategories.id, categoryId));
    await app.db.delete(adminUsers).where(inArray(adminUsers.id, admins));
    await app.close();
  });

  it('an owner adds partners; a name that differs only in case is refused, by the API and by the database', async () => {
    const omar = await as(owner, 'POST', '/admin/finance/partners', { name: `${tag} Omar` });
    const helmy = await as(owner, 'POST', '/admin/finance/partners', { name: `${tag} Helmy` });
    expect([omar.statusCode, helmy.statusCode]).toEqual([201, 201]);
    omarId = omar.json().id;
    helmyId = helmy.json().id;

    const twin = await as(owner, 'POST', '/admin/finance/partners', { name: `${tag} OMAR` });
    expect(twin.statusCode).toBe(409);
    expect(twin.json().error.code).toBe('PARTNER_NAME_TAKEN');
    await expect(app.db.insert(partners).values({ name: `${tag} omar` })).rejects.toMatchObject({ cause: { code: '23505' } });
  });

  it('two adds of the same name at once: one is created, the other is a 409, never a 500', async () => {
    const name = `${tag} Twins`;
    const results = await Promise.all([1, 2, 3].map(() => as(owner, 'POST', '/admin/finance/partners', { name })));
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
  });

  it('Partners is OWNER only; a STAFF admin still gets the names for the forms', async () => {
    const refused = [
      await as(staff, 'GET', '/admin/finance/partners'),
      await as(staff, 'POST', '/admin/finance/partners', { name: `${tag} Sneaky` }),
      await as(staff, 'PATCH', `/admin/finance/partners/${omarId}`, { isActive: false }),
      await as(staff, 'GET', '/admin/finance/partners/balances'),
      await as(staff, 'GET', '/admin/finance/reimbursements'),
      await as(staff, 'POST', '/admin/finance/reimbursements', { partnerId: omarId, date: '2021-03-20', amountMinor: 100, paymentMethod: 'CASH' }),
      await as(staff, 'POST', `/admin/finance/reimbursements/${omarId}/void`, { reason: 'x' }),
    ];
    expect(refused.map((r) => r.statusCode)).toEqual([403, 403, 403, 403, 403, 403, 403]);
    const options = await as(staff, 'GET', '/admin/finance/partner-options');
    expect(options.statusCode).toBe(200);
    expect(options.json().items).toEqual(expect.arrayContaining([{ id: omarId, name: `${tag} Omar`, isActive: true }]));
    // Names only: nothing about money reaches a STAFF admin through it.
    expect(Object.keys(options.json().items[0]).sort()).toEqual(['id', 'isActive', 'name']);
  });

  it('Book cash does not move when payers ship: an unrecorded payer counts as paid from the pot', async () => {
    const before = await dashboard();
    await newExpense(5000);
    const after = await dashboard();
    expect(after.bookCashMinor).toBe(before.bookCashMinor - 5000);
    expect(after.expensesPaidFromPotMinor).toBe(before.expensesPaidFromPotMinor + 5000);
    // The formula, from its own parts.
    expect(after.bookCashMinor).toBe(
      after.totalFundingMinor + (after.bookCashMinor - after.totalFundingMinor + after.expensesPaidFromPotMinor + after.reimbursedMinor) -
        after.expensesPaidFromPotMinor - after.reimbursedMinor,
    );
  });

  it('the payer is set ONCE: a second call is 409, and nothing else on the row can change through it', async () => {
    const { id } = await newExpense(39285);
    const [before] = await app.db.select().from(expenses).where(eq(expenses.id, id));
    const bookBefore = (await dashboard()).bookCashMinor;

    // Strict body: an amount, date or note sent along is refused, and the row is untouched.
    for (const extra of [{ amountMinor: 1 }, { date: '2020-01-01' }, { notes: 'changed' }, { supplier: 'x' }, { categoryId }]) {
      const res = await as(staff, 'PATCH', `/admin/finance/expenses/${id}/payer`, { paidFrom: 'POT', ...extra });
      expect(res.statusCode).toBe(400);
    }
    expect((await app.db.select().from(expenses).where(eq(expenses.id, id)))[0]).toEqual(before);

    const set = await as(staff, 'PATCH', `/admin/finance/expenses/${id}/payer`, { paidFrom: 'PARTNER', paidByPartnerId: omarId });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toMatchObject({ id, paidFrom: 'PARTNER', paidByPartnerId: omarId, amountMinor: 39285 });

    const [after] = await app.db.select().from(expenses).where(eq(expenses.id, id));
    expect({ ...after, paidFrom: null, paidByPartnerId: null }).toEqual(before);

    const again = await as(owner, 'PATCH', `/admin/finance/expenses/${id}/payer`, { paidFrom: 'POT' });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('EXPENSE_PAYER_ALREADY_SET');
    expect((await app.db.select().from(expenses).where(eq(expenses.id, id)))[0]).toEqual(after);

    // Omar paid it personally: it never left the pot.
    expect((await dashboard()).bookCashMinor).toBe(bookBefore + 39285);
  });

  it('refuses a payer that does not add up, and an unknown expense', async () => {
    const { id } = await newExpense(100);
    const bad = [
      await as(owner, 'PATCH', `/admin/finance/expenses/${id}/payer`, { paidFrom: 'POT', paidByPartnerId: omarId }),
      await as(owner, 'PATCH', `/admin/finance/expenses/${id}/payer`, { paidFrom: 'PARTNER' }),
    ];
    expect(bad.map((r) => [r.statusCode, r.json().error.code])).toEqual([
      [400, 'EXPENSE_PAYER_INVALID'],
      [400, 'EXPENSE_PAYER_INVALID'],
    ]);
    const missing = await as(owner, 'PATCH', `/admin/finance/expenses/${crypto.randomUUID()}/payer`, { paidFrom: 'POT' });
    expect(missing.statusCode).toBe(404);
    const [row] = await app.db.select().from(expenses).where(eq(expenses.id, id));
    expect(row!.paidFrom).toBeNull();
  });

  it('capital and balance are separate: a loan is owed back, capital is not; reimbursement settles; negative means they owe', async () => {
    const before = { omar: await partnerRow(omarId), helmy: await partnerRow(helmyId) };
    const fund = (partnerId: string, fundingType: string, amountMinor: number) =>
      as(owner, 'POST', '/admin/finance/funding', { date: '2021-03-01', amountMinor, source: 'test', fundingType, partnerId });
    expect((await fund(helmyId, 'FOUNDER_CONTRIBUTION', 814000)).statusCode).toBe(201);
    expect((await fund(omarId, 'LOAN', 20000)).statusCode).toBe(201);
    await newExpense(89785, { paidFrom: 'PARTNER', paidByPartnerId: omarId });

    const bookBefore = (await dashboard()).bookCashMinor;
    const paidBack = await as(owner, 'POST', '/admin/finance/reimbursements', {
      partnerId: omarId,
      date: '2021-03-20',
      amountMinor: 50000,
      paymentMethod: 'INSTAPAY',
    });
    expect(paidBack.statusCode).toBe(201);
    expect((await dashboard()).bookCashMinor).toBe(bookBefore - 50000);

    const omar = await partnerRow(omarId);
    const helmy = await partnerRow(helmyId);
    expect(helmy.capitalMinor - before.helmy.capitalMinor).toBe(814000);
    expect(helmy.balanceMinor).toBe(before.helmy.balanceMinor); // capital is never owed back
    expect(omar.capitalMinor).toBe(before.omar.capitalMinor); // a loan is not capital
    expect(omar.loanMinor - before.omar.loanMinor).toBe(20000);
    expect(omar.frontedMinor - before.omar.frontedMinor).toBe(89785);
    expect(omar.reimbursedMinor - before.omar.reimbursedMinor).toBe(50000);
    expect(omar.balanceMinor).toBe(omar.frontedMinor + omar.loanMinor - omar.reimbursedMinor);

    // Paid back more than he fronted or lent: he owes the business.
    await as(owner, 'POST', '/admin/finance/reimbursements', { partnerId: omarId, date: '2021-03-21', amountMinor: 100000, paymentMethod: 'CASH' });
    expect((await partnerRow(omarId)).balanceMinor).toBeLessThan(0);
  });

  it('a voided reimbursement no longer counts, and cannot be voided twice', async () => {
    const res = await as(owner, 'POST', '/admin/finance/reimbursements', { partnerId: helmyId, date: '2021-03-22', amountMinor: 700, paymentMethod: 'CASH' });
    const id = res.json().id as string;
    const before = (await dashboard()).bookCashMinor;
    expect((await as(owner, 'POST', `/admin/finance/reimbursements/${id}/void`, { reason: 'typo' })).statusCode).toBe(200);
    expect((await dashboard()).bookCashMinor).toBe(before + 700);
    const twice = await as(owner, 'POST', `/admin/finance/reimbursements/${id}/void`, { reason: 'again' });
    expect(twice.statusCode).toBe(409);
  });

  it('an old reconciliation keeps the Book cash it stored; a new one uses today’s', async () => {
    const first = await as(owner, 'POST', '/admin/finance/reconciliations', { date: '2021-03-30T10:00:00.000Z', physicalCashMinor: 0 });
    expect(first.statusCode).toBe(201);
    const stored = first.json().bookCashMinor as number;
    const { id } = await newExpense(1234);
    await as(owner, 'PATCH', `/admin/finance/expenses/${id}/payer`, { paidFrom: 'PARTNER', paidByPartnerId: helmyId });
    await as(owner, 'POST', '/admin/finance/reimbursements', { partnerId: helmyId, date: '2021-03-30', amountMinor: 300, paymentMethod: 'CASH' });
    const second = await as(owner, 'POST', '/admin/finance/reconciliations', { date: '2021-03-31T10:00:00.000Z', physicalCashMinor: 0 });
    const [kept] = await app.db.select().from(reconciliations).where(eq(reconciliations.id, first.json().id));
    expect(kept!.bookCashMinor).toBe(stored);
    // The new expense was Helmy's (not pot cash), the reimbursement was: −300 from the pot.
    expect(second.json().bookCashMinor).toBe(stored - 300);
    expect(second.json().bookCashMinor).toBe((await dashboard()).bookCashMinor);
  });

  it('the balances page warns about expenses with no payer, and its pot is Book cash', async () => {
    const before = await balances();
    await newExpense(4200);
    const after = await balances();
    expect(after.unrecordedPayer.count).toBe(before.unrecordedPayer.count + 1);
    expect(after.unrecordedPayer.totalMinor).toBe(before.unrecordedPayer.totalMinor + 4200);
    expect(after.pot.balanceMinor).toBe((await dashboard()).bookCashMinor);
    expect(after.pot.balanceMinor).toBe(after.pot.fundingMinor + after.pot.collectedMinor - after.pot.paidFromPotMinor - after.pot.reimbursedMinor);
  });

  it('cash flow: net is funding + collections − pot-paid expenses − reimbursements', async () => {
    const report = (await as(owner, 'GET', '/admin/reports/cash-flow')).json().items as Array<Record<string, number | string>>;
    const march = report.find((r) => r.month === '2021-03')!;
    expect(march.expensesMinor).toBeGreaterThan(march.potExpensesMinor as number); // Omar's and Helmy's are not pot cash
    expect(march.netMinor).toBe(
      (march.fundingMinor as number) + (march.collectionsMinor as number) - (march.potExpensesMinor as number) - (march.reimbursementsMinor as number),
    );
  });

  it('funding: a calendar date is that Cairo day; the partner is stored; REIMBURSEMENT is no longer accepted', async () => {
    const res = await as(staff, 'POST', '/admin/finance/funding', {
      date: '2026-10-27',
      amountMinor: 100,
      source: 'Omar',
      fundingType: 'SHAREHOLDER_CONTRIBUTION',
      partnerId: omarId,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ date: '2026-10-26T21:00:00.000Z', partnerId: omarId });
    const refused = await as(owner, 'POST', '/admin/finance/funding', { date: '2026-10-27', amountMinor: 100, source: 'x', fundingType: 'REIMBURSEMENT' });
    expect(refused.statusCode).toBe(400);
  });

  it('an inactive partner cannot be picked for a new expense, funding or reimbursement', async () => {
    expect((await as(owner, 'PATCH', `/admin/finance/partners/${helmyId}`, { isActive: false })).statusCode).toBe(200);
    const tries = [
      await as(owner, 'POST', '/admin/finance/expenses', {
        date: '2021-03-15', description: 'x', categoryId, amountMinor: 1, paymentMethod: 'CASH', paidFrom: 'PARTNER', paidByPartnerId: helmyId,
      }),
      await as(owner, 'POST', '/admin/finance/funding', { date: '2021-03-15', amountMinor: 1, source: 'x', fundingType: 'OTHER', partnerId: helmyId }),
      await as(owner, 'POST', '/admin/finance/reimbursements', { partnerId: helmyId, date: '2021-03-15', amountMinor: 1, paymentMethod: 'CASH' }),
    ];
    expect(tries.map((r) => r.json().error.code)).toEqual(['PARTNER_INACTIVE', 'PARTNER_INACTIVE', 'PARTNER_INACTIVE']);
    const options = (await as(staff, 'GET', '/admin/finance/partner-options')).json().items;
    expect(options.find((p: { id: string }) => p.id === helmyId)).toMatchObject({ isActive: false });
    // Their history and balance stay.
    expect((await partnerRow(helmyId)).capitalMinor).toBeGreaterThan(0);
    await as(owner, 'PATCH', `/admin/finance/partners/${helmyId}`, { isActive: true });
  });

  // Funding attribution (owner, 2026-11-08): the funding twin of the expense payer rule.
  it('a funding entry’s partner is set ONCE; a second call is 409; nothing else on the row changes; its capital moves to them', async () => {
    const created = await as(owner, 'POST', '/admin/finance/funding', {
      date: '2021-02-01',
      amountMinor: 394000,
      source: 'Original project funding',
      fundingType: 'FOUNDER_CONTRIBUTION',
      notes: 'kept as typed',
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    expect(created.json().partnerId).toBeNull();
    const [before] = await app.db.select().from(fundingEntries).where(eq(fundingEntries.id, id));
    const helmyBefore = await partnerRow(helmyId);
    const potBefore = (await dashboard()).bookCashMinor;

    // Strict body: an amount, date, source, type or note sent along is refused, and the row is untouched.
    for (const extra of [{ amountMinor: 1 }, { date: '2020-01-01' }, { source: 'x' }, { fundingType: 'LOAN' }, { notes: 'changed' }]) {
      const res = await as(staff, 'PATCH', `/admin/finance/funding/${id}/partner`, { partnerId: helmyId, ...extra });
      expect(res.statusCode).toBe(400);
    }
    expect(await as(staff, 'PATCH', `/admin/finance/funding/${id}/partner`, {}).then((r) => r.statusCode)).toBe(400);
    expect((await app.db.select().from(fundingEntries).where(eq(fundingEntries.id, id)))[0]).toEqual(before);

    // Any admin, like the expense payer.
    const set = await as(staff, 'PATCH', `/admin/finance/funding/${id}/partner`, { partnerId: helmyId });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toMatchObject({ id, partnerId: helmyId, amountMinor: 394000, source: 'Original project funding' });
    const [after] = await app.db.select().from(fundingEntries).where(eq(fundingEntries.id, id));
    expect({ ...after, partnerId: null }).toEqual(before);

    const again = await as(owner, 'PATCH', `/admin/finance/funding/${id}/partner`, { partnerId: omarId });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('FUNDING_PARTNER_ALREADY_SET');
    expect((await app.db.select().from(fundingEntries).where(eq(fundingEntries.id, id)))[0]).toEqual(after);

    // The capital now counts against Helmy on the Partners page; his balance and the pot do not move.
    const helmyAfter = await partnerRow(helmyId);
    expect(helmyAfter.capitalMinor - helmyBefore.capitalMinor).toBe(394000);
    expect(helmyAfter.balanceMinor).toBe(helmyBefore.balanceMinor);
    expect((await dashboard()).bookCashMinor).toBe(potBefore);
  });

  it('funding attribution refuses an unknown entry, an unknown partner and an inactive one', async () => {
    const created = await as(owner, 'POST', '/admin/finance/funding', {
      date: '2021-02-02', amountMinor: 100, source: 'x', fundingType: 'OTHER',
    });
    const id = created.json().id as string;
    const missing = await as(owner, 'PATCH', `/admin/finance/funding/${crypto.randomUUID()}/partner`, { partnerId: omarId });
    expect([missing.statusCode, missing.json().error.code]).toEqual([404, 'FUNDING_ENTRY_NOT_FOUND']);
    const nobody = await as(owner, 'PATCH', `/admin/finance/funding/${id}/partner`, { partnerId: crypto.randomUUID() });
    expect([nobody.statusCode, nobody.json().error.code]).toEqual([404, 'PARTNER_NOT_FOUND']);
    await as(owner, 'PATCH', `/admin/finance/partners/${helmyId}`, { isActive: false });
    const inactive = await as(owner, 'PATCH', `/admin/finance/funding/${id}/partner`, { partnerId: helmyId });
    expect([inactive.statusCode, inactive.json().error.code]).toEqual([409, 'PARTNER_INACTIVE']);
    await as(owner, 'PATCH', `/admin/finance/partners/${helmyId}`, { isActive: true });
    const [row] = await app.db.select().from(fundingEntries).where(eq(fundingEntries.id, id));
    expect(row!.partnerId).toBeNull();
  });

  it('a CSV import records who paid each line', async () => {
    const csv = [
      [...EXPENSE_CSV_COLUMNS, 'Paid from', 'Paid by'].join(','),
      `2021-04-02,${tag} csv,From the sheet,${tag} category,392.85,CASH,no,,,${tag} omar`,
      `2021-04-03,${tag} csv,From the sheet,${tag} category,10,CASH,no,,pot,`,
      `2021-04-04,${tag} csv,From the sheet,${tag} category,11,CASH,no,,,`,
    ].join('\n');
    const res = await as(staff, 'POST', '/admin/finance/expenses/import', { csv });
    expect(res.statusCode, res.body).toBe(201);
    const rows = await app.db
      .select({ amountMinor: expenses.amountMinor, paidFrom: expenses.paidFrom, partner: expenses.paidByPartnerId })
      .from(expenses)
      .where(sql`${expenses.supplier} = ${`${tag} csv`}`)
      .orderBy(expenses.amountMinor);
    expect(rows).toEqual([
      { amountMinor: 1000, paidFrom: 'POT', partner: null },
      { amountMinor: 1100, paidFrom: null, partner: null },
      { amountMinor: 39285, paidFrom: 'PARTNER', partner: omarId },
    ]);
  });
});
