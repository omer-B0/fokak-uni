import type { PinAreas } from '@fokak/shared';
import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const shippingZones = pgTable('shipping_zones', {
  id: uuid('id').primaryKey().defaultRandom(),
  nameEn: text('name_en').notNull(),
  nameAr: text('name_ar').notNull(),
  governorates: jsonb('governorates').$type<string[]>().notNull().default([]),
  feeMinor: integer('fee_minor').notNull(),
  freeShippingThresholdMinor: integer('free_shipping_threshold_minor'),
  etaDaysMin: integer('eta_days_min'),
  etaDaysMax: integer('eta_days_max'),
  isActive: boolean('is_active').notNull().default(true),
  // Each governorate's delivery-pin box, keyed as `governorates` spells them (migration 0021, owner 2026-12-01; shared
  // lib/location.ts). NULL = no boxes: no pin is offered there, except Giza's fallback box in code. Written only through
  // Admin → Shipping zones, validated by pinAreasSchema (inside Egypt, west < east, south < north).
  pinAreas: jsonb('pin_areas').$type<PinAreas>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
