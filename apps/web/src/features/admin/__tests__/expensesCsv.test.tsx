import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EXPENSE_CSV_COLUMNS, EXPENSE_CSV_OPTIONAL_COLUMNS, EXPENSE_EXPORT_COLUMNS, parseCsv } from '@fokak/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApiError, adminApiGet, adminApiPatch, adminApiPost } from '../../../lib/adminApiClient';
import { downloadFile } from '../../../lib/downloadFile';
import { isoShopDate } from '../../../lib/formatDate';
import { AdminConfirmProvider } from '../../../components/admin/ConfirmDialog';
import { AdminToastProvider } from '../../../components/admin/Toast';
import ExpensesPage from '../ExpensesPage';

// EXPENSE CSV (owner, 2026-11-03): import with a preview and Cancel, nothing written before Import, a file with any
// problem cannot be imported, possible duplicates must be confirmed; a template and an export from the same page; and
// the single-entry form gained Date (default today, editable) and Notes.

vi.mock('../../../lib/adminApiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/adminApiClient')>('../../../lib/adminApiClient');
  return { ...actual, adminApiGet: vi.fn(), adminApiPost: vi.fn(), adminApiPatch: vi.fn() };
});
vi.mock('../../../lib/downloadFile', () => ({ downloadFile: vi.fn() }));

const get = vi.mocked(adminApiGet);
const post = vi.mocked(adminApiPost);
const download = vi.mocked(downloadFile);

const CATEGORY = { id: '00000000-0000-4000-8000-000000000001', name: 'Ingredients', isEquipment: false, isActive: true };
// Sorted first, as the API returns categories by name: the template must still pick Ingredients for its flour example.
const EQUIPMENT = { id: '00000000-0000-4000-8000-000000000002', name: 'Equipment', isEquipment: true, isActive: true };
const OMAR = { id: '22222222-2222-4222-8222-222222222222', name: 'Omar', isActive: true };
const EXPENSE = {
  id: '11111111-1111-4111-8111-111111111111',
  // 22:30 UTC on 26 Oct is 01:30 on the 27th in Cairo: the export must say 27.
  date: '2026-10-26T22:30:00.000Z',
  supplier: '=HYPERLINK("x")',
  description: 'Flour, 25kg',
  categoryId: CATEGORY.id,
  amountMinor: 125050,
  paymentMethod: 'CASH',
  hasReceipt: true,
  notes: 'ملاحظة\nsecond line',
  createdAt: '2026-10-27T09:15:00.000Z',
  voidedAt: null,
  voidReason: null,
  paidFrom: 'PARTNER',
  paidByPartnerId: OMAR.id,
};
// Imported with no payer: the table offers to record one.
const UNRECORDED = {
  ...EXPENSE,
  id: '33333333-3333-4333-8333-333333333333',
  description: 'Sugar',
  supplier: 'Saudi',
  paidFrom: null,
  paidByPartnerId: null,
};

const row = (over: Partial<Record<string, unknown>> = {}) => ({
  line: 2,
  date: '2026-10-01',
  supplier: '3attar',
  description: 'Flour',
  category: 'Ingredients',
  amount: '100',
  amountMinor: 10000,
  paymentMethod: 'CASH',
  receipt: 'yes',
  notes: 'from the sheet',
  errors: [],
  warnings: [],
  ...over,
});
const report = (rows: ReturnType<typeof row>[], over: Record<string, unknown> = {}) => ({
  fileErrors: [],
  rows,
  invalidRowCount: rows.filter((r) => (r.errors as string[]).length > 0).length,
  duplicateRowCount: rows.filter((r) => (r.warnings as string[]).length > 0).length,
  totalMinor: rows.reduce((sum, r) => sum + ((r.amountMinor as number | null) ?? 0), 0),
  ...over,
});

function renderPage() {
  return render(
    <AdminToastProvider>
      <AdminConfirmProvider>
        <ExpensesPage />
      </AdminConfirmProvider>
    </AdminToastProvider>,
  );
}

const csvFile = (text: string) => new File([text], 'sheet.csv', { type: 'text/csv' });

beforeEach(() => {
  vi.clearAllMocks();
  get.mockImplementation(async (path: string) => {
    if (path.startsWith('/admin/finance/expense-categories')) return { items: [EQUIPMENT, CATEGORY] } as never;
    if (path.startsWith('/admin/finance/expenses')) return { items: [EXPENSE] } as never;
    if (path.startsWith('/admin/finance/partner-options')) return { items: [OMAR] } as never;
    throw new Error(`unexpected GET ${path}`);
  });
});

