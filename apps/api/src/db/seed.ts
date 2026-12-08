import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { and, eq, or } from 'drizzle-orm';
import { loadEnv } from '../config/env.js';
import { createDbClient, type Db } from './client.js';
import {
  adminUsers,
  boxSizes,
  categories,
  expenseCategories,
  expenses,
  flavorVariants,
  fundingEntries,
  locations,
  orders,
  productPriceHistory,
  products,
  recipeIngredients,
  recipes,
  recipeVersions,
  settings,
  shippingZones,
  staffUsers,
  supplyItemPriceHistory,
  supplyItems,
} from './schema/index.js';
import { INSTAPAY_HANDLE_SETTING_KEY } from '../modules/payments/adapters/instapayManual.js';
import { PUBLIC_SETTING_KEYS, LEGAL_PAGE_KEYS } from '../modules/settings/service.js';
import { insertOrderEvent, insertOrderItemRow, insertOrderRow, nextOrderNumber } from '../modules/orders/repository.js';
import { hashAdminPassword } from '../modules/admin/lib/password.js';

// .env.example's placeholder values (see that file) — safe for local dev,
// never acceptable in production. Checked below, not just presence.
const PLACEHOLDER_ADMIN_EMAIL = 'owner@fokak.com';
const PLACEHOLDER_ADMIN_PASSWORD = 'change-me';

// Seeds exactly one OWNER admin account. Deliberately strict, per
// the project's design notes §8 Phase 4:
//  - ADMIN_OWNER_PASSWORD (and ADMIN_OWNER_EMAIL) must come from the
//    environment — no hardcoded default, no fallback value. Missing either
//    one is a misconfiguration and fails the whole seed run loudly.
//  - In production, neither may be left at the .env.example placeholder
//    value (the project's design notes §8 Phase 6) — fails loudly rather than silently
//    creating an owner account with a publicly-documented password.
//  - Refuses to run at all if admin_users already has any row, not just a
//    matching email — running this twice must never be able to create a
//    second owner or silently do something unexpected.
// Runs last in main() so catalog/box/shipping-zone seeding — which have
// no such requirement and are safe to re-run repeatedly — still succeed
// even when this step is intentionally left unconfigured or refuses.
async function seedOwnerAdmin(db: Db, nodeEnv: string) {
  const existingCount = await countAdminUsers(db);
  if (existingCount > 0) {
    console.log(`admin_users already has ${existingCount} row(s) — refusing to seed another owner.`);
    return;
  }

  const ownerEmail = process.env.ADMIN_OWNER_EMAIL;
  const ownerPassword = process.env.ADMIN_OWNER_PASSWORD;

  if (!ownerEmail || !ownerPassword) {
    throw new Error(
      'ADMIN_OWNER_EMAIL and ADMIN_OWNER_PASSWORD must both be set in the environment to seed ' +
        'the owner admin account. Refusing to fall back to a hardcoded or default password. ' +
        'Set both in .env and re-run `npm run db:seed`.',
    );
  }

  if (
    nodeEnv === 'production' &&
    (ownerEmail === PLACEHOLDER_ADMIN_EMAIL || ownerPassword === PLACEHOLDER_ADMIN_PASSWORD)
  ) {
    throw new Error(
      'ADMIN_OWNER_EMAIL/ADMIN_OWNER_PASSWORD are still set to the .env.example placeholder ' +
        'values. Refusing to seed a production owner account with a publicly-documented ' +
        'password. Set real values in the production environment and re-run `npm run db:seed`.',
    );
  }

  const passwordHash = await hashAdminPassword(ownerPassword);

  await db.insert(adminUsers).values({
    name: 'Owner',
    email: ownerEmail,
    passwordHash,
    role: 'OWNER',
  });

  console.log(`Seeded owner admin ${ownerEmail}.`);
}

async function countAdminUsers(db: Db): Promise<number> {
  const rows = await db.select({ id: adminUsers.id }).from(adminUsers);
  return rows.length;
}

// PLACEHOLDER CATALOG DATA — names, descriptions, and prices below are not
// brand-approved content. Real categories/products/prices are still needed
// from the business (see the project's design notes §9); this exists only so Phase 1's
// catalog UI has something real to render end to end. Safe to re-run.
const PLACEHOLDER_CATALOG: Array<{
  category: { nameEn: string; nameAr: string; slug: string; sortOrder: number };
  products: Array<{
    nameEn: string;
    nameAr: string;
    slug: string;
    descriptionEn: string;
    descriptionAr: string;
    isBoxEligible: boolean;
    variants: Array<{ nameEn: string; nameAr: string; slug: string; priceMinor: number }>;
  }>;
}> = [
  {
    category: { nameEn: 'Pastries', nameAr: 'معجنات', slug: 'pastries', sortOrder: 0 },
    products: [
      {
        nameEn: 'Croissant',
        nameAr: 'كرواسون',
        slug: 'croissant',
        descriptionEn: 'Buttery, flaky, baked fresh every morning.',
        descriptionAr: 'زبدة وطبقات مقرمشة، تُخبز طازجة كل صباح.',
        isBoxEligible: true,
        variants: [
          { nameEn: 'Plain', nameAr: 'سادة', slug: 'plain', priceMinor: 4500 },
          { nameEn: 'Chocolate', nameAr: 'شوكولاتة', slug: 'chocolate', priceMinor: 5500 },
        ],
      },
      {
        nameEn: 'Danish',
        nameAr: 'دانش',
        slug: 'danish',
        descriptionEn: 'Sweet laminated pastry with a fruit filling.',
        descriptionAr: 'معجنات حلوة محشوة بالفاكهة.',
        isBoxEligible: true,
        variants: [
          { nameEn: 'Strawberry', nameAr: 'فراولة', slug: 'strawberry', priceMinor: 5000 },
          { nameEn: 'Apple', nameAr: 'تفاح', slug: 'apple', priceMinor: 5000 },
        ],
      },
    ],
  },
  {
    category: { nameEn: 'Cookies', nameAr: 'كوكيز', slug: 'cookies', sortOrder: 1 },
    products: [
      {
        nameEn: 'Chocolate Chip Cookie',
        nameAr: 'كوكيز شوكولاتة',
        slug: 'chocolate-chip-cookie',
        descriptionEn: 'Classic, chewy, loaded with chocolate chips.',
        descriptionAr: 'كوكيز كلاسيكية طرية محملة بقطع الشوكولاتة.',
        isBoxEligible: true,
        variants: [{ nameEn: 'Regular', nameAr: 'عادي', slug: 'regular', priceMinor: 2500 }],
      },
    ],
  },
];

async function seedCatalog(db: Db) {
  for (const { category, products: categoryProducts } of PLACEHOLDER_CATALOG) {
    let categoryRow = await db.query.categories.findFirst({
      where: eq(categories.slug, category.slug),
    });

    if (!categoryRow) {
      const [inserted] = await db.insert(categories).values({ ...category, team: SEED_CATEGORY_TEAM[category.slug] ?? null }).returning();
      if (!inserted) throw new Error(`Failed to insert category ${category.slug}`);
      categoryRow = inserted;
      console.log(`Seeded category ${category.slug}.`);
    }

    for (const product of categoryProducts) {
      let productRow = await db.query.products.findFirst({
        where: eq(products.slug, product.slug),
      });

      if (!productRow) {
        const [inserted] = await db
          .insert(products)
          .values({
            categoryId: categoryRow.id,
            nameEn: product.nameEn,
            nameAr: product.nameAr,
            slug: product.slug,
            descriptionEn: product.descriptionEn,
            descriptionAr: product.descriptionAr,
            isBoxEligible: product.isBoxEligible,
            status: 'ACTIVE',
          })
          .returning();
        if (!inserted) throw new Error(`Failed to insert product ${product.slug}`);
        productRow = inserted;
        console.log(`Seeded product ${product.slug}.`);
      }

      for (const variant of product.variants) {
        const existingVariant = await db.query.flavorVariants.findFirst({
          where: and(
            eq(flavorVariants.productId, productRow.id),
            eq(flavorVariants.slug, variant.slug),
          ),
        });

        if (!existingVariant) {
          await db.insert(flavorVariants).values({
            productId: productRow.id,
            nameEn: variant.nameEn,
            nameAr: variant.nameAr,
            slug: variant.slug,
            priceMinor: variant.priceMinor,
          });
          console.log(`Seeded variant ${product.slug}/${variant.slug}.`);
        }
      }
    }
  }
}

