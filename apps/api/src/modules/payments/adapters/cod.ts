import type { PaymentProvider } from '../provider.js';

// Cash on delivery needs no upfront payment step — the order goes straight
// to CONFIRMED, payment happens (and gets reconciled by staff) at delivery.
export const codProvider: PaymentProvider = {
  async initiate() {
    return {
      initialOrderStatus: 'CONFIRMED',
      initialPaymentStatus: 'UNPAID',
      instructions: null,
    };
  },
};
