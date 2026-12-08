import { boolean, integer, numeric, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { adminUsers } from './admin.js';
import { apInvoiceStatusEnum, paymentMethodEnum, supplyItemTypeEnum, unitEnum } from './enums.js';
import { expenses } from './finance.js';

// FOKAK OS Phase B. Unifies ingredients and packaging/consumables into one
// table (see enums.ts's supplyItemTypeEnum) — recipes reference itemType =
// INGREDIENT rows, product packaging costing references PACKAGING/
// CONSUMABLE rows. No stored/cached cost column here — current unit cost is
// always derived live from the latest supplyItemPriceHistory row, per spec
// §11's "calculate dynamically" requirement.
export const supplyItems = pgTable('supply_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  itemCode: text('item_code').unique(),
  name: text('name').notNull(),
  brand: text('brand'),
  itemType: supplyItemTypeEnum('item_type').notNull(),
  baseUnit: unitEnum('base_unit').notNull(),
  // Density (g per mL) — only consulted when a recipe records this item in
  // the unit other than its baseUnit (ml when baseUnit=G, or g when
  // baseUnit=ML). Nullable: most ingredients never need it.
  densityGPerMl: numeric('density_g_per_ml', { precision: 10, scale: 4 }),
  isActive: boolean('is_active').notNull().default(true),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const suppliers = pgTable('suppliers', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  contactName: text('contact_name'),
  phone: text('phone'),
  email: text('email'),
  paymentTermsDays: integer('payment_terms_days'),
  isActive: boolean('is_active').notNull().default(true),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Supplier <-> item relationship: which suppliers carry this item, under
// their own item code/pack.
export const supplierItems = pgTable(
  'supplier_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'cascade' }),
    supplyItemId: uuid('supply_item_id')
      .notNull()
      .references(() => supplyItems.id, { onDelete: 'cascade' }),
    supplierItemCode: text('supplier_item_code'),
    isPreferred: boolean('is_preferred').notNull().default(false),
    leadTimeDays: integer('lead_time_days'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('supplier_items_supplier_item_unique').on(t.supplierId, t.supplyItemId)],
);

// Append-only price history — "never overwrite history" (spec §10). Keyed
// per supplier since the same item can cost differently across suppliers.
// packPriceMinor is the one exact integer here (a real purchase price);
// packQuantity/unit-cost derivation stay numeric (see the money-precision
// note in the project's design notes' FOKAK OS Phase B entry).
export const supplyItemPriceHistory = pgTable('supply_item_price_history', {
  id: uuid('id').primaryKey().defaultRandom(),
  supplyItemId: uuid('supply_item_id')
    .notNull()
    .references(() => supplyItems.id, { onDelete: 'cascade' }),
  supplierId: uuid('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  packQuantity: numeric('pack_quantity', { precision: 12, scale: 4 }).notNull(),
  packUnit: unitEnum('pack_unit').notNull(),
  packPriceMinor: integer('pack_price_minor').notNull(),
  effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull().defaultNow(),
  recordedByAdminId: uuid('recorded_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// --- Accounts payable ledger — an AP ledger only, not supplier login
// access (confirmed ambiguity answer from the FOKAK OS architecture
// proposal). ---

export const supplierInvoices = pgTable('supplier_invoices', {
  id: uuid('id').primaryKey().defaultRandom(),
  supplierId: uuid('supplier_id')
    .notNull()
    .references(() => suppliers.id, { onDelete: 'restrict' }),
  invoiceNumber: text('invoice_number'),
  amountMinor: integer('amount_minor').notNull(),
  dueDate: timestamp('due_date', { withTimezone: true }),
  status: apInvoiceStatusEnum('status').notNull().default('OPEN'),
  // Optional link back to the expense that recorded this obligation in the
  // Phase A finance module — never required, since not every supplier
  // invoice necessarily has a matching expense row (e.g. one entered before
  // payment).
  relatedExpenseId: uuid('related_expense_id').references(() => expenses.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Mirrors Phase A's `collections` ledger exactly, but outbound.
export const supplierPayments = pgTable('supplier_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  supplierInvoiceId: uuid('supplier_invoice_id')
    .notNull()
    .references(() => supplierInvoices.id, { onDelete: 'cascade' }),
  date: timestamp('date', { withTimezone: true }).notNull(),
  amountMinor: integer('amount_minor').notNull(),
  method: paymentMethodEnum('method').notNull(),
  reference: text('reference'),
  recordedByAdminId: uuid('recorded_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
