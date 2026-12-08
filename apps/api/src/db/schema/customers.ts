import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// FOKAK OS finance (Phase A). A lightweight CRM/receivables-grouping
// record, linked silently by phone from orders/service.ts
// (findOrCreateCustomerByPhone). This table is STILL not the account
// system and still has no login of its own: since 2026-09-25 an optional
// account (decision #7, revised) is a SEPARATE customer_accounts row that
// points at one of these by customerId. The split is deliberate — a person
// gets a customers row the first time they order as a guest, years before
// they may ever sign in, and signing in must not need a backfill. Every order
// keeps its own customerName/Phone/Email snapshot as the source of truth
// for what that order displays (decision #8) — this table exists purely so
// "who owes us money" can group across orders by person.
export const customers = pgTable('customers', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  // Nullable + unique: multiple customers may have no phone on file (NULLs
  // don't collide under a unique index), but a given phone number maps to
  // exactly one customer for auto-linking to be meaningful.
  phone: text('phone').unique(),
  email: text('email'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