// PLACEHOLDER BOX SIZES — capacities and prices are not business-approved
// (see the project's design notes §9). FIXED pricing per decision #3: basePriceMinor is
// charged regardless of contents.
const PLACEHOLDER_BOX_SIZES: Array<{
  nameEn: string;
  nameAr: string;
  slug: string;
  capacity: number;
  basePriceMinor: number;
  minPerVariant: number;
  maxPerVariant: number | null;
  requireFull: boolean;
}> = [
  {
    nameEn: 'Box of 6',
    nameAr: 'علبة ٦',
    slug: 'box-of-6',
    capacity: 6,
    basePriceMinor: 25000,
    minPerVariant: 1,
    maxPerVariant: null,
    requireFull: true,
  },
  {
    nameEn: 'Box of 12',
    nameAr: 'علبة ١٢',
    slug: 'box-of-12',
    capacity: 12,
    basePriceMinor: 45000,
    minPerVariant: 1,
    maxPerVariant: null,
    requireFull: true,
  },
];

async function seedBoxSizes(db: Db) {
  for (const boxSize of PLACEHOLDER_BOX_SIZES) {
    const existing = await db.query.boxSizes.findFirst({
      where: eq(boxSizes.slug, boxSize.slug),
    });

    if (!existing) {
      await db.insert(boxSizes).values(boxSize);
      console.log(`Seeded box size ${boxSize.slug}.`);
    }
  }
}

// --- Real catalog (replaces the Phase 1 placeholder catalog) ---
//
// Name mapping, confirmed with the business before writing any of this
// (do not change without asking again): nameEn = the Arabizi FOKAK name
// verbatim (e.g. "3ady"); nameAr = a real Arabic-script transliteration of
// that same Arabizi name (e.g. "عادي") — the English descriptor in the
// original brief ("Classic Chocolate Chip") is not used as either name,
// only as internal documentation here. descriptionEn/descriptionAr carry
// each item's marketing quote, same Arabizi-vs-real-Arabic-script split.
//
// PRICES ARE PLACEHOLDER ZERO, NOT REAL — explicit instruction: "prices
// are a separate pending workstream and must not be invented." Every
// product below is seeded `status: 'DRAFT'`, which already hides it from
// every public endpoint (findActiveProducts/findActiveProductBySlug both
// filter `status = 'ACTIVE'`) — priceMinor: 0 is a required-NOT-NULL
// database placeholder that no customer can ever see, not a real or
// customer-facing price. **Do not flip any of these to ACTIVE until real
// prices are set via the admin product editor.** See the project's design notes §9.
//
// Cookie Fries' and Sauces' portion/cup sizes are explicitly "pending
// chef test" / "pending" in the brief — seeded as a single honestly-
// labelled "(TBD)" variant per product rather than guessing a size.
//
// "Bites include sauces: 250g=1, 500g=2, 1kg=3" is recorded as plain
// informational text in each Bites product's description — there is no
// schema mechanism for one product to automatically bundle units of
// another, and building one wasn't asked for here. If the box builder or
// cart ever needs to actually enforce/apply this, that's a real, separate
// feature request. Flagged in the project's design notes §9.
const REAL_CATALOG_PLACEHOLDER_PRICE_MINOR = 0;
const BITES_SAUCE_NOTE_EN = ' (250g includes 1 sauce, 500g includes 2, 1kg includes 3.)';
const BITES_SAUCE_NOTE_AR = ' (250 جم = صوص واحد، 500 جم = 2 صوص، 1 كجم = 3 صوص.)';

// `includedSauceCups` is the explicit "Free sauce cups" field (0 when omitted); see db/schema/catalog.ts.
type RealCatalogVariant = { nameEn: string; nameAr: string; slug: string; includedSauceCups?: number };
type RealCatalogProduct = {
  nameEn: string;
  nameAr: string;
  slug: string;
  // Short factual flavor descriptor (e.g. "Classic Chocolate Chip") — the
  // English name from the original brief, now with a real home
  // (products.subtitleEn/Ar) instead of living only in a code comment.
  // Null for Drinks, which had no per-item descriptor in the brief.
  subtitleEn: string | null;
  subtitleAr: string | null;
  descriptionEn: string | null;
  descriptionAr: string | null;
  isBoxEligible: boolean;
  variants: RealCatalogVariant[];
};
type RealCatalogCategory = {
  slug: string; // Reuses the existing 'cookies'/'brownies' categories (Phases 1/B); creates the rest.
  nameEn: string;
  nameAr: string;
  sortOrder: number;
  products: RealCatalogProduct[];
};

const SIZE_60G: RealCatalogVariant = { nameEn: '60g', nameAr: '60 جم', slug: '60g' };
const SIZE_6X6CM: RealCatalogVariant = { nameEn: '6x6cm', nameAr: '6×6 سم', slug: '6x6cm' };
const BITES_SIZES: RealCatalogVariant[] = [
  { nameEn: '250g', nameAr: '250 جم', slug: '250g', includedSauceCups: 1 },
  { nameEn: '500g', nameAr: '500 جم', slug: '500g', includedSauceCups: 2 },
  { nameEn: '1kg', nameAr: '1 كجم', slug: '1kg', includedSauceCups: 3 },
];
// One bucket of Cookie Fries (about 10 pieces) always comes with one sauce cup.
const PORTION_TBD: RealCatalogVariant = { nameEn: 'Portion (TBD)', nameAr: 'حصة (لسه هيتحدد)', slug: 'portion', includedSauceCups: 1 };
const CUP_TBD: RealCatalogVariant = { nameEn: 'Cup (TBD)', nameAr: 'كوب (لسه هيتحدد)', slug: 'cup' };
const REGULAR: RealCatalogVariant = { nameEn: 'Regular', nameAr: 'عادي', slug: 'regular' };

