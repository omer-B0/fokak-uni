import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { OrderSummary } from '@fokak/shared';
import Badge from '../../components/ui/Badge';
import Card from '../../components/ui/Card';
import ErrorState from '../../components/ui/ErrorState';
import LoadingBlock from '../../components/ui/LoadingBlock';
import { useLanguage } from '../../i18n/provider';
import { ApiError, apiGet } from '../../lib/apiClient';
import { formatMoney } from '../../lib/formatMoney';
import { ORDER_STATUS_I18N_KEY, ORDER_STATUS_TONE } from '../../lib/orderStatusLabels';
import OrderLineList from './OrderLineList';

// The booth POS's QR receipt target (modules/orders/service.ts's
// getReceiptByIdentifier) — reachable via either the sale's client-
// generated idempotencyKey (works even before the sale has synced) or its
// real order number (once it has). Public, no phone gate — see that
// function's comment for why this is safe: a BOOTH-channel order carries
// no shipping address and is usually anonymous, unlike a website order.
export default function ReceiptPage() {
  const { t, language } = useLanguage();
  const { identifier } = useParams<{ identifier: string }>();
  const [order, setOrder] = useState<OrderSummary | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'notFound' | 'error'>('loading');

  async function load() {
    if (!identifier) return;
    setStatus('loading');
    try {
      const result = await apiGet<OrderSummary>(`/orders/receipt/${identifier}`);
      setOrder(result);
      setStatus('ready');
    } catch (error) {
      setStatus(error instanceof ApiError && error.status === 404 ? 'notFound' : 'error');
    }
  }

  useEffect(() => {
    load();
  }, [identifier]);

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="mb-6 text-center font-brand text-2xl font-extrabold text-fokak-purple">{t('receipt.title')}</h1>

      {status === 'loading' && <LoadingBlock message={t('receipt.loading')} />}

      {status === 'notFound' && (
        <p className="rounded-2xl border-2 border-dashed border-fokak-purple/15 px-6 py-10 text-center font-medium text-fokak-purple/60">
          {t('receipt.notFound')}
        </p>
      )}

      {status === 'error' && <ErrorState message={t('receipt.error')} onRetry={load} retryLabel={t('common.retry')} />}

      {status === 'ready' && order && (
        <>
          <div className="mb-4 flex flex-col items-center gap-2 text-center">
            {order.orderNumber && <p className="font-bold text-fokak-purple/70">{order.orderNumber}</p>}
            <Badge tone={ORDER_STATUS_TONE[order.status]}>{t(ORDER_STATUS_I18N_KEY[order.status])}</Badge>
          </div>
          <OrderLineList lines={order.lines} />
          <div className="mt-3 flex justify-between rounded-xl bg-fokak-purple px-4 py-3 font-display text-xl font-extrabold text-white">
            <span>{t('checkout.total')}</span>
            <span className="text-fokak-yellow">{formatMoney(order.totalMinor, language)}</span>
          </div>
          <Card className="mt-4 text-center text-sm latin:font-medium text-fokak-purple/60">{t('receipt.thanks')}</Card>
        </>
      )}
    </div>
  );
}
