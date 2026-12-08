import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApiGet, adminApiPatch, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { formatMoney } from '../../lib/formatMoney';
import {
  Badge,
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
  activeTone,
} from '../../components/admin/AdminUI';
import { useConfirm } from '../../components/admin/ConfirmDialog';
import { useAdminToast } from '../../components/admin/Toast';
import { formatDate, isoShopDate } from '../../lib/formatDate';
import { useAdminAuth } from '../../stores/adminAuth';

// FINANCE → PARTNERS (owner, 2026-11-06), OWNER only. How much cash the business holds, and what it owes each partner.
// Two figures per partner that are NEVER added together: capital (what they put in, not a loan) and balance (what they
// fronted or lent, less what was paid back). A balance is always said in words — a minus sign alone carries nothing.
// The table leads with what each partner is OWED (owner, 2026-11-20); capital is a separate line below it, so the page
// does not read as a comparison of who funded the business.

const PAYMENT_METHODS = ['CASH', 'INSTAPAY', 'BANK_TRANSFER', 'CARD', 'WALLET', 'OTHER'] as const;
type PaymentMethod = (typeof PAYMENT_METHODS)[number];

type Partner = { id: string; name: string; isActive: boolean; createdAt: string };
type PartnerBalance = {
  id: string;
  name: string;
  isActive: boolean;
  capitalMinor: number;
  frontedMinor: number;
  loanMinor: number;
  reimbursedMinor: number;
  balanceMinor: number;
};
type Balances = {
  pot: { balanceMinor: number; fundingMinor: number; collectedMinor: number; paidFromPotMinor: number; reimbursedMinor: number };
  unrecordedPayer: { count: number; totalMinor: number };
  unattributedFundingMinor: number;
  partners: PartnerBalance[];
};
type Reimbursement = {
  id: string;
  partnerId: string;
  date: string;
  amountMinor: number;
  paymentMethod: PaymentMethod;
  notes: string | null;
  voidedAt: string | null;
  voidReason: string | null;
};

const egp = (minor: number) => formatMoney(minor, 'en');

/** A partner's balance in words: who owes whom, never a bare minus sign. */
export function balanceInWords(balanceMinor: number, name: string): { text: string; tone: 'owed' | 'owes' | 'settled' } {
  if (balanceMinor > 0) return { text: `Business owes ${name} ${egp(balanceMinor)}`, tone: 'owed' };
  if (balanceMinor < 0) return { text: `Owes the business ${egp(-balanceMinor)}`, tone: 'owes' };
  return { text: 'Settled', tone: 'settled' };
}