const REAL_CATALOG: RealCatalogCategory[] = [
  {
    slug: 'cookies',
    nameEn: 'Cookies',
    nameAr: 'كوكيز',
    sortOrder: 1,
    // "3ady" is deliberately NOT listed here — it's created by merging the
    // existing "Full Cookie" product (see mergeFullCookieAndBrownie below)
    // rather than inserted fresh, since Full Cookie already carries a real
    // price and a validated recipe link that a brand-new row would not.
    products: [
      {
        nameEn: 'Ya Sater',
        nameAr: 'يا ساتر',
        slug: 'ya-sater',
        subtitleEn: 'Dark Chocolate',
        subtitleAr: 'شوكولاتة دارك',
        descriptionEn: 'Dark aktar men el lazm.',
        descriptionAr: 'دارك أكتر من اللازم.',
        isBoxEligible: true,
        variants: [SIZE_60G],
      },
      {
        nameEn: '7elwa W Mal7a',
        nameAr: 'حلوة و مالحة',
        slug: '7elwa-w-mal7a',
        subtitleEn: 'Salted Caramel',
        subtitleAr: 'كراميل مملح',
        descriptionEn: '7elwa... w mal7a.',
        descriptionAr: 'حلوة... و مالحة.',
        isBoxEligible: true,
        variants: [SIZE_60G],
      },
      {
        nameEn: 'Leh La2?',
        nameAr: 'ليه لأ؟',
        slug: 'leh-la2',
        subtitleEn: 'Nutella',
        subtitleAr: 'نوتيلا',
        descriptionEn: '3ashan... leh la2?',
        descriptionAr: 'عشان... ليه لأ؟',
        isBoxEligible: true,
        variants: [SIZE_60G],
      },
      {
        nameEn: 'Fokak Men El Dark',
        nameAr: 'فكَّك من الدارك',
        slug: 'fokak-men-el-dark',
        subtitleEn: 'White Chocolate',
        subtitleAr: 'شوكولاتة بيضاء',
        descriptionEn: 'White chocolate... fokak men el dark.',
        descriptionAr: 'وايت شوكوليت... فكَّك من الدارك.',
        isBoxEligible: true,
        variants: [SIZE_60G],
      },
    ],
  },
  {
    slug: 'brownies',
    nameEn: 'Brownies',
    nameAr: 'براونيز',
    sortOrder: 2,
    // "Ta2eela" likewise not listed here — merged from "Full Brownie".
    products: [
      {
        nameEn: 'Lakhbata',
        nameAr: 'لخبطة',
        slug: 'lakhbata',
        subtitleEn: 'Salted Caramel',
        subtitleAr: 'كراميل مملح',
        descriptionEn: 'Brownie + caramel + mal7. Lakhbata 7elwa.',
        descriptionAr: 'براوني + كراميل + ملح. لخبطة حلوة.',
        isBoxEligible: true,
        variants: [SIZE_6X6CM],
      },
    ],
  },
  {
    slug: 'bites',
    nameEn: 'Bites',
    nameAr: 'بايتس',
    sortOrder: 3,
    products: [
      {
        nameEn: 'Bel Wa7da',
        nameAr: 'بالوحدة',
        slug: 'bel-wa7da',
        subtitleEn: 'Cookie Bites',
        subtitleAr: 'قطع كوكيز',
        descriptionEn: `Wa7da tegib wa7da.${BITES_SAUCE_NOTE_EN}`,
        descriptionAr: `وحدة تجيب وحدة.${BITES_SAUCE_NOTE_AR}`,
        isBoxEligible: false,
        variants: BITES_SIZES,
      },
      {
        nameEn: '7etta',
        nameAr: 'حتة',
        slug: '7etta',
        subtitleEn: 'Brownie Bites',
        subtitleAr: 'قطع براوني',
        descriptionEn: `5od 7etta... aw 20.${BITES_SAUCE_NOTE_EN}`,
        descriptionAr: `خد حتة... أو 20.${BITES_SAUCE_NOTE_AR}`,
        isBoxEligible: false,
        variants: BITES_SIZES,
      },
      {
        nameEn: 'Zay Ma Teegy',
        nameAr: 'زي ما تيجي',
        slug: 'zay-ma-teegy',
        subtitleEn: 'Mixed',
        subtitleAr: 'ميكس',
        descriptionEn: `Leh te5tar aslan?${BITES_SAUCE_NOTE_EN}`,
        descriptionAr: `ليه تختار أصلاً؟${BITES_SAUCE_NOTE_AR}`,
        isBoxEligible: false,
        variants: BITES_SIZES,
      },
    ],
  },
  {
    slug: 'cookie-fries',
    nameEn: 'Cookie Fries',
    nameAr: 'كوكي فرايز',
    sortOrder: 4,
    products: [
      {
        nameEn: 'Hat Wa7da',
        nameAr: 'هات واحدة',
        slug: 'hat-wa7da',
        subtitleEn: 'Classic',
        subtitleAr: 'كلاسيك',
        descriptionEn: 'Kol w mat3edesh.',
        descriptionAr: 'كل ومتعدش.',
        isBoxEligible: false,
        variants: [PORTION_TBD],
      },
      {
        nameEn: 'Bayadha',
        nameAr: 'بيضاها',
        slug: 'bayadha',
        subtitleEn: 'White Chocolate',
        subtitleAr: 'شوكولاتة بيضاء',
        descriptionEn: 'White aktar men el lazm.',
        descriptionAr: 'وايت أكتر من اللازم.',
        isBoxEligible: false,
        variants: [PORTION_TBD],
      },
      {
        nameEn: 'Dallamha',
        nameAr: 'دلمها',
        slug: 'dallamha',
        subtitleEn: 'Dark Chocolate',
        subtitleAr: 'شوكولاتة دارك',
        descriptionEn: 'Ma heya dark keda keda.',
        descriptionAr: 'ما هي دارك كده كده.',
        isBoxEligible: false,
        variants: [PORTION_TBD],
      },
    ],
  },
  {
    slug: 'sauces',
    nameEn: 'Sauces',
    nameAr: 'صوصات',
    sortOrder: 5,
    products: [
      {
        nameEn: 'Ghamma2ha',
        nameAr: 'غمقها',
        slug: 'ghamma2ha',
        subtitleEn: 'Dark Chocolate',
        subtitleAr: 'شوكولاتة دارك',
        descriptionEn: null,
        descriptionAr: null,
        isBoxEligible: false,
        variants: [CUP_TBD],
      },
      {
        nameEn: 'Ghara2ha',
        nameAr: 'غرقها',
        slug: 'ghara2ha',
        subtitleEn: 'Nutella',
        subtitleAr: 'نوتيلا',
        descriptionEn: null,
        descriptionAr: null,
        isBoxEligible: false,
        variants: [CUP_TBD],
      },
      {
        nameEn: '3ala Hady',
        nameAr: 'على هادي',
        slug: '3ala-hady',
        subtitleEn: 'Milk Chocolate',
        subtitleAr: 'شوكولاتة بالحليب',
        descriptionEn: null,
        descriptionAr: null,
        isBoxEligible: false,
        variants: [CUP_TBD],
      },
      {
        nameEn: 'Nawarha',
        nameAr: 'نورها',
        slug: 'nawarha',
        subtitleEn: 'White Chocolate',
        subtitleAr: 'شوكولاتة بيضاء',
        descriptionEn: null,
        descriptionAr: null,
        isBoxEligible: false,
        variants: [CUP_TBD],
      },
    ],
  },
  {
    slug: 'drinks',
    nameEn: 'Drinks',
    nameAr: 'مشروبات',
    sortOrder: 6,
    products: [
      {
        // No quote/marketing copy was given for either drink (same as
        // Sauces above) — descriptionEn/Ar stay null rather than
        // inventing customer-facing copy. "Resale item" (from the brief)
        // is operational context, not something to show a customer, so it
        // isn't in the description either — noted here in a comment only.
        nameEn: 'Bottled Water',
        nameAr: 'مياه معدنية',
        slug: 'bottled-water',
        subtitleEn: null,
        subtitleAr: null,
        descriptionEn: null,
        descriptionAr: null,
        isBoxEligible: false,
        variants: [REGULAR],
      },
      {
        nameEn: 'Canned Soft Drink',
        nameAr: 'مشروب غازي معلب',
        slug: 'canned-soft-drink',
        subtitleEn: null,
        subtitleAr: null,
        descriptionEn: null,
        descriptionAr: null,
        isBoxEligible: false,
        variants: [REGULAR],
      },
    ],
  },
];

async function seedRealCatalog(db: Db) {
  for (const category of REAL_CATALOG) {
    let categoryRow = await db.query.categories.findFirst({ where: eq(categories.slug, category.slug) });

    if (!categoryRow) {
      const [inserted] = await db
        .insert(categories)
        .values({ nameEn: category.nameEn, nameAr: category.nameAr, slug: category.slug, sortOrder: category.sortOrder, team: SEED_CATEGORY_TEAM[category.slug] ?? null })
        .returning();
      if (!inserted) throw new Error(`Failed to insert category ${category.slug}`);
      categoryRow = inserted;
      console.log(`Seeded category ${category.slug}.`);
    }

    for (const product of category.products) {
      let productRow = await db.query.products.findFirst({ where: eq(products.slug, product.slug) });

      if (!productRow) {
        const [inserted] = await db
          .insert(products)
          .values({
            categoryId: categoryRow.id,
            nameEn: product.nameEn,
            nameAr: product.nameAr,
            slug: product.slug,
            subtitleEn: product.subtitleEn,
            subtitleAr: product.subtitleAr,
            descriptionEn: product.descriptionEn,
            descriptionAr: product.descriptionAr,
            isBoxEligible: product.isBoxEligible,
            team: SEED_PRODUCT_TEAM[product.slug] ?? null,
            defaultSauceRank: SEED_DEFAULT_SAUCE_RANK[product.slug] ?? null,
            status: 'DRAFT',
            lifecycleStage: 'PRE_LAUNCH',
          })
          .returning();
        if (!inserted) throw new Error(`Failed to insert product ${product.slug}`);
        productRow = inserted;
        console.log(`Seeded DRAFT product ${product.slug} (placeholder price — see the project's design notes §9).`);
      }

      for (const variant of product.variants) {
        const existingVariant = await db.query.flavorVariants.findFirst({
          where: and(eq(flavorVariants.productId, productRow.id), eq(flavorVariants.slug, variant.slug)),
        });

        if (!existingVariant) {
          await db.insert(flavorVariants).values({
            productId: productRow.id,
            nameEn: variant.nameEn,
            nameAr: variant.nameAr,
            slug: variant.slug,
            priceMinor: REAL_CATALOG_PLACEHOLDER_PRICE_MINOR,
            includedSauceCups: variant.includedSauceCups ?? 0,
          });
          console.log(`Seeded variant ${product.slug}/${variant.slug} (price 0 — placeholder).`);
        }
      }
    }
  }
}

