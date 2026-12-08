import { integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { cashSessionStatusEnum } from './enums.js';
import { locations } from './locations.js';
import { staffUsers } from './staff.js';

// FOKAK OS Phase E. One row per till-open-to-close cycle at one location.
// expectedCashMinor/varianceMinor are computed once, server-side, at close
// time from openingFloatMinor + the CASH collections recorded against this
// session (modules/pos/service.ts's closeCashSession) — never client-
// submitted, matching the spec's "no core financial metric relies on a
// manually typed total" rule already applied to reconciliations.
export const cashSessions = pgTable('cash_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  locationId: uuid('location_id')
    .notNull()
    .references(() => locations.id, { onDelete: 'restrict' }),
  status: cashSessionStatusEnum('status').notNull().default('OPEN'),
  openingFloatMinor: integer('opening_float_minor').notNull(),
  closingCountedMinor: integer('closing_counted_minor'),
  expectedCashMinor: integer('expected_cash_minor'),
  varianceMinor: integer('variance_minor'),
  note: text('note'),
  openedByStaffId: uuid('opened_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  closedByStaffId: uuid('closed_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
});
