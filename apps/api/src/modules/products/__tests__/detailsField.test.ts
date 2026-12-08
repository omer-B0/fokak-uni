import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, products } from '../../../db/schema/index.js';

// products.details_en / details_ar: the fuller "what is it" description. It SHIPS EMPTY, may only ever hold
// verified information, and the storefront hides it when empty. These tests pin the properties that keep
// that true; the meaning of each of a product's text fields is documented at db/schema/catalog.ts.

describe('product details (details_en / details_ar)', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const email = `details-test-${suffix}@fokak.com`;
  const password = 'details-test-password-1';
  const slug = `details-test-${suffix}`;
  let adminId: string;
  let cookie: string;
  let id: string;

  const patch = (payload: Record<string, unknown>) =>
    app.inject({ method: 'PATCH', url: `/admin/products/${id}`, headers: { cookie }, payload });
  const publicDetail = async () => (await app.inject({ method: 'GET', url: `/products/${slug}` })).json();
  const dbRow = async () => (await app.db.select().from(products).where(eq(products.id, id)))[0]!;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const [admin] = await app.db.insert(adminUsers).values({ name: 'Details Test', email, passwordHash, role: 'STAFF' }).returning();
    adminId = admin!.id;
    const login = await app.inject({ method: 'POST', url: '/admin/login', payload: { email, password } });
    cookie = String(login.headers['set-cookie']).split(';')[0]!;

    // A product that is publicly visible: ACTIVE with a real-priced variant.
    const created = await app.inject({
      method: 'POST',
      url: '/admin/products',
      headers: { cookie },
      payload: { nameEn: 'Details Test', nameAr: 'اختبار', slug, status: 'ACTIVE', subtitleEn: 'a subtitle' },
    });
    id = created.json().id;
    await app.inject({
      method: 'POST',
      url: `/admin/products/${id}/variants`,
      headers: { cookie },
      payload: { nameEn: 'Regular', nameAr: 'عادي', slug: 'regular', priceMinor: 1000 },
    });
  });

  afterAll(async () => {
    await app.db.delete(products).where(eq(products.slug, slug));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('ships empty: a new product has no details, in the database and on the public detail', async () => {
    const row = await dbRow();
    expect(row.detailsEn).toBeNull();
    expect(row.detailsAr).toBeNull();
    const detail = await publicDetail();
    expect(detail.detailsEn).toBeNull();
    expect(detail.detailsAr).toBeNull();
  });

  it('an admin can set them, trimmed, and the public detail then carries them', async () => {
    const response = await patch({ detailsEn: '  FIXTURE EN  ', detailsAr: 'FIXTURE AR' });
    expect(response.statusCode).toBe(200);
    expect(response.json().detailsEn).toBe('FIXTURE EN');
    const detail = await publicDetail();
    expect(detail.detailsEn).toBe('FIXTURE EN');
    expect(detail.detailsAr).toBe('FIXTURE AR');
  });

  it('the PUBLIC LIST never carries them, only the detail does', async () => {
    const list = (await app.inject({ method: 'GET', url: '/products' })).json();
    const item = list.items.find((entry: { slug: string }) => entry.slug === slug);
    expect(item).toBeDefined();
    expect(item).not.toHaveProperty('detailsEn');
    expect(item).not.toHaveProperty('detailsAr');
    expect(JSON.stringify(list)).not.toContain('FIXTURE EN');
  });

  it('can be CLEARED with null, and the stored value is NULL', async () => {
    const response = await patch({ detailsEn: null });
    expect(response.statusCode).toBe(200);
    expect(response.json().detailsEn).toBeNull();
    expect((await dbRow()).detailsEn).toBeNull();
    expect((await dbRow()).detailsAr).toBe('FIXTURE AR'); // clearing one language leaves the other alone
  });

  it('empty and whitespace-only input are stored as NULL, never as an empty string', async () => {
    for (const blank of ['', '   ', '\n\t ']) {
      await patch({ detailsEn: 'FIXTURE EN' });
      const response = await patch({ detailsEn: blank });
      expect(response.statusCode, JSON.stringify(blank)).toBe(200);
      expect((await dbRow()).detailsEn, JSON.stringify(blank)).toBeNull();
    }
  });

  it('a field that is not sent is left alone', async () => {
    await patch({ detailsEn: 'FIXTURE EN' });
    await patch({ nameEn: 'Renamed for the test' });
    expect((await dbRow()).detailsEn).toBe('FIXTURE EN');
  });

  it('is capped at 2000 characters', async () => {
    expect((await patch({ detailsEn: 'x'.repeat(2000) })).statusCode).toBe(200);
    expect((await patch({ detailsEn: 'x'.repeat(2001) })).statusCode).toBe(400);
  });

  // Found while building this: the admin page clears a field by sending null, and the update schema only
  // accepted a string, so clearing a SUBTITLE returned a 400 ("Update failed.") — it could be overwritten
  // but never emptied. The same helper now covers subtitle, tagline (description) and details.
  it('clearing a subtitle or a tagline works too (it used to be a 400)', async () => {
    const response = await patch({ subtitleEn: null, descriptionEn: null });
    expect(response.statusCode).toBe(200);
    const row = await dbRow();
    expect(row.subtitleEn).toBeNull();
    expect(row.descriptionEn).toBeNull();
  });
});