describe('single-entry form: Date and Notes', () => {
  it('Date defaults to today in Cairo, is editable, and is sent with Notes', async () => {
    post.mockResolvedValue({} as never);
    renderPage();
    const dateInput = (await screen.findByLabelText('Date')) as HTMLInputElement;
    expect(dateInput.value).toBe(isoShopDate(new Date()));
    expect(dateInput.max).toBe(isoShopDate(new Date()));

    await userEvent.clear(dateInput);
    await userEvent.type(dateInput, '2026-10-20');
    await userEvent.type(screen.getByLabelText('Description'), 'Eggs');
    await userEvent.type(screen.getByLabelText('Amount (EGP)'), '45.5');
    await userEvent.type(screen.getByLabelText('Notes'), 'two trays');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/admin/finance/expenses',
        expect.objectContaining({ date: '2026-10-20', description: 'Eggs', amountMinor: 4550, notes: 'two trays' }),
      ),
    );
  });

  it('shows an expense’s notes in the list', async () => {
    renderPage();
    expect(await screen.findByText(/ملاحظة/)).toBeTruthy();
  });
});

describe('CSV import', () => {
  it('sends the file’s text for a preview, shows every row, and writes nothing until Import', async () => {
    post.mockResolvedValueOnce(report([row(), row({ line: 3, description: 'Sugar', amountMinor: 5000 })]) as never);
    renderPage();
    const text = `${EXPENSE_CSV_COLUMNS.join(',')}\n2026-10-01,3attar,Flour,Ingredients,100,CASH,yes,from the sheet\n`;
    await userEvent.upload(await screen.findByLabelText('Import expenses from a CSV file'), csvFile(text));

    const preview = await screen.findByRole('region', { name: 'Import preview' });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/admin/finance/expenses/import/preview', { csv: text });
    expect(within(preview).getByText('Sugar')).toBeTruthy();
    expect(within(preview).getByText(/2 expenses, EGP\s?150\.00 in all/)).toBeTruthy();

    post.mockResolvedValueOnce({ imported: 2, totalMinor: 15000 } as never);
    await userEvent.click(within(preview).getByRole('button', { name: 'Import 2 expenses' }));
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith('/admin/finance/expenses/import', { csv: text, confirmDuplicates: false }),
    );
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Import preview' })).toBeNull());
  });

  it('a file with any bad line cannot be imported; its problems are shown on their lines', async () => {
    post.mockResolvedValueOnce(
      report([row(), row({ line: 3, amount: 'oops', amountMinor: null, errors: ['Amount "oops" is not an amount in pounds.'] })]) as never,
    );
    renderPage();
    await userEvent.upload(await screen.findByLabelText('Import expenses from a CSV file'), csvFile('x'));
    const preview = await screen.findByRole('region', { name: 'Import preview' });
    expect(within(preview).getByText(/1 line has problems/)).toBeTruthy();
    expect(within(preview).getByText('Amount "oops" is not an amount in pounds.')).toBeTruthy();
    expect((within(preview).getByRole('button', { name: 'Import 2 expenses' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a file-level problem (wrong headers) blocks the import too', async () => {
    post.mockResolvedValueOnce(report([], { fileErrors: ['The first line must be exactly these columns, in this order: …'] }) as never);
    renderPage();
    await userEvent.upload(await screen.findByLabelText('Import expenses from a CSV file'), csvFile('x'));
    const preview = await screen.findByRole('region', { name: 'Import preview' });
    expect(within(preview).getByRole('alert').textContent).toMatch(/exactly these columns/);
    expect((within(preview).getByRole('button', { name: /Import/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('possible duplicates must be confirmed before Import, and the confirmation is sent', async () => {
    post.mockResolvedValueOnce(report([row({ warnings: ['An expense already recorded on 2026-10-01 …'] })]) as never);
    renderPage();
    await userEvent.upload(await screen.findByLabelText('Import expenses from a CSV file'), csvFile('x'));
    const preview = await screen.findByRole('region', { name: 'Import preview' });
    expect(within(preview).getByText(/Possible duplicate: An expense already recorded/)).toBeTruthy();
    const importButton = within(preview).getByRole('button', { name: 'Import 1 expense' }) as HTMLButtonElement;
    expect(importButton.disabled).toBe(true);

    await userEvent.click(within(preview).getByRole('checkbox'));
    expect(importButton.disabled).toBe(false);
    post.mockResolvedValueOnce({ imported: 1, totalMinor: 10000 } as never);
    await userEvent.click(importButton);
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith('/admin/finance/expenses/import', { csv: 'x', confirmDuplicates: true }),
    );
  });

  it('when the server finds a new duplicate at Import, nothing is imported and the fresh report needs confirming', async () => {
    post.mockResolvedValueOnce(report([row()]) as never);
    renderPage();
    await userEvent.upload(await screen.findByLabelText('Import expenses from a CSV file'), csvFile('x'));
    const preview = await screen.findByRole('region', { name: 'Import preview' });
    const fresh = report([row({ warnings: ['An expense already recorded on 2026-10-01 …'] })]);
    post.mockRejectedValueOnce(
      new AdminApiError(409, 'refused', { error: { code: 'EXPENSE_IMPORT_DUPLICATES', message: 'm', details: fresh } }),
    );
    await userEvent.click(within(preview).getByRole('button', { name: 'Import 1 expense' }));
    expect(await screen.findByText(/Nothing was imported: the file was checked again/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Import 1 expense' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Cancel closes the preview without writing anything', async () => {
    post.mockResolvedValueOnce(report([row()]) as never);
    renderPage();
    await userEvent.upload(await screen.findByLabelText('Import expenses from a CSV file'), csvFile('x'));
    const preview = await screen.findByRole('region', { name: 'Import preview' });
    await userEvent.click(within(preview).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('region', { name: 'Import preview' })).toBeNull();
    expect(post).toHaveBeenCalledTimes(1); // the preview only
    expect((screen.getByLabelText('Import expenses from a CSV file') as HTMLInputElement).value).toBe('');
  });
});

describe('CSV template and export', () => {
  it('the template has exactly the import columns and an example using a real category', async () => {
    renderPage();
    await screen.findByLabelText('Date');
    await waitFor(() => expect(screen.getAllByText('Ingredients').length).toBeGreaterThan(0));
    await userEvent.click(screen.getByRole('button', { name: 'Download template' }));
    const [filename, contents] = download.mock.calls[0]!;
    expect(filename).toBe('fokak-expenses-template.csv');
    const table = parseCsv(contents)!;
    expect(table[0]).toEqual([...EXPENSE_CSV_COLUMNS, ...EXPENSE_CSV_OPTIONAL_COLUMNS]);
    expect(table[1]![3]).toBe('Ingredients');
    expect(table[1]!.slice(-2)).toEqual(['pot', 'pot']);
  });

  it('exports every expense with its ID, the Cairo date, pounds, notes, and formula-looking text neutralised', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Export all expenses (CSV)' }));
    await waitFor(() => expect(download).toHaveBeenCalled());
    // Fetched unfiltered, whatever the category filter shows.
    expect(get).toHaveBeenCalledWith('/admin/finance/expenses');
    const [filename, contents] = download.mock.calls[0]!;
    expect(filename).toBe(`fokak-expenses-${isoShopDate(new Date())}.csv`);
    expect(contents.startsWith('﻿')).toBe(true);
    const table = parseCsv(contents)!;
    expect(table[0]).toEqual([...EXPENSE_EXPORT_COLUMNS]);
    expect(table[1]).toEqual([
      EXPENSE.id,
      '2026-10-27',
      "'=HYPERLINK(\"x\")",
      'Flour, 25kg',
      'Ingredients',
      '1250.50',
      'CASH',
      'yes',
      'ملاحظة\nsecond line',
      'partner',
      'Omar',
      '',
      '',
      '2026-10-27 12:15',
    ]);
  });
});

describe('who paid (owner, 2026-11-06)', () => {
  const patch = vi.mocked(adminApiPatch);

  it('the form sends the pot by default, and a partner when one is chosen', async () => {
    post.mockResolvedValue({} as never);
    renderPage();
    await userEvent.type(await screen.findByLabelText('Description'), 'Flour');
    await userEvent.type(screen.getByLabelText('Amount (EGP)'), '392.85');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/admin/finance/expenses', expect.objectContaining({ amountMinor: 39285, paidFrom: 'POT' })),
    );
    expect(post.mock.calls[0]![1]).not.toHaveProperty('paidByPartnerId');

    await waitFor(() => expect(screen.getAllByRole('option', { name: 'Omar (personally)' }).length).toBe(1));
    await userEvent.selectOptions(screen.getByLabelText('Paid by'), OMAR.id);
    await userEvent.type(screen.getByLabelText('Description'), 'Butter');
    await userEvent.type(screen.getByLabelText('Amount (EGP)'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith(
        '/admin/finance/expenses',
        expect.objectContaining({ paidFrom: 'PARTNER', paidByPartnerId: OMAR.id }),
      ),
    );
  });

  it('a row with no payer can have one recorded, after a confirmation; a recorded one shows the name and no control', async () => {
    get.mockImplementation(async (path: string) => {
      if (path.startsWith('/admin/finance/expense-categories')) return { items: [CATEGORY] } as never;
      if (path.startsWith('/admin/finance/expenses')) return { items: [EXPENSE, UNRECORDED] } as never;
      if (path.startsWith('/admin/finance/partner-options')) return { items: [OMAR] } as never;
      throw new Error(`unexpected GET ${path}`);
    });
    patch.mockResolvedValue({} as never);
    renderPage();
    const recorded = (await screen.findByText('Flour, 25kg')).closest('tr')!;
    expect(within(recorded).getByText('Omar')).toBeTruthy();
    expect(within(recorded).queryByRole('button', { name: 'Set' })).toBeNull();

    const blank = screen.getByText('Sugar').closest('tr')!;
    const set = within(blank).getByRole('button', { name: 'Set' }) as HTMLButtonElement;
    expect(set.disabled).toBe(true);
    await waitFor(() => expect(within(blank).getAllByRole('option', { name: 'Omar' }).length).toBe(1));
    await userEvent.selectOptions(within(blank).getByLabelText('Who paid Sugar'), OMAR.id);
    await userEvent.click(set);
    expect(patch).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toMatch(/can't be changed afterwards/);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record who paid' }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith(`/admin/finance/expenses/${UNRECORDED.id}/payer`, {
        paidFrom: 'PARTNER',
        paidByPartnerId: OMAR.id,
      }),
    );
  });
});
