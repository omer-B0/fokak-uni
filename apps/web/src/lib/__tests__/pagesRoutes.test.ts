import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { pagesRoutes, productFilesIn } from '../pagesRoutes';

// THE PREVIEW FUNCTION NEVER RUNS ON A PHOTO (owner, 2026-12-04): every file in public/products is excluded by name,
// so only /products/<slug> — a product page — reaches functions/products/[slug].ts.
const here = dirname(fileURLToPath(import.meta.url));
const publicProducts = resolve(here, '../../../public/products');

describe('_routes.json', () => {
  it('runs the Function on /products/* and excludes every photo in public/products by name', () => {
    const files = productFilesIn(publicProducts);
    expect(files.length).toBeGreaterThan(0);
    const routes = pagesRoutes(files);
    expect(routes.include).toEqual(['/products/*']);
    for (const file of files) expect(routes.exclude).toContain(`/products/${file}`);
    for (const file of files) expect(existsSync(resolve(publicProducts, file))).toBe(true);
    expect(routes.exclude.every((rule) => rule.includes('.'))).toBe(true); // never a product page
  });

  it('refuses to write a file Cloudflare would reject (over 100 rules, or a rule over 100 characters)', () => {
    expect(() => pagesRoutes(Array.from({ length: 100 }, (_, i) => `p${i}.webp`))).toThrow(/100/);
    expect(() => pagesRoutes([`${'x'.repeat(100)}.webp`])).toThrow(/characters/);
  });

  it('the build writes it (vite.config.ts → writePagesRoutes)', async () => {
    const { readFileSync } = await import('node:fs');
    const config = readFileSync(resolve(here, '../../../vite.config.ts'), 'utf-8');
    expect(config).toMatch(/writePagesRoutes\(\)\]/);
    expect(config).toContain("'_routes.json'");
  });
});
