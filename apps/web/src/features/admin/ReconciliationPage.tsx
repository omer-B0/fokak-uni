import { useEffect, useState } from 'react';
import { adminApiGet, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { formatMoney } from '../../lib/formatMoney';
import {
  FieldButton,
  ErrorMessage,
  LoadingState,
  PageHeader,
  Panel,
  Table,
  TableEmptyRow,
  Td,
  Th,
  Thead,
  Tr,
} from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/Toast';
import { formatDateTimeSeconds } from '../../lib/formatDate';

type Reconciliation = {
  id: string;
  date: string;
  bookCashMinor: number;
  physicalCashMinor: number;
  differenceMinor: number;
  note: string | null;
};

export default function ReconciliationPage() {
  const toast = useAdminToast();
  const [entries, setEntries] = useState<Reconciliation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [physicalCash, setPhysicalCash] = useState('');
  const [note, setNote] = useState('');

  async function load() {
    try {
      const data = await adminApiGet<{ items: Reconciliation[] }>('/admin/finance/reconciliations');
      setEntries(data.items);
    } catch {
      setError("Couldn't load reconciliation history.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/finance/reconciliations', {
        date: new Date().toISOString(),
        physicalCashMinor: Math.round(Number(physicalCash) * 100),
        note: note || undefined,
      });
      setPhysicalCash('');
      setNote('');
      await load();
      toast.success('Reconciliation recorded.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record reconciliation.'));
    }
  }

  return (
    <div>
      <PageHeader
        title="Reconciliation"
        description="Book cash (funding + collections − expenses) is computed automatically. Enter a physical cash count to see the difference — never typed in manually."
      />

      <Panel className="mb-6">
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Physical cash count (EGP)</span>
            <input
              required
              type="number"
              step="0.01"
              min="0"
              value={physicalCash}
              onChange={(e) => setPhysicalCash(e.target.value)}
              className="w-32 rounded border px-2 py-1"
            />
          </label>
          <label className="flex-1">
            <span className="mb-1 block font-medium">Note</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} className="w-full rounded border px-2 py-1" />
          </label>
          <FieldButton type="submit">Record count</FieldButton>
        </form>
      </Panel>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {entries === null && !error && <LoadingState />}

      {entries && (
        <Panel className="p-0">
          <Table>
            <Thead>
              <tr>
                <Th>Date</Th>
                <Th align="right">Book cash</Th>
                <Th align="right">Physical cash</Th>
                <Th align="right">Difference</Th>
                <Th>Note</Th>
              </tr>
            </Thead>
            <tbody>
              {entries.map((entry) => (
                <Tr key={entry.id}>
                  <Td>{formatDateTimeSeconds(entry.date)}</Td>
                  <Td align="right">{formatMoney(entry.bookCashMinor, 'en')}</Td>
                  <Td align="right">{formatMoney(entry.physicalCashMinor, 'en')}</Td>
                  <Td align="right" className={`font-semibold ${entry.differenceMinor !== 0 ? 'text-red-700' : ''}`}>
                    {formatMoney(entry.differenceMinor, 'en')}
                  </Td>
                  <Td>{entry.note ?? '—'}</Td>
                </Tr>
              ))}
              {entries.length === 0 && <TableEmptyRow colSpan={5}>No reconciliation entries yet.</TableEmptyRow>}
            </tbody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
