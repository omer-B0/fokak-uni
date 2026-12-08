import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AdminApiError, adminApiGet, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { formatItemName } from '../../lib/cartDisplay';
import { formatMoney } from '../../lib/formatMoney';
import {
  Badge,
  Button,
  FieldButton,
  ErrorMessage,
  LoadingState,
  PageHeader,
  Panel,
  orderStatusTone,
  paymentStatusTone,
} from '../../components/admin/AdminUI';
import { useConfirm } from '../../components/admin/ConfirmDialog';
import { useAdminToast } from '../../components/admin/Toast';
import { ORDER_STATUSES, type OrderStatus } from './OrdersListPage';
import { formatDate, formatDateTime, formatDateTimeSeconds } from '../../lib/formatDate';
import { googleMapsLink } from '../../lib/maps';
import { trackingUrl } from '../../lib/trackingLink';

type PricedLine = {
  kind: 'PRODUCT' | 'BOX';
  // The flavor variant's name ("10 pcs", "60g") — not enough on its own to
  // say what was ordered, which is why productNameEn sits beside it.
  nameEn: string;
  // Absent on a BOX line, a manual sale's free-text line, and any order
  // placed before the snapshot column existed (migration 0012).
  productNameEn?: string;
  quantity: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
  components?: Array<{ productNameEn: string; flavorNameEn: string; quantity: number }>;
};

type PaymentAttempt = {
  id: string;
  provider: string;
  status: string;
  amountMinor: number;
  reference: string | null;
  proofUrl: string | null;
  verifiedByAdminId: string | null;
  verifiedAt: string | null;
  createdAt: string;
};

type OrderEvent = {
  id: string;
  type: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus | null;
  note: string | null;
  actingAdminId: string | null;
  createdAt: string;
};

type Collection = {
  id: string;
  date: string;
  amountMinor: number;
  method: string;
  reference: string | null;
  notes: string | null;
  voidedAt: string | null;
  voidReason: string | null;
};

type OrderDetail = {
  id: string;
  orderNumber: string;
  placedAt: string;
  channel: string;
  status: OrderStatus;
  paymentProvider: string;
  paymentStatus: string;
  currency: string;
  locale: string;
  customerName: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  shippingAddressLine: string | null;
  shippingGovernorate: string | null;
  shippingCity: string | null;
  /** The customer's delivery pin (maps stage 1), or null when none was dropped. */
  shippingPin: { latitude: number; longitude: number } | null;
  /** The customer's tracking code (orders 33 on; null before tracking links existed). Admin only. */
  lookupToken: string | null;
  shippingZoneNameEn: string | null;
  subtotalMinor: number;
  shippingFeeMinor: number;
  discountMinor: number;
  totalMinor: number;
  collectedMinor: number;
  notes: string | null;
  lines: PricedLine[];
  paymentAttempts: PaymentAttempt[];
  events: OrderEvent[];
};

const COLLECTION_METHODS = ['CASH', 'INSTAPAY', 'BANK_TRANSFER', 'CARD', 'WALLET', 'OTHER'] as const;

