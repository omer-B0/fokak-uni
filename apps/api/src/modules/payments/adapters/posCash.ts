import type { PaymentProvider } from '../provider.js';

// FOKAK OS Phase E — a booth cash sale is settled in the staff member's
// hand before the sale is even recorded, so like COD there's nothing to
// verify after the fact: straight to CONFIRMED/PAID, no instructions.
export const posCashProvider: PaymentProvider = {
  async initiate() {
    return {
      initialOrderStatus: 'CONFIRMED',
      initialPaymentStatus: 'PAID',
      instructions: null,
    };
  },
};
