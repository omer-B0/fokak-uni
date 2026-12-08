import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProductDetail } from '@fokak/shared';
import { injectProductPreview, previewPrice, previewTagsFound, productPreview } from '../productPreview';

// The link preview of a shared product URL (owner, 2026-12-02): image, name and price, written into the served HTML by
// functions/products/[slug].ts on Cloudflare.
const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
const variant = (priceMinor: number, status: 'AVAILABLE' | 'SOLD_OUT' = 'AVAILABLE') =>
  ({ id: `v${priceMinor}`, nameEn: 'x', nameAr: 'x', slug: `s${priceMinor}`, priceMinor, status, includedSauceCups: 0 }) as ProductDetail['variants'][number];
const belWa7da = {
  slug: 'bel-wa7da',
  nameEn: 'Bel Wa7da',
  nameAr: 'بالوحدة',
  subtitleEn: 'Cookie Bites',
  subtitleAr: 'قطع كوكيز',
  imageUrl: '/products/cookie_bites.webp',
  variants: [variant(12000), variant(23000), variant(45000)],
};

describe('a product link preview', () => {
  it('every tag it rewrites is in the real index.html — if one moves there, this fails instead of the preview going generic', () => {
    expect(previewTagsFound(html)).toBe(true);
  });

  it('names the product in both languages, prices it, and shows its own photo at an absolute URL', () => {
    const page = injectProductPreview(html, productPreview(belWa7da, 'https://fokak.net'));
    expect(page).toContain('<meta property="og:title" content="Bel Wa7da · بالوحدة — FOKAK" />');
    expect(page).toContain('<meta property="og:description" content="From EGP 120 · من 120 ج.م. — Cookie Bites · قطع كوكيز" />');
    expect(page).toContain('<meta property="og:image" content="https://fokak.net/products/cookie_bites.webp" />');
    expect(page).toContain('<meta property="og:url" content="https://fokak.net/products/bel-wa7da" />');
    expect(page).toContain('<title>Bel Wa7da · بالوحدة — FOKAK</title>');
    // Nothing generic left behind for a crawler to pick instead.
    expect(page).not.toContain('content="FOKAK — Have a Brownie."');
    expect(page).not.toContain('og-image.png');
    // The rest of the page is untouched: the app still boots.
    expect(page).toContain('<div id="root"></div>');
  });

  it('prices the cheapest AVAILABLE size; one size is a plain price; sold out or unpriced sizes are never quoted', () => {
    expect(previewPrice({ variants: [variant(7000)] })).toBe('EGP 70 · 70 ج.م.');
    expect(previewPrice({ variants: [variant(5000, 'SOLD_OUT'), variant(12050), variant(0)] })).toBe('EGP 120.50 · 120.50 ج.م.');
    expect(previewPrice({ variants: [variant(5000, 'SOLD_OUT')] })).toBeNull();
  });

  it('a product with no photo falls back to the site card image; nothing a product holds can break out of an attribute', () => {
    const preview = productPreview({ ...belWa7da, imageUrl: null, nameEn: 'A "quoted" <name> & co' }, 'https://fokak.net/');
    expect(preview.image).toBe('https://fokak.net/og-image.png');
    const page = injectProductPreview(html, preview);
    expect(page).toContain('content="A &quot;quoted&quot; &lt;name&gt; &amp; co · بالوحدة — FOKAK"');
  });

  // THE CARD'S LANGUAGE (owner, 2026-12-06): ?lang= on the address → that language only; none → the bilingual card.
  it('?lang=en: an English-only card, its own address keeping the language', () => {
    const page = injectProductPreview(html, productPreview(belWa7da, 'https://fokak.net', 'en'));
    expect(page).toContain('<meta property="og:title" content="Bel Wa7da — FOKAK" />');
    expect(page).toContain('<meta property="og:description" content="From EGP 120 — Cookie Bites" />');
    expect(page).toContain('<meta property="og:url" content="https://fokak.net/products/bel-wa7da?lang=en" />');
    expect(page).not.toMatch(/og:(title|description)" content="[^"]*[\u0600-\u06FF]/);
    expect(page).toContain('<html lang="en" dir="ltr">');
  });

  it('?lang=ar: an Arabic-only card with NO Latin lettering (the brand is فكَّك), and the page marked Arabic and RTL', () => {
    const preview = productPreview(belWa7da, 'https://fokak.net', 'ar');
    expect(preview.title).toBe('بالوحدة — فكَّك');
    expect(preview.description).toBe('من 120 ج.م. — قطع كوكيز');
    expect(preview.imageAlt).toBe('بالوحدة');
    for (const text of [preview.title, preview.description, preview.imageAlt]) expect(text).not.toMatch(/[A-Za-z]/);
    expect(preview.url).toBe('https://fokak.net/products/bel-wa7da?lang=ar');
    const page = injectProductPreview(html, preview);
    expect(page).toContain('<html lang="ar" dir="rtl">');
    expect(page).toContain('<title>بالوحدة — فكَّك</title>');
  });

  it('one size: the single price, in each language', () => {
    const one = { ...belWa7da, variants: [variant(4500)] };
    expect(previewPrice(one, 'en')).toBe('EGP 45');
    expect(previewPrice(one, 'ar')).toBe('45 ج.م.');
    expect(previewPrice(one)).toBe('EGP 45 · 45 ج.م.');
  });

  it('no ?lang= (every link shared before 2026-12-06): still the bilingual card, the page still English', () => {
    const page = injectProductPreview(html, productPreview(belWa7da, 'https://fokak.net', null));
    expect(page).toContain('<meta property="og:title" content="Bel Wa7da · بالوحدة — FOKAK" />');
    expect(page).toContain('<html lang="en" dir="ltr">');
  });

});
