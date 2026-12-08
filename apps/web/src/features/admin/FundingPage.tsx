import { useEffect, useState } from 'react';
import { adminApiGet, adminApiPatch, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { formatMoney } from '../../lib/formatMoney';
import {
  Button,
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
import { useConfirm } from '../../components/admin/ConfirmDialog';
import { useAdminToast } from '../../components/admin/Toast';
import { formatDate, isoShopDate } from '../../lib/formatDate';

// What a new entry can be (owner, 2026-11-06). REIMBURSEMENT is gone from the form: money paid back to a partner is
// recorded on Finance → Partners. A LOAN from a partner is money owed back to them, not capital.
const FUNDING_TYPES = ['FOUNDER_CONTRIBUTION', 'SHAREHOLDER_CONTRIBUTION', 'LOAN', 'OTHER'] as const;
type NewFundingType = (typeof FUNDING_TYPES)[number];
// An old row can still read REIMBURSEMENT (none exist in production).
type FundingType = NewFundingType | 'REIMBURSEMENT';
type PartnerOption = { id: string; name: string; isActive: boolean };

type FundingEntry = {
  id: string;
  date: string;
  amountMinor: number;
  source: string;
  fundingType: FundingType;
  notes: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  partnerId: string | null;
};

export default function FundingPage() {
  const confirm = useConfirm();
  const toast = useAdminToast();
  const [entries, setEntries] = useState<FundingEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState('');
  const [fundingType, setFundingType] = useState<NewFundingType>('FOUNDER_CONTRIBUTION');
  // Date (owner, 2026-11-06): Cairo today by default, editable, never the future — the form used to send the moment of
  // typing, so a contribution from last month could not be dated on its own day.
  const [date, setDate] = useState(() => isoShopDate(new Date()));
  const [partnerId, setPartnerId] = useState('');
  const [partners, setPartners] = useState<PartnerOption[]>([]);
  const [notes, setNotes] = useState('');
  const [voidReasons, setVoidReasons] = useState<Record<string, string>>({});
  const [partnerChoices, setPartnerChoices] = useState<Record<string, string>>({});

  async function load() {
    try {
      const data = await adminApiGet<{ items: FundingEntry[] }>('/admin/finance/funding');
      setEntries(data.items);
    } catch {
      setError("Couldn't load funding entries.");
    }
  }

  useEffect(() => {
    load();
    adminApiGet<{ items: PartnerOption[] }>('/admin/finance/partner-options')
      .then((data) => setPartners(data.items))
      .catch(() => setError("Couldn't load the partners."));
  }, []);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/finance/funding', {
        date,
        amountMinor: Math.round(Number(amount) * 100),
        source,
        fundingType,
        notes: notes || undefined,
        partnerId: partnerId || undefined,
      });
      setAmount('');
      setSource('');
      setNotes('');
      await load();
      toast.success('Funding entry recorded.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to add funding entry.'));
    }
  }

  // Whose money an entry was can be recorded ONCE on an entry that has none, and never changed afterwards (the API
  // refuses a second) — the funding twin of "Paid by" on Expenses (owner, 2026-11-08).
  async function handleSetPartner(entry: FundingEntry) {
    const choice = partnerChoices[entry.id];
    if (!choice) return;
    const name = partners.find((p) => p.id === choice)?.name ?? 'this partner';
    const ok = await confirm({
      title: `${name}'s money?`,
      description: `${formatMoney(entry.amountMinor, 'en')} — ${entry.source}. This can't be changed afterwards: a mistake means voiding the entry and entering it again.`,
      confirmLabel: 'Record whose money',
    });
    if (!ok) return;
    setError(null);
    try {
      await adminApiPatch(`/admin/finance/funding/${entry.id}/partner`, { partnerId: choice });
      setPartnerChoices((prev) => ({ ...prev, [entry.id]: '' }));
      await load();
      toast.success("Recorded whose money it was.");
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to record whose money it was."));
    }
  }

  async function handleVoid(entry: FundingEntry) {
    const reason = voidReasons[entry.id]?.trim();
    if (!reason) return;
    const ok = await confirm({
      title: `Void this ${formatMoney(entry.amountMinor, 'en')} funding entry?`,
      description: 'This cannot be undone. The entry stays visible, marked voided.',
      confirmLabel: 'Void entry',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminApiPost(`/admin/finance/funding/${entry.id}/void`, { reason });
      await load();
      toast.success('Funding entry voided.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to void this entry.'));
    }
  }

  return (
    <div>
      <PageHeader title="Funding" />

      <Panel className="mb-6">
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Date</span>
            <input
              required
              type="date"
              max={isoShopDate(new Date())}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Amount (EGP)</span>
            <input
              required
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-28 rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Source</span>
            <input required value={source} onChange={(e) => setSource(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Partner</span>
            <select value={partnerId} onChange={(e) => setPartnerId(e.target.value)} className="rounded border px-2 py-1">
              <option value="">— none —</option>
              {partners
                .filter((p) => p.isActive)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block font-medium">Type</span>
            <select
              value={fundingType}
              onChange={(e) => setFundingType(e.target.value as NewFundingType)}
              className="rounded border px-2 py-1"
            >
              {FUNDING_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-1">
            <span className="mb-1 block font-medium">Notes</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded border px-2 py-1" />
          </label>
          <FieldButton type="submit">Add funding</FieldButton>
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
                <Th>Source</Th>
                <Th>Partner</Th>
                <Th>Type</Th>
                <Th align="right">Amount</Th>
                <Th>Notes</Th>
                <Th align="right"> </Th>
              </tr>
            </Thead>
            <tbody>
              {entries.map((entry) => (
                <Tr key={entry.id} muted={!!entry.voidedAt}>
                  <Td className={entry.voidedAt ? 'line-through' : ''}>{formatDate(entry.date)}</Td>
                  <Td className={entry.voidedAt ? 'line-through' : ''}>{entry.source}</Td>
                  <Td className={entry.voidedAt ? 'line-through' : ''}>
                    {entry.partnerId !== null && (partners.find((p) => p.id === entry.partnerId)?.name ?? '—')}
                    {entry.partnerId === null &&
                      (entry.voidedAt ? (
                        '—'
                      ) : (
                        <span className="flex items-center gap-1">
                          <select
                            aria-label={`Whose money: ${entry.source}`}
                            value={partnerChoices[entry.id] ?? ''}
                            onChange={(e) => setPartnerChoices((prev) => ({ ...prev, [entry.id]: e.target.value }))}
                            className="rounded border px-1 py-0.5 text-xs"
                          >
                            <option value="">Not recorded</option>
                            {partners
                              .filter((p) => p.isActive)
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                          </select>
                          <Button
                            variant="secondary"
                            className="!px-2 !py-1 !text-xs"
                            disabled={!partnerChoices[entry.id]}
                            onClick={() => handleSetPartner(entry)}
                          >
                            Set
                          </Button>
                        </span>
                      ))}
                  </Td>
                  <Td className={entry.voidedAt ? 'line-through' : ''}>{entry.fundingType}</Td>
                  <Td align="right" className={entry.voidedAt ? 'line-through' : ''}>
                    {formatMoney(entry.amountMinor, 'en')}
                  </Td>
                  <Td className={entry.voidedAt ? 'line-through' : ''}>{entry.notes ?? '—'}</Td>
                  <Td align="right">
                    {entry.voidedAt ? (
                      <span className="text-xs">Voided: {entry.voidReason}</span>
                    ) : (
                      <span className="flex items-center justify-end gap-1">
                        <input
                          placeholder="Void reason"
                          value={voidReasons[entry.id] ?? ''}
                          onChange={(e) => setVoidReasons((prev) => ({ ...prev, [entry.id]: e.target.value }))}
                          className="w-32 rounded border px-1 py-0.5 text-xs"
                        />
                        <Button
                          variant="danger"
                          className="!px-2 !py-1 !text-xs"
                          disabled={!voidReasons[entry.id]?.trim()}
                          onClick={() => handleVoid(entry)}
                        >
                          Void
                        </Button>
                      </span>
                    )}
                  </Td>
                </Tr>
              ))}
              {entries.length === 0 && <TableEmptyRow colSpan={7}>No funding entries yet.</TableEmptyRow>}
            </tbody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
