import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { adminUsers } from './admin.js';
import { locations } from './locations.js';
import { expensePaidFromEnum, fundingTypeEnum, paymentMethodEnum } from './enums.js';
import { orders } from './orders.js';
import { cashSessions } from './pos.js';
import { staffUsers } from './staff.js';
import { suppliers } from './supply.js';

// FOKAK OS finance (Phase A) — replaces the temporary Excel tracker.
// fundingEntries/expenses/collections are append-only + void, never edited
// in place: a correction is "void the old row, insert a new one" — the void
// chain is the audit trail (spec's AuditLog requirement, satisfied without a
// separate generic table for these three, per the architecture proposal's
// §1 unification map). correctionOfId is a logical pointer only (no DB-level
// FK — avoids a self-referential-FK migration wrinkle for one soft link).

// The people who fund FOKAK (owner, 2026-11-06). Data, not code: rows are added in Admin → Finance →
// Partners, never by a migration or the seed. Not admin_users: a login is not a partner.
export const partners = pgTable(
  'partners',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // Unique WITHOUT regard to case: the CSV resolves a partner name case-insensitively, so "Omar" and "omar" would be
  // ambiguous. An expression index, because a plain UNIQUE(name) is case-sensitive.
  (table) => [uniqueIndex('partners_name_lower_unique').on(sql`lower(${table.name})`)],
);

export const fundingEntries = pgTable('funding_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  date: timestamp('date', { withTimezone: true }).notNull(),
  amountMinor: integer('amount_minor').notNull(),
  source: text('source').notNull(),
  fundingType: fundingTypeEnum('funding_type').notNull(),
  notes: text('notes'),
  attachmentUrl: text('attachment_url'),
  recordedByAdminId: uuid('recorded_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  voidedAt: timestamp('voided_at', { withTimezone: true }),
  voidedByAdminId: uuid('voided_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  voidReason: text('void_reason'),
  correctionOfId: uuid('correction_of_id'),
  // Which partner this money came from (owner, 2026-11-06). Nullable, no default: rows before it stay unattributed.
  partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'restrict' }),
}, (table) => [
  index('funding_entries_partner_id_idx').on(table.partnerId).where(sql`${table.partnerId} IS NOT NULL`),
]);

