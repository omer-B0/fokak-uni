import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EXPENSE_CSV_COLUMNS,
  EXPENSE_EXPORT_COLUMNS,
  EXPENSE_IMPORT_LOOKS_LIKE_EXPORT,
  EXPENSE_IMPORT_MAX_ROWS,
  expenseCsvTemplate,
  formatCsv,
  parseCsv,
  parseExpenseCsv,
} from '@fokak/shared';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, expenseCategories, expenses } from '../../../db/schema/index.js';
import { shopToday } from '../../../lib/shop-time.js';

// EXPENSE CSV IMPORT (owner, 2026-11-03): preview writes nothing; the import is the whole file or nothing; a row that
// matches a live expense on Cairo date + amount + supplier is warned and needs confirming; Notes survive.

const HEADER = EXPENSE_CSV_COLUMNS.join(',');

describe('expense CSV: reading and checking (pure)', () => {
  const categories = [
    { id: '00000000-0000-4000-8000-000000000001', name: 'Ingredients' },
    { id: '00000000-0000-4000-8000-000000000002', name: 'Packaging' },
  ];
  const today = '2026-11-03';

  it('reads quoted cells with commas, quotes and line breaks, CRLF, and a byte-order mark', () => {
    const text = '﻿a,b\r\n"x, y","say ""hi""\nthere"\r\n';
    expect(parseCsv(text)).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nthere'],
    ]);
    expect(parseCsv('"never closed')).toBeNull();
  });

  it('round-trips through formatCsv, Arabic and formula-looking text included', () => {
    const rows = [
      ['عطار', '=SUM(A1:A9)', '-5 discount', '@here', 'plain', 'with, comma', ' padded '],
    ];
    const text = formatCsv(rows);
    expect(text.startsWith('﻿')).toBe(true);
    // The formula guard: the cell reaches a spreadsheet as text, not as a formula.
    expect(text).toContain("'=SUM(A1:A9)");
    expect(text).toContain("'@here");
    const back = parseCsv(text)!;
    expect(back[0]![0]).toBe('عطار');
    expect(back[0]![1]).toBe("'=SUM(A1:A9)");
  });

  it('the import strips the export’s formula guard, so an exported cell comes back as it was typed', () => {
    const text = formatCsv([
      [...EXPENSE_CSV_COLUMNS],
      ['2026-10-01', '=cmd', '+flour', 'Ingredients', '10', 'CASH', 'no', "'kept apostrophe"],
    ]);
    const { rows } = parseExpenseCsv(text, categories, today);
    expect(rows[0]!.errors).toEqual([]);
    expect(rows[0]!.value).toMatchObject({ supplier: '=cmd', description: '+flour', notes: "'kept apostrophe" });
  });

  it('the template is a valid file whose one example row passes', () => {
    const parsed = parseExpenseCsv(expenseCsvTemplate('Ingredients'), categories, today);
    expect(parsed.fileErrors).toEqual([]);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]!.errors).toEqual([]);
    expect(parsed.rows[0]!.value).toMatchObject({ amountMinor: 125050, hasReceipt: true, notes: 'Paid at the shop' });
  });

  it('refuses a file missing a required column, naming the missing one', () => {
    expect(parseExpenseCsv('Date,Supplier\n2026-10-01,x', categories, today).fileErrors[0]).toMatch(
      /^The file is missing the columns Description, Category, Amount \(EGP\), Payment method, Receipt, Notes\./,
    );
    const missingNotes = EXPENSE_CSV_COLUMNS.slice(0, -1).join(',');
    const parsed = parseExpenseCsv(`${missingNotes}\n2026-10-01,s,d,Ingredients,10,CASH,no\n`, categories, today);
    expect(parsed.fileErrors).toHaveLength(1);
    expect(parsed.fileErrors[0]).toMatch(/^The file is missing the column Notes\./);
    expect(parsed.rows).toEqual([]);
    expect(parseExpenseCsv('', categories, today).fileErrors).toEqual(['The file is empty.']);
    expect(parseExpenseCsv(`${HEADER}\n`, categories, today).fileErrors[0]).toMatch(/no expenses/);
  });

  // Headers by name (owner, 2026-11-06).
  const expected = {
    date: '2026-10-01',
    supplier: '3attar',
    description: 'Flour',
    categoryId: categories[0]!.id,
    amountMinor: 39285,
    paymentMethod: 'CASH',
    hasReceipt: true,
    notes: 'a note',
    paidFrom: null,
    paidByPartnerId: null,
  };

  it('ignores columns it does not recognise', () => {
    const text = [
      'Date,Supplier,Bought for,Description,Category,Amount (EGP),Payment method,Receipt,Notes,Running total',
      '2026-10-01,3attar,Omar,Flour,Ingredients,392.85,CASH,yes,a note,1234',
    ].join('\n');
    const { fileErrors, rows } = parseExpenseCsv(text, categories, today);
    expect(fileErrors).toEqual([]);
    expect(rows[0]!.errors).toEqual([]);
    expect(rows[0]!.value).toEqual(expected);
  });

  it('reads the columns in any order, matching names without regard to case or spacing', () => {
    const text = [
      'notes , AMOUNT  (EGP),Receipt,category,Payment Method,description,supplier,date',
      'a note,392.85,yes,Ingredients,CASH,Flour,3attar,2026-10-01',
    ].join('\n');
    const { fileErrors, rows } = parseExpenseCsv(text, categories, today);
    expect(fileErrors).toEqual([]);
    expect(rows[0]!.errors).toEqual([]);
    expect(rows[0]!.value).toEqual(expected);
    expect(rows[0]!.raw).toMatchObject({ Date: '2026-10-01', 'Amount (EGP)': '392.85', Notes: 'a note' });
  });

  it('refuses a file whose ID column has a value: an export would be inserted again, never updated', () => {
    const text = formatCsv([
      [...EXPENSE_EXPORT_COLUMNS],
      ['', '2026-10-01', '3attar', 'Flour', 'Ingredients', '392.85', 'CASH', 'yes', 'a note', '', '', ''],
      ['8c0e6a52-4f8e-4d39-9a51-6d0f5c3b2a10', '2026-10-02', '3attar', 'Sugar', 'Ingredients', '10', 'CASH', 'no', '', '', '', ''],
    ]);
    const parsed = parseExpenseCsv(text, categories, today);
    expect(parsed.fileErrors).toEqual([EXPENSE_IMPORT_LOOKS_LIKE_EXPORT]);
    expect(parsed.rows).toEqual([]);
    expect(EXPENSE_IMPORT_LOOKS_LIKE_EXPORT).toMatch(/looks like an export/);
    expect(EXPENSE_IMPORT_LOOKS_LIKE_EXPORT).toMatch(/duplicates/);
    expect(EXPENSE_IMPORT_LOOKS_LIKE_EXPORT).toMatch(/never updates existing expenses/);
  });

  it('accepts an ID column that is blank on every line', () => {
    const text = [
      ` id ,${HEADER}`,
      ',2026-10-01,3attar,Flour,Ingredients,392.85,CASH,yes,a note',
      '  ,2026-10-02,3attar,Flour,Ingredients,392.85,CASH,yes,a note',
    ].join('\n');
    const { fileErrors, rows } = parseExpenseCsv(text, categories, today);
    expect(fileErrors).toEqual([]);
    expect(rows.map((r) => r.errors)).toEqual([[], []]);
    expect(rows[0]!.value).toEqual(expected);
  });

  it('refuses a file naming a column twice', () => {
    const text = `${HEADER},Amount (EGP)\n2026-10-01,s,d,Ingredients,10,CASH,no,,20`;
    expect(parseExpenseCsv(text, categories, today).fileErrors[0]).toMatch(/Amount \(EGP\) appears more than once/);
  });

  it('accepts headers in any case, category in any case, payment method in words, blank receipt and blank supplier', () => {
    const text = `${HEADER.toUpperCase()}\n2026-10-01,,Tape,packaging,"1,250",bank transfer,,\n`;
    const { fileErrors, rows } = parseExpenseCsv(text, categories, today);
    expect(fileErrors).toEqual([]);
    expect(rows[0]!.errors).toEqual([]);
    expect(rows[0]!.value).toEqual({
      date: '2026-10-01',
      supplier: null,
      description: 'Tape',
      categoryId: categories[1]!.id,
      amountMinor: 125000,
      paymentMethod: 'BANK_TRANSFER',
      hasReceipt: false,
      notes: null,
      paidFrom: null,
      paidByPartnerId: null,
    });
  });

  it('flags every rule a row can break, each in plain words, with its file line number', () => {
    const text = [
      HEADER,
      '2026-02-30,s,d,Ingredients,10,CASH,yes,',
      `2099-01-01,s,d,Ingredients,10,CASH,yes,`,
      '01/10/2026,s,,Nope,abc,CHEQUE,maybe,',
      '2026-10-01,s,d,Ingredients,0,CASH,no,',
      '2026-10-01,s,d,Ingredients,10.555,CASH,no,',
      '2026-10-01,s,d,Ingredients,10,CASH',
    ].join('\n');
    const { rows } = parseExpenseCsv(text, categories, today);
    expect(rows.map((r) => r.line)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(rows[0]!.errors.join(' ')).toMatch(/not a real date/);
    expect(rows[1]!.errors.join(' ')).toMatch(/in the future/);
    const third = rows[2]!.errors.join(' | ');
    for (const part of [/not a real date/, /Description is missing/, /"Nope" does not exist/, /"abc" is not an amount/, /"CHEQUE"/, /Receipt "maybe"/]) {
      expect(third).toMatch(part);
    }
    expect(rows[3]!.errors).toEqual(['Amount must be more than 0.']);
    expect(rows[4]!.errors.join(' ')).toMatch(/at most 2 decimals/);
    expect(rows[5]!.errors.join(' ')).toMatch(/Has 6 cells/);
    expect(rows.every((r) => r.value === null)).toBe(true);
  });

  it(`refuses a file of more than ${EXPENSE_IMPORT_MAX_ROWS} rows`, () => {
    const line = '2026-10-01,s,d,Ingredients,10,CASH,no,';
    const text = [HEADER, ...Array.from({ length: EXPENSE_IMPORT_MAX_ROWS + 1 }, () => line)].join('\n');
    expect(parseExpenseCsv(text, categories, today).fileErrors.join(' ')).toMatch(/at most 500/);
  });

  it('skips blank lines without shifting line numbers', () => {
    const text = `${HEADER}\n\n,,,,,,,\n2026-10-01,s,d,Ingredients,10,CASH,no,\n`;
    const { rows } = parseExpenseCsv(text, categories, today);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.line).toBe(4);
  });
});

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('expense CSV import (API)', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const categoryName = `Import Test Category ${suffix}`;
  const supplier = `Import Supplier ${suffix}`;
  let adminId: string;
  let categoryId: string;
  let cookie: string;

  const row = (date: string, amount: string, supplierCell = supplier, notes = '') =>
    [date, supplierCell, 'Imported thing', categoryName, amount, 'CASH', 'yes', notes].join(',');
  const file = (...rows: string[]) => [HEADER, ...rows].join('\n');
  const mine = () => app.db.select().from(expenses).where(eq(expenses.recordedByAdminId, adminId));
  const post = (url: string, payload: object) =>
    app.inject({ method: 'POST', url, headers: { cookie }, payload });

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const passwordHash = await argon2.hash('import-test-horse', { type: argon2.argon2id });
    const email = `admin-expense-import-${suffix}@fokak.com`;
    // STAFF, not OWNER: the import is for both roles.
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Import Test Admin', email, passwordHash, role: 'STAFF' })
      .returning();
    adminId = admin!.id;
    const [category] = await app.db.insert(expenseCategories).values({ name: categoryName }).returning();
    categoryId = category!.id;
    const login = await app.inject({ method: 'POST', url: '/admin/login', payload: { email, password: 'import-test-horse' } });
    cookie = extractCookie(login.headers['set-cookie']);
  });

  afterAll(async () => {
    await app.db.delete(expenses).where(eq(expenses.recordedByAdminId, adminId));
    await app.db.delete(expenseCategories).where(eq(expenseCategories.id, categoryId));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('refuses a signed-out caller', async () => {
    const res = await app.inject({ method: 'POST', url: '/admin/finance/expenses/import/preview', payload: { csv: HEADER } });
    expect(res.statusCode).toBe(401);
    const res2 = await app.inject({ method: 'POST', url: '/admin/finance/expenses/import', payload: { csv: HEADER } });
    expect(res2.statusCode).toBe(401);
  });

  it('preview reports every row and writes nothing', async () => {
    const res = await post('/admin/finance/expenses/import/preview', {
      csv: file(row('2026-10-01', '100'), row('2026-10-02', 'oops')),
    });
    expect(res.statusCode).toBe(200);
    const report = res.json();
    expect(report.rows).toHaveLength(2);
    expect(report.rows[0]).toMatchObject({ line: 2, category: categoryName, amountMinor: 10000, errors: [], warnings: [] });
    expect(report.rows[1].errors[0]).toMatch(/"oops" is not an amount/);
    expect(report.invalidRowCount).toBe(1);
    expect(await mine()).toHaveLength(0);
  });

  it('refuses the WHOLE file when one row fails: the good rows are not written either', async () => {
    const res = await post('/admin/finance/expenses/import', {
      csv: file(row('2026-10-01', '100'), row('2026-10-02', '200'), row('2026-10-03', '-5')),
      confirmDuplicates: true,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('EXPENSE_IMPORT_INVALID');
    expect(res.json().error.details.rows[2].errors.length).toBeGreaterThan(0);
    expect(await mine()).toHaveLength(0);
  });

  it('imports every row, dated on its Cairo day at Cairo midnight, Notes and receipt kept', async () => {
    const res = await post('/admin/finance/expenses/import', {
      csv: file(row('2026-10-01', '100.50', supplier, 'from the sheet'), row('2026-04-24', '20'), row('2025-12-31', '30')),
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ imported: 3, totalMinor: 15050 });

    const stored = await app.db
      .select({
        day: sql<string>`to_char(${expenses.date} at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI')`,
        amountMinor: expenses.amountMinor,
        notes: expenses.notes,
        hasReceipt: expenses.hasReceipt,
        supplier: expenses.supplier,
      })
      .from(expenses)
      .where(eq(expenses.recordedByAdminId, adminId))
      .orderBy(expenses.amountMinor);
    expect(stored).toEqual([
      // 24 April 2026 is the day Egypt's summer time starts: the clocks jump from 00:00 to 01:00, so the day's first
      // instant is 01:00, and the row still lands on the 24th.
      { day: '2026-04-24 01:00', amountMinor: 2000, notes: null, hasReceipt: true, supplier },
      { day: '2025-12-31 00:00', amountMinor: 3000, notes: null, hasReceipt: true, supplier },
      { day: '2026-10-01 00:00', amountMinor: 10050, notes: 'from the sheet', hasReceipt: true, supplier },
    ]);
  });

  it('warns on a row matching a live expense (date, amount, supplier in any case/spacing) and needs confirming', async () => {
    const again = file(row('2026-10-01', '100.50', `  import   SUPPLIER ${suffix} `), row('2026-10-05', '7'));
    const preview = (await post('/admin/finance/expenses/import/preview', { csv: again })).json();
    expect(preview.duplicateRowCount).toBe(1);
    expect(preview.rows[0].warnings[0]).toMatch(/already recorded on 2026-10-01/);
    expect(preview.rows[1].warnings).toEqual([]);

    const before = (await mine()).length;
    const refused = await post('/admin/finance/expenses/import', { csv: again });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.code).toBe('EXPENSE_IMPORT_DUPLICATES');
    expect(await mine()).toHaveLength(before);

    const confirmed = await post('/admin/finance/expenses/import', { csv: again, confirmDuplicates: true });
    expect(confirmed.statusCode).toBe(201);
    expect(await mine()).toHaveLength(before + 2);
  });

  it('does not count a different supplier, a different amount, or a voided expense as a duplicate', async () => {
    const [target] = await app.db
      .select()
      .from(expenses)
      .where(and(eq(expenses.recordedByAdminId, adminId), eq(expenses.amountMinor, 700)));
    await app.db.update(expenses).set({ voidedAt: new Date(), voidReason: 'test' }).where(eq(expenses.id, target!.id));

    const preview = (
      await post('/admin/finance/expenses/import/preview', {
        csv: file(row('2026-10-05', '7'), row('2026-10-01', '100.50', 'Someone else'), row('2026-10-01', '100.51')),
      })
    ).json();
    expect(preview.rows.map((r: { warnings: string[] }) => r.warnings)).toEqual([[], [], []]);
  });

  it('warns on two identical rows inside one file', async () => {
    const preview = (
      await post('/admin/finance/expenses/import/preview', { csv: file(row('2026-09-01', '9'), row('2026-09-01', '9')) })
    ).json();
    expect(preview.rows[0].warnings).toEqual([]);
    expect(preview.rows[1].warnings).toEqual(['Same date, amount and supplier as line 2 of this file.']);
  });

  it('imports a file with its columns reordered, an unknown column and a blank ID column', async () => {
    const before = (await mine()).length;
    const csv = [
      'Amount (EGP),ID,Notes,Receipt,Payment method,Category,Description,Supplier,Date,Bought for',
      `897.85,,reordered,no,INSTAPAY,${categoryName},Reordered thing,${supplier},2026-08-03,Omar`,
    ].join('\n');
    const res = await post('/admin/finance/expenses/import', { csv });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ imported: 1, totalMinor: 89785 });
    const [stored] = await app.db
      .select()
      .from(expenses)
      .where(and(eq(expenses.recordedByAdminId, adminId), eq(expenses.description, 'Reordered thing')));
    expect(stored).toMatchObject({ amountMinor: 89785, notes: 'reordered', paymentMethod: 'INSTAPAY', hasReceipt: false, supplier });
    expect(await mine()).toHaveLength(before + 1);
  });

  it('refuses an export (an ID column with values) and writes nothing, even with duplicates confirmed', async () => {
    const before = (await mine()).length;
    const csv = formatCsv([
      [...EXPENSE_EXPORT_COLUMNS],
      [crypto.randomUUID(), '2026-08-04', supplier, 'From an export', categoryName, '5', 'CASH', 'no', '', '', '', ''],
    ]);
    const preview = (await post('/admin/finance/expenses/import/preview', { csv })).json();
    expect(preview.fileErrors).toEqual([EXPENSE_IMPORT_LOOKS_LIKE_EXPORT]);
    const res = await post('/admin/finance/expenses/import', { csv, confirmDuplicates: true });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.details.fileErrors).toEqual([EXPENSE_IMPORT_LOOKS_LIKE_EXPORT]);
    expect(await mine()).toHaveLength(before);
  });

  it('refuses a date after Cairo’s today', async () => {
    const tomorrow = new Date(`${shopToday()}T12:00:00Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const res = await post('/admin/finance/expenses/import/preview', { csv: file(row(tomorrow.toISOString().slice(0, 10), '1')) });
    expect(res.json().rows[0].errors[0]).toMatch(/in the future/);
  });

  it('the single-entry form’s calendar date is stored as that Cairo day, not UTC midnight', async () => {
    const res = await post('/admin/finance/expenses', {
      date: '2026-10-27',
      supplier,
      description: 'Typed in the form',
      categoryId,
      amountMinor: 4200,
      paymentMethod: 'CASH',
      notes: 'a note from the form',
    });
    expect(res.statusCode).toBe(201);
    // 2026-10-27 is summer time in Cairo (UTC+3): its midnight is 21:00 UTC the day before.
    expect(res.json().date).toBe('2026-10-26T21:00:00.000Z');
    expect(res.json().notes).toBe('a note from the form');
  });
});