describe('details ships empty: nothing in code ever writes it', () => {
  const apiRoot = resolve(process.cwd(), 'src/db');

  it('neither seed script mentions details, so no seeded product can carry any', () => {
    for (const file of ['seed.ts', 'seedDev.ts']) {
      expect(readFileSync(join(apiRoot, file), 'utf-8'), file).not.toMatch(/details(En|Ar)|details_(en|ar)/);
    }
  });

  it('the migration only ADDS the columns: no default, no UPDATE, no INSERT', () => {
    const migrations = join(apiRoot, 'migrations');
    const file = readdirSync(migrations).filter((name) => name.endsWith('.sql')).find((name) => /details_en/.test(readFileSync(join(migrations, name), 'utf-8')));
    expect(file).toBeDefined();
    const sql = readFileSync(join(migrations, file!), 'utf-8');
    expect(sql).toMatch(/ADD COLUMN "details_en" text;/);
    expect(sql).toMatch(/ADD COLUMN "details_ar" text;/);
    expect(sql).not.toMatch(/DEFAULT|UPDATE|INSERT/i);
  });
});

// The corner label ships empty for the same reason `details*` does: it is copy the owner has not
// written, and a seeded stand-in would go live looking like a decision somebody made.
describe('the corner label and the cutout flag ship empty/false', () => {
  const apiRoot = resolve(process.cwd(), 'src/db');

  it('neither seed script mentions the label or the cutout flag', () => {
    for (const file of ['seed.ts', 'seedDev.ts']) {
      const source = readFileSync(join(apiRoot, file), 'utf-8');
      expect(source, file).not.toMatch(/label(En|Ar)|label_(en|ar)/);
      expect(source, file).not.toMatch(/imageIsCutout|image_is_cutout/);
    }
  });

  it('the migration only ADDS the columns: no backfill, and the cutout flag defaults to false', () => {
    const migrations = join(apiRoot, 'migrations');
    const file = readdirSync(migrations)
      .filter((name) => name.endsWith('.sql'))
      .find((name) => /ADD COLUMN "label_en"/.test(readFileSync(join(migrations, name), 'utf-8')));
    expect(file, 'the label/cutout migration should exist').toBeDefined();
    const sql = readFileSync(join(migrations, file!), 'utf-8');
    expect(sql).toMatch(/ADD COLUMN "label_en" text;/);
    expect(sql).toMatch(/ADD COLUMN "label_ar" text;/);
    // false, so every existing product keeps today's zoom-inside-the-frame hover until somebody
    // looks at its image and says otherwise. A cutout is never guessed from the file name.
    expect(sql).toMatch(/ADD COLUMN "image_is_cutout" boolean DEFAULT false NOT NULL;/);
    expect(sql).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+"|DELETE\s+FROM)\b/i);
  });
});

