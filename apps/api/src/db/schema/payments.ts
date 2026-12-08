import { integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { adminUsers } from './admin.js';
import { paymentProviderEnum, paymentStatusEnum } from './enums.js';
import { orders } from './orders.js';

export const paymentAttempts = pgTable('payment_attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  provider: paymentProviderEnum('provider').notNull(),
  status: paymentStatusEnum('status').notNull().default('UNPAID'),
  amountMinor: integer('amount_minor').notNull(),
  reference: text('reference'),
  proofUrl: text('proof_url'),
  // Set by admin rejection (Phase 5) — surfaced back to the customer on
  // their order confirmation/lookup page.
  rejectionReason: text('rejection_reason'),
  // Reserved for future provider webhooks — unused by the V1 manual adapters.
  rawPayload: jsonb('raw_payload'),
  verifiedByAdminId: uuid('verified_by_admin_id').references(() => adminUsers.id, {
    onDelete: 'set null',
  }),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
