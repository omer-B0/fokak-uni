import { useRef, useState } from 'react';
import {
  EXPENSE_EXPORT_COLUMNS,
  EXPENSE_IMPORT_MAX_ROWS,
  expenseCsvTemplate,
  expensePayerCells,
  formatCsv,
  minorToCsvAmount,
} from '@fokak/shared';
import { AdminApiError, adminApiGet, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { downloadFile } from '../../lib/downloadFile';
import { isoShopDate, isoShopDateTime } from '../../lib/formatDate';
import { formatMoney } from '../../lib/formatMoney';
import { Button, ErrorMessage, Panel, Table, Td, Th, Thead, Tr } from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/Toast';

// EXPENSE CSV (owner, 2026-11-03): the admin is the single record of expenses. Import: pick a file, the SERVER checks
// every line and nothing is written until "Import"; any problem refuses the whole file; a line matching an expense
// already recorded (same Cairo date, amount and supplier) must be confirmed. Export: every expense, voided ones
// included, for refreshing the Google Sheet. The columns live in packages/shared/src/lib/expenseCsv.ts.

export type ImportRow = {
  line: number;
  date: string;
  supplier: string;
  description: string;
  category: string;
  amount: string;
  amountMinor: number | null;
  paymentMethod: string;
  receipt: string;
  notes: string;
  paidFrom: string;
  paidBy: string;
  errors: string[];
  warnings: string[];
};

export type ImportReport = {
  fileErrors: string[];
  rows: ImportRow[];
  invalidRowCount: number;
  duplicateRowCount: number;
  totalMinor: number;
};

type ExportExpense = {
  id: string;
  date: string;
  supplier: string | null;
  description: string;
  categoryId: string;
  amountMinor: number;
  paymentMethod: string;
  hasReceipt: boolean;
  notes: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
  paidFrom: 'POT' | 'PARTNER' | null;
  paidByPartnerId: string | null;
};

// The API refuses a body over 2 MB; a 500-line file is well under it. Checked here so a wrong file (a photo, an .xlsx)
// is turned away before it is read or sent.
const MAX_FILE_BYTES = 2 * 1024 * 1024;

function reportFrom(err: unknown): ImportReport | null {
  if (!(err instanceof AdminApiError)) return null;
  const details = (err.body as { error?: { code?: string; details?: unknown } } | undefined)?.error;
  if (details?.code !== 'EXPENSE_IMPORT_INVALID' && details?.code !== 'EXPENSE_IMPORT_DUPLICATES') return null;
  return details.details as ImportReport;
}

// FileReader, not File.text(): it reads the file as UTF-8 everywhere, older Safari and the test DOM included.
function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsText(file, 'utf-8');
  });
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function ExpenseCsvPanel({
  categories,
  onImported,
}: {
  categories: { id: string; name: string }[] | null;
  onImported: () => Promise<void> | void;
}) {
  const toast = useAdminToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [confirmDuplicates, setConfirmDuplicates] = useState(false);
  const [busy, setBusy] = useState<'checking' | 'importing' | 'exporting' | null>(null);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setFileName(null);
    setCsv(null);
    setReport(null);
    setConfirmDuplicates(false);
    setError(null);
    if (fileInput.current) fileInput.current.value = '';
  }

  function handleTemplate() {
    // The example row is flour, so it names an Ingredients category when one exists (example text only, no rule keys on
    // it); otherwise the first category, so the example is always one the import accepts. Found in the browser check:
    // the first category alphabetically is Equipment, and "Flour 25kg, Equipment" taught the wrong thing.
    const example = categories?.find((c) => c.name.trim().toLowerCase() === 'ingredients') ?? categories?.[0];
    downloadFile('fokak-expenses-template.csv', expenseCsvTemplate(example?.name));
  }

  async function handleExport() {
    setError(null);
    setBusy('exporting');
    try {
      // Fetched fresh and unfiltered: the export is every expense, whatever the page's category filter shows.
      const [{ items }, { items: cats }, { items: partnerList }] = await Promise.all([
        adminApiGet<{ items: ExportExpense[] }>('/admin/finance/expenses'),
        adminApiGet<{ items: { id: string; name: string }[] }>('/admin/finance/expense-categories'),
        adminApiGet<{ items: { id: string; name: string }[] }>('/admin/finance/partner-options'),
      ]);
      const names = new Map(cats.map((c) => [c.id, c.name]));
      const partnerNames = new Map(partnerList.map((p) => [p.id, p.name]));
      const rows = [...items]
        .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
        .map((e) => [
          e.id,
          isoShopDate(e.date),
          e.supplier ?? '',
          e.description,
          names.get(e.categoryId) ?? e.categoryId,
          minorToCsvAmount(e.amountMinor),
          e.paymentMethod,
          e.hasReceipt ? 'yes' : 'no',
          e.notes ?? '',
          ...expensePayerCells(e.paidFrom, e.paidByPartnerId ? (partnerNames.get(e.paidByPartnerId) ?? e.paidByPartnerId) : null),
          e.voidedAt ? isoShopDateTime(e.voidedAt) : '',
          e.voidReason ?? '',
          isoShopDateTime(e.createdAt),
        ]);
      downloadFile(`fokak-expenses-${isoShopDate(new Date())}.csv`, formatCsv([[...EXPENSE_EXPORT_COLUMNS], ...rows]));
      toast.success(`Exported ${plural(items.length, 'expense', 'expenses')}.`);
    } catch {
      setError("Couldn't export the expenses. Nothing was downloaded.");
    } finally {
      setBusy(null);
    }
  }

  async function handleFile(file: File | undefined) {
    setReport(null);
    setConfirmDuplicates(false);
    setError(null);
    if (!file) return reset();
    setFileName(file.name);
    if (file.size > MAX_FILE_BYTES) {
      setCsv(null);
      setError(`That file is ${Math.ceil(file.size / 1024)} KB; an expense file is at most 2 MB (${EXPENSE_IMPORT_MAX_ROWS} lines). Is it a CSV?`);
      return;
    }
    setBusy('checking');
    try {
      const text = await readText(file);
      setCsv(text);
      setReport(await adminApiPost<ImportReport>('/admin/finance/expenses/import/preview', { csv: text }));
    } catch (err) {
      setError(extractErrorMessage(err, "Couldn't check the file. Nothing was imported."));
    } finally {
      setBusy(null);
    }
  }

  async function handleImport() {
    if (!csv || !report) return;
    setError(null);
    setBusy('importing');
    try {
      const result = await adminApiPost<{ imported: number; totalMinor: number }>('/admin/finance/expenses/import', {
        csv,
        confirmDuplicates,
      });
      reset();
      toast.success(`Imported ${plural(result.imported, 'expense', 'expenses')}, ${formatMoney(result.totalMinor, 'en')} in all.`);
      await onImported();
    } catch (err) {
      // The server checked the file again and found something new (an expense recorded since the preview): show its
      // fresh report, and make the admin confirm again.
      const fresh = reportFrom(err);
      if (fresh) {
        setReport(fresh);
        setConfirmDuplicates(false);
        setError('Nothing was imported: the file was checked again and something changed since the preview. See below.');
      } else {
        setError(extractErrorMessage(err, 'Import failed.'));
      }
    } finally {
      setBusy(null);
    }
  }

  const blocked = !!report && (report.fileErrors.length > 0 || report.invalidRowCount > 0);
  const needsConfirm = !!report && report.duplicateRowCount > 0;
  const canImport = !!report && !blocked && report.rows.length > 0 && (!needsConfirm || confirmDuplicates) && busy === null;

  return (
    <Panel className="mb-6">
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label>
          <span className="mb-1 block font-medium">Import expenses from a CSV file</span>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            disabled={busy !== null}
            onChange={(e) => handleFile(e.target.files?.[0])}
            className="text-sm"
          />
        </label>
        <Button variant="secondary" onClick={handleTemplate}>
          Download template
        </Button>
        <Button variant="secondary" onClick={handleExport} disabled={busy !== null}>
          {busy === 'exporting' ? 'Exporting…' : 'Export all expenses (CSV)'}
        </Button>
      </div>
      <p className="mt-2 text-xs text-gray-600">
        Columns: Date (YYYY-MM-DD), Supplier, Description, Category (an existing one), Amount (EGP), Payment method,
        Receipt (yes/no), Notes. Nothing is saved until you press Import, and a file with any problem is not imported at all.
      </p>

      {busy === 'checking' && <p className="mt-3 text-sm text-gray-600">Checking {fileName}…</p>}
      {error && (
        <div className="mt-3">
          <ErrorMessage>{error}</ErrorMessage>
        </div>
      )}

      {report && (
        <section aria-label="Import preview" className="mt-4">
          <h3 className="mb-2 text-sm font-semibold text-gray-800">Preview of {fileName}</h3>
          {report.fileErrors.map((message) => (
            <p key={message} role="alert" className="mb-1 text-sm text-red-700">
              {message}
            </p>
          ))}
          {report.rows.length > 0 && (
            <p className="mb-2 text-sm text-gray-700">
              {plural(report.rows.length, 'expense', 'expenses')}, {formatMoney(report.totalMinor, 'en')} in all
              {report.invalidRowCount > 0 && (
                <span className="font-medium text-red-700">
                  {' '}
                  · {plural(report.invalidRowCount, 'line has', 'lines have')} problems: fix the file and choose it again.
                  Nothing will be imported until every line is right.
                </span>
              )}
              {report.duplicateRowCount > 0 && (
                <span className="font-medium text-amber-800">
                  {' '}
                  · {plural(report.duplicateRowCount, 'line looks', 'lines look')} like an expense already recorded.
                </span>
              )}
            </p>
          )}

          {report.rows.length > 0 && (
            <div className="max-h-[28rem] overflow-auto rounded border">
              <Table>
                <Thead>
                  <tr>
                    <Th>Line</Th>
                    <Th>Date</Th>
                    <Th>Supplier</Th>
                    <Th>Description</Th>
                    <Th>Category</Th>
                    <Th align="right">Amount</Th>
                    <Th>Method</Th>
                    <Th>Receipt</Th>
                    <Th>Notes</Th>
                    <Th>Paid by</Th>
                    <Th>Check</Th>
                  </tr>
                </Thead>
                <tbody>
                  {report.rows.map((row) => (
                    <Tr key={row.line}>
                      <Td>{row.line}</Td>
                      <Td>{row.date}</Td>
                      <Td>{row.supplier || '—'}</Td>
                      <Td>{row.description}</Td>
                      <Td>{row.category}</Td>
                      <Td align="right">{row.amountMinor !== null ? formatMoney(row.amountMinor, 'en') : row.amount}</Td>
                      <Td>{row.paymentMethod}</Td>
                      <Td>{row.receipt}</Td>
                      <Td>{row.notes}</Td>
                      <Td>{row.paidBy || row.paidFrom || '—'}</Td>
                      <Td>
                        {row.errors.length === 0 && row.warnings.length === 0 && <span className="text-green-700">OK</span>}
                        {row.errors.map((message) => (
                          <span key={message} data-row-error className="block text-red-700">
                            {message}
                          </span>
                        ))}
                        {row.warnings.map((message) => (
                          <span key={message} data-row-warning className="block text-amber-800">
                            Possible duplicate: {message}
                          </span>
                        ))}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}

          {needsConfirm && !blocked && (
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={confirmDuplicates} onChange={(e) => setConfirmDuplicates(e.target.checked)} />
              <span>
                I've checked the {plural(report.duplicateRowCount, 'possible duplicate', 'possible duplicates')}; import
                them anyway.
              </span>
            </label>
          )}

          <div className="mt-3 flex gap-2">
            <Button onClick={handleImport} disabled={!canImport}>
              {busy === 'importing' ? 'Importing…' : `Import ${plural(report.rows.length, 'expense', 'expenses')}`}
            </Button>
            <Button variant="secondary" onClick={reset} disabled={busy === 'importing'}>
              Cancel
            </Button>
          </div>
        </section>
      )}
    </Panel>
  );
}
