import { orderStatusEnum } from '../db/schema/index.js';

export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];

// The V1 order lifecycle. Not enforced anywhere yet (that lands in Phase 6
// per the project's design notes §8 — "order status machine enforced everywhere") — this is
// the pure lookup table Phase 4/6 will consume, kept here since orders
// first exist as of this phase and §6.2 names it as required test coverage.
export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: ['AWAITING_VERIFICATION', 'CANCELLED'],
  AWAITING_VERIFICATION: ['CONFIRMED', 'PENDING_PAYMENT', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['OUT_FOR_DELIVERY', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELLED'],
  DELIVERED: ['REFUNDED'],
  // A CANCELLED order whose payment was already verified PAID (e.g. an
  // InstaPay order cancelled after paying, before delivery) needs a way to
  // record the customer was refunded. Deliberately routed through CANCELLED
  // rather than allowed directly from CONFIRMED/PREPARING/OUT_FOR_DELIVERY,
  // so "we cancelled this" and "we refunded this" stay two distinct,
  // separately-audited order_events rows. The paymentStatus === 'PAID'
  // requirement and the payment_status='REFUNDED' write both live in
  // orders/service.ts's transitionOrderStatusAdmin, not here — this table
  // stays a pure, order-row-independent lookup.
  CANCELLED: ['REFUNDED'],
  REFUNDED: [],
};

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_STATUS_TRANSITIONS[from].includes(to);
}
