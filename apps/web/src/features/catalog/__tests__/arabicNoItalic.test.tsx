import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductDetail } from '@fokak/shared';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet } from '../../../lib/apiClient';
import { italicUnlessArabic } from '../../../lib/italic';
import { CartProvider } from '../../../stores/cart';
import { CustomerAuthProvider } from '../../../stores/customerAuth';
import { TeamProvider } from '../../../stores/team';
import CheckoutPage from '../../checkout/CheckoutPage';

vi.mock('../../../lib/apiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/apiClient')>('../../../lib/apiClient');
  return { ...actual, apiGet: vi.fn() };
});

// ARABIC TAKES NO ITALIC — enforced, not just noted (owner, 2026-11-26). Arabic has no italic form; the browser shears
// the script, which reads as a rendering fault. The two taglines and checkout's "shipping not calculated yet" line are
// italic in English and upright in Arabic. Fixture strings only.
const { apiGet: realApiGet } = await vi.importActual<typeof import('../../../lib/apiClient')>('../../../lib/apiClient');
const product: ProductDetail = {
  id: '11111111-1111-4111-8111-111111111111',
  nameEn: 'Fixture Product',
  nameAr: 'منتج تجريبي',
  slug: 'fixture-product',
  subtitleEn: null,
  subtitleAr: null,
  descriptionEn: 'FIXTURE TAGLINE',
  descriptionAr: 'سطر تجريبي',
  detailsEn: null,
  detailsAr: null,
  imageUrl: null,
  labelEn: null,
  labelAr: null,
  imageIsCutout: false,
  isBoxEligible: false,
  boxSurchargeMinor: 0,
  sauceArt: null,
  team: null,
  defaultSauceRank: null,
  category: null,
  variants: [],
};


beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(apiGet).mockReset();
  // Pass through by default (checkout reads through the real client, against a stubbed fetch); the product-page
  // cases replace it with their fixture.
  vi.mocked(apiGet).mockImplementation(realApiGet);
});
afterEach(() => vi.unstubAllGlobals());

// Checkout, before a governorate is chosen: the quote has no delivery zone, so the shipping line is "not calculated
// yet" (the same API shape as checkout/__tests__/shippingPending.test.tsx).
const VARIANT = '22222222-2222-4222-8222-222222222222';
function checkoutApi() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
    if (url.includes('/account/me')) return { ok: false, status: 401, json: async () => ({ error: { code: 'UNAUTHENTICATED' } }) };
    if (url.includes('/settings/public')) return ok({ storeOpen: true, instapayAvailable: false });
    if (url.includes('/products')) {
      return ok({ items: [{ ...product, id: 'p1', variants: [{ id: VARIANT, nameEn: '60g', nameAr: '٦٠', slug: '60g', priceMinor: 8000, status: 'AVAILABLE', includedSauceCups: 0 }] }] });
    }
    if (url.includes('/checkout/quote')) {
      return ok({
        valid: true,
        lines: [{ kind: 'PRODUCT', flavorVariantId: VARIANT, nameEn: '60g', nameAr: '٦٠', productNameEn: 'Fixture Product', productNameAr: 'منتج تجريبي', quantity: 1, unitPriceMinor: 8000, lineTotalMinor: 8000 }],
        lineErrors: [],
        subtotalMinor: 8000,
        shippingFeeMinor: 0,
        shippingZone: null,
        minOrderMinor: null,
        totalMinor: 8000,
      });
    }
    return ok({ items: [] });
  });
}

describe('Arabic takes no italic', () => {
  it('the rule: italic in English, explicitly upright in Arabic', () => {
    expect(italicUnlessArabic('en')).toBe('italic');
    expect(italicUnlessArabic('ar')).toBe('not-italic');
  });

  // The product TILE and PAGE taglines were italic in English; both are gone (owner, 2026-12-02 — the quick view is the
  // only product view, and its tagline is upright in both languages).

  it.each([
    ['en', 'italic', 'not-italic'],
    ['ar', 'not-italic', 'italic'],
  ] as const)('the CHECKOUT "shipping not calculated yet" line in %s is %s', async (language, has, hasNot) => {
    window.localStorage.setItem('fokak.language', language);
    window.localStorage.setItem('fokak.cart', JSON.stringify([{ localId: 'l1', kind: 'PRODUCT', flavorVariantId: VARIANT, quantity: 1 }]));
    vi.stubGlobal('fetch', checkoutApi());
    const { container } = render(
      <MemoryRouter initialEntries={['/checkout']}>
        <LanguageProvider>
          <CartProvider>
            <TeamProvider>
              <CustomerAuthProvider>
                <CheckoutPage />
              </CustomerAuthProvider>
            </TeamProvider>
          </CartProvider>
        </LanguageProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(container.querySelector('[data-shipping-pending]')).not.toBeNull());
    const classes = container.querySelector('[data-shipping-pending]')!.className.split(/\s+/);
    expect(classes).toContain(has);
    expect(classes).not.toContain(hasNot);
  });

  // The rule holds everywhere, not just on the lines above: no storefront class string writes a bare `italic` —
  // it comes from italicUnlessArabic, the one place that knows Arabic has no italic.
  it('no source file writes a bare `italic` class; it always comes from italicUnlessArabic', () => {
    const src = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name !== '__tests__') walk(path);
        } else if (/\.tsx?$/.test(name) && !path.endsWith(join('lib', 'italic.ts'))) {
          for (const m of readFileSync(path, 'utf-8').matchAll(/className=\{?[`"'][^`"']*(?<![\w-])italic(?![\w-])/g)) {
            offenders.push(`${relative(src, path)}: ${m[0].slice(-60)}`);
          }
        }
      }
    };
    walk(src);
    expect(offenders).toEqual([]);
  });
});
