import { SAUCE_ART_VALUES } from '@fokak/shared';
import { z } from 'zod';

// Local to apps/api — see the note in modules/admin/schemas.ts on why these
// aren't in packages/shared yet.
export const adminVariantSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  slug: z.string(),
  priceMinor: z.number().int(),
  status: z.enum(['AVAILABLE', 'SOLD_OUT']),
  includedSauceCups: z.number().int(),
  sortOrder: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const adminProductSchema = z.object({
  id: z.string().uuid(),
  categoryId: z.string().uuid().nullable(),
  nameEn: z.string(),
  nameAr: z.string(),
  slug: z.string(),
  subtitleEn: z.string().nullable(),
  subtitleAr: z.string().nullable(),
  descriptionEn: z.string().nullable(),
  descriptionAr: z.string().nullable(),
  detailsEn: z.string().nullable(),
  detailsAr: z.string().nullable(),
  imageUrl: z.string().nullable(),
  labelEn: z.string().nullable(),
  labelAr: z.string().nullable(),
  imageIsCutout: z.boolean(),
  boxSurchargeMinor: z.number().int(),
  sauceArt: z.string().nullable(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']),
  isBoxEligible: z.boolean(),
  team: z.enum(['COOKIE', 'BROWNIE', 'BOTH']).nullable(),
  defaultSauceRank: z.number().int().nullable(),
  sortOrder: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const listProductsAdminSchema = {
  response: { 200: z.object({ items: z.array(adminProductSchema) }) },
};

export const productIdParamsSchema = z.object({ id: z.string().uuid() });

export const getProductAdminSchema = {
  params: productIdParamsSchema,
  response: { 200: z.object({ product: adminProductSchema, variants: z.array(adminVariantSchema) }) },
};

// Optional text an admin can also CLEAR. The admin page clears a field by sending `null`, which the plain
// `z.string().optional()` these fields used to have rejected with a 400 — so a subtitle could be
// overwritten but never emptied. Empty and whitespace-only input also become `null`, so "empty" has ONE
// representation (NULL) rather than two ('' and NULL). `undefined` means "not sent" and leaves the column alone.
const clearableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value === undefined ? undefined : value === null || value === '' ? null : value));

export const createProductBodySchema = z.object({
  categoryId: z.string().uuid().nullable().optional(),
  nameEn: z.string().trim().min(1).max(200),
  nameAr: z.string().trim().min(1).max(200),
  slug: z.string().trim().min(1).max(200),
  subtitleEn: clearableText(200),
  subtitleAr: clearableText(200),
  descriptionEn: clearableText(2000), // the TAGLINE, despite the name — see db/schema/catalog.ts
  descriptionAr: clearableText(2000),
  detailsEn: clearableText(2000), // the fuller "what is it" text; ships empty, verified information only
  detailsAr: clearableText(2000),
  // THE PATHS THIS FIELD ACTUALLY HOLDS ARE RELATIVE: `/products/cookie.webp`, served from the web
  // app's own `public/`. It was `z.string().url()`, which requires an absolute URL and REJECTED
  // every one of them with a 400 — so even once the admin grew an input for this (it had none at
  // all until 2026-09-27), the real values could not have been saved.
  //
  // Accepts either: a site-relative path beginning with `/`, or an absolute http(s) URL for an
  // image hosted elsewhere (decision #5: images are referenced by URL, never uploaded). Nullable,
  // so a photo can be REMOVED as well as replaced — the same defect the subtitle had.
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((value) => (value === undefined ? undefined : value === null || value === '' ? null : value))
    .refine((value) => value == null || value.startsWith('/') || /^https?:\/\/\S+$/i.test(value), {
      message: 'Use a path like /products/cookie.webp, or a full https:// address',
    }),
  // The card's corner label. Capped short because it is a corner, not a paragraph — but the cap is
  // generous enough that a long one is a copy decision the admin can see on the card, not a 400.
  labelEn: clearableText(40),
  labelAr: clearableText(40),
  // Whether imageUrl is a transparent cutout (decides the hover). Never inferred from the file name.
  imageIsCutout: z.boolean().optional(),
  // Build a Box: what one piece of this product adds to a box's price, in minor units. Never negative — a
  // box is never cheaper for containing something.
  boxSurchargeMinor: z.number().int().min(0).max(1_000_000).optional(),
  // Sauces: which pot drawing the menu shows. `null` clears it.
  sauceArt: z.enum(SAUCE_ART_VALUES).nullable().optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional(),
  isBoxEligible: z.boolean().optional(),
  // The explicit rule fields (db/schema/catalog.ts). `null` clears them: no team override; not a default sauce.
  team: z.enum(['COOKIE', 'BROWNIE', 'BOTH']).nullable().optional(),
  defaultSauceRank: z.number().int().min(1).max(99).nullable().optional(),
  sortOrder: z.number().int().optional(),
});

export const createProductSchema = {
  body: createProductBodySchema,
  response: { 201: adminProductSchema },
};

export const listCategoriesAdminSchema = {
  response: {
    200: z.object({
      items: z.array(z.object({ id: z.string().uuid(), nameEn: z.string(), nameAr: z.string(), slug: z.string() })),
    }),
  },
};

export const updateProductBodySchema = createProductBodySchema.partial();

export const updateProductSchema = {
  params: productIdParamsSchema,
  body: updateProductBodySchema,
  response: { 200: adminProductSchema },
};

export const deleteProductSchema = {
  params: productIdParamsSchema,
};

export const productVariantParamsSchema = z.object({ productId: z.string().uuid() });

export const createVariantBodySchema = z.object({
  nameEn: z.string().trim().min(1).max(200),
  nameAr: z.string().trim().min(1).max(200),
  slug: z.string().trim().min(1).max(200),
  priceMinor: z.number().int().positive(),
  status: z.enum(['AVAILABLE', 'SOLD_OUT']).optional(),
  // "Free sauce cups" with one of this variant; 0 = no sauce step. Capped: the picker is one select per cup.
  includedSauceCups: z.number().int().min(0).max(6).optional(),
  sortOrder: z.number().int().optional(),
});

export const createVariantSchema = {
  params: productVariantParamsSchema,
  body: createVariantBodySchema,
  response: { 201: adminVariantSchema },
};

export const variantIdParamsSchema = z.object({ id: z.string().uuid() });

export const updateVariantBodySchema = createVariantBodySchema.partial();

export const updateVariantSchema = {
  params: variantIdParamsSchema,
  body: updateVariantBodySchema,
  response: { 200: adminVariantSchema },
};

export const deleteVariantSchema = {
  params: variantIdParamsSchema,
};

export const variantDeleteImpactSchema = {
  params: variantIdParamsSchema,
  response: {
    200: z.object({
      orderLines: z.number().int(),
      recipes: z.number().int(),
      priceHistory: z.number().int(),
      packagingItems: z.number().int(),
      stockMovements: z.number().int(),
      removesProductFromMenu: z.boolean(),
    }),
  },
};

export const productDeleteImpactSchema = {
  params: productIdParamsSchema,
  response: {
    200: z.object({
      orderLines: z.number().int(),
      stockMovements: z.number().int(),
      recipes: z.number().int(),
      variants: z.number().int(),
      priceHistory: z.number().int(),
      packagingItems: z.number().int(),
      deletable: z.boolean(),
    }),
  },
};

export const toggleVariantStatusBodySchema = z.object({
  status: z.enum(['AVAILABLE', 'SOLD_OUT']),
});

export const toggleVariantStatusSchema = {
  params: variantIdParamsSchema,
  body: toggleVariantStatusBodySchema,
  response: { 200: adminVariantSchema },
};
