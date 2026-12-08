import { describe, expect, it } from 'vitest';
import {
  canTransitionOrderStatus,
  ORDER_STATUS_TRANSITIONS,
  type OrderStatus,
} from '../order-status.js';

describe('canTransitionOrderStatus', () => {
  it('allows the documented happy-path progression', () => {
    expect(canTransitionOrderStatus('PENDING_PAYMENT', 'AWAITING_VERIFICATION')).toBe(true);
    expect(canTransitionOrderStatus('AWAITING_VERIFICATION', 'CONFIRMED')).toBe(true);
    expect(canTransitionOrderStatus('CONFIRMED', 'PREPARING')).toBe(true);
    expect(canTransitionOrderStatus('PREPARING', 'OUT_FOR_DELIVERY')).toBe(true);
    expect(canTransitionOrderStatus('OUT_FOR_DELIVERY', 'DELIVERED')).toBe(true);
    expect(canTransitionOrderStatus('DELIVERED', 'REFUNDED')).toBe(true);
  });

  it('allows cancellation from any non-terminal status', () => {
    const nonTerminal: OrderStatus[] = [
      'PENDING_PAYMENT',
      'AWAITING_VERIFICATION',
      'CONFIRMED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
    ];
    for (const status of nonTerminal) {
      expect(canTransitionOrderStatus(status, 'CANCELLED')).toBe(true);
    }
  });

  it('treats REFUNDED as fully terminal, and CANCELLED as terminal except for a refund', () => {
    // CANCELLED -> REFUNDED exists in the pure table for an order whose
    // payment was already collected before it was cancelled — the
    // paymentStatus === 'PAID' business rule that actually gates it lives
    // in orders/service.ts's transitionOrderStatusAdmin (see its
    // integration tests), not in this order-row-independent lookup table.
    expect(ORDER_STATUS_TRANSITIONS.CANCELLED).toEqual(['REFUNDED']);
    expect(ORDER_STATUS_TRANSITIONS.REFUNDED).toEqual([]);
    expect(canTransitionOrderStatus('CANCELLED', 'CONFIRMED')).toBe(false);
    expect(canTransitionOrderStatus('CANCELLED', 'REFUNDED')).toBe(true);
    expect(canTransitionOrderStatus('REFUNDED', 'DELIVERED')).toBe(false);
  });

  it('rejects skipping stages forward', () => {
    expect(canTransitionOrderStatus('PENDING_PAYMENT', 'CONFIRMED')).toBe(false);
    expect(canTransitionOrderStatus('CONFIRMED', 'DELIVERED')).toBe(false);
  });

  it('rejects moving backward except the verification-rejected case', () => {
    expect(canTransitionOrderStatus('CONFIRMED', 'PENDING_PAYMENT')).toBe(false);
    expect(canTransitionOrderStatus('AWAITING_VERIFICATION', 'PENDING_PAYMENT')).toBe(true);
  });
});