// Editable lookup table (like `categories`), not an enum — the business
// will want to add/rename these without a migration.
export const expenseCategories = pgTable('expense_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  // Spec §7: "Equipment must remain separate from normal operating expense
  // reporting" — this flag is how the finance dashboard/reports exclude
  // equipment spend from COGS/operating totals.
  isEquipment: boolean('is_equipment').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const expenses = pgTable('expenses', {
  id: uuid('id').primaryKey().defaultRandom(),
  date: timestamp('date', { withTimezone: true }).notNull(),
  // Free text since Phase A (no `suppliers` table existed yet) — kept
  // as-is for the historical seed data ("3attar", "Saudi", ...), which is
  // exactly this: informal names, never structured supplier records.
  supplier: text('supplier'),
  // FOKAK OS Phase B — optional link to a real supplier row, now that
  // `suppliers` exists. New expenses can link one; existing free-text rows
  // are left as history rather than auto-matched (auto-matching a name
  // string to a supplier risks a wrong, silent link).
  supplierId: uuid('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  description: text('description').notNull(),
  categoryId: uuid('category_id')
    .notNull()
    .references(() => expenseCategories.id, { onDelete: 'restrict' }),
  amountMinor: integer('amount_minor').notNull(),
  paymentMethod: paymentMethodEnum('payment_method').notNull(),
  hasReceipt: boolean('has_receipt').notNull().default(false),
  notes: text('notes'),
  attachmentUrl: text('attachment_url'),
  locationId: uuid('location_id').references(() => locations.id, { onDelete: 'set null' }),
  recordedByAdminId: uuid('recorded_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  voidedAt: timestamp('voided_at', { withTimezone: true }),
  voidedByAdminId: uuid('voided_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  voidReason: text('void_reason'),
  correctionOfId: uuid('correction_of_id'),
  // Who paid (owner, 2026-11-06). Both nullable, no default. NULL paid_from = not recorded. Set once, while it is
  // NULL, through PATCH /admin/finance/expenses/:id/payer — the one exception to append-only, and only for these two.
  paidFrom: expensePaidFromEnum('paid_from'),
  paidByPartnerId: uuid('paid_by_partner_id').references(() => partners.id, { onDelete: 'restrict' }),
}, (table) => [
  // A partner only with PARTNER, and PARTNER only with a partner. Both pass for every existing row (all NULL).
  check('expenses_partner_only_when_paid_by_partner', sql`${table.paidByPartnerId} IS NULL OR ${table.paidFrom} = 'PARTNER'`),
  check('expenses_paid_by_partner_names_partner', sql`${table.paidFrom} IS DISTINCT FROM 'PARTNER' OR ${table.paidByPartnerId} IS NOT NULL`),
  index('expenses_paid_by_partner_id_idx').on(table.paidByPartnerId).where(sql`${table.paidByPartnerId} IS NOT NULL`),
]);

// Money paid back to a partner for what they fronted (owner, 2026-11-06). Its own table: the funding type
// REIMBURSEMENT means money IN and is no longer offered. Append-only + void, like expenses and funding.
export const partnerReimbursements = pgTable('partner_reimbursements', {
  id: uuid('id').primaryKey().defaultRandom(),
  partnerId: uuid('partner_id')
    .notNull()
    .references(() => partners.id, { onDelete: 'restrict' }),
  date: timestamp('date', { withTimezone: true }).notNull(),
  amountMinor: integer('amount_minor').notNull(),
  paymentMethod: paymentMethodEnum('payment_method').notNull(),
  notes: text('notes'),
  recordedByAdminId: uuid('recorded_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  voidedAt: timestamp('voided_at', { withTimezone: true }),
  voidedByAdminId: uuid('voided_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  voidReason: text('void_reason'),
}, (table) => [index('partner_reimbursements_partner_id_idx').on(table.partnerId)]);

// The Payment/Collection ledger (spec §9) — independent, additive rows
// against one order. Deliberately NOT the same table as payment_attempts
// (that stays exactly as-is, driving the InstaPay-manual verification
// workflow). sum(collections.amountMinor) for an order is always derived
// live, never cached — except on orders.collectedMinor, which
// orders/service.ts's syncPaymentStatusFromCollections keeps in sync
// atomically alongside every insert/void here, so it can never drift.
export const collections = pgTable('collections', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  date: timestamp('date', { withTimezone: true }).notNull(),
  amountMinor: integer('amount_minor').notNull(),
  method: paymentMethodEnum('method').notNull(),
  reference: text('reference'),
  notes: text('notes'),
  recordedByAdminId: uuid('recorded_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  // FOKAK OS Phase E: set only for a collection written by createPosSale —
  // links a booth sale's payment straight to the till it was rung at, so
  // closeCashSession can sum "cash collected during this session" without
  // guessing from timestamps. Null for every non-POS collection (an
  // admin-recorded manual sale/payment has no cash session at all).
  cashSessionId: uuid('cash_session_id').references(() => cashSessions.id, { onDelete: 'set null' }),
  // Set instead of recordedByAdminId for a POS-originated collection — a
  // staff_users row, not an admin_users one (structurally separate tables,
  // see db/schema/staff.ts). Exactly one of these two actor columns is set
  // per row in practice, never both.
  recordedByStaffId: uuid('recorded_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  voidedAt: timestamp('voided_at', { withTimezone: true }),
  voidedByAdminId: uuid('voided_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  voidReason: text('void_reason'),
});

// Physical-vs-book cash count entries (spec §17). bookCashMinor and
// differenceMinor are computed server-side at creation time and stored as
// the historical record of what the book said *then* — never recomputed
// later against a since-moved book-cash figure.
export const reconciliations = pgTable('reconciliations', {
  id: uuid('id').primaryKey().defaultRandom(),
  date: timestamp('date', { withTimezone: true }).notNull(),
  bookCashMinor: integer('book_cash_minor').notNull(),
  physicalCashMinor: integer('physical_cash_minor').notNull(),
  differenceMinor: integer('difference_minor').notNull(),
  note: text('note'),
  recordedByAdminId: uuid('recorded_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
