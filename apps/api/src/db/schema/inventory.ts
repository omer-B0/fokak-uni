import { numeric, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { adminUsers } from './admin.js';
import { movementTypeEnum, stockableTypeEnum } from './enums.js';
import { locations } from './locations.js';
import { staffUsers } from './staff.js';

// FOKAK OS Phase D. Append-only — the ONLY source of truth for stock.
// Current quantity-on-hand is always SUM(quantityDelta) over this table for
// a given (locationId, stockableType, stockableId), never a separately
// stored mutable column — avoids the exact write-conflict class that makes
// offline-safe stock tracking hard (relevant once Phase E's POS needs to
// queue sales while offline).
export const inventoryMovements = pgTable('inventory_movements', {
  id: uuid('id').primaryKey().defaultRandom(),
  locationId: uuid('location_id')
    .notNull()
    .references(() => locations.id, { onDelete: 'restrict' }),
  stockableType: stockableTypeEnum('stockable_type').notNull(),
  stockableId: uuid('stockable_id').notNull(), // supply_items.id or flavor_variants.id, per stockableType — polymorphic, same convenience-FK pattern as order_items
  // Numeric, not integer: a supply-item quantity can be fractional (e.g.
  // 0.5 kg), matching recipe_ingredients.quantity's precision exactly.
  // Negative for outflows (TRANSFER_OUT, WASTE, SALE_OUT).
  quantityDelta: numeric('quantity_delta', { precision: 14, scale: 4 }).notNull(),
  movementType: movementTypeEnum('movement_type').notNull(),
  // Polymorphic pointer back to what caused this movement (a stock
  // transfer, a waste record, an order — Phase E) — null for a manual
  // ADJUSTMENT with no other record behind it.
  referenceType: text('reference_type'),
  referenceId: uuid('reference_id'),
  // The real event time — may predate createdAt for a late-recorded entry
  // (and, once Phase E's offline POS exists, a late-synced sale).
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  recordedByStaffId: uuid('recorded_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  recordedByAdminId: uuid('recorded_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Kitchen -> booth (or booth -> booth) transfers. A booth's sellable stock
// is bounded by what's actually been transferred to it, never a shared
// pool — see the architecture proposal's offline-POS design (§6) for why
// this matters once Phase E exists. Phase D records transfers as already
// completed (manually entered after the fact by a founder) — there's no
// PENDING/IN_TRANSIT workflow yet.
export const stockTransfers = pgTable('stock_transfers', {
  id: uuid('id').primaryKey().defaultRandom(),
  fromLocationId: uuid('from_location_id')
    .notNull()
    .references(() => locations.id, { onDelete: 'restrict' }),
  toLocationId: uuid('to_location_id')
    .notNull()
    .references(() => locations.id, { onDelete: 'restrict' }),
  stockableType: stockableTypeEnum('stockable_type').notNull(),
  stockableId: uuid('stockable_id').notNull(),
  quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
  status: text('status').notNull().default('COMPLETED'),
  sentByAdminId: uuid('sent_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  sentByStaffId: uuid('sent_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
});

export const wasteRecords = pgTable('waste_records', {
  id: uuid('id').primaryKey().defaultRandom(),
  locationId: uuid('location_id')
    .notNull()
    .references(() => locations.id, { onDelete: 'restrict' }),
  stockableType: stockableTypeEnum('stockable_type').notNull(),
  stockableId: uuid('stockable_id').notNull(),
  quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
  reason: text('reason').notNull(),
  recordedByAdminId: uuid('recorded_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  recordedByStaffId: uuid('recorded_by_staff_id').references(() => staffUsers.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
