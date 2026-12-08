import type { OrderStatus, PaymentProvider } from '@fokak/shared';
import { useLanguage } from '../../i18n/provider';
import type { TranslationKey } from '../../i18n/provider';
import { IconCheckCircle } from './icons';

// Rank in the normal (non-cancelled/non-refunded) lifecycle. PENDING_PAYMENT
// and AWAITING_VERIFICATION share rank 0 — both are "payment not confirmed
// yet" from the customer's point of view, which is exactly the anxious
// stretch this timeline exists to make less opaque. A COD order's very
// first status is already CONFIRMED (rank 1) per the payment adapter, so
// it naturally shows "Payment" as already reached — no special-casing
// needed beyond the label text itself.
const STATUS_RANK: Record<OrderStatus, number> = {
  PENDING_PAYMENT: 0,
  AWAITING_VERIFICATION: 0,
  CONFIRMED: 1,
  PREPARING: 2,
  OUT_FOR_DELIVERY: 3,
  DELIVERED: 4,
  CANCELLED: -1,
  REFUNDED: -1,
};

type Step = {
  key: string;
  minRank: number;
  label: TranslationKey;
  description: TranslationKey;
};

const STEPS: Step[] = [
  { key: 'placed', minRank: 0, label: 'orderStatus.timeline.placed.label', description: 'orderStatus.timeline.placed.description' },
  { key: 'payment', minRank: 1, label: 'orderStatus.timeline.payment.label', description: 'orderStatus.timeline.payment.descriptionPending' },
  { key: 'preparing', minRank: 2, label: 'orderStatus.timeline.preparing.label', description: 'orderStatus.timeline.preparing.description' },
  { key: 'outForDelivery', minRank: 3, label: 'orderStatus.timeline.outForDelivery.label', description: 'orderStatus.timeline.outForDelivery.description' },
  { key: 'delivered', minRank: 4, label: 'orderStatus.timeline.delivered.label', description: 'orderStatus.timeline.delivered.description' },
];

export default function OrderStatusTimeline({
  status,
  paymentProvider,
}: {
  status: OrderStatus;
  paymentProvider: PaymentProvider;
}) {
  const { t } = useLanguage();

  if (status === 'CANCELLED' || status === 'REFUNDED') {
    return (
      <div className="rounded-2xl border-2 border-fokak-purple bg-fokak-cream shadow-[4px_4px_0_#241F3A] rtl:shadow-[-4px_4px_0_#241F3A] px-5 py-4">
        <p className="font-display text-lg font-extrabold text-fokak-purple">
          {t(status === 'CANCELLED' ? 'orderStatus.timeline.cancelledTitle' : 'orderStatus.timeline.refundedTitle')}
        </p>
        <p className="mt-1 text-sm latin:font-medium text-fokak-purple/70">
          {t(status === 'CANCELLED' ? 'orderStatus.timeline.cancelledDescription' : 'orderStatus.timeline.refundedDescription')}
        </p>
      </div>
    );
  }

  const rank = STATUS_RANK[status];
  // The first step whose threshold hasn't been reached yet is "in
  // progress" — every step before it is done, everything after is upcoming.
  // If every step is reached (rank covers "delivered"), nothing is current.
  const currentIndex = STEPS.findIndex((step) => rank < step.minRank);

  return (
    <ol className="rounded-2xl border-2 border-fokak-purple bg-fokak-cream shadow-[4px_4px_0_#241F3A] rtl:shadow-[-4px_4px_0_#241F3A] px-5 py-4">
      {STEPS.map((step, index) => {
        const done = currentIndex === -1 || index < currentIndex;
        const current = index === currentIndex;
        const isLast = index === STEPS.length - 1;

        const description =
          step.key === 'payment'
            ? paymentProvider === 'COD'
              ? t('orderStatus.timeline.payment.descriptionCod')
              : done
                ? t('orderStatus.timeline.payment.descriptionDone')
                : t('orderStatus.timeline.payment.descriptionPending')
            : t(step.description);

        return (
          <li key={step.key} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span
                className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border-2 ${
                  done
                    ? 'border-fokak-purple bg-fokak-purple text-white'
                    : current
                      ? 'border-fokak-purple bg-fokak-cream text-fokak-purple'
                      : 'border-fokak-purple/15 bg-fokak-cream text-fokak-purple/30'
                }`}
              >
                {done ? (
                  <IconCheckCircle className="h-4 w-4" />
                ) : (
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      current ? 'animate-pulse motion-reduce:animate-none bg-fokak-purple' : 'bg-fokak-purple/20'
                    }`}
                  />
                )}
              </span>
              {!isLast && <span className={`mt-1 w-0.5 flex-1 ${done ? 'bg-fokak-purple' : 'bg-fokak-purple/10'}`} />}
            </div>
            <div className={isLast ? 'pb-0' : 'pb-6'}>
              <p className={`font-display text-base font-extrabold ${done || current ? 'text-fokak-purple' : 'text-fokak-purple/40'}`}>
                {t(step.label)}
              </p>
              <p className={`mt-0.5 text-sm latin:font-medium ${done || current ? 'text-fokak-purple/70' : 'text-fokak-purple/35'}`}>
                {description}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
