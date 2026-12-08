import { readdirSync } from 'node:fs';

// THE PREVIEW FUNCTION RUNS ON PRODUCT PAGES ONLY, NEVER ON A PHOTO (owner, 2026-12-04). functions/products/[slug].ts
// answers /products/<slug> with the product's link preview — but the product PHOTOS live under /products/ too
// (public/products), so every photo request ran the Function just to be passed through, each one a Functions
// invocation. Cloudflare reads `_routes.json` in the build output: an excluded path never runs a Function and is not an
// invocation ("exclude always take priority over include"). Cloudflare's docs show only TRAILING wildcards, so a rule
// like "/products/*.webp" is not relied on: every file in public/products is listed by name, at build time, so a photo
// added later is excluded with no one remembering to. Limits: ≤ 100 rules, ≤ 100 characters each — the build fails
// rather than ship a file Cloudflare would reject.
export const PAGES_ROUTES_MAX_RULES = 100;
export const PAGES_ROUTE_MAX_CHARS = 100;

export function pagesRoutes(productFiles: readonly string[]): { version: 1; include: string[]; exclude: string[] } {
  const include = ['/products/*'];
  const exclude = [...productFiles].sort().map((file) => `/products/${file}`);
  const rules = [...include, ...exclude];
  if (rules.length > PAGES_ROUTES_MAX_RULES) {
    throw new Error(`_routes.json would have ${rules.length} rules; Cloudflare allows ${PAGES_ROUTES_MAX_RULES}. Move product photos out of public/products or exclude them by folder.`);
  }
  const long = rules.find((rule) => rule.length > PAGES_ROUTE_MAX_CHARS);
  if (long) throw new Error(`_routes.json rule over ${PAGES_ROUTE_MAX_CHARS} characters: ${long}`);
  return { version: 1, include, exclude };
}

export function productFilesIn(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.includes('.'))
    .map((entry) => entry.name);
}
