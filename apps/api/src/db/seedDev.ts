import { eq } from 'drizzle-orm';
import { loadEnv } from '../config/env.js';
import { createDbClient, type Db } from './client.js';
import { boxSizes, categories, flavorVariants, products } from './schema/index.js';

// Development-only catalog population — never touches production.
//
// The real catalog (seed.ts's REAL_CATALOG) is intentionally 19 products,
// all DRAFT, almost all price 0 (the project's design notes §9): the business wants the
// whole line to launch together, and nothing here changes that decision.
// But an all-DRAFT, mostly-unpriced catalog is also an empty-looking
// storefront in local dev, which makes it hard to actually browse or test
// the site. This script exists to fix that for a LOCAL DEV DATABASE ONLY:
// it invents clearly-fake prices for the existing real-catalog variants
// that are still 0 and flips their products ACTIVE, and it adds four
// brand-new throwaway products (2 cookies, 2 brownies, slug-prefixed
// `dev-` and name-suffixed "(Dev)"/"(تجريبي)" so they're unmistakable in
// the UI) so every category has more than one or two items to browse.
// None of this is real business data or a pricing decision — it's scratch
// fixture data for local development, re-run as often as needed.
//
// Guarded two independent ways against ever touching a real database:
// refuses outright if NODE_ENV is "production" (the same check seed.ts's
// seedOwnerAdmin uses), and separately refuses if DATABASE_URL isn't
// pointed at localhost/127.0.0.1 — catching the case where NODE_ENV is
// (wrongly) left at "development" but DATABASE_URL points at a shared,
// staging, or production database by mistake.
function assertDevDatabase(nodeEnv: string, databaseUrl: string): void {
  if (nodeEnv === 'production') {
    throw new Error(
      'db:seed:dev refuses to run with NODE_ENV=production. This script invents fake prices and ' +
        'flips products ACTIVE — it must never run against a real database.',
    );
  }

  let host: string;
  try {
    host = new URL(databaseUrl).hostname;
  } catch {
    throw new Error(`db:seed:dev could not parse DATABASE_URL to verify it points at a local database: ${databaseUrl}`);
  }
  if (host !== 'localhost' && host !== '127.0.0.1') {
    throw new Error(
      `db:seed:dev refuses to run against a non-local database (DATABASE_URL host "${host}"). ` +
        'This script is for local development only.',
    );
  }
}

// Deliberately fake, deliberately varied by category rather than one flat
// number — round figures in the same ballpark as the two real prices that
// already exist (3ady EGP 50, Ta2eela EGP 45), scaled up for the larger
// bites sizes so a 1kg bag doesn't look priced the same as a 250g one.
function devPriceForVariant(categorySlug: string, variantSlug: string): number {
  switch (categorySlug) {
    case 'cookies':
      return 4500;
    case 'brownies':
      return 4800;
    case 'bites':
      if (variantSlug === '250g') return 3500;
      if (variantSlug === '500g') return 6500;
      if (variantSlug === '1kg') return 12000;
      return 4000;
    case 'cookie-fries':
      return 3800;
    case 'sauces':
      return 2500;
    case 'drinks':
      return 2000;
    default:
      return 4000;
  }
}

// Prices every currently-zero-priced real-catalog variant (covers the
// existing Cookie Fries / cookie Bites ("Bel Wa7da") / brownie Bites
// ("7etta") products, plus the plain cookies/brownies/sauces/drinks that
// are still 0) and flips each touched product ACTIVE. Already-priced rows
// (3ady, Ta2eela) are untouched by construction — the `priceMinor = 0`
// filter can never match them. Archived placeholder products are skipped
// even if a stray zero-priced row existed, out of caution.
async function priceAndActivateRealCatalogForDev(db: Db): Promise<void> {
  const zeroVariants = await db.select().from(flavorVariants).where(eq(flavorVariants.priceMinor, 0));
  const touchedProductIds = new Set<string>();

  for (const variant of zeroVariants) {
    const productRow = await db.query.products.findFirst({ where: eq(products.id, variant.productId) });
    if (!productRow || productRow.status === 'ARCHIVED') continue;

    const categoryRow = productRow.categoryId ? await db.query.categories.findFirst({ where: eq(categories.id, productRow.categoryId) }) : null;
    const price = devPriceForVariant(categoryRow?.slug ?? '', variant.slug);

    await db.update(flavorVariants).set({ priceMinor: price }).where(eq(flavorVariants.id, variant.id));
    touchedProductIds.add(productRow.id);
    console.log(`[dev-seed] Priced ${productRow.slug}/${variant.slug} at EGP ${(price / 100).toFixed(2)} (fake dev price).`);
  }

  for (const productId of touchedProductIds) {
    await db.update(products).set({ status: 'ACTIVE' }).where(eq(products.id, productId));
  }
  if (touchedProductIds.size > 0) {
    console.log(`[dev-seed] Flipped ${touchedProductIds.size} real-catalog product(s) ACTIVE for local browsing.`);
  }
}