// The explicit rule fields for the real catalog (db/schema/catalog.ts): which team a category counts for, the one
// product that counts for BOTH, and the default sauces in picker order. Rules used to key on these slugs; now the
// slugs only FIND the rows the seed sets up, once, and the rules read the fields.
// WHAT THE ITEM IS decides its team, not which section it sits in (owner, 2026-10-06: an order of cookie bites was
// told "You stayed out of it"). Cookie fries are all cookie, so the whole category is Team Cookie; Bites holds both
// kinds, so each bites product carries its own team. The live database is fixed in the admin (Team dropdown) —
// this seed only shapes fresh databases and never overwrites an existing row.
const SEED_CATEGORY_TEAM: Record<string, 'COOKIE' | 'BROWNIE'> = { cookies: 'COOKIE', brownies: 'BROWNIE', 'cookie-fries': 'COOKIE' };
const SEED_PRODUCT_TEAM: Record<string, 'COOKIE' | 'BROWNIE' | 'BOTH'> = {
  'zay-ma-teegy': 'BOTH',
  'bel-wa7da': 'COOKIE',
  '7etta': 'BROWNIE',
};
const SEED_DEFAULT_SAUCE_RANK: Record<string, number> = { ghara2ha: 1, ghamma2ha: 2, nawarha: 3 };

// The Phase 1 placeholder catalog (Croissant/Danish/Chocolate Chip Cookie)
// is being replaced by REAL_CATALOG above. Archived, not deleted — order
// history referencing these already snapshots names/prices on the order
// row itself (decision #8), so archiving is enough to remove them from
// every public listing without touching historical data. Idempotent: only
// updates a row that's still ACTIVE, so re-running this is a no-op after
// the first time (including if an admin has since manually reactivated
// one on purpose — this won't fight that).
const PLACEHOLDER_PRODUCT_SLUGS_TO_ARCHIVE = ['croissant', 'danish', 'chocolate-chip-cookie'];

async function archivePlaceholderCatalog(db: Db) {
  for (const slug of PLACEHOLDER_PRODUCT_SLUGS_TO_ARCHIVE) {
    const row = await db.query.products.findFirst({ where: eq(products.slug, slug) });
    if (row && row.status === 'ACTIVE') {
      await db.update(products).set({ status: 'ARCHIVED' }).where(eq(products.id, row.id));
      console.log(`Archived placeholder product ${slug} (replaced by the real catalog).`);
    }
  }
}

// --- Merge Full Cookie / Full Brownie into 3ady / Ta2eela ---
//
// Approved reconciliation: Full Cookie and Full Brownie (FOKAK OS Phase B)
// are confirmed to be the exact same physical items as 3ady and Ta2eela in
// the new named-flavor catalog — both are explicitly the "Classic"
// undifferentiated recipe in their line, and their seeded sizes (60g,
// 6x6cm) already match the new catalog exactly. Rather than re-linking
// Full Cookie's already-validated recipe/price onto a brand-new row, this
// RENAMES THE OLD ROW IN PLACE: the recipe's `flavorVariantId` FK,
// `product_price_history`, and the confirmed price all stay untouched and
// correctly attached, because nothing about the row's *identity* (its id)
// changes, only its display fields. The redundant freshly-seeded 3ady/
// Ta2eela rows from REAL_CATALOG above (which carry no price, no recipe,
// no history at all) are deleted rather than kept alongside.
//
// Also flips both back to DRAFT — even though they carry real prices now,
// the business wants the whole new catalog to launch together once every
// item is priced, not a storefront with two items live and seventeen not.
const MERGE_TARGETS: Array<{
  oldSlug: string;
  newSlug: string;
  nameEn: string;
  nameAr: string;
  subtitleEn: string;
  subtitleAr: string;
  descriptionEn: string;
  descriptionAr: string;
  variant: RealCatalogVariant;
  imageUrl: string;
}> = [
  {
    oldSlug: 'full-cookie',
    newSlug: '3ady',
    nameEn: '3ady',
    nameAr: 'عادي',
    subtitleEn: 'Classic Chocolate Chip',
    subtitleAr: 'شوكولاتة تشيب كلاسيك',
    descriptionEn: 'Bas mesh 3ady awy.',
    descriptionAr: 'بس مش عادي أوي.',
    variant: SIZE_60G,
    imageUrl: '/products/product-3ady.png',
  },
  {
    oldSlug: 'full-brownie',
    newSlug: 'ta2eela',
    nameEn: 'Ta2eela',
    nameAr: 'تقيلة',
    subtitleEn: 'Classic',
    subtitleAr: 'كلاسيك',
    descriptionEn: 'Ta2eela... w 3arfa.',
    descriptionAr: 'تقيلة... وعارفة.',
    variant: SIZE_6X6CM,
    imageUrl: '/products/product-ta2eela.png',
  },
];

async function mergeFullCookieAndBrownieIntoRealCatalog(db: Db) {
  for (const target of MERGE_TARGETS) {
    // The presence of a row still slugged `oldSlug` IS the "has this merge
    // already run" check — once renamed, this row no longer matches, so a
    // second seed run correctly no-ops the rename below.
    const oldRow = await db.query.products.findFirst({ where: eq(products.slug, target.oldSlug) });

    if (oldRow) {
      // Delete the redundant freshly-seeded standalone row FIRST — safe only
      // because oldRow still being slugged `oldSlug` proves the rename below
      // hasn't happened yet, so whatever currently holds `newSlug` can only
      // be that redundant, history-free row (products.slug is unique, so the
      // rename UPDATE below would otherwise collide with it).
      const staleRow = await db.query.products.findFirst({ where: eq(products.slug, target.newSlug) });
      if (staleRow) {
        await db.delete(products).where(eq(products.id, staleRow.id));
        console.log(`Deleted redundant freshly-seeded product ${target.newSlug} (merging ${target.oldSlug} in its place).`);
      }

      await db
        .update(products)
        .set({
          nameEn: target.nameEn,
          nameAr: target.nameAr,
          slug: target.newSlug,
          subtitleEn: target.subtitleEn,
          subtitleAr: target.subtitleAr,
          descriptionEn: target.descriptionEn,
          descriptionAr: target.descriptionAr,
          imageUrl: target.imageUrl,
          status: 'DRAFT',
        })
        .where(eq(products.id, oldRow.id));

      // Rename the variant too, for consistency with the rest of the new
      // catalog's per-size variant naming — safe: recipes.flavorVariantId
      // references this row by id, never by name/slug, and
      // products.slug/flavor_variants.slug uniqueness is scoped per-table/
      // per-product respectively, so this can't collide with anything.
      await db
        .update(flavorVariants)
        .set({ nameEn: target.variant.nameEn, nameAr: target.variant.nameAr, slug: target.variant.slug })
        .where(eq(flavorVariants.productId, oldRow.id));

      console.log(`Merged ${target.oldSlug} -> ${target.newSlug}: real price + recipe preserved, set back to DRAFT.`);
    } else {
      // The merge already ran in an earlier seed — backfill imageUrl
      // unconditionally by newSlug so a database seeded before real
      // product photos existed still picks them up on a re-run, without
      // re-running (or being able to re-run) the rename above.
      await db.update(products).set({ imageUrl: target.imageUrl }).where(eq(products.slug, target.newSlug));
    }
  }
}

