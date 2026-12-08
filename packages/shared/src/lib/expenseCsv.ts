// EXPENSE CSV (owner, 2026-11-03): the admin is the single record of expenses; a CSV moves them in from the Google
// Sheet and back out to it. One definition of the columns, used by the template, the import (validated on the server,
// which is the only judge) and the export, so the three cannot drift apart.
//
// The import columns are exactly the single-entry form's fields, in the form's order, plus Date (the form gained one the
// same day) and Notes. Since 2026-11-06 a file's headers are matched by name in any order and unknown columns are
// ignored; a missing required column refuses the whole file, and so does an ID column holding values (an export).

import { poundsToMinor } from './settingValues.js';

export const EXPENSE_PAYMENT_METHODS = ['CASH', 'INSTAPAY', 'BANK_TRANSFER', 'CARD', 'WALLET', 'OTHER'] as const;
export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number];

export const EXPENSE_CSV_COLUMNS = [
  'Date',
  'Supplier',
  'Description',
  'Category',
  'Amount (EGP)',
  'Payment method',
  'Receipt',
  'Notes',
] as const;

// Who paid (owner, 2026-11-06). OPTIONAL: a file without them imports as before, every line "not recorded".
//   Paid from: blank | pot | partner          Paid by: blank | pot | a partner's name (must already exist)
// Either column alone is enough ("Paid by: Omar", or "Paid from: pot"); together they must agree.
export const EXPENSE_CSV_OPTIONAL_COLUMNS = ['Paid from', 'Paid by'] as const;

// The export adds what only the admin knows. ID first, so a sheet can key on it.
export const EXPENSE_EXPORT_COLUMNS = [
  'ID',
  ...EXPENSE_CSV_COLUMNS,
  ...EXPENSE_CSV_OPTIONAL_COLUMNS,
  'Voided at',
  'Void reason',
  'Recorded at',
] as const;

/** The two payer cells as the export writes them (and the import reads them back). */
export function expensePayerCells(paidFrom: 'POT' | 'PARTNER' | null, partnerName: string | null): [string, string] {
  if (paidFrom === 'POT') return ['pot', 'pot'];
  if (paidFrom === 'PARTNER') return ['partner', partnerName ?? ''];
  return ['', ''];
}

export const EXPENSE_IMPORT_MAX_ROWS = 500;

// Same limits as the API's createExpenseBodySchema.
export const EXPENSE_LIMITS = { supplier: 200, description: 500, notes: 1000 } as const;

// A byte-order mark: without it Excel opens a UTF-8 file as Windows-1256/1252 and the Arabic is garbage.
const BOM = '﻿';

// --- Reading ---------------------------------------------------------------------------------------------------------

/**
 * RFC 4180 CSV → rows of cells. Quoted fields may hold commas, quotes ("") and line breaks. CRLF, LF and a leading
 * byte-order mark are all accepted. Returns null when a quoted field is never closed.
 */
export function parseCsv(text: string): string[][] | null {
  const input = text.startsWith(BOM) ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      cell += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && cell === '') {
      quoted = true;
      i += 1;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
      i += 1;
    } else if (ch === '\r' || ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += ch === '\r' && input[i + 1] === '\n' ? 2 : 1;
    } else {
      cell += ch;
      i += 1;
    }
  }
  if (quoted) return null;
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// --- Writing ---------------------------------------------------------------------------------------------------------

// A text cell beginning with one of these is run as a formula by Excel and Google Sheets. Text typed by any admin goes
// into the owner's sheet, so the export neutralises it with a leading apostrophe (OWASP's advice), and the import
// removes that apostrophe again, so an export round-trips unchanged.
const FORMULA_START = /^[=+\-@\t\r]/;

function escapeCell(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]|^\s|\s$/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Rows → CSV text with a byte-order mark and CRLF line ends (what spreadsheets expect). */
export function formatCsv(rows: readonly (readonly string[])[]): string {
  return BOM + rows.map((row) => row.map(escapeCell).join(',')).join('\r\n') + '\r\n';
}