// THE IMAGE URL, end to end.
//
// This field had no input on the admin page at all from Phase 1 until 2026-09-27, while the API
// stored the column the whole time — so "set the image URL in the admin" was an instruction against
// a form that could not do it, and the resulting non-saves were read as the API refusing writes.
//
// And there was a second bug underneath: the update schema required an ABSOLUTE url, so every
// relative path the site actually uses (`/products/cookie.webp`) would have been rejected with a
// 400 even once the input existed. These tests exist because "the input renders" is not the claim
// that matters — "the value survives a round trip" is.
describe('product image URL', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const email = `image-test-${suffix}@fokak.com`;
  const password = 'image-test-password-1';
  const slug = `image-test-${suffix}`;
  let adminId: string;
  let cookie: string;
  let id: string;

  const patch = (payload: Record<string, unknown>) =>
    app.inject({ method: 'PATCH', url: `/admin/products/${id}`, headers: { cookie }, payload });
  const stored = async () => (await app.db.select().from(products).where(eq(products.id, id)))[0]!;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const [admin] = await app.db.insert(adminUsers).values({ name: 'Image Test', email, passwordHash, role: 'STAFF' }).returning();
    adminId = admin!.id;
    const login = await app.inject({ method: 'POST', url: '/admin/login', payload: { email, password } });
    cookie = String(login.headers['set-cookie']).split(';')[0]!;
    const created = await app.inject({
      method: 'POST',
      url: '/admin/products',
      headers: { cookie },
      payload: { nameEn: 'Image Test', nameAr: 'صورة', slug, status: 'ACTIVE' },
    });
    id = created.json().id;
    await app.inject({
      method: 'POST',
      url: `/admin/products/${id}/variants`,
      headers: { cookie },
      payload: { nameEn: 'Regular', nameAr: 'عادي', slug: 'regular', priceMinor: 1000 },
    });
  });

  afterAll(async () => {
    await app.db.delete(products).where(eq(products.slug, slug));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('accepts a SITE-RELATIVE path — the shape every real FOKAK photo uses', async () => {
    const response = await patch({ imageUrl: '/products/cookie.webp' });
    expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
    expect(response.json().imageUrl).toBe('/products/cookie.webp');
    expect((await stored()).imageUrl, 'it must survive to the database, not just the response').toBe(
      '/products/cookie.webp',
    );
  });

  it('shows it on the PUBLIC catalogue, which is the point of setting it', async () => {
    await patch({ imageUrl: '/products/cookie.webp' });
    const list = (await app.inject({ method: 'GET', url: '/products' })).json();
    const item = list.items.find((entry: { slug: string }) => entry.slug === slug);
    expect(item?.imageUrl).toBe('/products/cookie.webp');
  });

  it('accepts a full https address for a photo hosted elsewhere', async () => {
    const response = await patch({ imageUrl: 'https://cdn.example.com/a.webp' });
    expect(response.statusCode).toBe(200);
    expect((await stored()).imageUrl).toBe('https://cdn.example.com/a.webp');
  });

  it('can be CLEARED — a photo must be removable, not only replaceable', async () => {
    await patch({ imageUrl: '/products/cookie.webp' });
    const response = await patch({ imageUrl: null });
    expect(response.statusCode).toBe(200);
    expect((await stored()).imageUrl).toBeNull();
  });

  it('treats empty and whitespace as NULL, never as an empty string', async () => {
    for (const blank of ['', '   ']) {
      await patch({ imageUrl: '/products/cookie.webp' });
      expect((await patch({ imageUrl: blank })).statusCode, JSON.stringify(blank)).toBe(200);
      expect((await stored()).imageUrl, JSON.stringify(blank)).toBeNull();
    }
  });

  it('refuses something that is neither a path nor an address', async () => {
    expect((await patch({ imageUrl: 'cookie.webp' })).statusCode).toBe(400);
    expect((await patch({ imageUrl: 'not a url at all' })).statusCode).toBe(400);
  });

  it('is left alone by an update that does not mention it', async () => {
    await patch({ imageUrl: '/products/cookie.webp' });
    await patch({ nameEn: 'Renamed' });
    expect((await stored()).imageUrl).toBe('/products/cookie.webp');
  });
});

