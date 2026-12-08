import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet, apiPost } from '../../../lib/apiClient';
import { formatMoney } from '../../../lib/formatMoney';
import { CartProvider } from '../../../stores/cart';
import { TeamProvider } from '../../../stores/team';
import CartPage from '../../cart/CartPage';
import BoxBuilderPage from '../BoxBuilderPage';

// "ONE MORE AND IT'S A BOX" (owner, 2026-12-02): the cart offers a box when its single box-eligible pieces are one short
// of a size on sale; THE SAVING IS REAL (computed from the cart by the shared `boxUpsell`, surcharges included) and
// absent when it is zero or less; the builder opens with those pieces, and the box TAKES THEIR PLACE in the cart.

vi.mock('../../../lib/apiClient', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));

const product = (id: string, variantId: string, priceMinor: number, boxSurchargeMinor = 0, isBoxEligible = true) => ({
  id, nameEn: id, nameAr: id, slug: id, imageUrl: null, isBoxEligible, boxSurchargeMinor, category: null,
  variants: [{ id: variantId, nameEn: '60g', nameAr: '٦٠', slug: '60g', priceMinor, status: 'AVAILABLE', includedSauceCups: 0 }],
});
const box = (capacity: number, basePriceMinor: number) => ({
  id: `box-${capacity}`, nameEn: `Box of ${capacity}`, nameAr: `علبة ${capacity}`, slug: `box-${capacity}`, capacity,
  basePriceMinor, minPerVariant: 1, maxPerVariant: null, requireFull: true,
});
// Production's prices (2026-12-01): boxes 4/6/8/12 at EGP 176/258/336/480, a cookie EGP 45.
const COOKIE = product('cookie', 'v-cookie', 4500);
const FRIES = product('fries', 'v-fries', 9000, 0, false);
let boxes = [box(4, 17600), box(6, 25800), box(8, 33600), box(12, 48000)];

const storeCart = (lines: unknown[]) => window.localStorage.setItem('fokak.cart', JSON.stringify(lines));
const cart = () => JSON.parse(window.localStorage.getItem('fokak.cart') ?? '[]') as Array<{ kind: string; flavorVariantId?: string; quantity: number; boxSizeId?: string }>;
const single = (localId: string, flavorVariantId: string, quantity: number) => ({ localId, kind: 'PRODUCT', flavorVariantId, quantity });

function renderAt(path: string) {
  return render(
    <LanguageProvider>
      <CartProvider>
        <TeamProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/cart" element={<CartPage />} />
              <Route path="/build-a-box" element={<BoxBuilderPage />} />
            </Routes>
          </MemoryRouter>
        </TeamProvider>
      </CartProvider>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('fokak.language', 'en');
  boxes = [box(4, 17600), box(6, 25800), box(8, 33600), box(12, 48000)];
  vi.mocked(apiGet).mockImplementation((path: string) => {
    if (path === '/products') return Promise.resolve({ items: [COOKIE, FRIES] }) as never;
    if (path === '/boxes') return Promise.resolve({ items: boxes }) as never;
    if (path === '/shipping-zones') return Promise.resolve({ items: [] }) as never;
    return Promise.reject(new Error(`unmocked ${path}`)) as never;
  });
  vi.mocked(apiPost).mockImplementation(((path: string, body: { items?: Array<{ quantity: number }> }) => {
    if (path === '/boxes/validate') {
      const total = (body.items ?? []).reduce((sum, item) => sum + item.quantity, 0);
      return Promise.resolve({ valid: total === 4, errors: total === 4 ? [] : [{ code: 'CAPACITY_NOT_FULL' }], capacity: 4, totalQuantity: total, priceMinor: total === 4 ? 17600 : null });
    }
    return new Promise(() => {}); // the quote: never needed here
  }) as never);
});
afterEach(() => vi.clearAllMocks());

describe('the box offer in the cart', () => {
  it('3 cookies → "one more and it\'s a box of 4", saving EXACTLY 4 × 45 − 176 = EGP 4.00', async () => {
    storeCart([single('a', 'v-cookie', 3)]);
    renderAt('/cart');
    const offer = await waitFor(() => {
      const el = document.querySelector('[data-box-upsell]');
      if (!el) throw new Error('no offer');
      return el;
    });
    expect(offer.textContent).toContain("One more and it's a box of 4");
    expect(offer.textContent).toContain(`save at least ${formatMoney(4 * 4500 - 17600, 'en')}`);
    expect(screen.getByRole('link', { name: 'Make it a box' }).getAttribute('href')).toBe('/build-a-box?from=cart');
  });

  it('5 → a box of 6; pieces that cannot go in a box do not count', async () => {
    storeCart([single('a', 'v-cookie', 5), single('b', 'v-fries', 2)]);
    renderAt('/cart');
    await waitFor(() => expect(document.querySelector('[data-box-upsell]')?.textContent).toContain('a box of 6'));
    expect(document.querySelector('[data-box-upsell]')?.textContent).toContain(formatMoney(6 * 4500 - 25800, 'en'));
  });

  it('shows NOTHING when the box would save nothing, or when no box is one short', async () => {
    boxes = [box(4, 18000)]; // 4 × 45 = 180: a box of 4 saves 0
    storeCart([single('a', 'v-cookie', 3)]);
    const first = renderAt('/cart');
    await screen.findByText('cookie', { exact: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.querySelector('[data-box-upsell]')).toBeNull();
    first.unmount();
    boxes = [box(4, 17600)];
    storeCart([single('a', 'v-cookie', 2)]);
    renderAt('/cart');
    await screen.findByText('cookie', { exact: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.querySelector('[data-box-upsell]')).toBeNull();
  });
});

describe('the builder from the offer', () => {
  it('opens on the box of 4 with the 3 cookies in it; adding the box REPLACES the singles in the cart', async () => {
    const user = userEvent.setup();
    storeCart([single('a', 'v-cookie', 3), single('b', 'v-fries', 1)]);
    renderAt('/build-a-box?from=cart');
    await waitFor(() => expect(document.querySelector('[data-top-count]')?.textContent).toMatch(/3 of 4 slots used/));
    expect(document.querySelector('[data-from-cart]')?.textContent).toContain('Your 3 pieces from the cart are in');
    await user.click(screen.getByRole('button', { name: 'Increase cookie 60g' }));
    const add = await screen.findByRole('button', { name: 'Add to cart' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    await waitFor(() => expect(cart().some((line) => line.kind === 'BOX')).toBe(true));
    const after = cart();
    expect(after.filter((line) => line.kind === 'BOX')).toMatchObject([{ boxSizeId: 'box-4', quantity: 1 }]);
    expect(after.filter((line) => line.flavorVariantId === 'v-cookie'), 'the 3 single cookies are now in the box').toEqual([]);
    expect(after.filter((line) => line.flavorVariantId === 'v-fries'), 'the fries were never part of it').toMatchObject([{ quantity: 1 }]);
  });

  it('without the offer standing (e.g. 2 cookies), "from=cart" starts the builder as usual and touches nothing', async () => {
    storeCart([single('a', 'v-cookie', 2)]);
    renderAt('/build-a-box?from=cart');
    await waitFor(() => expect(document.querySelector('[data-top-count]')?.textContent).toMatch(/0 of 4 slots used/));
    expect(document.querySelector('[data-from-cart]')).toBeNull();
    expect(cart()).toMatchObject([{ flavorVariantId: 'v-cookie', quantity: 2 }]);
  });
});
