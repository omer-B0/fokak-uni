// A CUSTOMER-FACING SETTING THAT STILL HOLDS ITS PLACEHOLDER IS NOT SHOWN (owner, 2026-09-28).
//
// Checkout's first line read "Store hours: PLACEHOLDER — Daily, 10am – 10pm" to every customer, the footer
// and the Contact page linked to WhatsApp +201000000000, and an InstaPay order said "send to
// @fokak-REPLACE-ME". The rule: if a value is unset, empty, or still the seeded stand-in, the line that
// would show it is omitted entirely — never shown half-filled, never replaced with invented text.
//
// One definition, used by the API (public settings, legal pages) and the storefront (the InstaPay handle,
// which is snapshotted on each order, so the API cannot clean it after the fact).

// Markers the seed wrote into every stand-in text (db/seed.ts), in both languages.
const MARKERS = [/placeholder/i, /replace[-_ ]?me/i, /نص مؤقت/];

// Seeded stand-ins that carry no marker, compared on their digits only.
const DUMMY_DIGITS = new Set(['201000000000']);

export function isPlaceholderSetting(value: unknown): boolean {
  if (typeof value !== 'string') return true;
  const text = value.trim();
  if (text === '') return true;
  if (MARKERS.some((marker) => marker.test(text))) return true;
  const digits = text.replace(/\D/g, '');
  return digits !== '' && DUMMY_DIGITS.has(digits);
}

/** The value, or null when it is unset, empty or still a placeholder. */
export function realSettingOrNull(value: unknown): string | null {
  return isPlaceholderSetting(value) ? null : (value as string).trim();
}
