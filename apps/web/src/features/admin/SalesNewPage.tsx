import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { Button, ErrorMessage, PageHeader, Panel } from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/Toast';

const CHANNELS = [
  'BOOTH',
  'INSTAGRAM',
  'WHATSAPP',
  'DELIVERY',
  'CORPORATE_EVENT',
  'FRIENDS_PRELAUNCH',
  'OTHER',
] as const;
type Channel = (typeof CHANNELS)[number];

type LineDraft = { description: string; quantity: string; unitPrice: string };

// A "sale" here is not a separate resource — it's an admin-created orders
// row (channel != WEBSITE) reusing the exact same pipeline as checkout.
// See POST /admin/orders/manual.
export default function SalesNewPage() {
  const navigate = useNavigate();
  const toast = useAdminToast();
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [channel, setChannel] = useState<Channel>('FRIENDS_PRELAUNCH');
  const [lines, setLines] = useState<LineDraft[]>([{ description: '', quantity: '1', unitPrice: '' }]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function updateLine(index: number, patch: Partial<LineDraft>) {
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  function addLine() {
    setLines((prev) => [...prev, { description: '', quantity: '1', unitPrice: '' }]);
  }

  function removeLine(index: number) {
    setLines((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const sale = await adminApiPost<{ id: string }>('/admin/orders/manual', {
        customer: { name: customerName, phone: phone || undefined },
        channel,
        items: lines.map((line) => ({
          description: line.description,
          quantity: Number(line.quantity),
          unitPriceMinor: Math.round(Number(line.unitPrice) * 100),
        })),
        notes: notes || undefined,
      });
      toast.success('Sale recorded.');
      navigate(`/admin/orders/${sale.id}`);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record this sale.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <PageHeader
        title="New manual sale"
        description="For a sale that didn't go through the website checkout — a friend order, an Instagram/WhatsApp order, or anything logged after the fact. Starts confirmed and unpaid; record collections against it from the order detail page."
      />

      <Panel>
        <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          <div className="flex flex-wrap gap-2">
            <label>
              <span className="mb-1 block font-medium">Customer name</span>
              <input
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="rounded border px-2 py-1"
              />
            </label>
            <label>
              <span className="mb-1 block font-medium">Phone (optional)</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="rounded border px-2 py-1" />
            </label>
            <label>
              <span className="mb-1 block font-medium">Channel</span>
              <select value={channel} onChange={(e) => setChannel(e.target.value as Channel)} className="rounded border px-2 py-1">
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div>
            <h2 className="mb-2 text-sm font-semibold text-gray-500">Items</h2>
            <div className="space-y-2">
              {lines.map((line, index) => (
                <div key={index} className="flex flex-wrap items-end gap-2">
                  <label>
                    <span className="mb-1 block text-xs font-medium">Description</span>
                    <input
                      required
                      value={line.description}
                      onChange={(e) => updateLine(index, { description: e.target.value })}
                      className="w-56 rounded border px-2 py-1"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block text-xs font-medium">Qty</span>
                    <input
                      required
                      type="number"
                      min="1"
                      step="1"
                      value={line.quantity}
                      onChange={(e) => updateLine(index, { quantity: e.target.value })}
                      className="w-16 rounded border px-2 py-1"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block text-xs font-medium">Unit price (EGP)</span>
                    <input
                      required
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.unitPrice}
                      onChange={(e) => updateLine(index, { unitPrice: e.target.value })}
                      className="w-28 rounded border px-2 py-1"
                    />
                  </label>
                  {lines.length > 1 && (
                    <Button variant="ghost" className="!text-xs" onClick={() => removeLine(index)}>
                      Remove
                    </Button>
                  )}
                </div>
              ))}
            </div>
            <Button type="button" variant="ghost" className="mt-2" onClick={addLine}>
              + Add line
            </Button>
          </div>

          <label className="block">
            <span className="mb-1 block font-medium">Notes</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded border px-2 py-1" />
          </label>

          {error && <ErrorMessage>{error}</ErrorMessage>}

          <Button type="submit" disabled={busy}>
            Record sale
          </Button>
        </form>
      </Panel>
    </div>
  );
}
