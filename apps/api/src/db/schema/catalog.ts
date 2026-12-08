import { boolean, integer, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { productLifecycleStageEnum, productStatusEnum, teamEnum, variantStatusEnum } from './enums.js';

export const categories = pgTable('categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  nameEn: text('name_en').notNull(),
  nameAr: text('name_ar').notNull(),
  slug: text('slug').notNull().unique(),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  // Which team this category's products count for in the team score (null: neither). Set by migration 0010;
  // there is no category editor in the admin.
  team: teamEnum('team'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const products = pgTable('products', {
  id: uuid('id').primaryKey().defaultRandom(),
  categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
  nameEn: text('name_en').notNull(),
  nameAr: text('name_ar').notNull(),
  slug: text('slug').notNull().unique(),
  // THREE text fields per language, deliberately kept apart. The names are not self-explanatory (the
  // column called `description` does not hold the description), so what each one MEANS is fixed here:
  //
  //   subtitle*     A short FACTUAL descriptor shown right under the name — the actual flavour, e.g.
  //                 "Classic Chocolate Chip" under "3ady". The FOKAK names are playful and say nothing
  //                 about what you are ordering, so this line must never be hidden or replaced by a quip.
  //
  //   description*  Despite its name, the marketing TAGLINE: FOKAK's quip ("Bas mesh 3ady awy."), shown on
  //                 catalog tiles and the product page. It is NOT a description of the product. The column
  //                 name is legacy and was deliberately not renamed: a rename across the seed, shared
  //                 contracts, service, repository, admin, tiles, product page, tests and docs was more
  //                 blast radius than a better word was worth. (Admin labels it "Tagline".)
  //
  //   details*      The fuller "what is it" description, shown on the product page under the heading
  //                 "What is it?". SHIPS EMPTY, and the storefront hides the block when it is empty. It may
  //                 only ever hold VERIFIED information: the brand handoff forbids publishing chef
  //                 specifications, ingredients or allergens until they are verified, and this is exactly
  //                 the field where invented detail would otherwise appear. Nothing in code, seed or
  //                 migration writes to it; only an admin, deliberately, through the admin panel.
  subtitleEn: text('subtitle_en'),
  subtitleAr: text('subtitle_ar'),
  descriptionEn: text('description_en'),
  descriptionAr: text('description_ar'),
  detailsEn: text('details_en'),
  detailsAr: text('details_ar'),
  imageUrl: text('image_url'),
  // A short personality tag shown in a product card's corner — "THE CLASSIC", not a restatement of
  // the flavour (that is `subtitle*`). DATA, not a hardcoded list, so the owner can change one
  // without a deploy. SHIPS EMPTY: no code, seed or migration writes it, the card hides the corner
  // when it is null, and a test pins both. Two or three upper-case words is the intended shape; the
  // storefront does not enforce a length beyond the schema's cap, because a label that is too long
  // is a copy decision, not a validation error.
  labelEn: text('label_en'),
  labelAr: text('label_ar'),
  // Does `imageUrl` point at a CUTOUT — a product photographed with a fully transparent background?
  //
  // It decides the hover behaviour: a cutout is allowed to lift out of its card with nothing behind
  // it, while an ordinary photo zooms inside its frame. DELIBERATELY NOT INFERRED FROM THE FILE
  // EXTENSION: a .webp or .png can just as easily have an opaque background, and guessing wrong
  // makes a white rectangle hang outside the card. Defaults false, so an existing product keeps
  // today's behaviour until someone looks at the image and says otherwise.
  imageIsCutout: boolean('image_is_cutout').notNull().default(false),
  // Build a Box: what this product ADDS to a box's price, per piece, in minor units (2026-09-28, owner).
  // A box costs its size's fixed price plus, for every piece in it, that piece's product surcharge
  // (packages/shared/src/lib/boxes.ts, `boxPriceMinor`). Separate from the product's own retail price on
  // purpose: a premium flavour can cost a little more inside a box without changing what it costs alone.
  // 0 = no surcharge, which is every product until an admin sets one.
  boxSurchargeMinor: integer('box_surcharge_minor').notNull().default(0),
  status: productStatusEnum('status').notNull().default('DRAFT'),
  // FOKAK OS Phase B — internal-ops lifecycle, deliberately separate from
  // `status` above (which gates ONLY public storefront visibility). A
  // product can be ACTIVE on the storefront while internally PAUSED, or
  // vice versa during testing. Nullable: most storefront products (the
  // pre-FOKAK-OS placeholder catalog) have no opinion on this yet.
  lifecycleStage: productLifecycleStageEnum('lifecycle_stage'),
  isBoxEligible: boolean('is_box_eligible').notNull().default(false),
  // The rules below are EXPLICIT FIELDS on purpose (2026-09-22). They used to be keyed on slugs, and slugs
  // turned out to be hand-edited in the admin: editing them to random letters silently removed the Bites sauce
  // picker. Slugs are now web addresses only.
  //
  // A team for this product that overrides its category's (Zay Ma Teegy is BOTH); null: use the category's.
  team: teamEnum('team'),
  // "Default sauce": the sauce pre-selected in the free-sauce picker. Null = not a default; otherwise its place
  // in the default order (1 fills the first cup, 2 the second...). Only meaningful on a sauce.
  defaultSauceRank: integer('default_sauce_rank'),
  // Sauces only: which pot drawing the menu shows (packages/shared/src/lib/sauces.ts, SAUCE_ART_VALUES). Null =
  // not set; the storefront then falls back to its old slug table, which is LEGACY and inert once every sauce has
  // this set. Plain text rather than a pg enum so a new drawing is a code change, not an ALTER TYPE.
  sauceArt: text('sauce_art'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const flavorVariants = pgTable(
  'flavor_variants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    nameEn: text('name_en').notNull(),
    nameAr: text('name_ar').notNull(),
    slug: text('slug').notNull(),
    priceMinor: integer('price_minor').notNull(),
    // FOKAK OS Phase B — internal SKU / item code for this sellable unit.
    // Nullable+unique: not every existing placeholder variant has one yet.
    sku: text('sku').unique(),
    status: variantStatusEnum('status').notNull().default('AVAILABLE'),
    // "Free sauce cups": how many sauce cups a customer chooses, free, with one of this variant (Bites 250g=1,
    // 500g=2, 1kg=3; Cookie Fries 1). 0 = no sauce step. An explicit field, not the variant slug (see above).
    includedSauceCups: integer('included_sauce_cups').notNull().default(0),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('flavor_variants_product_slug_unique').on(table.productId, table.slug)],
);
