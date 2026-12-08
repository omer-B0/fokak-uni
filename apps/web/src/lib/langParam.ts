// THE LANGUAGE TRAVELS WITH A PRODUCT'S ADDRESS (owner, 2026-12-06). An Arabic customer who shared a product link sent
// someone into the ENGLISH site with a bilingual preview card. Now a product's address carries `?lang=en|ar`:
//   - the site opens in that language for whoever follows it (i18n/provider.tsx, and the inline <head> script in
//     index.html so the first paint is already right);
//   - the link preview is written in that one language (functions/products/[slug].ts → lib/productPreview.ts);
//   - an address WITHOUT it (every link shared before this) keeps the bilingual card and the visitor's own language.
// Framework-free: the Cloudflare Function imports it too. Only exactly `en` or `ar` counts — anything else is ignored.
export const LANG_PARAM = 'lang';
export type UrlLanguage = 'en' | 'ar';

export function langFromSearch(search: string): UrlLanguage | null {
  const value = new URLSearchParams(search).get(LANG_PARAM);
  return value === 'en' || value === 'ar' ? value : null;
}

/** The query string with `lang` set (every other parameter kept, in order). */
export function searchWithLang(search: string, language: UrlLanguage): string {
  const params = new URLSearchParams(search);
  params.set(LANG_PARAM, language);
  return `?${params.toString()}`;
}

/** A product's address in a language: /products/<slug>?lang=<en|ar>. */
export function productHref(slug: string, language: UrlLanguage): string {
  return `/products/${slug}?${LANG_PARAM}=${language}`;
}

/** A product's address (the quick view over the menu) — not a photo under /products/ (anything with a dot). */
export function isProductPath(pathname: string): boolean {
  return /^\/products\/[^/.]+\/?$/.test(pathname);
}
