import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet } from '../../../lib/apiClient';
import { resetBoxSizesCache } from '../../../lib/useBoxEntry';
import { CartProvider } from '../../../stores/cart';
import { TeamProvider } from '../../../stores/team';
import CatalogPage from '../CatalogPage';

// The /links page (the QR code on the boxes) sends people to /#menu (owner, 2026-10-19): on a phone the hero is the
// whole first screen, so they must land on the products. The menu renders only once /products and /boxes answer, so
// the browser's own anchor jump lands on nothing; the page lands on it once it is ready. Plain `/` must not.
// Since 2026-11-27 `#menu` is the PRODUCT GRID (the selected category's products), not a stack of bands.

vi.mock('../../../lib/apiClient', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));

const PRODUCTS = {
  items: [
    {
      id: 'p1',
      nameEn: 'Ya Sater',
      nameAr: 'يا ساتر',
      slug: 'ya-sater',
      imageUrl: null,
      isBoxEligible: false,
      category: { id: 'c', slug: 'cookies', nameEn: 'Cookies', nameAr: 'كوكيز' },
      variants: [{ id: 'v1', nameEn: '60g', nameAr: '٦٠', slug: '60g', priceMinor: 4500, status: 'AVAILABLE', includedSauceCups: 0 }],
    },
  ],
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LanguageProvider>
        <CartProvider>
          <TeamProvider>
            <CatalogPage />
          </TeamProvider>
        </CartProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}

const scrolled = vi.fn();
beforeEach(() => {
  window.localStorage.clear();
  resetBoxSizesCache();
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    scrolled(this.id);
  } as typeof HTMLElement.prototype.scrollIntoView;
  vi.mocked(apiGet).mockImplementation((path: string) => {
    if (path === '/products') return Promise.resolve(PRODUCTS) as never;
    if (path === '/boxes') return Promise.resolve({ items: [] }) as never;
    return Promise.reject(new Error(`unmocked ${path}`)) as never;
  });
});
afterEach(() => scrolled.mockClear());

describe('arriving at /#menu', () => {
  it('lands on the product grid once the menu has loaded', async () => {
    renderAt('/#menu');
    await screen.findAllByRole('link', { name: /Ya Sater/ });
    await waitFor(() => expect(scrolled).toHaveBeenCalledWith('menu'));
    expect(document.getElementById('menu')?.hasAttribute('data-product-grid')).toBe(true);
  });

  it('leaves a plain visit to / at the top', async () => {
    renderAt('/');
    await screen.findAllByRole('link', { name: /Ya Sater/ });
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    expect(scrolled).not.toHaveBeenCalledWith('menu');
  });
});
