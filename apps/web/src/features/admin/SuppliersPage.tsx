import { useEffect, useState } from 'react';
import { adminApiGet, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { formatMoney } from '../../lib/formatMoney';
import { Badge, Button, ErrorMessage, FieldButton, LoadingState, PageHeader, Panel, invoiceStatusTone } from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/Toast';
import { formatDate } from '../../lib/formatDate';

const PAYMENT_METHODS = ['CASH', 'INSTAPAY', 'BANK_TRANSFER', 'CARD', 'WALLET', 'OTHER'] as const;
type PaymentMethod = (typeof PAYMENT_METHODS)[number];

type Supplier = { id: string; name: string; contactName: string | null; phone: string | null; isActive: boolean };
type ApBalance = { invoicedMinor: number; paidMinor: number; balanceMinor: number };
type Invoice = { id: string; invoiceNumber: string | null; amountMinor: number; status: string; dueDate: string | null };
type Payment = { id: string; date: string; amountMinor: number; method: PaymentMethod; reference: string | null };

export default function SuppliersPage() {
  const toast = useAdminToast();
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [balance, setBalance] = useState<ApBalance | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [paymentsByInvoice, setPaymentsByInvoice] = useState<Record<string, Payment[]>>({});

  const [invoiceAmount, setInvoiceAmount] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, { amount: string; method: PaymentMethod }>>({});

  async function load() {
    try {
      const data = await adminApiGet<{ items: Supplier[] }>('/admin/suppliers');
      setSuppliers(data.items);
    } catch {
      setError("Couldn't load suppliers.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/suppliers', { name, contactName: contactName || undefined, phone: phone || undefined });
      setName('');
      setContactName('');
      setPhone('');
      await load();
      toast.success('Supplier added.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to add supplier.'));
    }
  }

  async function refreshSupplierAccount(supplierId: string) {
    try {
      const [balanceData, invoicesData] = await Promise.all([
        adminApiGet<ApBalance>(`/admin/suppliers/${supplierId}/balance`),
        adminApiGet<{ items: Invoice[] }>(`/admin/supplier-invoices?supplierId=${supplierId}`),
      ]);
      setBalance(balanceData);
      setInvoices(invoicesData.items);
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to load this supplier's account."));
    }
  }

  async function expand(supplierId: string) {
    if (expandedId === supplierId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(supplierId);
    await refreshSupplierAccount(supplierId);
  }

  async function handleCreateInvoice(supplierId: string) {
    setError(null);
    try {
      await adminApiPost('/admin/supplier-invoices', {
        supplierId,
        invoiceNumber: invoiceNumber || undefined,
        amountMinor: Math.round(Number(invoiceAmount) * 100),
      });
      setInvoiceAmount('');
      setInvoiceNumber('');
      await refreshSupplierAccount(supplierId);
      toast.success('Invoice recorded.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record invoice.'));
    }
  }

  async function loadPayments(invoiceId: string) {
    try {
      const data = await adminApiGet<{ items: Payment[] }>(`/admin/supplier-invoices/${invoiceId}/payments`);
      setPaymentsByInvoice((prev) => ({ ...prev, [invoiceId]: data.items }));
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load payments.'));
    }
  }

  async function handleRecordPayment(supplierId: string, invoiceId: string) {
    const draft = paymentDrafts[invoiceId] ?? { amount: '', method: 'CASH' as PaymentMethod };
    setError(null);
    try {
      await adminApiPost(`/admin/supplier-invoices/${invoiceId}/payments`, {
        date: new Date().toISOString(),
        amountMinor: Math.round(Number(draft.amount) * 100),
        method: draft.method,
      });
      setPaymentDrafts((prev) => ({ ...prev, [invoiceId]: { amount: '', method: draft.method } }));
      await loadPayments(invoiceId);
      await refreshSupplierAccount(supplierId);
      toast.success('Payment recorded.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record payment.'));
    }
  }

  return (
    <div>
      <PageHeader
        title="Suppliers"
        description="Accounts-payable ledger only — what we owe each supplier and what we've paid. No supplier login access."
      />

      <Panel className="mb-6">
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Name</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Contact name</span>
            <input value={contactName} onChange={(e) => setContactName(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Phone</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <FieldButton type="submit">Add supplier</FieldButton>
        </form>
      </Panel>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {suppliers === null && !error && <LoadingState />}

      {suppliers && (
        <div className="space-y-3">
          {suppliers.map((supplier) => (
            <Panel key={supplier.id}>
              <div className="flex items-center justify-between">
                <span className="font-medium">
                  {supplier.name} {supplier.contactName && <span className="text-xs text-gray-500">({supplier.contactName})</span>}
                </span>
                <Button variant="secondary" className="!px-2 !py-1 !text-xs" onClick={() => expand(supplier.id)}>
                  {expandedId === supplier.id ? 'Hide account' : 'View account'}
                </Button>
              </div>

              {expandedId === supplier.id && (
                <div className="mt-3 space-y-3 border-t border-gray-100 pt-3">
                  {balance && (
                    <div className="flex gap-4 text-xs">
                      <span>Invoiced: {formatMoney(balance.invoicedMinor, 'en')}</span>
                      <span>Paid: {formatMoney(balance.paidMinor, 'en')}</span>
                      <span className="font-semibold">Balance owed: {formatMoney(balance.balanceMinor, 'en')}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-end gap-2">
                    <label>
                      <span className="mb-1 block text-xs font-medium">Invoice #</span>
                      <input
                        value={invoiceNumber}
                        onChange={(e) => setInvoiceNumber(e.target.value)}
                        className="w-28 rounded border px-2 py-1 text-xs"
                      />
                    </label>
                    <label>
                      <span className="mb-1 block text-xs font-medium">Amount (EGP)</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={invoiceAmount}
                        onChange={(e) => setInvoiceAmount(e.target.value)}
                        className="w-24 rounded border px-2 py-1 text-xs"
                      />
                    </label>
                    <Button
                      variant="secondary"
                      className="!px-2 !py-1 !text-xs"
                      disabled={!invoiceAmount}
                      onClick={() => handleCreateInvoice(supplier.id)}
                    >
                      Add invoice
                    </Button>
                  </div>

                  <ul className="space-y-2">
                    {invoices.map((invoice) => {
                      const draft = paymentDrafts[invoice.id] ?? { amount: '', method: 'CASH' as PaymentMethod };
                      const payments = paymentsByInvoice[invoice.id];
                      return (
                        <li key={invoice.id} className="rounded-md border border-gray-100 p-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span>
                              {invoice.invoiceNumber ?? '(no number)'} — {formatMoney(invoice.amountMinor, 'en')} —{' '}
                              <Badge tone={invoiceStatusTone(invoice.status)}>{invoice.status}</Badge>
                            </span>
                            <Button variant="ghost" className="!text-xs" onClick={() => loadPayments(invoice.id)}>
                              {payments ? 'Refresh payments' : 'Show payments'}
                            </Button>
                          </div>
                          {payments && (
                            <ul className="mt-1 space-y-0.5 text-gray-600">
                              {payments.map((p) => (
                                <li key={p.id}>
                                  {formatMoney(p.amountMinor, 'en')} via {p.method} on{' '}
                                  {formatDate(p.date)}
                                </li>
                              ))}
                              {payments.length === 0 && <li>No payments yet.</li>}
                            </ul>
                          )}
                          {invoice.status !== 'PAID' && invoice.status !== 'VOID' && (
                            <div className="mt-2 flex flex-wrap items-end gap-2">
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                placeholder="Amount (EGP)"
                                value={draft.amount}
                                onChange={(e) =>
                                  setPaymentDrafts((prev) => ({ ...prev, [invoice.id]: { ...draft, amount: e.target.value } }))
                                }
                                className="w-24 rounded border px-2 py-1"
                              />
                              <select
                                value={draft.method}
                                onChange={(e) =>
                                  setPaymentDrafts((prev) => ({
                                    ...prev,
                                    [invoice.id]: { ...draft, method: e.target.value as PaymentMethod },
                                  }))
                                }
                                className="rounded border px-2 py-1"
                              >
                                {PAYMENT_METHODS.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))}
                              </select>
                              <Button
                                variant="secondary"
                                className="!px-2 !py-1 !text-xs"
                                disabled={!draft.amount}
                                onClick={() => handleRecordPayment(supplier.id, invoice.id)}
                              >
                                Record payment
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                    {invoices.length === 0 && <li className="text-gray-500">No invoices yet.</li>}
                  </ul>
                </div>
              )}
            </Panel>
          ))}
          {suppliers.length === 0 && (
            <Panel>
              <p className="text-center text-sm text-gray-400">No suppliers yet.</p>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}
