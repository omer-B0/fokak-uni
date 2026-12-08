import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { CreateOrderResponse, OrderSummary } from '@fokak/shared';
import Badge from '../../components/ui/Badge';
import Card from '../../components/ui/Card';
import Cross from '../../components/ui/Cross';
import DotCluster from '../../components/ui/DotCluster';
import EmptyState from '../../components/ui/EmptyState';
import { IconRefresh } from '../../components/ui/icons';
import OrderStatusTimeline from '../../components/ui/OrderStatusTimeline';
import SectionWave, { WAVE_HEIGHT } from '../../components/ui/SectionWave';
import Smiley from '../../components/ui/Smiley';
import Sparkle from '../../components/ui/Sparkle';
import Squiggle from '../../components/ui/Squiggle';
import TeamMascot from '../../components/mascots/TeamMascot';
import { useLanguage } from '../../i18n/provider';
import { formatMoney } from '../../lib/formatMoney';
import { ORDER_STATUS_I18N_KEY, ORDER_STATUS_TONE } from '../../lib/orderStatusLabels';
import { useOrderStatusPolling } from '../../lib/useOrderStatusPolling';
import WhatsAppContact from '../../components/ui/WhatsAppContact';
import OrderLineList from './OrderLineList';
import PaymentPanel from './PaymentPanel';
import TeamScorePanel from './TeamScorePanel';
import TrackingLinkCard from './TrackingLinkCard';

// The celebration confetti — mostly sparkle/cross/dot-cluster/squiggle
// (the project's design notes §1's "sophisticated end"), one smiley kept as the single
// occasional-punctuation instance rather than the whole field being
// smileys.
type ConfettiPiece = { shape: 'sparkle' | 'cross' | 'dots' | 'squiggle' | 'smiley'; color: string; className: string };
const CONFETTI: ConfettiPiece[] = [
  { shape: 'sparkle', color: 'text-fokak-yellow', className: 'left-[8%] top-6 h-8 w-8 -rotate-12' },
  { shape: 'cross', color: 'text-fokak-orange', className: 'right-[12%] top-2 h-6 w-6 rotate-6' },
  { shape: 'smiley', color: '', className: 'left-[20%] bottom-4 h-6 w-6 rotate-12' },
  { shape: 'dots', color: 'text-fokak-teal', className: 'right-[6%] bottom-8 h-9 w-9 -rotate-6' },
  { shape: 'squiggle', color: 'text-[#FA9501]', className: 'left-[38%] top-10 h-4 w-10 rotate-12' },
  { shape: 'sparkle', color: 'text-fokak-yellow', className: 'right-[28%] bottom-2 h-6 w-6 -rotate-12' },
];

