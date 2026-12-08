import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The route is what turns the cart's blobs off; pin it, so the stain does not come back with a refactor.
describe('the cart route', () => {
  it('renders the cart with the quiet backdrop', () => {
    const router = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../router.tsx'), 'utf-8');
    expect(router).toMatch(/path: '\/cart',\s*element: \(\s*<Layout quietBackdrop>\s*<CartPage \/>/);
  });
});
