import { gte, lte, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

// The shop's calendar is Cairo's. The database session runs in UTC, so a bare date_trunc('day', …) or
// date_trunc('month', …) cuts at UTC midnight, which is 02:00 in Cairo in winter and 03:00 in summer. FOKAK
// sells dessert, and midnight to 3am is one of its busiest windows: every order in it was counted on the
// previous day, and on the 1st of a month it went to the previous month (fixed 2026-10-21).
//
// The zone is NAMED in each query that cuts a day or a month, never set on the session: a session time zone would
// change every other time-based query too. Any new query that buckets or compares by calendar day or month must use
// these helpers (or name SHOP_TIME_ZONE the same way). Rolling windows (now() - interval '7 days', a 48-hour cutoff)
// are durations, not calendar dates, and need no zone.
//
// 'Africa/Cairo' is a tz name, so Egypt's summer time (UTC+3, reinstated 2023) and winter time (UTC+2) both come from
// Postgres's tz database; never replace it with a fixed offset.
export const SHOP_TIME_ZONE = 'Africa/Cairo';

// A literal, not a bind parameter: drizzle binds each ${} separately, and Postgres cannot match a GROUP BY
// expression to a SELECT expression whose zone is $1 in one and $2 in the other.
const ZONE = sql.raw(`'${SHOP_TIME_ZONE}'`);

// True when `column` falls on the same Cairo calendar day as `at` (now() by default). Upper bound uses date_add with
// the zone, so the 23-hour and 25-hour days at the summer-time changes end at the real next midnight.
// (A Date is bound as its ISO string: postgres.js cannot serialize a raw Date inside a sql`` template.)
export function onShopDay(column: PgColumn, at?: Date): SQL {
  const instant = at ? sql`${at.toISOString()}::timestamptz` : sql`now()`;
  const dayStart = sql`date_trunc('day', ${instant}, ${ZONE})`;
  return sql`(${column} >= ${dayStart} and ${column} < date_add(${dayStart}, interval '1 day', ${ZONE}))`;
}

// The Cairo calendar month `column` falls in, as the instant that month began. Group and order by this.
export function shopMonth(column: PgColumn): SQL {
  return sql`date_trunc('month', ${column}, ${ZONE})`;
}

// The same month as 'YYYY-MM'. The AT TIME ZONE is required: shopMonth is an instant (October in Cairo begins at
// 2026-09-30 21:00 UTC), and to_char formats an instant in the SESSION zone, so without it October prints as "2026-09".
export function shopMonthLabel(column: PgColumn): SQL<string> {
  return sql<string>`to_char(${shopMonth(column)} at time zone ${ZONE}, 'YYYY-MM')`;
}

// A range bound a person typed: either a calendar date ("2026-10-31") or a full ISO timestamp. A calendar date means
// the whole Cairo day it names; a timestamp already names one instant and is used as it is (dateTo inclusive).
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

// The instant a Cairo calendar date begins. `date + 1` is date arithmetic (no zone), and `timestamp at time zone`
// resolves the local midnight, so the 23-hour and 25-hour days at the summer-time changes come out right.
const shopDateStart = (date: SQL) => sql`(${date})::timestamp at time zone ${ZONE}`;

// column >= the start of `bound`'s Cairo day (or >= the instant, for a timestamp).
export function fromShopDate(column: PgColumn, bound: string): SQL {
  if (!CALENDAR_DATE.test(bound)) return gte(column, new Date(bound));
  return sql`${column} >= ${shopDateStart(sql`${bound}::date`)}`;
}

// column falls on or before the END of `bound`'s Cairo day, i.e. before the next Cairo midnight (or <= the instant,
// for a timestamp).
export function throughShopDate(column: PgColumn, bound: string): SQL {
  if (!CALENDAR_DATE.test(bound)) return lte(column, new Date(bound));
  return sql`${column} < ${shopDateStart(sql`${bound}::date + 1`)}`;
}

// The instant a Cairo calendar date ('YYYY-MM-DD') begins, as a value to STORE: an expense entered for a day, with no
// time of its own, is dated at that day's Cairo midnight. Postgres resolves the midnight, so the day summer time starts
// (when Cairo's clocks jump from 00:00 to 01:00) still lands on the right day.
export function shopDateInstant(date: string): SQL<Date> {
  return sql<Date>`(${date}::date)::timestamp at time zone ${ZONE}`;
}

// The Cairo calendar date `column` falls on, as 'YYYY-MM-DD'.
export function shopDateLabel(column: PgColumn): SQL<string> {
  return sql<string>`to_char(${column} at time zone ${ZONE}, 'YYYY-MM-DD')`;
}

const CAIRO_DAY = new Intl.DateTimeFormat('en-GB', { timeZone: SHOP_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

// Today's Cairo date as 'YYYY-MM-DD' (or the Cairo date of `at`).
export function shopToday(at: Date = new Date()): string {
  const parts = Object.fromEntries(CAIRO_DAY.formatToParts(at).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
