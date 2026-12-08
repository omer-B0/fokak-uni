import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet, apiPost } from '../../../lib/apiClient';
import { CartProvider } from '../../../stores/cart';
import { TeamProvider } from '../../../stores/team';
import BoxBuilderPage from '../BoxBuilderPage';

// "BUILD YOUR BOX" FROM A PRODUCT CARD (owner, 2026-11-28): the builder opens with THAT product already in the box, on
// the 4-piece size, the size stays changeable, and the piece survives a size change (lib/boxSeed.ts).

vi.mock('../../../lib/apiClient', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));

const product = (id: string, name: string, variantId: string, status = 'AVAILABLE', isBoxEligible = true) => ({
  id, nameEn: name, nameAr: name, slug: id, imageUrl: null, isBoxEligible, category: null,
  variants: [{ id: variantId, nameEn: '60g', nameAr: '٦٠', slug: '60g', priceMinor: 4500, status }],
});
const box = (capacity: number) => ({
  id: `box-${capacity}`, nameEn: `Box of ${capacity}`, nameAr: `علبة ${capacity}`, slug: `box-${capacity}`, capacity,
  basePriceMinor: 10000 + capacity, minPerVariant: 1, maxPerVariant: null, requireFull: true,
});

function renderAt(path: string) {
  return render(
    <LanguageProvider>
      <CartProvider>
        <TeamProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/build-a-box" element={<BoxBuilderPage />} />
            </Routes>
          </MemoryRouter>
        </TeamProvider>
      </CartProvider>
    </LanguageProvider>,
  );
}

const used = () => document.querySelector('[data-top-count]')?.textContent?.match(/\d+ of \d+ slots used/)?.[0];

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(apiGet).mockImplementation((path: string) => {
    if (path === '/products')
      return Promise.resolve({ items: [product('ya-sater', 'Ya Sater', 'v-a'), product('lakhbata', 'Lakhbata', 'v-b'), product('gone', 'Gone', 'v-gone', 'SOLD_OUT'), product('fries', 'Fries', 'v-fries', 'AVAILABLE', false)] });
    // Bigger first on purpose: the seeded start must pick the 4, not whatever is listed first.
    if (path === '/boxes') return Promise.resolve({ items: [box(8), box(4), box(12)] });
    return Promise.reject(new Error(`unexpected apiGet path: ${path}`));
  });
  vi.mocked(apiPost).mockResolvedValue({ valid: false, errors: [{ code: 'CAPACITY_NOT_FULL' }], capacity: 4, priceMinor: null });
});
afterEach(() => vi.clearAllMocks());

describe('the builder, seeded from a product card', () => {
  it('opens on the 4-piece box with ONE of that product in it, and the piece survives a size change', async () => {
    const user = userEvent.setup();
    renderAt('/build-a-box?add=v-b');
    const four = await screen.findByRole('button', { name: /Box of 4/ });
    await waitFor(() => expect(four).toHaveAttribute('aria-pressed', 'true'));
    expect(used()).toMatch(/^1 of 4/);
    await user.click(screen.getByRole('button', { name: /Box of 8/ }));
    expect(used(), 'the pre-added piece must survive a size change').toMatch(/^1 of 8/);
    await user.click(screen.getByRole('button', { name: /Box of 4/ }));
    expect(used()).toMatch(/^1 of 4/);
  });

  it('ignores a seed that is not an available, box-eligible size: the builder starts empty', async () => {
    for (const seed of ['v-gone', 'v-fries', 'nonsense']) {
      const { unmount } = renderAt(`/build-a-box?add=${seed}`);
      await screen.findByRole('button', { name: /Box of 4/ });
      await waitFor(() => expect(used()).toMatch(/^0 of/));
      unmount();
    }
  });

  it('a size change still empties a box whose contents no longer fit', async () => {
    const user = userEvent.setup();
    renderAt('/build-a-box?add=v-a');
    await user.click(await screen.findByRole('button', { name: /Box of 8/ }));
    const plus = screen.getByRole('button', { name: 'Increase Ya Sater 60g' });
    for (let i = 0; i < 5; i += 1) await user.click(plus);
    expect(used()).toMatch(/^6 of 8/);
    await user.click(screen.getByRole('button', { name: /Box of 4/ }));
    expect(used()).toMatch(/^0 of 4/);
  });
});
