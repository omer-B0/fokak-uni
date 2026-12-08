import type { Queryable } from '../../db/client.js';
import type { OrderStatus } from '../../lib/order-status.js';

export type PaymentInitiationContext = {
  orderNumber: string;
  totalMinor: number;
};

export type PaymentInitiationResult = {
  // Where the order starts — decided entirely by the adapter, never by an
  // `if (provider === ...)` in the orders service (decision #10).
  initialOrderStatus: OrderStatus;
  initialPaymentStatus: 'UNPAID' | 'PENDING_REVIEW' | 'PAID' | 'FAILED' | 'REFUNDED';
  // Snapshotted onto orders.payment_instructions verbatim — shape is
  // provider-specific (e.g. { handle, amountMinor, reference } for
  // INSTAPAY_MANUAL), null for providers with nothing to tell the customer.
  instructions: Record<string, unknown> | null;
};

export interface PaymentProvider {
  initiate(db: Queryable, context: PaymentInitiationContext): Promise<PaymentInitiationResult>;
}
