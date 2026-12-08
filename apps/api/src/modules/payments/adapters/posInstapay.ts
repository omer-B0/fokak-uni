import type { PaymentProvider } from '../provider.js';

// FOKAK OS Phase E — deliberately NOT the same adapter as INSTAPAY_MANUAL:
// a booth InstaPay payment is visually confirmed by the staff member on
// their own phone before the sale is recorded at all, so there is no
// proof-submission/admin-verification workflow to run. Same "already
// settled" shape as posCashProvider.
export const posInstapayProvider: PaymentProvider = {
  async initiate() {
    return {
      initialOrderStatus: 'CONFIRMED',
      initialPaymentStatus: 'PAID',
      instructions: null,
    };
  },
};
