import { boolean, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { locationTypeEnum } from './enums.js';

// FOKAK OS finance (Phase A). Referenced by orders (which booth/kitchen
// fulfilled a sale) and expenses (optional "related location" filter, per
// the spec's Expense module). No FOKAK OS "Booth"/POS logic uses this yet —
// that's Phase E — but expenses can already be filtered by it, per spec §7.
export const locations = pgTable('locations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  type: locationTypeEnum('type').notNull(),
  address: text('address'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
