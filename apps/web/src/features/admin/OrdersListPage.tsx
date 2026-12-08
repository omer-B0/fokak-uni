import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApiGet } from '../../lib/adminApiClient';
import { formatMoney } from '../../lib/formatMoney';
import {
  Badge,
  Button,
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
  orderStatusTone,
  paymentStatusTone,
} from '../../components/admin/AdminUI';
import { formatDateTime } from '../../lib/formatDate';

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'AWAITING_VERIFICATION'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'REFUNDED';

export const ORDER_STATUSES: OrderStatus[] = [
  'PENDING_PAYMENT',
  'AWAITING_VERIFICATION',
  'CONFIRMED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
  'REFUNDED',
];

export const SALE_CHANNELS = [
  'WEBSITE',
  'BOOTH',
  'INSTAGRAM',
  'WHATSAPP',
  'DELIVERY',
  'CORPORATE_EVENT',
  'FRIENDS_PRELAUNCH',
  'OTHER',
] as const;
export type SaleChannel = (typeof SALE_CHANNELS)[number];

type OrderListItem = {
  id: string;
  orderNumber: string;
  customerName: string | null;
  customerPhone: string | null;
  channel: SaleChannel;
  status: OrderStatus;
  paymentProvider: 'INSTAPAY_MANUAL' | 'COD' | 'MANUAL_OTHER';
  paymentStatus: string;
  totalMinor: number;
  collectedMinor: number;
  placedAt: string;
};

const PAGE_SIZE = 50;

export default function OrdersListPage() {
  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [channelFilter, setChannelFilter] = useState<SaleChannel | ''>('');
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<OrderListItem[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    setError(false);

    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (statusFilter) params.set('status', statusFilter);
    if (channelFilter) params.set('channel', channelFilter);

    adminApiGet<{ items: OrderListItem[] }>(`/admin/orders?${params.toString()}`)
      .then((data) => {
        if (!cancelled) setItems(data.items);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [statusFilter, channelFilter, offset]);

  return (
    <div>
      <PageHeader
        title="Orders / Sales"
        actions={
          <Link to="/admin/sales/new" className="rounded-md bg-fokak-navy px-3 py-1.5 text-sm font-medium text-white hover:bg-fokak-navy">
            + New manual sale
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap gap-4">
        <label className="inline-block">
          <span className="mr-2 text-sm font-medium text-gray-700">Status</span>
          <select
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as OrderStatus | '');
              setOffset(0);
            }}
            className="rounded border px-2 py-1 text-sm"
          >
            <option value="">All</option>
            {ORDER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-block">
          <span className="mr-2 text-sm font-medium text-gray-700">Channel</span>
          <select
            value={channelFilter}
            onChange={(event) => {
              setChannelFilter(event.target.value as SaleChannel | '');
              setOffset(0);
            }}
            className="rounded border px-2 py-1 text-sm"
          >
            <option value="">All</option>
            {SALE_CHANNELS.map((channel) => (
              <option key={channel} value={channel}>
                {channel}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <ErrorMessage>Couldn't load orders.</ErrorMessage>}
      {items === null && !error && <LoadingState />}

      {items && (
        <Panel className="p-0">
          <Table>
            <Thead>
              <tr>
                <Th>Order #</Th>
                <Th>Customer</Th>
                <Th>Channel</Th>
                <Th>Status</Th>
                <Th>Payment</Th>
                <Th align="right">Total</Th>
                <Th align="right">Collected</Th>
                <Th>Placed</Th>
              </tr>
            </Thead>
            <tbody>
              {items.map((order) => (
                <Tr key={order.id}>
                  <Td>
                    <Link to={`/admin/orders/${order.id}`} className="font-medium text-blue-600 hover:underline">
                      {order.orderNumber}
                    </Link>
                  </Td>
                  <Td>
                    {order.customerName ?? '—'}
                    <div className="text-xs text-gray-500">{order.customerPhone ?? ''}</div>
                  </Td>
                  <Td>{order.channel}</Td>
                  <Td>
                    <Badge tone={orderStatusTone(order.status)}>{order.status}</Badge>
                  </Td>
                  <Td>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-gray-500">{order.paymentProvider}</span>
                      <Badge tone={paymentStatusTone(order.paymentStatus)}>{order.paymentStatus}</Badge>
                    </div>
                  </Td>
                  <Td align="right">{formatMoney(order.totalMinor, 'en')}</Td>
                  <Td align="right">{formatMoney(order.collectedMinor, 'en')}</Td>
                  <Td>{formatDateTime(order.placedAt)}</Td>
                </Tr>
              ))}
              {items.length === 0 && <TableEmptyRow colSpan={8}>No orders found.</TableEmptyRow>}
            </tbody>
          </Table>
        </Panel>
      )}

      {items && (
        <div className="mt-4 flex items-center gap-3">
          <Button
            variant="secondary"
            disabled={offset === 0}
            onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            disabled={items.length < PAGE_SIZE}
            onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