// THE BOX SURCHARGE (2026-09-28), end to end: set in the admin, stored, public on the catalogue (the
// builder labels each surcharged choice from it), clearable back to 0, never negative. And the
// migration that added it rewrites no row.
describe('product box surcharge', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const email = `surcharge-test-${suffix}@fokak.com`;
  const password = 'surcharge-test-password-1';
  const slug = `surcharge-test-${suffix}`;
  let adminId: string;
  let cookie: string;
  let id: string;

  const patch = (payload: Record<string, unknown>) =>
    app.inject({ method: 'PATCH', url: `/admin/products/${id}`, headers: { cookie }, payload });
  const stored = async () => (await app.db.select().from(products).where(eq(products.id, id)))[0]!;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const [admin] = await app.db.insert(adminUsers).values({ name: 'Surcharge Test', email, passwordHash, role: 'STAFF' }).returning();
    adminId = admin!.id;
    const login = await app.inject({ method: 'POST', url: '/admin/login', payload: { email, password } });
    cookie = String(login.headers['set-cookie']).split(';')[0]!;
    const created = await app.inject({
      method: 'POST',
      url: '/admin/products',
      headers: { cookie },
      payload: { nameEn: 'Surcharge Test', nameAr: 'زيادة', slug, status: 'ACTIVE', isBoxEligible: true },
    });
    id = created.json().id;
    await app.inject({
      method: 'POST',
      url: `/admin/products/${id}/variants`,
      headers: { cookie },
      payload: { nameEn: '60g', nameAr: '60', slug: '60g', priceMinor: 5000 },
    });
  });

  afterAll(async () => {
    await app.db.delete(products).where(eq(products.slug, slug));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('defaults to 0 for a new product', async () => {
    expect((await stored()).boxSurchargeMinor).toBe(0);
  });

  it('saves, reaches the database, and shows on the public catalogue', async () => {
    const response = await patch({ boxSurchargeMinor: 1000 });
    expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
    expect(response.json().boxSurchargeMinor).toBe(1000);
    expect((await stored()).boxSurchargeMinor).toBe(1000);
    const list = (await app.inject({ method: 'GET', url: '/products' })).json();
    expect(list.items.find((entry: { slug: string }) => entry.slug === slug)?.boxSurchargeMinor).toBe(1000);
  });

  it('goes back to 0, and refuses a negative surcharge or a fraction of a piastre', async () => {
    expect((await patch({ boxSurchargeMinor: 0 })).statusCode).toBe(200);
    expect((await stored()).boxSurchargeMinor).toBe(0);
    expect((await patch({ boxSurchargeMinor: -500 })).statusCode).toBe(400);
    expect((await patch({ boxSurchargeMinor: 12.5 })).statusCode).toBe(400);
    expect((await stored()).boxSurchargeMinor).toBe(0);
  });

  // The sauce's pot drawing (2026-09-28): an explicit field, so renaming a sauce can never change its drawing.
  it('saves a Pot drawing, shows it publicly, clears it, and refuses a drawing that does not exist', async () => {
    expect((await stored()).sauceArt).toBeNull();
    const saved = await patch({ sauceArt: 'KINDER' });
    expect(saved.statusCode, JSON.stringify(saved.json())).toBe(200);
    expect((await stored()).sauceArt).toBe('KINDER');
    const list = (await app.inject({ method: 'GET', url: '/products' })).json();
    expect(list.items.find((entry: { slug: string }) => entry.slug === slug)?.sauceArt).toBe('KINDER');
    expect((await patch({ sauceArt: 'RAINBOW' })).statusCode).toBe(400);
    // Salted caramel (2026-10-06): a launch sauce, settable like the rest — no migration (the column is text).
    expect((await patch({ sauceArt: 'SALTED_CARAMEL' })).statusCode).toBe(200);
    expect((await stored()).sauceArt).toBe('SALTED_CARAMEL');
    expect((await patch({ sauceArt: null })).statusCode).toBe(200);
    expect((await stored()).sauceArt).toBeNull();
  });

  it('lists every category for the Category control, and sets one', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/categories', headers: { cookie } });
    expect(response.statusCode).toBe(200);
    const items = response.json().items as Array<{ id: string; slug: string }>;
    expect(items.length).toBeGreaterThan(0);
    const target = items[0]!;
    expect((await patch({ categoryId: target.id })).statusCode).toBe(200);
    expect((await stored()).categoryId).toBe(target.id);
    expect((await patch({ categoryId: null })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/admin/categories' })).statusCode, 'admin only').toBe(401);
  });

  it('the migration only ADDS the column, defaulting to 0, and writes no row', () => {
    const migrations = join(resolve(process.cwd(), 'src/db'), 'migrations');
    const file = readdirSync(migrations)
      .filter((name) => name.endsWith('.sql'))
      .find((name) => /box_surcharge_minor/.test(readFileSync(join(migrations, name), 'utf-8')));
    expect(file).toBeDefined();
    const sql = readFileSync(join(migrations, file!), 'utf-8').trim();
    expect(sql).toBe('ALTER TABLE "products" ADD COLUMN "box_surcharge_minor" integer DEFAULT 0 NOT NULL;');
    const artFile = readdirSync(migrations)
      .filter((name) => name.endsWith('.sql'))
      .find((name) => /sauce_art/.test(readFileSync(join(migrations, name), 'utf-8')));
    expect(readFileSync(join(migrations, artFile!), 'utf-8').trim()).toBe('ALTER TABLE "products" ADD COLUMN "sauce_art" text;');
  });
});
