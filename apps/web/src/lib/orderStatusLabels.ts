import type { OrderStatus } from '@fokak/shared';
import type { BadgeTone } from '../components/ui/Badge';
import type { TranslationKey } from '../i18n/provider';

export const ORDER_STATUS_I18N_KEY: Record<OrderStatus, TranslationKey> = {
  PENDING_PAYMENT: 'orderStatus.value.pendingPayment',
  AWAITING_VERIFICATION: 'orderStatus.value.awaitingVerification',
  CONFIRMED: 'orderStatus.value.confirmed',
  PREPARING: 'orderStatus.value.preparing',
  OUT_FOR_DELIVERY: 'orderStatus.value.outForDelivery',
  DELIVERED: 'orderStatus.value.delivered',
  CANCELLED: 'orderStatus.value.cancelled',
  REFUNDED: 'orderStatus.value.refunded',
};

export const ORDER_STATUS_TONE: Record<OrderStatus, BadgeTone> = {
  PENDING_PAYMENT: 'warning',
  AWAITING_VERIFICATION: 'warning',
  CONFIRMED: 'success',
  PREPARING: 'info',
  OUT_FOR_DELIVERY: 'info',
  DELIVERED: 'success',
  CANCELLED: 'error',
  REFUNDED: 'neutral',
};
