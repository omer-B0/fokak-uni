import { useEffect, useState } from 'react';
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
} from '../../components/admin/AdminUI';
import { useConfirm } from '../../components/admin/ConfirmDialog';
import { useAdminToast } from '../../components/admin/Toast';
import { formatDate, isoShopDate } from '../../lib/formatDate';
import { ExpenseCsvPanel } from './ExpenseCsvPanel';

const PAYMENT_METHODS = ['CASH', 'INSTAPAY', 'BANK_TRANSFER', 'CARD', 'WALLET', 'OTHER'] as const;
type PaymentMethod = (typeof PAYMENT_METHODS)[number];

type ExpenseCategory = { id: string; name: string; isEquipment: boolean; isActive: boolean };
type PartnerOption = { id: string; name: string; isActive: boolean };

// The Paid by choice (owner, 2026-11-06): the pot, a partner's id, or not recorded.
const POT = 'POT';
const NOT_RECORDED = '';
function payerBody(choice: string): { paidFrom?: 'POT' | 'PARTNER'; paidByPartnerId?: string } {
  if (choice === NOT_RECORDED) return {};
  if (choice === POT) return { paidFrom: 'POT' };
  return { paidFrom: 'PARTNER', paidByPartnerId: choice };
}

type Expense = {
  id: string;
  date: string;
  supplier: string | null;
  description: string;
  categoryId: string;
  amountMinor: number;
  paymentMethod: PaymentMethod;
  hasReceipt: boolean;
  notes: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  paidFrom: 'POT' | 'PARTNER' | null;
  paidByPartnerId: string | null;
};