// --- Real box sizes: 4 / 6 / 8 / 12 (the 6 came back 2026-11-29; production sells all four) ---
//
// New slugs (box-4/box-8/box-12), not reusing 'box-of-6'/'box-of-12' —
// avoids a unique-slug collision with the now-deactivated old rows below,
// and reads as a clean replacement rather than an in-place price/capacity
// edit on old placeholder data.
//
// basePriceMinor is PLACEHOLDER ZERO — same reasoning as the catalog
// above: no box price was given alongside "sizes change to 4/8/12", and
// this instruction's own "must not be invented" principle applies here
// just as much as to product prices. See the project's design notes §9.
const REAL_BOX_SIZES: Array<{
  nameEn: string;
  nameAr: string;
  slug: string;
  capacity: number;
  basePriceMinor: number;
  minPerVariant: number;
  maxPerVariant: number | null;
  requireFull: boolean;
}> = [
  { nameEn: 'Box of 4', nameAr: 'علبة 4', slug: 'box-4', capacity: 4, basePriceMinor: 0, minPerVariant: 1, maxPerVariant: null, requireFull: true },
  // THE 6 IS REAL (owner, 2026-11-29): production sells `box-of-6` (EGP 258, orders against it) — it was re-added in the
  // admin after the 4/8/12 switch, under the OLD slug. So the seed carries it, under that same slug (a new slug would be
  // a second 6 beside the real one), and no longer deactivates it below.
  { nameEn: 'Box of 6', nameAr: 'علبة 6', slug: 'box-of-6', capacity: 6, basePriceMinor: 0, minPerVariant: 1, maxPerVariant: null, requireFull: true },
  { nameEn: 'Box of 8', nameAr: 'علبة 8', slug: 'box-8', capacity: 8, basePriceMinor: 0, minPerVariant: 1, maxPerVariant: null, requireFull: true },
  { nameEn: 'Box of 12', nameAr: 'علبة 12', slug: 'box-12', capacity: 12, basePriceMinor: 0, minPerVariant: 1, maxPerVariant: null, requireFull: true },
];

async function seedRealBoxSizes(db: Db) {
  for (const boxSize of REAL_BOX_SIZES) {
    const existing = await db.query.boxSizes.findFirst({ where: eq(boxSizes.slug, boxSize.slug) });
    if (!existing) {
      await db.insert(boxSizes).values(boxSize);
      console.log(`Seeded box size ${boxSize.slug} (placeholder price — see the project's design notes §9).`);
    } else if (!existing.isActive && boxSize.slug === 'box-of-6') {
      // A database seeded before 2026-11-29 has box-of-6 deactivated by this script's old rule: put it back, as
      // production has it. Only the active flag — its price, if a developer set one, is untouched.
      await db.update(boxSizes).set({ isActive: true }).where(eq(boxSizes.id, existing.id));
      console.log('Re-activated box size box-of-6 (production sells it).');
    }
  }
}

// `box-of-6` is NOT here any more (2026-11-29): it is a real, live size in production (see REAL_BOX_SIZES). Deactivating
// it on a seed run is how dev lost its 6 — and against production it would switch a selling size off.
const OLD_BOX_SIZE_SLUGS_TO_DEACTIVATE = ['box-of-12'];

async function deactivateOldBoxSizes(db: Db) {
  for (const slug of OLD_BOX_SIZE_SLUGS_TO_DEACTIVATE) {
    const row = await db.query.boxSizes.findFirst({ where: eq(boxSizes.slug, slug) });
    if (row && row.isActive) {
      await db.update(boxSizes).set({ isActive: false }).where(eq(boxSizes.id, row.id));
      console.log(`Deactivated old box size ${slug} (replaced by box-12).`);
    }
  }
}

// PLACEHOLDER SHIPPING ZONES — governorate lists, fees, and free-shipping
// thresholds are not business-approved (see the project's design notes §9, which flags this
// exact data as needed before Phase 3 seeding). Seeded anyway so quote/order
// shipping resolution is testable end to end; real values still needed.
const PLACEHOLDER_SHIPPING_ZONES: Array<{
  nameEn: string;
  nameAr: string;
  governorates: string[];
  feeMinor: number;
  freeShippingThresholdMinor: number | null;
  etaDaysMin: number;
  etaDaysMax: number;
}> = [
  {
    nameEn: 'Cairo & Giza',
    nameAr: 'القاهرة والجيزة',
    governorates: ['Cairo', 'Giza'],
    feeMinor: 3000,
    freeShippingThresholdMinor: 50000,
    etaDaysMin: 1,
    etaDaysMax: 2,
  },
  {
    nameEn: 'Alexandria',
    nameAr: 'الإسكندرية',
    governorates: ['Alexandria'],
    feeMinor: 6000,
    freeShippingThresholdMinor: null,
    etaDaysMin: 2,
    etaDaysMax: 4,
  },
];

async function seedShippingZones(db: Db) {
  for (const zone of PLACEHOLDER_SHIPPING_ZONES) {
    const existing = await db.query.shippingZones.findFirst({
      where: eq(shippingZones.nameEn, zone.nameEn),
    });

    if (!existing) {
      await db.insert(shippingZones).values(zone);
      console.log(`Seeded shipping zone ${zone.nameEn}.`);
    }
  }
}

// The REAL InstaPay handle (owner, 2026-10-05): the mobile number InstaPay pays to. Check-then-insert, never
// upsert — re-running the seed must never clobber a handle an admin has since configured via the settings UI,
// and it does NOT change an environment that already has the old placeholder row (production): that is
// changed in the admin. Only inserts when the key is entirely absent.
const INSTAPAY_HANDLE = '01011010197';

async function seedSettings(db: Db) {
  const existing = await db.query.settings.findFirst({
    where: eq(settings.key, INSTAPAY_HANDLE_SETTING_KEY),
  });

  if (!existing) {
    await db.insert(settings).values({ key: INSTAPAY_HANDLE_SETTING_KEY, value: INSTAPAY_HANDLE });
    console.log(`Seeded setting "${INSTAPAY_HANDLE_SETTING_KEY}" = "${INSTAPAY_HANDLE}".`);
  }
}

// PLACEHOLDER operational settings — store status, WhatsApp contact,
// minimum order value, and legal page copy. None of this is
// business-approved; every value below is either an obvious dummy or
// clearly marked as pending real copy. Check-then-insert per key, never
// upsert, matching the InstaPay-handle precedent above: re-running the seed
// must never clobber a value an admin has since edited via the settings
// page. Keys come from modules/settings/service.ts's PUBLIC_SETTING_KEYS /
// LEGAL_PAGE_KEYS so the read side and the seed side can never drift apart.
const LEGAL_PLACEHOLDER_EN =
  'PLACEHOLDER — this page has not been reviewed by FOKAK or written by a legal professional yet. ' +
  'Replace this text via the admin settings page before launch.';
const LEGAL_PLACEHOLDER_AR =
  'نص مؤقت — الصفحة دي لسه ما اتراجعتش من فكَّك أو من محامي. استبدل النص ده من صفحة الإعدادات في الأدمن قبل الإطلاق.';

const OPERATIONAL_SETTINGS_PLACEHOLDERS: Array<{ key: string; value: unknown }> = [
  { key: PUBLIC_SETTING_KEYS.storeOpen, value: true },
  { key: PUBLIC_SETTING_KEYS.storeClosedMessageEn, value: "We're closed right now — back tomorrow" },
  { key: PUBLIC_SETTING_KEYS.storeClosedMessageAr, value: 'إحنا قافلين دلوقتي — هنرجع بكرة' },
  { key: PUBLIC_SETTING_KEYS.storeHoursEn, value: 'PLACEHOLDER — Daily, 10am – 10pm' },
  { key: PUBLIC_SETTING_KEYS.storeHoursAr, value: 'نص مؤقت — يوميًا، من ١٠ صباحًا لـ ١٠ مساءً' },
  // The real human-support WhatsApp (owner, 2026-10-05). NOT the sign-in sender, which is a different number
  // read only from WHATSAPP_PHONE_NUMBER_ID and never shown.
  { key: PUBLIC_SETTING_KEYS.whatsappNumber, value: '+201011010197' },
  // EGP 100.00 — a plausible-but-unconfirmed minimum, per the project's design notes §9.
  { key: PUBLIC_SETTING_KEYS.minOrderMinor, value: 10000 },
  { key: LEGAL_PAGE_KEYS.terms.en, value: LEGAL_PLACEHOLDER_EN },
  { key: LEGAL_PAGE_KEYS.terms.ar, value: LEGAL_PLACEHOLDER_AR },
  { key: LEGAL_PAGE_KEYS.refund.en, value: LEGAL_PLACEHOLDER_EN },
  { key: LEGAL_PAGE_KEYS.refund.ar, value: LEGAL_PLACEHOLDER_AR },
  { key: LEGAL_PAGE_KEYS.privacy.en, value: LEGAL_PLACEHOLDER_EN },
  { key: LEGAL_PAGE_KEYS.privacy.ar, value: LEGAL_PLACEHOLDER_AR },
  { key: LEGAL_PAGE_KEYS.delivery.en, value: LEGAL_PLACEHOLDER_EN },
  { key: LEGAL_PAGE_KEYS.delivery.ar, value: LEGAL_PLACEHOLDER_AR },
];