type DevExtraProduct = {
  slug: string;
  categorySlug: string;
  nameEn: string;
  nameAr: string;
  subtitleEn: string;
  subtitleAr: string;
  isBoxEligible: boolean;
  variant: { nameEn: string; nameAr: string; slug: string };
  priceMinor: number;
};

// Two more cookies, two more brownies — thin categories that otherwise
// only have 4-5 and 1-2 real items respectively. Names are name-suffixed
// "(Dev)"/"(تجريبي)" on purpose: these are throwaway fixtures, not a
// contribution to the real approved catalog copy, and should never be
// mistaken for one in a screenshot or a QA session.
const DEV_EXTRA_PRODUCTS: DevExtraProduct[] = [
  {
    slug: 'dev-red-velvet',
    categorySlug: 'cookies',
    nameEn: 'Red Velvet (Dev)',
    nameAr: 'ريد فيلفيت (تجريبي)',
    subtitleEn: 'Red Velvet',
    subtitleAr: 'ريد فيلفيت',
    isBoxEligible: true,
    variant: { nameEn: '60g', nameAr: '60 جم', slug: '60g' },
    priceMinor: 4600,
  },
  {
    slug: 'dev-pistachio',
    categorySlug: 'cookies',
    nameEn: 'Pistachio (Dev)',
    nameAr: 'فستق (تجريبي)',
    subtitleEn: 'Pistachio',
    subtitleAr: 'فستق',
    isBoxEligible: true,
    variant: { nameEn: '60g', nameAr: '60 جم', slug: '60g' },
    priceMinor: 5200,
  },
  {
    slug: 'dev-oreo-brownie',
    categorySlug: 'brownies',
    nameEn: 'Oreo Crunch (Dev)',
    nameAr: 'أوريو كرنش (تجريبي)',
    subtitleEn: 'Oreo Crunch',
    subtitleAr: 'أوريو كرنش',
    isBoxEligible: true,
    variant: { nameEn: '6x6cm', nameAr: '6×6 سم', slug: '6x6cm' },
    priceMinor: 4900,
  },
  {
    slug: 'dev-caramel-brownie',
    categorySlug: 'brownies',
    nameEn: 'Caramel Swirl (Dev)',
    nameAr: 'كراميل سوايرل (تجريبي)',
    subtitleEn: 'Caramel Swirl',
    subtitleAr: 'كراميل سوايرل',
    isBoxEligible: true,
    variant: { nameEn: '6x6cm', nameAr: '6×6 سم', slug: '6x6cm' },
    priceMinor: 5100,
  },
];

