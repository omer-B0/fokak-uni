import type { CartLineError } from '@fokak/shared';
import type { TranslationKey } from '../i18n/provider';

// CheckoutPage's stale-cart-line list (409 STALE_CART) used to render
// `lineError.code` verbatim — a raw backend enum string like
// "VARIANT_SOLD_OUT" shown straight to the customer. This maps every code
// priceCart.ts can produce (see packages/shared/src/contracts/checkout.ts's
// cartLineErrorCodeSchema) to a translated, line-specific explanation.
export const CART_LINE_ERROR_I18N_KEY: Record<CartLineError['code'], TranslationKey> = {
  EMPTY_SELECTION: 'checkout.staleLineErrors.emptySelection',
  VARIANT_NOT_FOUND: 'checkout.staleLineErrors.variantNotFound',
  VARIANT_NOT_BOX_ELIGIBLE: 'checkout.staleLineErrors.variantNotEligible',
  VARIANT_SOLD_OUT: 'checkout.staleLineErrors.variantSoldOut',
  VARIANT_BELOW_MIN: 'checkout.staleLineErrors.variantBelowMin',
  VARIANT_ABOVE_MAX: 'checkout.staleLineErrors.variantAboveMax',
  CAPACITY_EXCEEDED: 'checkout.staleLineErrors.capacityExceeded',
  CAPACITY_NOT_FULL: 'checkout.staleLineErrors.capacityNotFull',
  BOX_SIZE_NOT_FOUND: 'checkout.staleLineErrors.boxSizeNotFound',
  BOX_NOT_PRICED: 'checkout.staleLineErrors.boxNotPriced',
  BOX_SIZE_INACTIVE: 'checkout.staleLineErrors.boxSizeNotFound',
  VARIANT_NOT_PRICED: 'checkout.staleLineErrors.notForSale',
  PRODUCT_NOT_AVAILABLE: 'checkout.staleLineErrors.notForSale',
  SAUCE_COUNT_MISMATCH: 'checkout.staleLineErrors.sauceCountMismatch',
  SAUCE_NOT_FOUND: 'checkout.staleLineErrors.sauceNotFound',
  SAUCE_NOT_A_SAUCE: 'checkout.staleLineErrors.sauceNotASauce',
  SAUCE_LIMIT_EXCEEDED: 'checkout.staleLineErrors.sauceLimit',
};

export function cartLineErrorMessage(error: CartLineError, t: (key: TranslationKey) => string): string {
  // The sauce cap's message names the cap itself (the server sends it as `capacity`), never a number typed into the copy.
  return t(CART_LINE_ERROR_I18N_KEY[error.code]).replace('{max}', String(error.capacity ?? ''));
}
