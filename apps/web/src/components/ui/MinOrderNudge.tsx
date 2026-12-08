import type { QuoteResponse } from '@fokak/shared';
import { useLanguage } from '../../i18n/provider';
import { formatMoney } from '../../lib/formatMoney';

// Mirrors FreeShippingNudge: reads the real checkout.minOrderMinor setting
// off the quote (never a guessed or rounded number) and does simple integer
// subtraction against the real subtotal. Renders nothing once the minimum
// is met or when none is configured — the submit button being enabled is
// itself the "you're good" signal, no need for a second banner like
// FreeShippingNudge's "unlocked" state.
export default function MinOrderNudge({ quote }: { quote: QuoteResponse | null }) {
  const { language, t } = useLanguage();

  const minOrderMinor = quote?.minOrderMinor;
  if (quote === null || minOrderMinor == null) return null;

  const remaining = minOrderMinor - quote.subtotalMinor;
  if (remaining <= 0) return null;

  return (
    <p role="status" className="rounded-xl bg-fokak-orange/15 px-4 py-3 text-sm font-bold latin:font-medium text-fokak-purple">
      {t('checkout.minOrderNudge').replace('{amount}', formatMoney(remaining, language))}
    </p>
  );
}