export default function ExpensesPage() {
  const confirm = useConfirm();
  const toast = useAdminToast();
  const [categories, setCategories] = useState<ExpenseCategory[] | null>(null);
  const [expenses, setExpenses] = useState<Expense[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Date (owner, 2026-11-03): defaults to today in Cairo and stays editable, so a receipt from another day is entered on
  // its own day. It is kept after "Add expense", so several receipts from one day go in without retyping it.
  const [date, setDate] = useState(() => isoShopDate(new Date()));
  const [supplier, setSupplier] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [hasReceipt, setHasReceipt] = useState(false);
  const [notes, setNotes] = useState('');
  // Who paid: the pot unless someone says otherwise. Kept after "Add expense", like the date.
  const [paidBy, setPaidBy] = useState(POT);
  const [partners, setPartners] = useState<PartnerOption[]>([]);
  const [payerChoices, setPayerChoices] = useState<Record<string, string>>({});

  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [voidReasons, setVoidReasons] = useState<Record<string, string>>({});

  async function loadCategories() {
    try {
      const data = await adminApiGet<{ items: ExpenseCategory[] }>('/admin/finance/expense-categories');
      setCategories(data.items);
      if (!categoryId && data.items.length > 0) setCategoryId(data.items[0]!.id);
    } catch {
      setError("Couldn't load expense categories.");
    }
  }

  async function loadExpenses() {
    try {
      const params = new URLSearchParams();
      if (categoryFilter) params.set('categoryId', categoryFilter);
      const query = params.toString();
      const data = await adminApiGet<{ items: Expense[] }>(`/admin/finance/expenses${query ? `?${query}` : ''}`);
      setExpenses(data.items);
    } catch {
      setError("Couldn't load expenses.");
    }
  }

  async function loadPartners() {
    try {
      const data = await adminApiGet<{ items: PartnerOption[] }>('/admin/finance/partner-options');
      setPartners(data.items);
    } catch {
      setError("Couldn't load the partners.");
    }
  }

  useEffect(() => {
    loadCategories();
    loadPartners();
  }, []);

  useEffect(() => {
    loadExpenses();
  }, [categoryFilter]);

  async function handleCreateCategory(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/finance/expense-categories', { name: newCategoryName });
      setNewCategoryName('');
      await loadCategories();
      toast.success('Category added.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to add expense category.'));
    }
  }

  async function handleCreateExpense(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/finance/expenses', {
        date,
        supplier: supplier || undefined,
        description,
        categoryId,
        amountMinor: Math.round(Number(amount) * 100),
        paymentMethod,
        hasReceipt,
        notes: notes.trim() || undefined,
        ...payerBody(paidBy),
      });
      setSupplier('');
      setDescription('');
      setAmount('');
      setHasReceipt(false);
      setNotes('');
      await loadExpenses();
      toast.success('Expense recorded.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to add expense.'));
    }
  }

  async function handleVoid(expense: Expense) {
    const reason = voidReasons[expense.id]?.trim();
    if (!reason) return;
    const ok = await confirm({
      title: `Void this ${formatMoney(expense.amountMinor, 'en')} expense?`,
      description: 'This cannot be undone. The expense stays visible, marked voided.',
      confirmLabel: 'Void expense',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminApiPost(`/admin/finance/expenses/${expense.id}/void`, { reason });
      await loadExpenses();
      toast.success('Expense voided.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to void this expense.'));
    }
  }

  // Who paid can be recorded ONCE on an expense that has none, and never changed afterwards (the API refuses a second).
  async function handleSetPayer(expense: Expense) {
    const choice = payerChoices[expense.id];
    if (!choice) return;
    const who = choice === POT ? 'the business pot' : partnerName(choice);
    const ok = await confirm({
      title: `Paid by ${who}?`,
      description: `${formatMoney(expense.amountMinor, 'en')} — ${expense.description}. This can't be changed afterwards: a mistake means voiding the expense and entering it again.`,
      confirmLabel: 'Record who paid',
    });
    if (!ok) return;
    setError(null);
    try {
      await adminApiPatch(`/admin/finance/expenses/${expense.id}/payer`, payerBody(choice));
      setPayerChoices((prev) => ({ ...prev, [expense.id]: '' }));
      await loadExpenses();
      toast.success('Recorded who paid.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record who paid.'));
    }
  }

  function partnerName(id: string | null): string {
    return partners.find((p) => p.id === id)?.name ?? 'a partner';
  }

  const activePartners = partners.filter((p) => p.isActive);

  function categoryName(id: string): string {
    return categories?.find((c) => c.id === id)?.name ?? id;
  }

  return (
    <div>
      <PageHeader title="Expenses" />

      <Panel className="mb-6">
        <details>
          <summary className="cursor-pointer text-sm font-medium text-gray-700">Manage categories</summary>
          <form onSubmit={handleCreateCategory} className="mt-3 flex items-end gap-2 text-sm">
            <label>
              <span className="mb-1 block font-medium">New category name</span>
              <input
                required
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                className="rounded border px-2 py-1"
              />
            </label>
            <FieldButton type="submit" variant="secondary">
              Add category
            </FieldButton>
          </form>
          <ul className="mt-3 flex flex-wrap gap-2 text-xs text-gray-600">
            {categories?.map((c) => (
              <li key={c.id} className="rounded-full border border-gray-200 px-2 py-1">
                {c.name}
                {c.isEquipment && ' (equipment)'}
              </li>
            ))}
          </ul>
        </details>
      </Panel>

      <Panel className="mb-6">
        <form onSubmit={handleCreateExpense} className="flex flex-wrap items-end gap-2 text-sm">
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
            <span className="mb-1 block font-medium">Supplier</span>
            <input value={supplier} onChange={(e) => setSupplier(e.target.value)} className="w-32 rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Description</span>
            <input
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-48 rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Category</span>
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="rounded border px-2 py-1">
              {categories?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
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
              className="w-24 rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Payment method</span>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="rounded border px-2 py-1"
            >
              {PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block font-medium">Paid by</span>
            <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)} className="rounded border px-2 py-1">
              <option value={POT}>The business pot</option>
              {activePartners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (personally)
                </option>
              ))}
              <option value={NOT_RECORDED}>Not recorded</option>
            </select>
          </label>
          <label>
            <span className="mb-1 block font-medium">Notes</span>
            <input
              value={notes}
              maxLength={1000}
              onChange={(e) => setNotes(e.target.value)}
              className="w-48 rounded border px-2 py-1"
            />
          </label>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={hasReceipt} onChange={(e) => setHasReceipt(e.target.checked)} />
            <span>Receipt available</span>
          </label>
          <FieldButton type="submit" disabled={!categoryId}>
            Add expense
          </FieldButton>
        </form>
      </Panel>

      <ExpenseCsvPanel categories={categories} onImported={loadExpenses} />

      <label className="mb-4 inline-block text-sm">
        <span className="mr-2 font-medium text-gray-700">Filter by category</span>
        <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="rounded border px-2 py-1">
          <option value="">All</option>
          {categories?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {expenses === null && !error && <LoadingState />}

      {expenses && (
        <Panel className="p-0">
          <Table>
            <Thead>
              <tr>
                <Th>Date</Th>
                <Th>Supplier</Th>
                <Th>Description</Th>
                <Th>Category</Th>
                <Th align="right">Amount</Th>
                <Th>Method</Th>
                <Th>Paid by</Th>
                <Th align="right"> </Th>
              </tr>
            </Thead>
            <tbody>
              {expenses.map((expense) => (
                <Tr key={expense.id} muted={!!expense.voidedAt}>
                  <Td className={expense.voidedAt ? 'line-through' : ''}>{formatDate(expense.date)}</Td>
                  <Td className={expense.voidedAt ? 'line-through' : ''}>{expense.supplier ?? '—'}</Td>
                  <Td className={expense.voidedAt ? 'line-through' : ''}>
                    {expense.description}
                    {expense.notes && <span className="block text-xs text-gray-600">{expense.notes}</span>}
                  </Td>
                  <Td className={expense.voidedAt ? 'line-through' : ''}>
                    <Badge tone={categories?.find((c) => c.id === expense.categoryId)?.isEquipment ? 'info' : 'neutral'}>
                      {categoryName(expense.categoryId)}
                    </Badge>
                  </Td>
                  <Td align="right" className={expense.voidedAt ? 'line-through' : ''}>
                    {formatMoney(expense.amountMinor, 'en')}
                  </Td>
                  <Td className={expense.voidedAt ? 'line-through' : ''}>{expense.paymentMethod}</Td>
                  <Td className={expense.voidedAt ? 'line-through' : ''}>
                    {expense.paidFrom === 'POT' && 'The pot'}
                    {expense.paidFrom === 'PARTNER' && partnerName(expense.paidByPartnerId)}
                    {expense.paidFrom === null &&
                      (expense.voidedAt ? (
                        '—'
                      ) : (
                        <span className="flex items-center gap-1">
                          <select
                            aria-label={`Who paid ${expense.description}`}
                            value={payerChoices[expense.id] ?? ''}
                            onChange={(e) => setPayerChoices((prev) => ({ ...prev, [expense.id]: e.target.value }))}
                            className="rounded border px-1 py-0.5 text-xs"
                          >
                            <option value="">Not recorded</option>
                            <option value={POT}>The pot</option>
                            {activePartners.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                          <Button
                            variant="secondary"
                            className="!px-2 !py-1 !text-xs"
                            disabled={!payerChoices[expense.id]}
                            onClick={() => handleSetPayer(expense)}
                          >
                            Set
                          </Button>
                        </span>
                      ))}
                  </Td>
                  <Td align="right">
                    {expense.voidedAt ? (
                      <span className="text-xs">Voided: {expense.voidReason}</span>
                    ) : (
                      <span className="flex items-center justify-end gap-1">
                        <input
                          placeholder="Void reason"
                          value={voidReasons[expense.id] ?? ''}
                          onChange={(e) => setVoidReasons((prev) => ({ ...prev, [expense.id]: e.target.value }))}
                          className="w-32 rounded border px-1 py-0.5 text-xs"
                        />
                        <Button
                          variant="danger"
                          className="!px-2 !py-1 !text-xs"
                          disabled={!voidReasons[expense.id]?.trim()}
                          onClick={() => handleVoid(expense)}
                        >
                          Void
                        </Button>
                      </span>
                    )}
                  </Td>
                </Tr>
              ))}
              {expenses.length === 0 && <TableEmptyRow colSpan={8}>No expenses found.</TableEmptyRow>}
            </tbody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
