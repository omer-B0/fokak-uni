import { codProvider } from './adapters/cod.js';
import { instapayManualProvider } from './adapters/instapayManual.js';
import { posCashProvider } from './adapters/posCash.js';
import { posInstapayProvider } from './adapters/posInstapay.js';
import type { PaymentProvider } from './provider.js';

type RegisteredProvider = 'COD' | 'INSTAPAY_MANUAL' | 'POS_CASH' | 'POS_INSTAPAY';

const paymentProviders = {
  COD: codProvider,
  INSTAPAY_MANUAL: instapayManualProvider,
  POS_CASH: posCashProvider,
  POS_INSTAPAY: posInstapayProvider,
} as const satisfies Record<RegisteredProvider, PaymentProvider>;

export function getPaymentProvider(provider: RegisteredProvider): PaymentProvider {
  return paymentProviders[provider];
}