async function seedDevExtraProducts(db: Db): Promise<void> {
  for (const item of DEV_EXTRA_PRODUCTS) {
    const categoryRow = await db.query.categories.findFirst({ where: eq(categories.slug, item.categorySlug) });
    if (!categoryRow) {
      console.warn(`[dev-seed] Skipping ${item.slug} — category "${item.categorySlug}" not found. Run \`npm run db:seed\` first.`);
      continue;
    }

    let productRow = await db.query.products.findFirst({ where: eq(products.slug, item.slug) });
    if (!productRow) {
      const [inserted] = await db
        .insert(products)
        .values({
          categoryId: categoryRow.id,
          nameEn: item.nameEn,
          nameAr: item.nameAr,
          slug: item.slug,
          subtitleEn: item.subtitleEn,
          subtitleAr: item.subtitleAr,
          isBoxEligible: item.isBoxEligible,
          status: 'ACTIVE',
        })
        .returning();
      if (!inserted) throw new Error(`Failed to insert dev product ${item.slug}`);
      productRow = inserted;
      console.log(`[dev-seed] Seeded ACTIVE product ${item.slug} at EGP ${(item.priceMinor / 100).toFixed(2)}.`);
    }

    const existingVariant = await db.query.flavorVariants.findFirst({
      where: eq(flavorVariants.productId, productRow.id),
    });
    if (!existingVariant) {
      await db.insert(flavorVariants).values({
        productId: productRow.id,
        nameEn: item.variant.nameEn,
        nameAr: item.variant.nameAr,
        slug: item.variant.slug,
        priceMinor: item.priceMinor,
      });
    }
  }
}

// PRODUCTION-LIKE FIXTURES FOR THE BROWSER AUDIT (2026-10-01). The audit was blocked twice by a local database that did
// not look like production: box sizes at placeholder 0 hide the Build-a-Box band (and production has priced boxes, so
// the catalog's colour sequence WITH that band is the one customers see), and with no product photo the hover check has
// nothing to lift and refuses to pass. These mirror production as read on 2026-09-29 (box prices from the owner's
// backup and the public GET /boxes; photos from the live API). They fill only what is still unset — a box still at 0, a
// product with no image — so a value a developer chose locally is never overwritten, and re-running is a no-op.
// Re-read 2026-11-29 from production's public GET /boxes: 4 / 6 / 8 / 12 at EGP 176 / 258 / 336 / 480.
const DEV_BOX_PRICES: Record<string, number> = { 'box-4': 17600, 'box-of-6': 25800, 'box-8': 33600, 'box-12': 48000 };

// Zay Ma Teegy is left without a photo on purpose: production has none, so the branded no-photo stand-in stays covered.
const DEV_PHOTO_BY_CATEGORY: Record<string, string> = {
  cookies: '/products/cookie.webp',
  brownies: '/products/brownies.webp',
  'cookie-fries': '/products/fries.webp',
};
const DEV_PHOTO_BY_PRODUCT: Record<string, string> = {
  'bel-wa7da': '/products/cookie_bites.webp',
  '7etta': '/products/brownie_bites.webp',
};

async function priceBoxSizesForDev(db: Db): Promise<void> {
  for (const [slug, price] of Object.entries(DEV_BOX_PRICES)) {
    const row = await db.query.boxSizes.findFirst({ where: eq(boxSizes.slug, slug) });
    if (!row || row.basePriceMinor !== 0) continue;
    await db.update(boxSizes).set({ basePriceMinor: price }).where(eq(boxSizes.id, row.id));
    console.log(`[dev-seed] Priced box size ${slug} at EGP ${(price / 100).toFixed(2)} (production's price).`);
  }
}

async function addProductPhotosForDev(db: Db): Promise<void> {
  const rows = await db
    .select({ id: products.id, slug: products.slug, imageUrl: products.imageUrl, categorySlug: categories.slug })
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId));
  for (const row of rows) {
    if (row.imageUrl) continue;
    const url = DEV_PHOTO_BY_PRODUCT[row.slug] ?? (row.categorySlug ? DEV_PHOTO_BY_CATEGORY[row.categorySlug] : undefined);
    if (!url) continue;
    await db.update(products).set({ imageUrl: url }).where(eq(products.id, row.id));
    console.log(`[dev-seed] Gave ${row.slug} the photo ${url}.`);
  }
}

async function main() {
  const env = loadEnv();
  assertDevDatabase(env.NODE_ENV, env.DATABASE_URL);
  const { db, close } = createDbClient(env.DATABASE_URL);

  try {
    await priceAndActivateRealCatalogForDev(db);
    await seedDevExtraProducts(db);
    await priceBoxSizesForDev(db);
    await addProductPhotosForDev(db);
  } finally {
    await close();
  }
}

main().catch((error: unknown) => {
  console.error('[dev-seed] Failed:', error);
  process.exit(1);
});
