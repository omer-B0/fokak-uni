// DATES READ DAY FIRST, IN CAIRO (owner, 2026-10-27). Egypt writes 27/10/2026; month-first is actively misread here.
// The admin rendered every date with `toLocale…String('en-EG')`, and ICU has no en-EG date pattern of its own, so it
// fell back to US order: 10/27/2026, 2:30:00 PM. Every date a person reads goes through these instead: 27/10/2026, and
// 27/10/2026 14:30 where a time is shown (24-hour; seconds only where the order of events is the point).
//
// THE ZONE IS AFRICA/CAIRO, NAMED, never the viewing browser's: the business runs in one zone, and the admin opened
// from abroad (or on a laptop set to UTC) must show the shop's day and hour. The display-side twin of the API's
// shop-time fix (2026-10-21, lib/shop-time.ts: days and months are Cairo's, not the session's UTC). Named, never a fixed
// offset: Egypt keeps summer time (UTC+3 from late April to late October, UTC+2 otherwise).
//
// Built from the formatter's parts, so no locale's punctuation (a comma, a narrow no-break space) creeps in. Values sent
// to the API, ISO strings and filenames never come here. `lib/__tests__/dayFirstDates.test.ts` fails if a US-order
// formatter appears again, or if these stop reading Cairo's clock.

export const SHOP_TIME_ZONE = 'Africa/Cairo';

const PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: SHOP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function parts(value: string | Date): Record<'day' | 'month' | 'year' | 'hour' | 'minute' | 'second', string> {
  const out = { day: '', month: '', year: '', hour: '', minute: '', second: '' };
  for (const part of PARTS.formatToParts(value instanceof Date ? value : new Date(value))) {
    if (part.type in out) out[part.type as keyof typeof out] = part.value;
  }
  return out;
}

/** 27/10/2026 (the Cairo date) */
export function formatDate(value: string | Date): string {
  const p = parts(value);
  return `${p.day}/${p.month}/${p.year}`;
}

/** 27/10/2026 14:30 (Cairo time) */
export function formatDateTime(value: string | Date): string {
  const p = parts(value);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/** 27/10/2026 14:30:05 (Cairo time) — only where the sequence of events is the point: the order timeline, reconciliation. */
export function formatDateTimeSeconds(value: string | Date): string {
  const p = parts(value);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}:${p.second}`;
}

/** A report's "YYYY-MM" month (already a Cairo month, from the API) as 10/2026. Anything else is shown unchanged. */
export function formatMonth(yearMonth: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  return match ? `${match[2]}/${match[1]}` : yearMonth;
}

// --- Machine-readable Cairo dates (2026-11-03) ---
// For values that are not read as prose: a date input's value and the cells of the expense CSV, which a spreadsheet
// must sort and parse. ISO order (2026-10-27), still on Cairo's clock, from the same parts as the display formatters.

/** 2026-10-27 (the Cairo date): a date input's value, a CSV date cell. */
export function isoShopDate(value: string | Date): string {
  const p = parts(value);
  return `${p.year}-${p.month}-${p.day}`;
}

/** 2026-10-27 14:30 (Cairo time): a CSV timestamp cell. */
export function isoShopDateTime(value: string | Date): string {
  const p = parts(value);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
