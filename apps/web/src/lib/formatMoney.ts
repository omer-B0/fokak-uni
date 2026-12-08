import { CURRENCY } from '@fokak/shared';
import type { Language } from '../i18n/provider';

// priceMinor is EGP piastres (decision #1) — never format money outside the
// frontend, and never do float arithmetic on it before this conversion.
//
// numberingSystem: 'latn' pins digits to 0-9 in both languages. Without it,
// Intl's "ar-EG" locale defaults to Eastern Arabic-Indic numerals (٠١٢٣...),
// which would make prices the only thing on the page using a different
// numeral system than order numbers and phone numbers (both always Western
// digits, client and server) — readable numerals means one numeral system
// throughout, not "correct per locale" in isolation.
export function formatMoney(priceMinor: number, language: Language): string {
  const major = priceMinor / 100;
  const locale = language === 'ar' ? 'ar-EG' : 'en-EG';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: CURRENCY,
    numberingSystem: 'latn',
  }).format(major);
}