/** The downloadable template: the headers and one example row, so the expected shape of each cell is visible. */
export function expenseCsvTemplate(exampleCategory = 'Ingredients'): string {
  return formatCsv([
    [...EXPENSE_CSV_COLUMNS, ...EXPENSE_CSV_OPTIONAL_COLUMNS],
    ['2026-10-27', '3attar', 'Flour 25kg', exampleCategory, '1250.50', 'CASH', 'yes', 'Paid at the shop', 'pot', 'pot'],
  ]);
}

/** Whole piastres → the Amount (EGP) cell: 125050 → "1250.50", 10000 → "100.00". */
export function minorToCsvAmount(minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

// --- Validating ------------------------------------------------------------------------------------------------------

export type ExpenseCsvCategory = { id: string; name: string };
export type ExpenseCsvPartner = { id: string; name: string };

export type ExpenseCsvRow = {
  /** Line in the file (the header is line 1). */
  line: number;
  /** The cells as written, for the preview ('' for an optional column the file does not have). */
  raw: Record<(typeof EXPENSE_CSV_COLUMNS)[number] | (typeof EXPENSE_CSV_OPTIONAL_COLUMNS)[number], string>;
  errors: string[];
  /** Present only when the row has no errors. */
  value: {
    date: string;
    supplier: string | null;
    description: string;
    categoryId: string;
    amountMinor: number;
    paymentMethod: ExpensePaymentMethod;
    hasReceipt: boolean;
    notes: string | null;
    /** null = not recorded. */
    paidFrom: 'POT' | 'PARTNER' | null;
    paidByPartnerId: string | null;
  } | null;
};

export type ExpenseCsvParse = { fileErrors: string[]; rows: ExpenseCsvRow[] };

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function realCalendarDate(text: string): boolean {
  const m = DATE.exec(text);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

/** The import's inverse of the export's formula guard: `'=SUM` → `=SUM`; any other apostrophe is kept. */
function unescapeFormulaGuard(text: string): string {
  return text.startsWith("'") && FORMULA_START.test(text.slice(1)) ? text.slice(1) : text;
}

const ID_COLUMN = EXPENSE_EXPORT_COLUMNS[0];

export const EXPENSE_IMPORT_LOOKS_LIKE_EXPORT =
  'This file looks like an export from the admin: its ID column has values. Importing it would insert every expense a ' +
  'second time, as duplicates — an import never updates existing expenses. Nothing was imported. To add new expenses, ' +
  'use a file without IDs (the template), or clear the ID column.';

/** A header cell as compared: trimmed, inner spacing collapsed, any case. */
function headerKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Trim, collapse inner whitespace, ignore case: how two supplier names are compared. Blank → ''. */
export function normalizeSupplier(supplier: string | null | undefined): string {
  return (supplier ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Checks a whole file against the expense rules. Pure: the caller supplies the categories and Cairo's today
 * (YYYY-MM-DD). The server runs this; the browser only shows what the server said.
 */
export function parseExpenseCsv(
  text: string,
  categories: readonly ExpenseCsvCategory[],
  today: string,
  partners: readonly ExpenseCsvPartner[] = [],
): ExpenseCsvParse {
  const table = parseCsv(text);
  if (table === null) return { fileErrors: ['A quoted cell is never closed, so the file cannot be read.'], rows: [] };

  // Skip lines that are entirely blank (a trailing empty line, a spacer row in a sheet), but keep line numbers true.
  const numbered = table.map((cells, index) => ({ cells, line: index + 1 }));
  const nonBlank = numbered.filter(({ cells }) => cells.some((cell) => cell.trim() !== ''));
  const header = nonBlank[0];
  if (!header) return { fileErrors: ['The file is empty.'], rows: [] };

  // Headers are matched BY NAME (owner, 2026-11-06), ignoring case and spacing, in any order; a column the importer does
  // not know is ignored, so the export's own file (12 columns) or a sheet with a helper column can be read. A required
  // column missing refuses the file, and so does one that appears twice (which of the two holds the data is a guess).
  const fileErrors: string[] = [];
  const got = header.cells.map(headerKey);
  const missing = EXPENSE_CSV_COLUMNS.filter((col) => !got.includes(headerKey(col)));
  if (missing.length > 0) {
    fileErrors.push(
      `The file is missing ${missing.length === 1 ? 'the column' : 'the columns'} ${missing.join(', ')}. ` +
        `The first line must have these columns, in any order: ${EXPENSE_CSV_COLUMNS.join(', ')}.`,
    );
    return { fileErrors, rows: [] };
  }
  const repeated = [...EXPENSE_CSV_COLUMNS, ...EXPENSE_CSV_OPTIONAL_COLUMNS, ID_COLUMN].filter(
    (col) => got.filter((g) => g === headerKey(col)).length > 1,
  );
  if (repeated.length > 0) {
    fileErrors.push(`The column${repeated.length === 1 ? '' : 's'} ${repeated.join(', ')} appear${repeated.length === 1 ? 's' : ''} more than once in the first line; keep one.`);
    return { fileErrors, rows: [] };
  }
  const columnIndex = EXPENSE_CSV_COLUMNS.map((col) => got.indexOf(headerKey(col)));
  const optionalIndex = EXPENSE_CSV_OPTIONAL_COLUMNS.map((col) => got.indexOf(headerKey(col)));

  const body = nonBlank.slice(1);

  // An export carries each expense's ID. Expenses are append-only and an import always inserts, so re-importing an
  // export would write every expense a second time, never update one. An ID column that is blank throughout is harmless.
  const idIndex = got.indexOf(headerKey(ID_COLUMN));
  if (idIndex !== -1 && body.some(({ cells }) => (cells[idIndex] ?? '').trim() !== '')) {
    fileErrors.push(EXPENSE_IMPORT_LOOKS_LIKE_EXPORT);
    return { fileErrors, rows: [] };
  }
  if (body.length === 0) fileErrors.push('The file has headers but no expenses.');
  if (body.length > EXPENSE_IMPORT_MAX_ROWS) {
    fileErrors.push(`The file has ${body.length} expenses; one file can hold at most ${EXPENSE_IMPORT_MAX_ROWS}. Split it.`);
  }

  // Category names are unique in the database but compared here without case, so two names that differ only in case
  // would make a cell ambiguous: refuse it rather than guess.
  const byName = new Map<string, ExpenseCsvCategory[]>();
  for (const category of categories) {
    const key = category.name.trim().toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), category]);
  }

  // Partners resolve like categories: any case, and two names that differ only in case are refused, never guessed.
  const partnersByName = new Map<string, ExpenseCsvPartner[]>();
  for (const partner of partners) {
    const key = partner.name.trim().toLowerCase();
    partnersByName.set(key, [...(partnersByName.get(key) ?? []), partner]);
  }

  const rows = body.map(({ cells, line }): ExpenseCsvRow => {
    const cell = (i: number) => unescapeFormulaGuard((cells[i] ?? '').trim());
    const raw = Object.fromEntries([
      ...EXPENSE_CSV_COLUMNS.map((col, i) => [col, cell(columnIndex[i]!)]),
      ...EXPENSE_CSV_OPTIONAL_COLUMNS.map((col, i) => [col, optionalIndex[i]! === -1 ? '' : cell(optionalIndex[i]!)]),
    ]) as ExpenseCsvRow['raw'];
    const errors: string[] = [];
    if (cells.length !== header.cells.length) {
      errors.push(`Has ${cells.length} cells; every line needs ${header.cells.length}, one per column of the first line.`);
    }

    const date = raw.Date;
    if (!date) errors.push('Date is missing.');
    else if (!realCalendarDate(date)) errors.push(`Date "${date}" is not a real date written YYYY-MM-DD (e.g. 2026-10-27).`);
    else if (date > today) errors.push(`Date ${date} is in the future.`);

    const supplier = raw.Supplier;
    if (supplier.length > EXPENSE_LIMITS.supplier) errors.push(`Supplier is longer than ${EXPENSE_LIMITS.supplier} characters.`);

    const description = raw.Description;
    if (!description) errors.push('Description is missing.');
    else if (description.length > EXPENSE_LIMITS.description) {
      errors.push(`Description is longer than ${EXPENSE_LIMITS.description} characters.`);
    }

    const categoryCell = raw.Category;
    let categoryId: string | null = null;
    if (!categoryCell) errors.push('Category is missing.');
    else {
      const matches = byName.get(categoryCell.toLowerCase()) ?? [];
      if (matches.length === 0) {
        errors.push(`Category "${categoryCell}" does not exist. Add it under "Manage categories" first, or fix the name.`);
      } else if (matches.length > 1) {
        errors.push(`Category "${categoryCell}" matches ${matches.length} categories that differ only in capitals.`);
      } else categoryId = matches[0]!.id;
    }

    const amountCell = raw['Amount (EGP)'];
    const amountMinor = amountCell ? poundsToMinor(amountCell) : null;
    if (!amountCell) errors.push('Amount is missing.');
    else if (amountMinor === null) {
      errors.push(`Amount "${amountCell}" is not an amount in pounds (e.g. 1250 or 1250.50, at most 2 decimals).`);
    } else if (amountMinor <= 0) errors.push('Amount must be more than 0.');
    else if (amountMinor > 2_147_483_647) errors.push('Amount is too large.');

    const methodCell = raw['Payment method'];
    const method = methodCell.toUpperCase().replace(/[\s-]+/g, '_') as ExpensePaymentMethod;
    if (!methodCell) errors.push('Payment method is missing.');
    else if (!EXPENSE_PAYMENT_METHODS.includes(method)) {
      errors.push(`Payment method "${methodCell}" is not one of ${EXPENSE_PAYMENT_METHODS.join(', ')}.`);
    }

    const receiptCell = raw.Receipt.toLowerCase();
    if (receiptCell !== '' && receiptCell !== 'yes' && receiptCell !== 'no') {
      errors.push(`Receipt "${raw.Receipt}" must be yes, no, or blank (blank means no).`);
    }

    const notes = raw.Notes;
    if (notes.length > EXPENSE_LIMITS.notes) errors.push(`Notes are longer than ${EXPENSE_LIMITS.notes} characters.`);

    const payer = resolvePayer(raw['Paid from'], raw['Paid by'], partnersByName);
    if ('error' in payer) errors.push(payer.error);

    const value =
      errors.length === 0
        ? {
            date,
            supplier: supplier || null,
            description,
            categoryId: categoryId!,
            amountMinor: amountMinor!,
            paymentMethod: method,
            hasReceipt: receiptCell === 'yes',
            notes: notes || null,
            paidFrom: 'error' in payer ? null : payer.paidFrom,
            paidByPartnerId: 'error' in payer ? null : payer.paidByPartnerId,
          }
        : null;
    return { line, raw, errors, value };
  });

  return { fileErrors, rows };
}

type Payer = { paidFrom: 'POT' | 'PARTNER' | null; paidByPartnerId: string | null } | { error: string };

function resolvePayer(fromCell: string, byCell: string, partnersByName: Map<string, ExpenseCsvPartner[]>): Payer {
  const from = fromCell.trim().toLowerCase();
  const by = byCell.trim();
  if (from !== '' && from !== 'pot' && from !== 'partner') {
    return { error: `Paid from "${fromCell}" must be pot, partner, or blank (blank means not recorded).` };
  }
  if (by === '') {
    if (from === 'partner') return { error: 'Paid from is partner, so Paid by must name the partner.' };
    return from === 'pot' ? { paidFrom: 'POT', paidByPartnerId: null } : { paidFrom: null, paidByPartnerId: null };
  }
  if (by.toLowerCase() === 'pot') {
    if (from === 'partner') return { error: 'Paid from is partner but Paid by says pot.' };
    return { paidFrom: 'POT', paidByPartnerId: null };
  }
  if (from === 'pot') return { error: `Paid from is pot but Paid by names "${by}".` };
  const matches = partnersByName.get(by.toLowerCase()) ?? [];
  if (matches.length === 0) {
    return { error: `Paid by "${by}" is not a partner. Add them under Finance → Partners first, or fix the name.` };
  }
  if (matches.length > 1) return { error: `Paid by "${by}" matches ${matches.length} partners that differ only in capitals.` };
  return { paidFrom: 'PARTNER', paidByPartnerId: matches[0]!.id };
}
