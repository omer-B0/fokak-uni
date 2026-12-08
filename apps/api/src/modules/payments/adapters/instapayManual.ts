import { realSettingOrNull } from '@fokak/shared';
import type { Queryable } from '../../../db/client.js';
import { AppError } from '../../../lib/errors.js';
import { findSettingByKey } from '../../settings/repository.js';
import type { PaymentProvider } from '../provider.js';

// Matches the project's design notes §5's own example settings key.
export const INSTAPAY_HANDLE_SETTING_KEY = 'instapay.handle';

/** The InstaPay handle, or null while it is unset or still a placeholder (packages/shared/src/lib/placeholders.ts). */
export async function getRealInstapayHandle(db: Queryable): Promise<string | null> {
  const setting = await findSettingByKey(db, INSTAPAY_HANDLE_SETTING_KEY);
  return realSettingOrNull(setting?.value);
}

// Never hardcoded — read from the settings table (see db/seed.ts for the
// placeholder seeded there, and the project's design notes §9 for the "replace this" note).
export const instapayManualProvider: PaymentProvider = {
  async initiate(db, context) {
    const handle = await getRealInstapayHandle(db);

    // REFUSED WHILE THE HANDLE IS NOT REAL (2026-09-28): unset, blank, or still the seeded "@fokak-REPLACE-ME".
    // Before, a placeholder handle took the order and left the customer on a payment screen with nowhere to send
    // the money (and an unset one was a 500). A 409 inside the order transaction writes no row. It lifts by
    // itself: the handle is read on every order, so setting a real one in the admin re-enables InstaPay at once.
    if (!handle) {
      throw new AppError(
        409,
        'INSTAPAY_UNAVAILABLE',
        'InstaPay handle is not configured — set the "instapay.handle" setting first',
      );
    }

    return {
      initialOrderStatus: 'PENDING_PAYMENT',
      initialPaymentStatus: 'UNPAID',
      instructions: {
        handle,
        amountMinor: context.totalMinor,
        reference: context.orderNumber,
      },
    };
  },
};