export default function PartnersPage() {
  const { state } = useAdminAuth();
  const isOwner = state.status === 'authenticated' && state.admin.role === 'OWNER';

  const confirm = useConfirm();
  const toast = useAdminToast();
  const [balances, setBalances] = useState<Balances | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [reimbursements, setReimbursements] = useState<Reimbursement[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [partnerId, setPartnerId] = useState('');
  const [date, setDate] = useState(() => isoShopDate(new Date()));
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [notes, setNotes] = useState('');
  const [newPartnerName, setNewPartnerName] = useState('');
  const [voidReasons, setVoidReasons] = useState<Record<string, string>>({});

  async function load() {
    try {
      const [b, p, r] = await Promise.all([
        adminApiGet<Balances>('/admin/finance/partners/balances'),
        adminApiGet<{ items: Partner[] }>('/admin/finance/partners'),
        adminApiGet<{ items: Reimbursement[] }>('/admin/finance/reimbursements'),
      ]);
      setBalances(b);
      setPartners(p.items);
      setReimbursements(r.items);
      setPartnerId((current) => current || p.items.find((x) => x.isActive)?.id || '');
    } catch (err) {
      setError(extractErrorMessage(err, "Couldn't load the partners."));
    }
  }

  useEffect(() => {
    if (isOwner) load();
  }, [isOwner]);

  if (!isOwner) {
    return (
      <div>
        <PageHeader title="Partners" />
        <ErrorMessage>Only an owner can see partner balances.</ErrorMessage>
      </div>
    );
  }

  const activePartners = partners.filter((p) => p.isActive);
  // Lent is part of the balance: its column is hidden only while it is zero for EVERY partner, so the balance never has
  // an invisible component. Capital is never part of the balance.
  const showLent = !!balances?.partners.some((p) => p.loanMinor !== 0);
  const nameOf = (id: string) => partners.find((p) => p.id === id)?.name ?? 'Unknown partner';

  async function handleReimburse(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const amountMinor = Math.round(Number(amount) * 100);
    const ok = await confirm({
      title: `Record ${egp(amountMinor)} paid back to ${nameOf(partnerId)}?`,
      description: 'It comes out of the pot and lowers what the business owes them. A mistake is voided, not edited.',
      confirmLabel: 'Record reimbursement',
    });
    if (!ok) return;
    try {
      await adminApiPost('/admin/finance/reimbursements', {
        partnerId,
        date,
        amountMinor,
        paymentMethod,
        notes: notes.trim() || undefined,
      });
      setAmount('');
      setNotes('');
      await load();
      toast.success('Reimbursement recorded.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record the reimbursement.'));
    }
  }

  async function handleVoid(row: Reimbursement) {
    const reason = voidReasons[row.id]?.trim();
    if (!reason) return;
    const ok = await confirm({
      title: `Void this ${egp(row.amountMinor)} reimbursement?`,
      description: 'This cannot be undone. It stays visible, marked voided, and no longer counts.',
      confirmLabel: 'Void reimbursement',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminApiPost(`/admin/finance/reimbursements/${row.id}/void`, { reason });
      await load();
      toast.success('Reimbursement voided.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to void this reimbursement.'));
    }
  }

  async function handleAddPartner(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/finance/partners', { name: newPartnerName });
      setNewPartnerName('');
      await load();
      toast.success('Partner added.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to add the partner.'));
    }
  }

  async function togglePartner(partner: Partner) {
    const ok = await confirm(
      partner.isActive
        ? {
            title: `Deactivate ${partner.name}?`,
            description: 'They are no longer offered on new expenses, funding or reimbursements. Their history and balance stay.',
            confirmLabel: 'Deactivate',
            tone: 'danger',
          }
        : { title: `Activate ${partner.name}?`, description: 'They are offered on new entries again.', confirmLabel: 'Activate' },
    );
    if (!ok) return;
    try {
      await adminApiPatch(`/admin/finance/partners/${partner.id}`, { isActive: !partner.isActive });
      await load();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update the partner.'));
    }
  }

  return (
    <div>
      <PageHeader title="Partners" description="How much cash the business holds, and what it owes each partner." />

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {!balances && !error && <LoadingState />}

      {balances && (
        <>
          <Panel className="mb-6">
            <div className="text-sm text-gray-500">Cash in the pot (Book cash)</div>
            <div className="mt-1 text-2xl font-semibold text-fokak-navy" data-testid="pot-balance">
              {egp(balances.pot.balanceMinor)}
            </div>
            <div className="mt-1 text-xs text-gray-500">
              Funding {egp(balances.pot.fundingMinor)} + collected {egp(balances.pot.collectedMinor)} − paid from the pot{' '}
              {egp(balances.pot.paidFromPotMinor)} − reimbursed {egp(balances.pot.reimbursedMinor)}
            </div>
            {balances.unrecordedPayer.count > 0 && (
              <p role="status" className="mt-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {balances.unrecordedPayer.count} {balances.unrecordedPayer.count === 1 ? 'expense' : 'expenses'} (
                {egp(balances.unrecordedPayer.totalMinor)}) {balances.unrecordedPayer.count === 1 ? 'has' : 'have'} no payer
                recorded — counted as paid from the pot until classified.{' '}
                <Link to="/admin/finance/expenses" className="underline">
                  Record who paid on Expenses
                </Link>
                .
              </p>
            )}
          </Panel>

          <Panel className="mb-6 p-0">
            <Table>
              <Thead>
                <tr>
                  <Th>Partner</Th>
                  <Th>Balance</Th>
                  <Th align="right">Paid from own pocket</Th>
                  {showLent && <Th align="right">Lent</Th>}
                  <Th align="right">Paid back</Th>
                </tr>
              </Thead>
              <tbody>
                {balances.partners.map((p) => {
                  const words = balanceInWords(p.balanceMinor, p.name);
                  return (
                    <Tr key={p.id} muted={!p.isActive}>
                      <Td className="font-medium">
                        {p.name}
                        {!p.isActive && <span className="ms-1 text-xs text-gray-500">(inactive)</span>}
                      </Td>
                      <Td>
                        <span
                          data-balance-tone={words.tone}
                          className={words.tone === 'owes' ? 'font-medium text-red-700' : words.tone === 'owed' ? 'font-medium' : 'text-gray-600'}
                        >
                          {words.text}
                        </span>
                      </Td>
                      <Td align="right">{egp(p.frontedMinor)}</Td>
                      {showLent && <Td align="right">{egp(p.loanMinor)}</Td>}
                      <Td align="right">{egp(p.reimbursedMinor)}</Td>
                    </Tr>
                  );
                })}
                {balances.partners.length === 0 && (
                  <TableEmptyRow colSpan={showLent ? 5 : 4}>No partners yet — add them under Manage partners below.</TableEmptyRow>
                )}
              </tbody>
            </Table>
            <p className="px-4 py-2 text-xs text-gray-500">
              Balance = paid from own pocket{showLent ? ' + lent' : ''} − paid back.
            </p>
          </Panel>

          {(balances.partners.length > 0 || balances.unattributedFundingMinor > 0) && (
            // Capital is NOT part of the balance and is not owed back, so it sits outside the table, on its own line.
            // EVERY partner is listed, always, zero included (owner, 2026-11-23): a partner whose funding is all
            // unattributed must not vanish, which would read as "contributed nothing". The unattributed-funding note
            // lives HERE only — the pot total is right; these per-partner figures are the incomplete ones.
            <p className="mb-6 text-sm text-gray-600" data-testid="partner-capital">
              {balances.partners.length > 0 && (
                <>
                  Capital contributed (not owed back):{' '}
                  {balances.partners.map((p, i) => (
                    <span key={p.id}>
                      {i > 0 && ' · '}
                      {p.name} {egp(p.capitalMinor)}
                    </span>
                  ))}
                  .
                </>
              )}
              {balances.unattributedFundingMinor > 0 && (
                <>
                  {balances.partners.length > 0 && ' '}
                  {egp(balances.unattributedFundingMinor)} of funding is not attributed to a partner (in the pot, not in anyone's
                  capital).
                </>
              )}
            </p>
          )}
        </>
      )}

      <Panel className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-700">Record a reimbursement</h2>
        <form onSubmit={handleReimburse} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Partner</span>
            <select required value={partnerId} onChange={(e) => setPartnerId(e.target.value)} className="rounded border px-2 py-1">
              {activePartners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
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
            <span className="mb-1 block font-medium">Payment method</span>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="rounded border px-2 py-1"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block font-medium">Note</span>
            <input value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} className="w-48 rounded border px-2 py-1" />
          </label>
          <FieldButton type="submit" disabled={!partnerId}>
            Record reimbursement
          </FieldButton>
        </form>
      </Panel>

      {reimbursements && (
        <Panel className="mb-6 p-0">
          <Table>
            <Thead>
              <tr>
                <Th>Date</Th>
                <Th>Paid back to</Th>
                <Th align="right">Amount</Th>
                <Th>Method</Th>
                <Th>Note</Th>
                <Th align="right"> </Th>
              </tr>
            </Thead>
            <tbody>
              {reimbursements.map((row) => (
                <Tr key={row.id} muted={!!row.voidedAt}>
                  <Td className={row.voidedAt ? 'line-through' : ''}>{formatDate(row.date)}</Td>
                  <Td className={row.voidedAt ? 'line-through' : ''}>{nameOf(row.partnerId)}</Td>
                  <Td align="right" className={row.voidedAt ? 'line-through' : ''}>
                    {egp(row.amountMinor)}
                  </Td>
                  <Td className={row.voidedAt ? 'line-through' : ''}>{row.paymentMethod}</Td>
                  <Td className={row.voidedAt ? 'line-through' : ''}>{row.notes ?? '—'}</Td>
                  <Td align="right">
                    {row.voidedAt ? (
                      <span className="text-xs">Voided: {row.voidReason}</span>
                    ) : (
                      <span className="flex items-center justify-end gap-1">
                        <input
                          placeholder="Void reason"
                          value={voidReasons[row.id] ?? ''}
                          onChange={(e) => setVoidReasons((prev) => ({ ...prev, [row.id]: e.target.value }))}
                          className="w-32 rounded border px-1 py-0.5 text-xs"
                        />
                        <Button
                          variant="danger"
                          className="!px-2 !py-1 !text-xs"
                          disabled={!voidReasons[row.id]?.trim()}
                          onClick={() => handleVoid(row)}
                        >
                          Void
                        </Button>
                      </span>
                    )}
                  </Td>
                </Tr>
              ))}
              {reimbursements.length === 0 && <TableEmptyRow colSpan={6}>No reimbursements yet.</TableEmptyRow>}
            </tbody>
          </Table>
        </Panel>
      )}

      <Panel>
        <details>
          <summary className="cursor-pointer text-sm font-medium text-gray-700">Manage partners</summary>
          <form onSubmit={handleAddPartner} className="mt-3 flex items-end gap-2 text-sm">
            <label>
              <span className="mb-1 block font-medium">New partner name</span>
              <input
                required
                maxLength={100}
                value={newPartnerName}
                onChange={(e) => setNewPartnerName(e.target.value)}
                className="rounded border px-2 py-1"
              />
            </label>
            <FieldButton type="submit" variant="secondary">
              Add partner
            </FieldButton>
          </form>
          <ul className="mt-3 space-y-1 text-sm">
            {partners.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <span>{p.name}</span>
                <Badge tone={activeTone(p.isActive)}>{p.isActive ? 'Active' : 'Inactive'}</Badge>
                <Button variant="ghost" className="!text-xs" onClick={() => togglePartner(p)}>
                  {p.isActive ? 'Deactivate' : 'Activate'}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      </Panel>
    </div>
  );
}