async function seedOperationalSettings(db: Db) {
  for (const item of OPERATIONAL_SETTINGS_PLACEHOLDERS) {
    const existing = await db.query.settings.findFirst({ where: eq(settings.key, item.key) });
    if (!existing) {
      await db.insert(settings).values({ key: item.key, value: item.value });
      console.log(`Seeded placeholder setting "${item.key}".`);
    }
  }
}

// --- FOKAK OS finance (Phase A) ---
// Replaces the temporary Excel financial tracker — the data below is the
// exact set of figures that tracker held at migration time (funding,
// itemized expenses, and the three known outstanding sales), not
// placeholder content. All check-then-insert, never upsert, matching every
// other seed function in this file: re-running db:seed must never
// duplicate or clobber these once an admin has edited/voided them.

const EXPENSE_CATEGORY_NAMES = [
  'Ingredients',
  'Packaging',
  'Equipment',
  'Operating',
  'Marketing',
  'Research & Testing',
  'Transport',
  'Labour',
  'Rent',
  'Utilities',
  'Maintenance',
  'Legal',
  'Software',
  'Other',
];

async function seedExpenseCategories(db: Db) {
  for (const name of EXPENSE_CATEGORY_NAMES) {
    const existing = await db.query.expenseCategories.findFirst({ where: eq(expenseCategories.name, name) });
    if (!existing) {
      // Equipment must stay out of normal operating expense reporting —
      // isEquipment is how the finance dashboard/reports exclude it.
      await db.insert(expenseCategories).values({ name, isEquipment: name === 'Equipment' });
      console.log(`Seeded expense category "${name}".`);
    }
  }
}

// Real historical figures (EGP 3,940 + EGP 4,200 = EGP 8,140 total funding
// introduced) — no exact original dates are available from the Excel
// tracker, so `date` is set to seed time; edit via the admin UI if the real
// dates matter later.
const HISTORICAL_FUNDING: Array<{ amountMinor: number; notes: string }> = [
  { amountMinor: 394000, notes: 'Original project funding' },
  { amountMinor: 420000, notes: 'Additional project funding' },
];

async function seedHistoricalFunding(db: Db) {
  for (const entry of HISTORICAL_FUNDING) {
    const existing = await db.query.fundingEntries.findFirst({
      where: and(eq(fundingEntries.notes, entry.notes), eq(fundingEntries.amountMinor, entry.amountMinor)),
    });
    if (!existing) {
      await db.insert(fundingEntries).values({
        date: new Date(),
        amountMinor: entry.amountMinor,
        source: 'Founder',
        fundingType: 'FOUNDER_CONTRIBUTION',
        notes: entry.notes,
      });
      console.log(`Seeded historical funding entry: ${entry.notes}.`);
    }
  }
}

// Real historical figures, summing to the tracker's itemized EGP 3,096 —
// the project's design notes' FOKAK OS proposal flags that an earlier manually-stated total
// of EGP 3,056 doesn't match this itemized sum; the itemized rows below are
// authoritative (the reconciliation module is what surfaces a mismatch like
// that going forward, not a hardcoded note).
const HISTORICAL_EXPENSES: Array<{
  supplier: string | null;
  description: string;
  category: string;
  amountMinor: number;
}> = [
  { supplier: '3attar', description: 'Ingredients / supplies', category: 'Ingredients', amountMinor: 94000 },
  { supplier: 'Mall El Safwa', description: 'Pan, mold, spatula', category: 'Equipment', amountMinor: 39500 },
  { supplier: 'El Za3im', description: '2 molds', category: 'Equipment', amountMinor: 11000 },
  {
    supplier: 'Michael',
    description: 'Milk / chocolate / cocoa purchase',
    category: 'Ingredients',
    amountMinor: 72500,
  },
  { supplier: null, description: 'Ice', category: 'Operating', amountMinor: 1000 },
  { supplier: 'Saudi', description: 'NZ butter', category: 'Ingredients', amountMinor: 26600 },
  {
    supplier: 'Cookievore',
    description: 'Competitor research / product testing',
    category: 'Research & Testing',
    amountMinor: 45000,
  },
  { supplier: null, description: '2 Dreem chocolate bars', category: 'Ingredients', amountMinor: 12000 },
  { supplier: null, description: 'Molasses', category: 'Ingredients', amountMinor: 8000 },
];

async function seedHistoricalExpenses(db: Db) {
  for (const item of HISTORICAL_EXPENSES) {
    const existing = await db.query.expenses.findFirst({
      where: and(eq(expenses.description, item.description), eq(expenses.amountMinor, item.amountMinor)),
    });
    if (existing) continue;

    const category = await db.query.expenseCategories.findFirst({
      where: eq(expenseCategories.name, item.category),
    });
    if (!category) throw new Error(`Expense category "${item.category}" must be seeded before expenses.`);

    await db.insert(expenses).values({
      date: new Date(),
      supplier: item.supplier,
      description: item.description,
      categoryId: category.id,
      amountMinor: item.amountMinor,
      paymentMethod: 'CASH',
      hasReceipt: false,
    });
    console.log(`Seeded historical expense: ${item.description}.`);
  }
}

// The three known outstanding friend sales (EGP 300 + EGP 1,500 + EGP 350 =
// EGP 2,150, none collected yet) — real historical facts, not placeholders.
// Reuses orders/repository.ts's primitives directly (same shape
// createManualSaleAdmin produces) rather than duplicating order-creation
// logic in the seed script.
const HISTORICAL_SALES: Array<{ customerName: string; totalMinor: number; description: string }> = [
  { customerName: 'Neblas', totalMinor: 30000, description: 'Assorted order' },
  { customerName: 'Honda', totalMinor: 150000, description: 'Assorted order' },
  { customerName: 'Honda 2', totalMinor: 35000, description: 'Assorted order' },
];

async function seedHistoricalSales(db: Db) {
  for (const sale of HISTORICAL_SALES) {
    const existing = await db.query.orders.findFirst({
      where: and(eq(orders.customerName, sale.customerName), eq(orders.channel, 'FRIENDS_PRELAUNCH')),
    });
    if (existing) continue;

    const orderNumber = await nextOrderNumber(db);
    const orderRow = await insertOrderRow(db, {
      orderNumber,
      customerName: sale.customerName,
      channel: 'FRIENDS_PRELAUNCH',
      locale: 'en',
      status: 'CONFIRMED',
      paymentProvider: 'MANUAL_OTHER',
      paymentStatus: 'UNPAID',
      subtotalMinor: sale.totalMinor,
      discountMinor: 0,
      totalMinor: sale.totalMinor,
      idempotencyKey: randomUUID(),
      notes: 'Seeded from the FOKAK OS historical Excel tracker migration.',
    });
    await insertOrderItemRow(db, {
      orderId: orderRow.id,
      kind: 'PRODUCT',
      nameEnSnapshot: sale.description,
      nameArSnapshot: sale.description,
      unitPriceMinor: sale.totalMinor,
      quantity: 1,
      lineTotalMinor: sale.totalMinor,
    });
    await insertOrderEvent(db, {
      orderId: orderRow.id,
      type: 'ORDER_CREATED',
      toStatus: orderRow.status,
      note: 'Historical sale imported from the pre-FOKAK-OS Excel tracker.',
    });
    console.log(`Seeded historical sale for ${sale.customerName}.`);
  }
}

// --- FOKAK OS Phase B: ingredients, recipes, product costing ---
// Seeds the exact "current known prices" and "current recipe" data from
// the project's design notes §12 — real business data (the actual Cookie/Brownie recipes),
// not placeholders. packQuantity/packUnit below are the spec's purchase
// basis converted to grams (matching the spec's own worked example: "pack:
// 1000 g, price: 490 EGP" for "1 kg" butter) so every ingredient's base
// unit is consistently G or PCS — no ml<->g conversion is exercised by
// this seed data (gap #2's density conversion exists in the schema/costing
// engine but has nothing to seed here; see costing.test.ts for a synthetic
// conversion example instead).

