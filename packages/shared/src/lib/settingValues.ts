// WHAT EACH SETTING HOLDS, AND HOW A PERSON TYPES IT (owner, 2026-10-05).
//
// Admin → Settings used to take only JSON: a phone number had to be typed as "01011010197", with the quotes, and
// a bare 01011010197 was refused with "Value must be valid JSON". Every setting FOKAK uses is plain text, yes/no or
// a number — none holds an object or a list — so a person now types the plain value and this turns it into the
// right stored type. The same table checks values the API receives, so a direct API call cannot store "yes" in
// store.open either.
//
// A key not listed here is free-form: a value starting with { or [ must be valid JSON (an object or a list);
// anything else is stored as text. Add a key here when code starts reading it.
//
// MONEY IS TYPED IN POUNDS (owner, 2026-10-09). A `money` key is STORED in piastres (decision #1, like every amount in
// the system) but a person TYPES pounds — 100 for EGP 100.00, 45.50 for EGP 45.50 — exactly as in every other admin
// money field. It used to take raw piastres with only a hint as a guard, so typing 100 for a EGP 100 minimum order set
// it to EGP 1. The API still receives and checks piastres (a whole number); only the form converts.

export type SettingKind = 'text' | 'boolean' | 'integer' | 'number' | 'money';

export const SETTING_KINDS: Readonly<Record<string, SettingKind>> = {
  'instapay.handle': 'text',
  'contact.whatsapp': 'text',
  'store.open': 'boolean',
  'store.closedMessageEn': 'text',
  'store.closedMessageAr': 'text',
  'store.hoursEn': 'text',
  'store.hoursAr': 'text',
  'checkout.minOrderMinor': 'money',
  'legal.terms.en': 'text',
  'legal.terms.ar': 'text',
  'legal.refund.en': 'text',
  'legal.refund.ar': 'text',
  'legal.privacy.en': 'text',
  'legal.privacy.ar': 'text',
  'legal.delivery.en': 'text',
  'legal.delivery.ar': 'text',
  'planning.fixedOpexMinor': 'money',
  'planning.boothRentMinor': 'money',
  'planning.operatingDaysPerMonth': 'integer',
  'planning.operatingHoursPerDay': 'number',
  'planning.avgOrderValueMinor': 'money',
};

/** What to type, for the form's hint. */
export function settingHint(key: string): string {
  const kind = SETTING_KINDS[key.trim()];
  if (kind === 'text') return 'Type the text exactly as it should appear — no quotes needed.';
  if (kind === 'boolean') return 'Type yes or no (true/false also work).';
  if (kind === 'money') return 'In pounds: type 100 for EGP 100.00, or 45.50 for EGP 45.50.';
  if (kind === 'integer') return 'A whole number, e.g. 26.';
  if (kind === 'number') return 'A number, e.g. 10 or 7.5.';
  return 'Plain text. For a list or an object, type it as JSON starting with [ or {.';
}

export type SettingParse = { ok: true; value: unknown } | { ok: false; message: string };

const YES = new Set(['true', 'yes', 'y', 'on', '1']);
const NO = new Set(['false', 'no', 'n', 'off', '0']);

/** What a person typed in the form → the value to store. */
export function parseSettingInput(key: string, raw: string): SettingParse {
  const kind = SETTING_KINDS[key.trim()];
  const typed = raw.trim();
  if (typed === '') {
    return { ok: false, message: 'Enter a value. To remove a setting, use Delete on its row instead.' };
  }
  // The old habit keeps working: "01011010197", with quotes, is the text 01011010197.
  const unquoted = /^".*"$/s.test(typed) ? safeJsonString(typed) ?? typed : typed;

  if (kind === 'text') return { ok: true, value: unquoted };
  if (kind === 'boolean') {
    const word = unquoted.toLowerCase();
    if (YES.has(word)) return { ok: true, value: true };
    if (NO.has(word)) return { ok: true, value: false };
    return { ok: false, message: `${key} is a yes/no setting. Type yes or no.` };
  }
  if (kind === 'money') {
    const minor = poundsToMinor(unquoted);
    return minor === null
      ? { ok: false, message: `${key} is an amount in pounds. Type it like 100 or 45.50 — at most two digits after the point.` }
      : { ok: true, value: minor };
  }
  if (kind === 'integer' || kind === 'number') {
    const cleaned = unquoted.replace(/[,\s]/g, '');
    const num = Number(cleaned);
    if (cleaned === '' || !Number.isFinite(num)) {
      return { ok: false, message: `${key} is a number. Type digits only, e.g. 26.` };
    }
    if (kind === 'integer' && !Number.isInteger(num)) {
      return { ok: false, message: `${key} is a whole number — no decimal point.` };
    }
    if (num < 0) return { ok: false, message: `${key} can't be negative.` };
    return { ok: true, value: num };
  }
  // Not a known key: free-form.
  if (/^[[{]/.test(typed)) {
    try {
      return { ok: true, value: JSON.parse(typed) };
    } catch {
      return {
        ok: false,
        message: 'This starts like a list or an object but is not written correctly. Check the brackets, commas and quotes — or, for plain text, remove the leading [ or {.',
      };
    }
  }
  return { ok: true, value: unquoted };
}

/**
 * Pounds as a person types them ("100", "45.50", "1,250.5", "EGP 100") → whole piastres, or null when it is not an
 * amount (negative, more than two decimals, words). Done on the digits, never by multiplying a float.
 */
export function poundsToMinor(typed: string): number | null {
  const cleaned = typed.trim().replace(/^EGP\s*/i, '').replace(/[,\s]/g, '');
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!match) return null;
  const minor = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Whole piastres → pounds as a person types them: 10000 → "100", 4550 → "45.50". */
export function minorToPounds(minor: number): string {
  if (!Number.isInteger(minor)) return String(minor / 100);
  const pounds = Math.trunc(minor / 100);
  const piastres = Math.abs(minor % 100);
  return piastres === 0 ? String(pounds) : `${pounds}.${String(piastres).padStart(2, '0')}`;
}

/** A stored value as a person would type it back (for the table and for editing). A money key comes back in pounds. */
export function formatSettingValue(value: unknown, key?: string): string {
  if (key !== undefined && SETTING_KINDS[key.trim()] === 'money' && typeof value === 'number') return minorToPounds(value);
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

/** The API's check on a value it receives for a known key. Null when acceptable. */
export function settingValueProblem(key: string, value: unknown): string | null {
  const kind = SETTING_KINDS[key];
  // null is "unset" for every key: the read side falls back to its default, exactly as for a missing row.
  if (!kind || value === null) return null;
  if (kind === 'text' && typeof value !== 'string') return `${key} must be text.`;
  if (kind === 'text' && (value as string).trim() === '') return `${key} can't be empty — delete the setting instead.`;
  if (kind === 'boolean' && typeof value !== 'boolean') return `${key} must be yes or no (true or false).`;
  if (kind !== 'text' && kind !== 'boolean' && (typeof value !== 'number' || !Number.isFinite(value))) {
    return `${key} must be a number.`;
  }
  // The API is sent piastres (the admin form converts what was typed in pounds).
  if (kind === 'money' && !Number.isInteger(value)) return `${key} is stored in piastres: a whole number (10000 is EGP 100.00).`;
  if (kind === 'integer' && !Number.isInteger(value)) return `${key} must be a whole number.`;
  if (kind !== 'text' && kind !== 'boolean' && (value as number) < 0) return `${key} can't be negative.`;
  return null;
}

function safeJsonString(text: string): string | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'string' ? parsed : null;
  } catch {
    return null;
  }
}
