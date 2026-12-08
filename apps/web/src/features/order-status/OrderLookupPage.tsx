import { useEffect, useRef, useState } from 'react';
import { whatsappLink } from '@fokak/shared';
import { useLocation } from 'react-router-dom';
import { useFooterSeam } from '../../components/layout/footerSeam';
import type { OrderSummary } from '@fokak/shared';
import Badge from '../../components/ui/Badge';
import { focusFirstInvalid } from '../../lib/focusFirstInvalid';
import Button from '../../components/ui/Button';
import ErrorState from '../../components/ui/ErrorState';
import { TextField } from '../../components/ui/Field';
import { IconRefresh } from '../../components/ui/icons';
import OrderStatusTimeline from '../../components/ui/OrderStatusTimeline';
import Spinner from '../../components/ui/Spinner';
import { useLanguage } from '../../i18n/provider';
import { ApiError, apiPost } from '../../lib/apiClient';
import { formatMoney } from '../../lib/formatMoney';
import { ORDER_STATUS_I18N_KEY, ORDER_STATUS_TONE } from '../../lib/orderStatusLabels';
import { orderNumberFromInput, parseTrackingInput } from '../../lib/trackingLink';
import { usePublicSettings } from '../../lib/usePublicSettings';
import { useOrderStatusPolling } from '../../lib/useOrderStatusPolling';
import PageHero, { StickerPanel } from '../../components/ui/PageHero';
import Band from '../../components/ui/Band';
import WhatsAppContact from '../../components/ui/WhatsAppContact';
import OrderLineList from './OrderLineList';
import PaymentPanel from './PaymentPanel';
import TeamScorePanel from './TeamScorePanel';

type LookupState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'not-found' }
  | { status: 'error' }
  | { status: 'ready'; order: OrderSummary; token: string };

type TrackingError = 'orderStatus.errors.trackingRequired' | 'orderStatus.errors.trackingInvalid' | 'orderStatus.errors.orderNumberEntered' | null;

