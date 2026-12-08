import { z } from 'zod';
import { SAUCE_ART_VALUES } from '../lib/sauces.js';

export const categorySummarySchema = z.object({
  id: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  slug: z.string(),
});
export type CategorySummary = z.infer<typeof categorySummarySchema>;

export const flavorVariantSchema = z.object({
  id: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  slug: z.string(),
  priceMinor: z.number().int(),
  status: z.enum(['AVAILABLE', 'SOLD_OUT']),
  // "Free sauce cups": how many sauce cups come free with one of this variant (0 = no sauce step). An explicit
  // admin field; the rule used to key on the variant slug, which turned out to be hand-edited (2026-09-22).
  includedSauceCups: z.number().int().min(0),
});
export type FlavorVariant = z.infer<typeof flavorVariantSchema>;

export const productSummarySchema = z.object({
  id: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  slug: z.string(),
  // Short factual descriptor (e.g. "Classic Chocolate Chip") — deliberately
  // on the summary shape, not just detail, so catalog tiles can show it
  // under the name without a second fetch.
  subtitleEn: z.string().nullable(),
  subtitleAr: z.string().nullable(),
  // The tagline — FOKAK's marketing-voice quip ("Bas mesh 3ady awy."), as
  // distinct from the factual subtitle above. Moved onto the summary for
  // the same reason subtitle is here: the brand handoff's card hierarchy
  // puts the tagline on the tile, and fetching detail per tile to get it
  // would be one request per product.
  descriptionEn: z.string().nullable(),
  descriptionAr: z.string().nullable(),
  imageUrl: z.string().nullable(),
  // The corner label on a card — a short personality tag ("THE CLASSIC"), not the flavour. On the
  // SUMMARY because it is a card decoration and fetching detail per tile to get it would be one
  // request per product, the same reasoning as subtitle and tagline above. Null until an admin
  // writes one, and the card renders no corner at all when it is.
  labelEn: z.string().nullable(),
  labelAr: z.string().nullable(),
  // Whether imageUrl is a transparent cutout. Decides the hover: a cutout lifts OUT of the card,
  // an ordinary photo zooms inside it. An explicit flag, never inferred from the file extension.
  imageIsCutout: z.boolean(),
  isBoxEligible: z.boolean(),
  // Build a Box: what one piece of this product adds to a box's price, in minor units (0 = nothing).
  // On the summary because the builder labels every surcharged choice ("+10 EGP") from the list.
  boxSurchargeMinor: z.number().int(),
  // Sauces: which pot drawing the menu shows. An explicit field, never the slug. Null until an admin sets it.
  sauceArt: z.enum(SAUCE_ART_VALUES).nullable(),
  // The team this product counts for (its own, else its category's), or null. Explicit fields, not slugs.
  team: z.enum(['COOKIE', 'BROWNIE', 'BOTH']).nullable(),
  // "Default sauce": this sauce's place in the default picker order (1 = first cup), or null if not a default.
  defaultSauceRank: z.number().int().nullable(),
  category: categorySummarySchema.nullable(),
  variants: z.array(flavorVariantSchema),
});
export type ProductSummary = z.infer<typeof productSummarySchema>;

// Detail now genuinely differs from the summary: it carries the fuller "what is it" text (`details*`).
// The summary deliberately does not — catalog tiles have no room for it and the list should not ship it.
// Both are null until an admin deliberately writes something: nothing in code, seed or migration ever
// populates them (the brand handoff forbids publishing ingredients, allergens or chef specifications
// until verified), and the storefront hides the block when the value is empty. What each of a product's
// three text fields means is documented at the columns: apps/api/src/db/schema/catalog.ts.
export const productDetailSchema = productSummarySchema.extend({
  detailsEn: z.string().nullable(),
  detailsAr: z.string().nullable(),
});
export type ProductDetail = z.infer<typeof productDetailSchema>;

export const productListResponseSchema = z.object({
  items: z.array(productSummarySchema),
});
export type ProductListResponse = z.infer<typeof productListResponseSchema>;

export const productSlugParamsSchema = z.object({
  slug: z.string().min(1),
});