const RECIPE_SUPPLY_ITEMS: Array<{
  name: string;
  itemCode: string;
  baseUnit: 'G' | 'PCS';
  packQuantity: number;
  packUnit: 'G' | 'PCS';
  packPriceMinor: number;
}> = [
  { name: 'NZ Butter', itemCode: 'ING-NZ-BUTTER', baseUnit: 'G', packQuantity: 1000, packUnit: 'G', packPriceMinor: 49000 },
  { name: 'Sugar', itemCode: 'ING-SUGAR', baseUnit: 'G', packQuantity: 1000, packUnit: 'G', packPriceMinor: 3300 },
  { name: 'Molasses', itemCode: 'ING-MOLASSES', baseUnit: 'G', packQuantity: 1000, packUnit: 'G', packPriceMinor: 9000 },
  { name: 'Eggs', itemCode: 'ING-EGGS', baseUnit: 'PCS', packQuantity: 30, packUnit: 'PCS', packPriceMinor: 12500 },
  { name: 'Vanilla', itemCode: 'ING-VANILLA', baseUnit: 'G', packQuantity: 1000, packUnit: 'G', packPriceMinor: 80000 },
  { name: 'Flour', itemCode: 'ING-FLOUR', baseUnit: 'G', packQuantity: 1000, packUnit: 'G', packPriceMinor: 2200 },
  { name: 'Baking Powder', itemCode: 'ING-BAKING-POWDER', baseUnit: 'G', packQuantity: 16, packUnit: 'G', packPriceMinor: 400 },
  { name: 'Baking Soda', itemCode: 'ING-BAKING-SODA', baseUnit: 'G', packQuantity: 60, packUnit: 'G', packPriceMinor: 1500 },
  { name: 'Salt', itemCode: 'ING-SALT', baseUnit: 'G', packQuantity: 200, packUnit: 'G', packPriceMinor: 225 },
  { name: 'Cookie Chocolate', itemCode: 'ING-COOKIE-CHOC', baseUnit: 'G', packQuantity: 1000, packUnit: 'G', packPriceMinor: 86000 },
  { name: 'Fern Butter', itemCode: 'ING-FERN-BUTTER', baseUnit: 'G', packQuantity: 1000, packUnit: 'G', packPriceMinor: 16500 },
  { name: 'Veliche Cocoa Powder', itemCode: 'ING-VELICHE-COCOA', baseUnit: 'G', packQuantity: 1000, packUnit: 'G', packPriceMinor: 60000 },
  { name: 'Dreem Chocolate', itemCode: 'ING-DREEM-CHOC', baseUnit: 'G', packQuantity: 1000, packUnit: 'G', packPriceMinor: 25000 },
  { name: 'San Peter 70% Dark Chocolate', itemCode: 'ING-SAN-PETER-70', baseUnit: 'G', packQuantity: 1000, packUnit: 'G', packPriceMinor: 78000 },
];

async function seedSupplyItems(db: Db) {
  for (const item of RECIPE_SUPPLY_ITEMS) {
    const existing = await db.query.supplyItems.findFirst({ where: eq(supplyItems.name, item.name) });
    if (existing) continue;

    const [inserted] = await db
      .insert(supplyItems)
      .values({ itemCode: item.itemCode, name: item.name, itemType: 'INGREDIENT', baseUnit: item.baseUnit })
      .returning();
    if (!inserted) throw new Error(`Failed to insert supply item ${item.name}`);

    await db.insert(supplyItemPriceHistory).values({
      supplyItemId: inserted.id,
      packQuantity: String(item.packQuantity),
      packUnit: item.packUnit,
      packPriceMinor: item.packPriceMinor,
    });
    console.log(`Seeded supply item "${item.name}" with its current price.`);
  }
}

// Real product data from spec §13 (pre-launch prices, explicitly marked
// working/not-final by the spec itself) — not placeholder catalog content
// like Phase 1's Croissant/Danish. Reuses the "Cookies" category Phase 1
// already seeded; adds a new "Brownies" category.
async function seedRecipeProducts(db: Db) {
  let browniesCategory = await db.query.categories.findFirst({ where: eq(categories.slug, 'brownies') });
  if (!browniesCategory) {
    const [inserted] = await db
      .insert(categories)
      .values({ nameEn: 'Brownies', nameAr: 'براونيز', slug: 'brownies', sortOrder: 2, team: 'BROWNIE' })
      .returning();
    if (!inserted) throw new Error('Failed to insert Brownies category');
    browniesCategory = inserted;
    console.log('Seeded category brownies.');
  }

  const cookiesCategory = await db.query.categories.findFirst({ where: eq(categories.slug, 'cookies') });
  if (!cookiesCategory) {
    throw new Error('The "cookies" category must be seeded first (seedCatalog) before seedRecipeProducts');
  }

  // Checks BOTH the original slug and the merged-catalog slug — once
  // mergeFullCookieAndBrownieIntoRealCatalog (below main()) has renamed
  // this row to '3ady', it no longer matches 'full-cookie' at all, and
  // without this OR this check would wrongly conclude "not seeded yet" on
  // every subsequent run and try to insert a duplicate (which then fails
  // on the flavor_variants sku unique constraint, since the renamed row
  // still carries the original sku).
  let fullCookieProduct = await db.query.products.findFirst({
    where: or(eq(products.slug, 'full-cookie'), eq(products.slug, '3ady')),
  });
  if (!fullCookieProduct) {
    const [inserted] = await db
      .insert(products)
      .values({
        categoryId: cookiesCategory.id,
        nameEn: 'Full Cookie',
        nameAr: 'كوكيز كاملة',
        slug: 'full-cookie',
        descriptionEn: 'Our signature cookie — 60 g, about 8 cm across.',
        descriptionAr: 'كوكيز التوقيع بتاعتنا — ٦٠ جرام، قطرها حوالي ٨ سم.',
        isBoxEligible: true,
        status: 'ACTIVE',
        lifecycleStage: 'PRE_LAUNCH',
      })
      .returning();
    if (!inserted) throw new Error('Failed to insert Full Cookie product');
    fullCookieProduct = inserted;
    console.log('Seeded product full-cookie.');
  }

  let fullCookieVariant = await db.query.flavorVariants.findFirst({
    where: and(
      eq(flavorVariants.productId, fullCookieProduct.id),
      or(eq(flavorVariants.slug, 'original'), eq(flavorVariants.slug, '60g')),
    ),
  });
  if (!fullCookieVariant) {
    const [inserted] = await db
      .insert(flavorVariants)
      .values({
        productId: fullCookieProduct.id,
        nameEn: 'Original',
        nameAr: 'أصلي',
        slug: 'original',
        priceMinor: 5000, // EGP 50 — spec §13's pre-launch price
        sku: 'COOKIE-FULL-60G',
      })
      .returning();
    if (!inserted) throw new Error('Failed to insert Full Cookie variant');
    fullCookieVariant = inserted;
    await db.insert(productPriceHistory).values({ flavorVariantId: inserted.id, priceMinor: inserted.priceMinor });
    console.log('Seeded variant full-cookie/original.');
  }

  // Same both-slugs check as fullCookieProduct above, for the same reason.
  let fullBrownieProduct = await db.query.products.findFirst({
    where: or(eq(products.slug, 'full-brownie'), eq(products.slug, 'ta2eela')),
  });
  if (!fullBrownieProduct) {
    const [inserted] = await db
      .insert(products)
      .values({
        categoryId: browniesCategory.id,
        nameEn: 'Full Brownie',
        nameAr: 'براوني كامل',
        slug: 'full-brownie',
        descriptionEn: 'A 6x6 cm brownie, about 63 g.',
        descriptionAr: 'براوني ٦×٦ سم، حوالي ٦٣ جرام.',
        isBoxEligible: true,
        status: 'ACTIVE',
        lifecycleStage: 'PRE_LAUNCH',
      })
      .returning();
    if (!inserted) throw new Error('Failed to insert Full Brownie product');
    fullBrownieProduct = inserted;
    console.log('Seeded product full-brownie.');
  }

  let fullBrownieVariant = await db.query.flavorVariants.findFirst({
    where: and(
      eq(flavorVariants.productId, fullBrownieProduct.id),
      or(eq(flavorVariants.slug, 'original'), eq(flavorVariants.slug, '6x6cm')),
    ),
  });
  if (!fullBrownieVariant) {
    const [inserted] = await db
      .insert(flavorVariants)
      .values({
        productId: fullBrownieProduct.id,
        nameEn: 'Original',
        nameAr: 'أصلي',
        slug: 'original',
        priceMinor: 4500, // EGP 45 — spec §13's pre-launch price
        sku: 'BROWNIE-FULL-63G',
      })
      .returning();
    if (!inserted) throw new Error('Failed to insert Full Brownie variant');
    fullBrownieVariant = inserted;
    await db.insert(productPriceHistory).values({ flavorVariantId: inserted.id, priceMinor: inserted.priceMinor });
    console.log('Seeded variant full-brownie/original.');
  }

  return { fullCookieProduct, fullCookieVariant, fullBrownieProduct, fullBrownieVariant };
}