export default function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const confirm = useConfirm();
  const toast = useAdminToast();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [transitionStatus, setTransitionStatus] = useState<OrderStatus>('PENDING_PAYMENT');
  const [transitionNote, setTransitionNote] = useState('');
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const [collections, setCollections] = useState<Collection[] | null>(null);
  const [collectionAmount, setCollectionAmount] = useState('');
  const [collectionMethod, setCollectionMethod] = useState<(typeof COLLECTION_METHODS)[number]>('CASH');
  const [collectionReference, setCollectionReference] = useState('');
  const [collectionVoidReasons, setCollectionVoidReasons] = useState<Record<string, string>>({});

  async function load() {
    if (!id) return;
    try {
      const data = await adminApiGet<OrderDetail>(`/admin/orders/${id}`);
      setOrder(data);
      setTransitionStatus(data.status);
    } catch {
      setError("Couldn't load this order.");
    }
  }

  async function loadCollections() {
    if (!id) return;
    try {
      const data = await adminApiGet<{ items: Collection[] }>(`/admin/finance/collections?orderId=${id}`);
      setCollections(data.items);
    } catch {
      // Non-fatal — the order itself already loaded; leave the section empty.
    }
  }

  useEffect(() => {
    load();
    loadCollections();
  }, [id]);

  async function handleRecordCollection(event: React.FormEvent) {
    event.preventDefault();
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      await adminApiPost('/admin/finance/collections', {
        orderId: id,
        date: new Date().toISOString(),
        amountMinor: Math.round(Number(collectionAmount) * 100),
        method: collectionMethod,
        reference: collectionReference || undefined,
      });
      setCollectionAmount('');
      setCollectionReference('');
      await Promise.all([load(), loadCollections()]);
      toast.success('Collection recorded.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record this collection.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleVoidCollection(collectionId: string) {
    const reason = collectionVoidReasons[collectionId]?.trim();
    if (!reason) return;
    const ok = await confirm({
      title: 'Void this collection?',
      description: 'This reverses money already recorded against this order and cannot be undone.',
      confirmLabel: 'Void collection',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await adminApiPost(`/admin/finance/collections/${collectionId}/void`, { reason });
      await Promise.all([load(), loadCollections()]);
      toast.success('Collection voided.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to void this collection.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleTransition(event: React.FormEvent) {
    event.preventDefault();
    if (!id) return;
    // V1 has no refund-provider adapter — this note is the only record of
    // how the money actually went back, so it's required client-side too
    // (the backend already 400s without one; this just stops staff earlier,
    // same as the payment-rejection reason above).
    if (transitionStatus === 'REFUNDED' && !transitionNote.trim()) return;
    if (transitionStatus === 'CANCELLED' || transitionStatus === 'REFUNDED') {
      const ok = await confirm({
        title: `Change status to ${transitionStatus}?`,
        description:
          transitionStatus === 'REFUNDED'
            ? 'This marks the order refunded and updates its payment status. It cannot be undone.'
            : 'This cancels the order. It cannot be undone.',
        confirmLabel: `Confirm ${transitionStatus === 'REFUNDED' ? 'refund' : 'cancellation'}`,
        tone: 'danger',
      });
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    try {
      await adminApiPost(`/admin/orders/${id}/status`, {
        toStatus: transitionStatus,
        note: transitionNote || undefined,
      });
      setTransitionNote('');
      await load();
      toast.success(`Status updated to ${transitionStatus}.`);
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 409) {
        setError(`Cannot transition to ${transitionStatus} from the current status.`);
      } else {
        setError('Status update failed.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(paymentAttemptId: string, status: 'PAID' | 'FAILED') {
    if (!id) return;
    const reason = rejectionReasons[paymentAttemptId]?.trim();
    if (status === 'FAILED' && !reason) return;
    if (status === 'FAILED') {
      const ok = await confirm({
        title: 'Mark this payment as failed?',
        description: 'The customer will see this rejection reason and can resubmit proof.',
        confirmLabel: 'Mark failed',
        tone: 'danger',
      });
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    try {
      await adminApiPost(`/admin/orders/${id}/payment-attempts/${paymentAttemptId}/verify`, {
        status,
        ...(status === 'FAILED' ? { reason } : {}),
      });
      setRejectionReasons((prev) => {
        const next = { ...prev };
        delete next[paymentAttemptId];
        return next;
      });
      await load();
      toast.success(status === 'PAID' ? 'Payment marked as paid.' : 'Payment marked as failed.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Payment verification failed.'));
    } finally {
      setBusy(false);
    }
  }

  if (error && !order) {
    return <ErrorMessage>{error}</ErrorMessage>;
  }
  if (!order) {
    return <LoadingState />;
  }

  return (
    <div className="max-w-3xl">
      <Link to="/admin/orders" className="text-sm text-blue-600 hover:underline">
        ← Back to orders
      </Link>
      <div className="mt-2">
        <PageHeader
          title={order.orderNumber}
          actions={
            <>
              <Badge tone={orderStatusTone(order.status)}>{order.status}</Badge>
              <Badge tone={paymentStatusTone(order.paymentStatus)}>{order.paymentStatus}</Badge>
            </>
          }
        />
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Panel>
          <h2 className="mb-1 text-sm font-semibold text-gray-500">Customer</h2>
          <p className="text-sm">{order.customerName ?? '—'}</p>
          <p className="text-sm">{order.customerPhone ?? '—'}</p>
          {order.customerEmail && <p className="text-sm">{order.customerEmail}</p>}
        </Panel>
        <Panel>
          <h2 className="mb-1 text-sm font-semibold text-gray-500">Shipping</h2>
          {order.shippingAddressLine ? (
            <>
              <p className="text-sm">{order.shippingAddressLine}</p>
              <p className="text-sm">
                {order.shippingGovernorate}
                {order.shippingCity ? `, ${order.shippingCity}` : ''}
              </p>
              {order.shippingZoneNameEn && <p className="text-sm">Zone: {order.shippingZoneNameEn}</p>}
              {/* The pin the customer dropped — what a driver uses. A link to open it in Google Maps: no API is called. */}
              {order.shippingPin && (
                <p className="text-sm" data-order-pin>
                  Pin: {order.shippingPin.latitude}, {order.shippingPin.longitude}{' '}
                  <a href={googleMapsLink(order.shippingPin)} target="_blank" rel="noopener noreferrer" className="font-medium underline">
                    Open in Google Maps
                  </a>
                </p>
              )}
            </>
          ) : (
            <p className="text-sm">—</p>
          )}
        </Panel>
        <TrackingLinkPanel token={order.lookupToken} />
        <Panel>
          <h2 className="mb-1 text-sm font-semibold text-gray-500">Status</h2>
          <p className="text-sm">
            <Badge tone={orderStatusTone(order.status)}>{order.status}</Badge>
          </p>
          <p className="text-sm">Channel: {order.channel}</p>
          <p className="text-sm">Placed: {formatDateTime(order.placedAt)}</p>
        </Panel>
        <Panel>
          <h2 className="mb-1 text-sm font-semibold text-gray-500">Payment</h2>
          <p className="text-sm">{order.paymentProvider}</p>
        </Panel>
      </div>

      <Panel className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Items</h2>
        <ul className="space-y-2 text-sm">
          {order.lines.map((line, index) => (
            <li key={index} className="rounded-md border border-gray-100 p-2">
              <div className="flex justify-between">
                <span>
                  {formatItemName(line.nameEn, line.productNameEn)} × {line.quantity}
                </span>
                <span className="tabular-nums">{formatMoney(line.lineTotalMinor, 'en')}</span>
              </div>
              {line.components && line.components.length > 0 && (
                <p className="mt-1 text-gray-600">
                  {/* Product name, not flavor name — every box-eligible
                      variant is named for its size, so this used to read
                      "2 x 60g, 2 x 60g". */}
                  {line.components.map((c) => `${c.quantity} × ${c.productNameEn}`).join(', ')}
                </p>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-4 space-y-1 border-t border-gray-100 pt-3 text-sm">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatMoney(order.subtotalMinor, 'en')}</span>
          </div>
          <div className="flex justify-between">
            <span>Shipping</span>
            <span className="tabular-nums">{formatMoney(order.shippingFeeMinor, 'en')}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{formatMoney(order.totalMinor, 'en')}</span>
          </div>
          <div className="flex justify-between text-gray-600">
            <span>Collected</span>
            <span className="tabular-nums">{formatMoney(order.collectedMinor, 'en')}</span>
          </div>
          <div className="flex justify-between text-gray-600">
            <span>Outstanding</span>
            <span className="tabular-nums">{formatMoney(Math.max(order.totalMinor - order.collectedMinor, 0), 'en')}</span>
          </div>
        </div>
      </Panel>

      <Panel className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Collections</h2>
        <ul className="mb-4 space-y-2 text-sm">
          {(collections ?? []).map((collection) => (
            <li
              key={collection.id}
              className={`rounded-md border p-2 ${collection.voidedAt ? 'border-gray-100 text-gray-400 line-through' : 'border-gray-100'}`}
            >
              <div className="flex items-center justify-between">
                <span>
                  {formatMoney(collection.amountMinor, 'en')} — {collection.method}
                  {collection.reference && ` (ref: ${collection.reference})`} —{' '}
                  {formatDate(collection.date)}
                </span>
                {!collection.voidedAt && (
                  <span className="flex items-center gap-1 no-underline">
                    <input
                      placeholder="Void reason"
                      value={collectionVoidReasons[collection.id] ?? ''}
                      onChange={(e) =>
                        setCollectionVoidReasons((prev) => ({ ...prev, [collection.id]: e.target.value }))
                      }
                      className="w-32 rounded border px-1 py-0.5 text-xs"
                    />
                    <Button
                      variant="danger"
                      className="!px-2 !py-1 !text-xs"
                      disabled={busy || !collectionVoidReasons[collection.id]?.trim()}
                      onClick={() => handleVoidCollection(collection.id)}
                    >
                      Void
                    </Button>
                  </span>
                )}
              </div>
              {collection.voidedAt && <p className="text-xs">Voided: {collection.voidReason}</p>}
            </li>
          ))}
          {collections && collections.length === 0 && <li className="text-gray-500">No collections recorded yet.</li>}
        </ul>

        <form onSubmit={handleRecordCollection} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Amount (EGP)</span>
            <input
              required
              type="number"
              step="0.01"
              min="0.01"
              value={collectionAmount}
              onChange={(e) => setCollectionAmount(e.target.value)}
              className="w-28 rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Method</span>
            <select
              value={collectionMethod}
              onChange={(e) => setCollectionMethod(e.target.value as (typeof COLLECTION_METHODS)[number])}
              className="rounded border px-2 py-1"
            >
              {COLLECTION_METHODS.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block font-medium">Reference (optional)</span>
            <input
              value={collectionReference}
              onChange={(e) => setCollectionReference(e.target.value)}
              className="rounded border px-2 py-1"
            />
          </label>
          <FieldButton type="submit" disabled={busy}>
            Record collection
          </FieldButton>
        </form>
      </Panel>

      {order.notes && (
        <Panel className="mb-6">
          <h2 className="mb-1 text-sm font-semibold text-gray-500">Notes</h2>
          <p className="text-sm">{order.notes}</p>
        </Panel>
      )}

      <Panel className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Payment attempts</h2>
        <ul className="space-y-2 text-sm">
          {order.paymentAttempts.map((attempt) => {
            const actionable = attempt.status !== 'PAID' && attempt.status !== 'FAILED';
            const reason = rejectionReasons[attempt.id] ?? '';
            return (
              <li key={attempt.id} className="rounded-md border border-gray-100 p-2">
                <div className="flex items-center justify-between">
                  <span>
                    {attempt.provider} — <Badge tone={paymentStatusTone(attempt.status)}>{attempt.status}</Badge> —{' '}
                    {formatMoney(attempt.amountMinor, 'en')}
                    {attempt.reference && ` (ref: ${attempt.reference})`}
                  </span>
                  {actionable && (
                    <span className="flex gap-2">
                      <Button variant="secondary" className="!px-2 !py-1 !text-xs" disabled={busy} onClick={() => handleVerify(attempt.id, 'PAID')}>
                        Mark PAID
                      </Button>
                      <Button
                        variant="danger"
                        className="!px-2 !py-1 !text-xs"
                        disabled={busy || !reason.trim()}
                        onClick={() => handleVerify(attempt.id, 'FAILED')}
                      >
                        Mark FAILED
                      </Button>
                    </span>
                  )}
                </div>
                {actionable && (
                  <label className="mt-2 block">
                    <span className="mb-1 block text-xs font-medium">Rejection reason (required to mark FAILED)</span>
                    <input
                      value={reason}
                      onChange={(event) =>
                        setRejectionReasons((prev) => ({ ...prev, [attempt.id]: event.target.value }))
                      }
                      className="w-full rounded border px-2 py-1 text-xs"
                    />
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Change status</h2>
        <form onSubmit={handleTransition} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">New status</span>
            <select
              value={transitionStatus}
              onChange={(event) => setTransitionStatus(event.target.value as OrderStatus)}
              className="rounded border px-2 py-1"
            >
              {ORDER_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-1">
            <span className="mb-1 block font-medium">
              {transitionStatus === 'REFUNDED' ? 'Note (required — how was the customer refunded?)' : 'Note (optional)'}
            </span>
            <input
              value={transitionNote}
              onChange={(event) => setTransitionNote(event.target.value)}
              className="w-full rounded border px-2 py-1"
            />
          </label>
          <FieldButton type="submit" disabled={busy || (transitionStatus === 'REFUNDED' && !transitionNote.trim())}>
            Update status
          </FieldButton>
        </form>
      </Panel>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}

      <Panel>
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Event log</h2>
        <ul className="space-y-1 text-xs text-gray-600">
          {order.events.map((event) => (
            <li key={event.id}>
              {formatDateTimeSeconds(event.createdAt)} — {event.type}
              {event.fromStatus && event.toStatus ? ` (${event.fromStatus} → ${event.toStatus})` : ''}
              {event.note ? ` — ${event.note}` : ''}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

// THE CUSTOMER'S TRACKING LINK, FOR STAFF (owner, 2026-12-02). A customer who lost the link from their confirmation page
// messages on WhatsApp; this is what staff send back. The order number alone never opens an order (owner, 2026-10-25 —
// anti-enumeration), so without this the "Lost your link?" line on Track Order was a dead end. The admin already sees
// every order, so the link exposes nothing new. Orders placed before tracking codes existed (1–32) say so plainly.
function TrackingLinkPanel({ token }: { token: string | null }) {
  const toast = useAdminToast();
  const link = token ? trackingUrl(token) : null;
  return (
    <Panel>
      <h2 className="mb-1 text-sm font-semibold text-gray-500">Tracking link</h2>
      {link ? (
        <div data-order-tracking-link>
          <p className="break-all font-mono text-xs text-gray-800">{link}</p>
          <div className="mt-2 flex items-center gap-2">
            <Button
              type="button"
              className="!px-2 !py-1 !text-xs"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  toast.success('Tracking link copied — paste it into WhatsApp for the customer');
                } catch {
                  toast.error('Could not copy automatically — select the link above and copy it');
                }
              }}
            >
              Copy link
            </Button>
            <span className="text-xs text-gray-600">Send this to the customer if they lost it. It opens this order only.</span>
          </div>
        </div>
      ) : (
        <p data-order-no-tracking-link className="text-sm text-gray-700">
          No tracking link: this order was placed before tracking links existed (orders before FOKAK-000033). It cannot be
          tracked online — answer the customer on WhatsApp from this page.
        </p>
      )}
    </Panel>
  );
}