export default function OrderConfirmationPage() {
  const { language, t } = useLanguage();
  const location = useLocation();
  // Checkout hands over the order AND its lookup token (POST /orders' answer). The token is kept apart: refreshed copies
  // of the order (POST /orders/track) never carry it.
  const created = location.state as CreateOrderResponse | null;
  const [order, setOrder] = useState<OrderSummary | null>(created);
  const token = created?.lookupToken ?? null;
  // Fixes a real bug: this page used to only ever hold the OrderSummary
  // from the moment checkout succeeded (router navigation state) and never
  // refetched it — so a later admin status change never reached an
  // already-open tab, even across a hard refresh (browsers persist
  // history.state across a reload of the same entry). This refetches once
  // immediately and every 30s after that.
  const { refreshing, refreshNow, refreshError } = useOrderStatusPolling(order, token, setOrder);


  if (!order) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-8">
        <EmptyState
          message={t('orderStatus.noConfirmation')}
          action={
            <Link to="/orders/lookup" className="link-pop inline-block font-semibold latin:font-bold text-fokak-purple [--link-hover:#471E87]">
              {t('nav.orderLookup')}
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div>
      {/* The celebration moment — full-bleed colour block with the smiley
          motif scattered like confetti, not a quiet centered checkmark. */}
      <section className="relative overflow-hidden bg-fokak-purple pb-20 pt-14 text-center sm:pb-28 sm:pt-20">
        {CONFETTI.map((c, i) => {
          if (c.shape === 'smiley') {
            return (
              <Smiley
                key={i}
                face="#FDEBDB"
                features="#471E87"
                className={`pointer-events-none absolute ${c.className}`}
              />
            );
          }
          const ShapeComponent = { sparkle: Sparkle, cross: Cross, dots: DotCluster, squiggle: Squiggle }[c.shape];
          return (
            <ShapeComponent key={i} className={`pointer-events-none absolute ${c.className} ${c.color}`} />
          );
        })}
        <div className="relative mx-auto flex max-w-2xl flex-col items-center gap-3 px-4">
          {/* `celebrating` rather than the earlier one-shot hop —
              direct feedback that the character read as "standing there"
              on the page that should feel like the biggest moment on the
              site. This one throws its arms up and loops, so it's still
              going while the customer reads their team and the score
              beneath it. Brownie only when the order
              is brownie-only;
              cookie for a cookie order, a mixed "both" order, or when the
              order carries no team lean at all (order.teamBacked === null,
              e.g. no team-eligible items) — a sensible single default rather
              than showing both characters here. */}
          <TeamMascot
            team={order.teamBacked === 'brownie' ? 'brownie' : 'cookie'}
            pose="celebrating"
            animated
            title={t('orderStatus.confirmationTitle')}
            className="h-20 w-20 sm:h-28 sm:w-28"
          />
          <h1 className="font-brand text-4xl font-extrabold leading-[0.95] tracking-tight text-fokak-yellow sm:text-6xl">
            {t('orderStatus.confirmationTitle')}
          </h1>
          <p className="text-white/95">
            {t('orderStatus.orderNumber')}: <strong className="text-white">{order.orderNumber}</strong>
          </p>
          <span aria-live="polite">
            <Badge tone={ORDER_STATUS_TONE[order.status]}>{t(ORDER_STATUS_I18N_KEY[order.status])}</Badge>
          </span>
          {/* THE TEAM SCORE, IN THE CELEBRATION (owner, 2026-10-06). The animated Team Cookie vs Team Brownie
              pop-up is gone (its thrown cookie passed through the other character on a phone); the score it
              carried lives here, in the moment that already celebrates the order, so the feature stays seen. */}
          <TeamScorePanel teamBacked={order.teamBacked} className="mt-2 w-full max-w-md text-start" />
        </div>
        <SectionWave mirror className={`pointer-events-none absolute inset-x-0 bottom-0 w-full text-fokak-cream ${WAVE_HEIGHT}`} />
      </section>

      <div className="mx-auto max-w-2xl px-4 py-8">
        {token && <TrackingLinkCard token={token} />}
        <div className="mb-2 flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={refreshNow}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold latin:font-bold text-fokak-purple hover:bg-fokak-purple/5 disabled:opacity-50"
          >
            <IconRefresh className={`h-4 w-4 ${refreshing ? 'animate-spin motion-reduce:animate-none' : ''}`} />
            {t('orderStatus.refreshStatus')}
          </button>
          {refreshError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {t('orderStatus.refreshError')}
            </p>
          )}
        </div>
        <OrderStatusTimeline status={order.status} paymentProvider={order.paymentProvider} />

        <div className="mt-6">
          <OrderLineList lines={order.lines} />
        </div>

        <Card sharp className="mt-4 space-y-1 text-sm latin:font-medium">
          <div className="flex justify-between">
            <span>{t('checkout.subtotal')}</span>
            <span>{formatMoney(order.subtotalMinor, language)}</span>
          </div>
          <div className="flex justify-between">
            <span>{t('checkout.shipping')}</span>
            <span>{formatMoney(order.shippingFeeMinor, language)}</span>
          </div>
        </Card>
        <div className="mt-3 flex justify-between rounded-md bg-fokak-purple px-4 py-3 font-display text-xl font-extrabold text-white">
          <span>{t('checkout.total')}</span>
          <span className="text-fokak-yellow">{formatMoney(order.totalMinor, language)}</span>
        </div>

        {token && <PaymentPanel order={order} token={token} onOrderUpdated={setOrder} />}
        <WhatsAppContact />
      </div>
    </div>
  );
}