type RecipeIngredientSeed = { supplyItemName: string; quantity: number; unit: 'G' | 'PCS' };

const COOKIE_RECIPE_INGREDIENTS: RecipeIngredientSeed[] = [
  { supplyItemName: 'NZ Butter', quantity: 120, unit: 'G' },
  { supplyItemName: 'Sugar', quantity: 170, unit: 'G' },
  { supplyItemName: 'Molasses', quantity: 35, unit: 'G' },
  { supplyItemName: 'Eggs', quantity: 1, unit: 'PCS' },
  { supplyItemName: 'Vanilla', quantity: 4, unit: 'G' },
  { supplyItemName: 'Flour', quantity: 215, unit: 'G' },
  { supplyItemName: 'Baking Powder', quantity: 5, unit: 'G' },
  { supplyItemName: 'Baking Soda', quantity: 2, unit: 'G' },
  { supplyItemName: 'Salt', quantity: 3, unit: 'G' },
  { supplyItemName: 'Cookie Chocolate', quantity: 135, unit: 'G' },
];

// Seeded exactly as the project's design notes §12 states it, including the batch total
// discrepancy that produces (EGP 170.51, not the spec's stated
// "approximately EGP 170.55" — the itemized table here is authoritative;
// see the project's design notes' FOKAK OS Phase B entry for the full explanation, verified
// independently before this was seeded).
const BROWNIE_RECIPE_INGREDIENTS: RecipeIngredientSeed[] = [
  { supplyItemName: 'Fern Butter', quantity: 220, unit: 'G' },
  { supplyItemName: 'Sugar', quantity: 350, unit: 'G' },
  { supplyItemName: 'Veliche Cocoa Powder', quantity: 30, unit: 'G' },
  { supplyItemName: 'Molasses', quantity: 55, unit: 'G' },
  { supplyItemName: 'Dreem Chocolate', quantity: 150, unit: 'G' },
  { supplyItemName: 'San Peter 70% Dark Chocolate', quantity: 50, unit: 'G' },
  { supplyItemName: 'Eggs', quantity: 4, unit: 'PCS' },
  { supplyItemName: 'Vanilla', quantity: 4, unit: 'G' },
  { supplyItemName: 'Flour', quantity: 150, unit: 'G' },
  { supplyItemName: 'Salt', quantity: 4, unit: 'G' },
];

async function seedRecipe(
  db: Db,
  params: {
    productId: string;
    flavorVariantId: string;
    name: string;
    batchName: string;
    batchYield: number;
    ingredients: RecipeIngredientSeed[];
  },
) {
  const existing = await db.query.recipes.findFirst({ where: eq(recipes.flavorVariantId, params.flavorVariantId) });
  if (existing) return;

  const [recipeRow] = await db
    .insert(recipes)
    .values({ productId: params.productId, flavorVariantId: params.flavorVariantId, name: params.name })
    .returning();
  if (!recipeRow) throw new Error(`Failed to insert recipe "${params.name}"`);

  const [versionRow] = await db
    .insert(recipeVersions)
    .values({
      recipeId: recipeRow.id,
      versionNumber: 1,
      batchName: params.batchName,
      batchYield: String(params.batchYield),
      yieldUnit: 'PCS',
      isCurrent: true,
    })
    .returning();
  if (!versionRow) throw new Error(`Failed to insert recipe version for "${params.name}"`);

  for (const [index, ingredient] of params.ingredients.entries()) {
    const supplyItem = await db.query.supplyItems.findFirst({
      where: eq(supplyItems.name, ingredient.supplyItemName),
    });
    if (!supplyItem) {
      throw new Error(`Supply item "${ingredient.supplyItemName}" must be seeded before recipes (seedSupplyItems)`);
    }
    await db.insert(recipeIngredients).values({
      recipeVersionId: versionRow.id,
      supplyItemId: supplyItem.id,
      quantity: String(ingredient.quantity),
      unit: ingredient.unit,
      sortOrder: index,
    });
  }
  console.log(`Seeded recipe "${params.name}".`);
}

async function seedRecipes(db: Db) {
  const { fullCookieProduct, fullCookieVariant, fullBrownieProduct, fullBrownieVariant } =
    await seedRecipeProducts(db);

  await seedRecipe(db, {
    productId: fullCookieProduct.id,
    flavorVariantId: fullCookieVariant.id,
    name: 'Cookie Recipe',
    batchName: 'Cookie Recipe — Current',
    batchYield: 12,
    ingredients: COOKIE_RECIPE_INGREDIENTS,
  });

  await seedRecipe(db, {
    productId: fullBrownieProduct.id,
    flavorVariantId: fullBrownieVariant.id,
    name: 'Brownie Recipe',
    batchName: 'Brownie Recipe — Current',
    batchYield: 16,
    ingredients: BROWNIE_RECIPE_INGREDIENTS,
  });
}

// --- FOKAK OS Phase D: staff auth, inventory foundation ---
// One real kitchen and one real booth — not placeholder names, just not
// yet real addresses (FOKAK doesn't have a confirmed physical kitchen/booth
// address in this system yet). Named generically on purpose so renaming
// them later (once a real address exists) is an admin-UI edit, not a
// re-seed.

async function seedLocations(db: Db) {
  const seedRows: Array<{ name: string; type: 'KITCHEN' | 'BOOTH' }> = [
    { name: 'Central Kitchen', type: 'KITCHEN' },
    { name: 'Booth 1', type: 'BOOTH' },
  ];

  for (const row of seedRows) {
    const existing = await db.query.locations.findFirst({ where: eq(locations.name, row.name) });
    if (!existing) {
      await db.insert(locations).values(row);
      console.log(`Seeded location "${row.name}".`);
    }
  }
}

// PLACEHOLDER staff PIN — "1234", exactly as obvious-dummy as
// instapay.handle's `@fokak-REPLACE-ME` precedent. Replace via
// PATCH /admin/staff/:id (pin field) before any booth actually uses this
// account, and before Phase E's POS UI existing makes it reachable by
// anyone physically at a booth.
const PLACEHOLDER_STAFF_PIN = '1234';

async function seedStaffUser(db: Db) {
  const existing = await db.query.staffUsers.findFirst({ where: eq(staffUsers.name, 'Booth Staff 1') });
  if (existing) return;

  const pinHash = await argon2.hash(PLACEHOLDER_STAFF_PIN, { type: argon2.argon2id });
  await db.insert(staffUsers).values({ name: 'Booth Staff 1', pinHash });
  console.log(`Seeded staff user "Booth Staff 1" with placeholder PIN "${PLACEHOLDER_STAFF_PIN}" — replace before real use.`);
}

async function main() {
  const env = loadEnv();
  const { db, close } = createDbClient(env.DATABASE_URL);

  try {
    await seedCatalog(db);
    await seedBoxSizes(db);
    await archivePlaceholderCatalog(db);
    await seedRealCatalog(db);
    await deactivateOldBoxSizes(db);
    await seedRealBoxSizes(db);
    await seedShippingZones(db);
    await seedSettings(db);
    await seedOperationalSettings(db);
    await seedExpenseCategories(db);
    await seedHistoricalFunding(db);
    await seedHistoricalExpenses(db);
    await seedHistoricalSales(db);
    await seedSupplyItems(db);
    await seedRecipes(db);
    // Must run after seedRecipes — that's what creates the Full Cookie/
    // Full Brownie rows this merges into 3ady/Ta2eela.
    await mergeFullCookieAndBrownieIntoRealCatalog(db);
    await seedLocations(db);
    await seedStaffUser(db);
    await seedOwnerAdmin(db, env.NODE_ENV);
  } finally {
    await close();
  }
}

main().catch((error: unknown) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