export default function OrderLookupPage() {
  // See lib/focusFirstInvalid.ts — an error the customer can't see is
  // the same as no error at all.
  const formRef = useRef<HTMLFormElement>(null);
  const { language, t } = useLanguage();
  // The page ends on this band, so the footer's drip is drawn in its colour (no cream strip between).
  useFooterSeam('yellow');
  // THE LOOKUP TOKEN IS THE GUEST'S ONLY KEY (owner, 2026-10-25). It arrives in the tracking link after '#' (never sent
  // to a server, so never logged), or pasted into the field. The counting order number + phone no longer open an order:
  // anyone with a phone number could step through every order number. Orders placed before the token existed have no
  // online lookup (owner's decision) — the note under the form sends those customers to WhatsApp.
  const location = useLocation();
  const [tracking, setTracking] = useState('');
  const [trackingError, setTrackingError] = useState<TrackingError>(null);
  // The customer typed their ORDER NUMBER (owner, 2026-12-02): said plainly — it is their order number, tracking uses the
  // private link — with WhatsApp pre-filled. It opens nothing: no order is ever looked up by number.
  const [typedOrderNumber, setTypedOrderNumber] = useState<string | null>(null);
  const [state, setState] = useState<LookupState>({ status: 'idle' });
  // The way back for a lost link or an order from before links existed: a real WhatsApp link to the shop, or plain words
  // while the number is unset or still the placeholder (never a dead link).
  const settings = usePublicSettings();
  const whatsappNumber = settings.status === 'ready' ? settings.settings.whatsappNumber : null;
  // Keeps a looked-up order's status current while this page stays open — same mechanism as OrderConfirmationPage.
  const { refreshing, refreshNow, refreshError } = useOrderStatusPolling(
    state.status === 'ready' ? state.order : null,
    state.status === 'ready' ? state.token : null,
    (order) => setState((prev) => (prev.status === 'ready' ? { status: 'ready', order, token: prev.token } : prev)),
  );

  async function performLookup(token: string) {
    setState({ status: 'loading' });
    try {
      // In the body, never the URL: a URL is written into the server's request log.
      const order = await apiPost<OrderSummary>('/orders/track', { token });
      setState({ status: 'ready', order, token });
    } catch (error) {
      if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
        setState({ status: 'not-found' });
      } else {
        setState({ status: 'error' });
      }
    }
  }

  // Arriving by the tracking link (/orders/track#<token>): look it up at once.
  useEffect(() => {
    const token = parseTrackingInput(location.hash);
    if (token) {
      setTracking(token);
      void performLookup(token);
    }
  }, [location.hash]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    // Scheduled once up front, inside requestAnimationFrame so it runs after React has painted whatever this submit
    // produced — the aria-invalid and role=alert markup it looks for doesn't exist before then.
    requestAnimationFrame(() => focusFirstInvalid(formRef.current));
    if (!tracking.trim()) {
      setTrackingError('orderStatus.errors.trackingRequired');
      return;
    }
    const token = parseTrackingInput(tracking);
    if (!token) {
      const orderNumber = orderNumberFromInput(tracking);
      setTypedOrderNumber(orderNumber);
      setTrackingError(orderNumber ? 'orderStatus.errors.orderNumberEntered' : 'orderStatus.errors.trackingInvalid');
      return;
    }
    setTrackingError(null);
    setTypedOrderNumber(null);
    await performLookup(token);
  }

  return (
    <>
      <PageHero tone="orange" next="yellow" title={t('orderStatus.lookupTitle')} />
      <Band tone="yellow" inner="max-w-2xl">
      <StickerPanel>

      <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
        <TextField
          dir="ltr"
          label={t('orderStatus.track.fieldLabel')}
          placeholder={t('orderStatus.track.fieldPlaceholder')}
          value={tracking}
          onChange={(event) => {
            setTracking(event.target.value);
            setTrackingError(null);
            setTypedOrderNumber(null);
          }}
          error={trackingError && t(trackingError).replace('{order}', typedOrderNumber ?? '')}
        />
        {/* The way forward when the order number was typed: WhatsApp, with the number already in the message — or plain
            words while the shop's number is unset (never a dead link). */}
        {typedOrderNumber && (
          <p data-order-number-help className="-mt-1 text-sm font-semibold latin:font-bold text-fokak-purple">
            {whatsappNumber ? (
              <a
                href={whatsappLink(whatsappNumber, t('orderStatus.track.whatsappMessage').replace('{order}', typedOrderNumber))}
                target="_blank"
                rel="noopener noreferrer"
                className="link-pop inline-block font-bold text-fokak-purple underline underline-offset-2 [--link-hover:#471E87]"
              >
                {t('orderStatus.errors.orderNumberAction')}
              </a>
            ) : (
              t('orderStatus.errors.orderNumberActionNoLink')
            )}
          </p>
        )}
        <p className="-mt-2 text-xs font-semibold latin:font-medium text-fokak-purple/70">{t('orderStatus.track.fieldHint')}</p>
        <Button type="submit" disabled={state.status === 'loading'} className="w-full">
          {state.status === 'loading' && <Spinner className="h-4 w-4" />}
          {t('orderStatus.lookupSubmit')}
        </Button>
      </form>
      <p data-old-orders className="mt-3 text-sm font-semibold latin:font-medium text-fokak-purple/80">
        {t('orderStatus.track.oldOrders')}{' '}
        {whatsappNumber ? (
          <a
            href={whatsappLink(whatsappNumber)}
            target="_blank"
            rel="noopener noreferrer"
            className="link-pop inline-block font-bold text-fokak-purple underline underline-offset-2 [--link-hover:#471E87]"
          >
            {t('orderStatus.track.oldOrdersAction')}
          </a>
        ) : (
          t('orderStatus.track.oldOrdersAction')
        )}
      </p>

      {state.status === 'not-found' && (
        <div className="mt-6">
          <ErrorState message={t('orderStatus.notFound')} />
        </div>
      )}
      {state.status === 'error' && (
        <div className="mt-6">
          <ErrorState
            message={t('orderStatus.track.loadError')}
            onRetry={() => {
              const token = parseTrackingInput(tracking);
              if (token) void performLookup(token);
            }}
            retryLabel={t('common.retry')}
          />
        </div>
      )}

      {state.status === 'ready' && (
        <div className="mt-8">
          <div className="mb-4 flex flex-col items-end gap-1">
            <div className="flex w-full items-center justify-between">
              <span className="text-sm font-semibold latin:font-bold text-fokak-purple/70">{t('orderStatus.status')}</span>
              <span className="flex items-center gap-2" aria-live="polite">
                <Badge tone={ORDER_STATUS_TONE[state.order.status]}>
                  {t(ORDER_STATUS_I18N_KEY[state.order.status])}
                </Badge>
                <button
                  type="button"
                  onClick={refreshNow}
                  disabled={refreshing}
                  aria-label={t('orderStatus.refreshStatus')}
                  className="rounded-full p-1.5 text-fokak-purple hover:bg-fokak-purple/5 disabled:opacity-50"
                >
                  <IconRefresh className={`h-4 w-4 ${refreshing ? 'animate-spin motion-reduce:animate-none' : ''}`} />
                </button>
              </span>
            </div>
            {refreshError && (
              <p role="alert" className="text-xs font-medium text-red-700">
                {t('orderStatus.refreshError')}
              </p>
            )}
          </div>
          <OrderStatusTimeline status={state.order.status} paymentProvider={state.order.paymentProvider} />
          <div className="mt-6">
            <OrderLineList lines={state.order.lines} />
          </div>
          <div className="mt-4 flex justify-between rounded-md bg-fokak-purple px-4 py-3 font-display text-xl font-extrabold text-white">
            <span>{t('checkout.total')}</span>
            <span className="text-fokak-yellow">{formatMoney(state.order.totalMinor, language)}</span>
          </div>
          <TeamScorePanel teamBacked={state.order.teamBacked} />
          <PaymentPanel
            order={state.order}
            token={state.token}
            onOrderUpdated={(order) => setState({ status: 'ready', order, token: state.token })}
          />
          <WhatsAppContact />
        </div>
      )}
      </StickerPanel>
      </Band>
    </>
  );
}
