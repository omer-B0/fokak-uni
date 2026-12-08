import { isPlaceholderSetting } from '@fokak/shared';
import { useRef, useState } from 'react';
import type { OrderSummary } from '@fokak/shared';
import Badge from '../../components/ui/Badge';
import { focusFirstInvalid } from '../../lib/focusFirstInvalid';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import { TextField } from '../../components/ui/Field';
import Spinner from '../../components/ui/Spinner';
import { useLanguage } from '../../i18n/provider';
import { apiPost } from '../../lib/apiClient';
import { busyMessageKey } from '../../lib/busyError';
import { validatePaymentReference, type FieldError } from '../../lib/checkoutValidation';
import { formatMoney } from '../../lib/formatMoney';

type SubmitState = 'idle' | 'submitting' | 'error';

// Shown on both the order confirmation page and the order tracking page — both hold the order's lookup token (from
// checkout, or from the tracking link), which is what a reference is sent with (2026-10-25).
export default function PaymentPanel({
  order,
  token,
  onOrderUpdated,
}: {
  order: OrderSummary;
  /** The order's lookup token — the guest's key for sending a payment reference (2026-10-25). */
  token: string;
  onOrderUpdated: (order: OrderSummary) => void;
}) {
  // See lib/focusFirstInvalid.ts — an error the customer can't see is
  // the same as no error at all.
  const formRef = useRef<HTMLFormElement>(null);
  const { language, t } = useLanguage();
  const [reference, setReference] = useState('');
  const [referenceError, setReferenceError] = useState<FieldError>(null);
  const [submitState, setSubmitState] = useState<SubmitState>('idle');
  const [busyKey, setBusyKey] = useState<ReturnType<typeof busyMessageKey>>(null);

  if (order.paymentProvider === 'COD') {
    return (
      <Card className="mt-6">
        <h2 className="mb-1 font-display text-lg font-bold text-fokak-purple">{t('orderStatus.payment.title')}</h2>
        <p className="text-sm latin:font-medium text-fokak-purple/70">{t('orderStatus.payment.codNote')}</p>
      </Card>
    );
  }

  // The only status from which a reference can be (re)submitted — see
  // submitPaymentProof's canTransitionOrderStatus check on the server.
  // Covers both the never-submitted-yet UNPAID state and the FAILED
  // (rejected, resubmit) state, since both leave the order at
  // PENDING_PAYMENT.
  const canSubmit = order.status === 'PENDING_PAYMENT';

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    // Scheduled once up front rather than repeated at every early return
    // below, and inside requestAnimationFrame so it runs after React has
    // painted whatever this submit produced — the aria-invalid and
    // role=alert markup it looks for doesn't exist before then. A no-op
    // when the submit succeeds and nothing matches.
    requestAnimationFrame(() => focusFirstInvalid(formRef.current));
    const error = validatePaymentReference(reference);
    if (error) {
      setReferenceError(error);
      return;
    }
    setReferenceError(null);
    setSubmitState('submitting');
    try {
      // By the order's lookup token (2026-10-25) — the counting order number opens nothing on its own.
      const updated = await apiPost<OrderSummary>('/orders/track/payment-proof', { token, reference: reference.trim() });
      setSubmitState('idle');
      setReference('');
      onOrderUpdated(updated);
    } catch (error) {
      setBusyKey(busyMessageKey(error));
      setSubmitState('error');
    }
  }

  return (
    <Card className="mt-6">
      <h2 className="mb-3 font-display text-lg font-bold text-fokak-purple">{t('orderStatus.payment.title')}</h2>

      {order.paymentStatus === 'PAID' && <Badge tone="success">{t('orderStatus.payment.confirmed')}</Badge>}
      {order.paymentStatus === 'PENDING_REVIEW' && (
        <Badge tone="warning">{t('orderStatus.payment.underReview')}</Badge>
      )}
      {order.paymentStatus === 'FAILED' && (
        <div className="space-y-1">
          <Badge tone="error">{t('orderStatus.payment.rejected')}</Badge>
          {order.paymentRejectionReason && (
            <p className="text-sm latin:font-medium text-fokak-purple/70">
              {t('orderStatus.payment.rejectedReason')}: {order.paymentRejectionReason}
            </p>
          )}
        </div>
      )}
      {order.paymentStatus === 'UNPAID' && order.status === 'PENDING_PAYMENT' && (
        <Badge tone="info">{t('orderStatus.payment.awaiting')}</Badge>
      )}

      {order.paymentInstructions && canSubmit && (
        <div className="mt-4 space-y-1 rounded-xl bg-fokak-cream px-4 py-3 text-sm latin:font-medium">
          <p className="font-semibold latin:font-bold text-fokak-purple">{t('orderStatus.payment.instructionsTitle')}</p>
          {/* The handle is snapshotted on the order, so a placeholder one ("@fokak-REPLACE-ME") lives on in
              every order placed while it was set. Omitted, not shown (packages/shared/src/lib/placeholders.ts). */}
          {!isPlaceholderSetting(order.paymentInstructions.handle) && (
            <p>
              {t('orderStatus.payment.instructionsHandle')}: <strong>{order.paymentInstructions.handle}</strong>
            </p>
          )}
          <p>
            {t('orderStatus.payment.instructionsAmount')}:{' '}
            <strong>{formatMoney(order.paymentInstructions.amountMinor, language)}</strong>
          </p>
          <p>
            {t('orderStatus.payment.instructionsReference')}: <strong>{order.paymentInstructions.reference}</strong>
          </p>
        </div>
      )}

      {canSubmit && (
        <form ref={formRef} onSubmit={handleSubmit} className="mt-4 space-y-3">
          <TextField
            label={t('orderStatus.payment.formReferenceLabel')}
            value={reference}
            onChange={(event) => {
              setReference(event.target.value);
              setReferenceError(null);
            }}
            error={referenceError && t(referenceError)}
          />
          <Button type="submit" disabled={submitState === 'submitting'}>
            {submitState === 'submitting' && <Spinner className="h-4 w-4" />}
            {submitState === 'submitting' ? t('orderStatus.payment.formSubmitting') : t('orderStatus.payment.formSubmit')}
          </Button>
          {submitState === 'error' && (
            <p role="alert" className="text-sm font-medium text-red-700">
              {busyKey ? t(busyKey) : t('orderStatus.payment.formError')}
            </p>
          )}
        </form>
      )}
    </Card>
  );
}
