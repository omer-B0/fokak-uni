import { boolean, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { boxPricingModeEnum } from './enums.js';

export const boxSizes = pgTable('box_sizes', {
  id: uuid('id').primaryKey().defaultRandom(),
  nameEn: text('name_en').notNull(),
  nameAr: text('name_ar').notNull(),
  slug: text('slug').notNull().unique(),
  capacity: integer('capacity').notNull(),
  pricingMode: boxPricingModeEnum('pricing_mode').notNull().default('FIXED'),
  basePriceMinor: integer('base_price_minor').notNull(),
  minPerVariant: integer('min_per_variant').notNull().default(0),
  maxPerVariant: integer('max_per_variant'),
  requireFull: boolean('require_full').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
