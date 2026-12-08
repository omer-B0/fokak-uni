import type { ProductDetail } from '@fokak/shared';
import { LANG_PARAM, type UrlLanguage } from './langParam';

// A PRODUCT'S LINK PREVIEW (owner, 2026-12-02). The product page is gone — a product is its quick view over the menu —
// but its URL (/products/:slug) survives so it can be SHARED: on WhatsApp it must preview with the product's image, name
// and price. A link preview is read by a crawler that runs no JavaScript, so the tags must be in the HTML as served:
// Cloudflare runs functions/products/[slug].ts for every /products/* request, which fetches the product from the API and
// passes the site's index.html through `injectProductPreview`. Pure and framework-free, so it is tested here and runs
// unchanged on Cloudflare. Anything it cannot do — an unknown product, an API error — leaves the site's own tags alone.
//
// THE CARD'S LANGUAGE (owner, 2026-12-06): a product address now carries `?lang=en|ar` (lib/langParam.ts) — the card is
// then in THAT language only, and the page opens in it. The Arabic card has no Latin lettering (the Arabic site never
// shows any): the brand is فكَّك and the price is "120 ج.م.". An address WITHOUT `?lang=` (every link shared before
// 2026-12-06) keeps ONE card for both languages: the name and price in English AND Arabic (`·` between them).

export interface ProductPreview {
  /** The card's single language, or null for the bilingual card (an address without `?lang=`). */
  language: UrlLanguage | null;
  title: string;
  description: string;
  image: string;
  imageAlt: string;
  url: string;
}

/** Whole pounds without decimals, otherwise two: 12000 → "120", 12050 → "120.50". */
function pounds(minor: number): string {
  return minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2);
}

/** The price a visitor would pay for the cheapest available size: "EGP 120 · 120 ج.م.", or "From …" when there are several. */
export function previewPrice(product: Pick<ProductDetail, 'variants'>, language: UrlLanguage | null = null): string | null {
  const prices = product.variants.filter((variant) => variant.status === 'AVAILABLE' && variant.priceMinor > 0).map((variant) => variant.priceMinor);
  if (prices.length === 0) return null;
  const amount = pounds(Math.min(...prices));
  const several = prices.length > 1;
  const en = several ? `From EGP ${amount}` : `EGP ${amount}`;
  const ar = several ? `من ${amount} ج.م.` : `${amount} ج.م.`;
  return language === 'en' ? en : language === 'ar' ? ar : `${en} · ${ar}`;
}

export function productPreview(
  product: Pick<ProductDetail, 'slug' | 'nameEn' | 'nameAr' | 'subtitleEn' | 'subtitleAr' | 'imageUrl' | 'variants'>,
  origin: string,
  language: UrlLanguage | null = null,
): ProductPreview {
  const site = origin.replace(/\/$/, '');
  const price = previewPrice(product, language);
  const image = product.imageUrl ? (/^https:\/\//.test(product.imageUrl) ? product.imageUrl : `${site}/${product.imageUrl.replace(/^\//, '')}`) : `${site}/og-image.png`;
  const path = `${site}/products/${encodeURIComponent(product.slug)}`;
  if (language) {
    const name = language === 'ar' ? product.nameAr : product.nameEn;
    const subtitle = language === 'ar' ? product.subtitleAr : product.subtitleEn;
    const brand = language === 'ar' ? ARABIC_BRAND : 'FOKAK';
    return {
      language,
      title: `${name} — ${brand}`,
      description: [price, subtitle].filter(Boolean).join(' — ') || brand,
      image,
      imageAlt: name,
      url: `${path}?${LANG_PARAM}=${language}`,
    };
  }
  const subtitle = [product.subtitleEn, product.subtitleAr].filter(Boolean).join(' · ');
  return {
    language: null,
    title: `${product.nameEn} · ${product.nameAr} — FOKAK`,
    description: [price, subtitle].filter(Boolean).join(' — ') || 'FOKAK',
    image,
    imageAlt: `${product.nameEn} · ${product.nameAr}`,
    url: path,
  };
}

/** The brand in Arabic, as everywhere in the code (arabicBrand.test.ts). */
const ARABIC_BRAND = 'فكَّك';

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Each tag the site's index.html carries, found by what it IS (its name or property), so attribute order and line
// breaks do not matter. productPreview.test.ts runs this against the real index.html: if a tag moves or is renamed there,
// the test fails rather than the preview silently staying generic.
const TAGS: Array<[RegExp, (preview: ProductPreview) => string]> = [
  [/<title>[\s\S]*?<\/title>/, (p) => `<title>${escape(p.title)}</title>`],
  [/<meta\s+name="description"\s+content="[^"]*"\s*\/>/, (p) => `<meta name="description" content="${escape(p.description)}" />`],
  [/<meta\s+property="og:url"\s+content="[^"]*"\s*\/>/, (p) => `<meta property="og:url" content="${escape(p.url)}" />`],
  [/<meta\s+property="og:title"\s+content="[^"]*"\s*\/>/, (p) => `<meta property="og:title" content="${escape(p.title)}" />`],
  [/<meta\s+property="og:description"\s+content="[^"]*"\s*\/>/, (p) => `<meta property="og:description" content="${escape(p.description)}" />`],
  [
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/>/,
    (p) => `<meta property="og:image" content="${escape(p.image)}" />\n    <meta property="og:image:alt" content="${escape(p.imageAlt)}" />`,
  ],
];

/** The site's HTML with its title, description and Open Graph tags describing this product instead — and, for an
 *  Arabic card, the document marked Arabic and right-to-left (`<html lang="ar" dir="rtl">`), as the page will be. */
export function injectProductPreview(html: string, preview: ProductPreview): string {
  const tagged = TAGS.reduce((page, [pattern, tag]) => page.replace(pattern, tag(preview)), html);
  return preview.language === 'ar' ? tagged.replace(/<html\s+lang="en"\s+dir="ltr">/, '<html lang="ar" dir="rtl">') : tagged;
}

/** Every tag injectProductPreview rewrites is present in this HTML (the test's guard against index.html drifting). */
export function previewTagsFound(html: string): boolean {
  return TAGS.every(([pattern]) => pattern.test(html));
}
