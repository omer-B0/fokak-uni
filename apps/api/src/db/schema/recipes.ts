import { sql } from 'drizzle-orm';
import { boolean, integer, numeric, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { adminUsers } from './admin.js';
import { flavorVariants, products } from './catalog.js';
import { unitEnum } from './enums.js';
import { supplyItems } from './supply.js';

// FOKAK OS Phase B.
export const recipes = pgTable('recipes', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'restrict' }),
  // The precise sellable/priced unit this recipe costs against (decision #4
  // precedent: the variant, not the product, is the atomic priced thing).
  // Nullable — a recipe can exist during R&D before its storefront variant
  // does — but every recipe seeded this phase has one set.
  flavorVariantId: uuid('flavor_variant_id').references(() => flavorVariants.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Versioned — "never silently overwrite an old recipe" (spec §11).
export const recipeVersions = pgTable(
  'recipe_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recipeId: uuid('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    batchName: text('batch_name'),
    batchYield: numeric('batch_yield', { precision: 12, scale: 4 }).notNull(),
    yieldUnit: unitEnum('yield_unit').notNull(),
    notes: text('notes'),
    isCurrent: boolean('is_current').notNull().default(false),
    createdByAdminId: uuid('created_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('recipe_versions_recipe_version_unique').on(t.recipeId, t.versionNumber),
    // Only one current version per recipe — enforced at the DB level with a
    // partial unique index, not just application code.
    uniqueIndex('recipe_versions_one_current_per_recipe')
      .on(t.recipeId)
      .where(sql`${t.isCurrent} = true`),
  ],
);

export const recipeIngredients = pgTable('recipe_ingredients', {
  id: uuid('id').primaryKey().defaultRandom(),
  recipeVersionId: uuid('recipe_version_id')
    .notNull()
    .references(() => recipeVersions.id, { onDelete: 'cascade' }),
  supplyItemId: uuid('supply_item_id')
    .notNull()
    .references(() => supplyItems.id, { onDelete: 'restrict' }),
  quantity: numeric('quantity', { precision: 12, scale: 4 }).notNull(),
  // As used in THIS recipe — converted via supplyItems.densityGPerMl if it
  // differs from the item's baseUnit.
  unit: unitEnum('unit').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
});

// Layer 2 costing (packaging/consumables per sellable unit) — same
// computed-live philosophy as recipes, no cached cost.
export const productPackagingItems = pgTable('product_packaging_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  flavorVariantId: uuid('flavor_variant_id')
    .notNull()
    .references(() => flavorVariants.id, { onDelete: 'cascade' }),
  supplyItemId: uuid('supply_item_id')
    .notNull()
    .references(() => supplyItems.id, { onDelete: 'restrict' }),
  quantity: numeric('quantity', { precision: 12, scale: 4 }).notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
});

// Selling-price history — flavor_variants.priceMinor had no history at all
// before this phase (a real gap flagged in the project's design notes §9). Append-only,
// mirrors supply_item_price_history's shape. Recorded automatically by
// products/service.ts whenever a variant's priceMinor actually changes
// (createVariantAdmin, updateVariantAdmin) — see modules/recipes/service.ts's
// recordProductPriceChange.
export const productPriceHistory = pgTable('product_price_history', {
  id: uuid('id').primaryKey().defaultRandom(),
  flavorVariantId: uuid('flavor_variant_id')
    .notNull()
    .references(() => flavorVariants.id, { onDelete: 'cascade' }),
  priceMinor: integer('price_minor').notNull(),
  effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull().defaultNow(),
  isPromotional: boolean('is_promotional').notNull().default(false),
  recordedByAdminId: uuid('recorded_by_admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
