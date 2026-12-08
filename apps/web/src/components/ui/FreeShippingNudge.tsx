import type { QuoteResponse } from '@fokak/shared';
import { useLanguage } from '../../i18n/provider';
import { formatMoney } from '../../lib/formatMoney';
import { IconCheckCircle } from './icons';

// Reads the threshold straight off the resolved shipping zone (a real
// shipping_zones.free_shipping_threshold_minor value from the API) and does
// simple integer subtraction against the real subtotal — never a guessed
// or rounded number. Renders nothing when there's no resolved zone (no
// governorate entered yet) or the zone has no free-shipping offer at all,
// rather than fabricating a threshold to show something.
export default function FreeShippingNudge({ quote }: { quote: QuoteResponse | null }) {
  const { language, t } = useLanguage();

  const threshold = quote?.shippingZone?.freeShippingThresholdMinor;
  if (quote === null || threshold == null) return null;

  const remaining = threshold - quote.subtotalMinor;

  if (remaining <= 0) {
    return (
      <p
        role="status"
        className="flex items-center gap-2 rounded-xl bg-green-50 px-4 py-3 text-sm font-bold latin:font-medium text-green-800"
      >
        <IconCheckCircle className="h-5 w-5 flex-shrink-0" />
        {t('shipping.freeUnlocked')}
      </p>
    );
  }

  return (
    <p role="status" className="rounded-xl bg-fokak-yellow/40 px-4 py-3 text-sm font-bold latin:font-medium text-fokak-purple">
      {t('shipping.freeNudge').replace('{amount}', formatMoney(remaining, language))}
    </p>
  );
}
