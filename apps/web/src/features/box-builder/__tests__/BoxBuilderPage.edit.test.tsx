import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet, apiPost } from '../../../lib/apiClient';
import { CartProvider, useCart } from '../../../stores/cart';
import { TeamProvider } from '../../../stores/team';
import BoxBuilderPage from '../BoxBuilderPage';

vi.mock('../../../lib/apiClient', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
}));

const BOX_6_ID = 'box-6';
const BOX_12_ID = 'box-12';
const VARIANT_A = 'variant-a';
const VARIANT_B = 'variant-b';
const EXISTING_LINE_ID = 'existing-box-line';

const PRODUCTS_RESPONSE = {
  items: [
    {
      id: 'product-1',
      nameEn: 'Croissant',
      nameAr: 'كرواسون',
      slug: 'croissant',
      imageUrl: null,
      isBoxEligible: true,
      category: null,
      variants: [
        { id: VARIANT_A, nameEn: 'Plain', nameAr: 'سادة', slug: 'plain', priceMinor: 1000, status: 'AVAILABLE' },
        { id: VARIANT_B, nameEn: 'Chocolate', nameAr: 'شوكولاتة', slug: 'chocolate', priceMinor: 1200, status: 'AVAILABLE' },
      ],
    },
  ],
};

const BOXES_RESPONSE = {
  items: [
    {
      id: BOX_6_ID,
      nameEn: 'Box of 6',
      nameAr: 'علبة 6',
      slug: 'box-of-6',
      capacity: 6,
      basePriceMinor: 5000,
      minPerVariant: 1,
      maxPerVariant: null,
      requireFull: true,
    },
    {
      id: BOX_12_ID,
      nameEn: 'Box of 12',
      nameAr: 'علبة 12',
      slug: 'box-of-12',
      capacity: 12,
      basePriceMinor: 9000,
      minPerVariant: 1,
      maxPerVariant: null,
      requireFull: true,
    },
  ],
};

function seedCartWithBoxOf6() {
  window.localStorage.setItem(
    'fokak.cart',
    JSON.stringify([
      {
        localId: EXISTING_LINE_ID,
        kind: 'BOX',
        boxSizeId: BOX_6_ID,
        quantity: 1,
        items: [
          { flavorVariantId: VARIANT_A, quantity: 3 },
          { flavorVariantId: VARIANT_B, quantity: 3 },
        ],
      },
    ]),
  );
}

function LinesProbe() {
  const { lines } = useCart();
  return <div data-testid="lines-probe">{JSON.stringify(lines)}</div>;
}

function renderEditPage() {
  return render(
    <LanguageProvider>
      <CartProvider>
        <TeamProvider>
          <LinesProbe />
          <MemoryRouter initialEntries={[`/build-a-box?edit=${EXISTING_LINE_ID}`]}>
            <Routes>
              <Route path="/build-a-box" element={<BoxBuilderPage />} />
              <Route path="/cart" element={<div data-testid="cart-page">On cart page</div>} />
            </Routes>
          </MemoryRouter>
        </TeamProvider>
      </CartProvider>
    </LanguageProvider>,
  );
}

describe('BoxBuilderPage — editing an existing box line', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(apiGet).mockImplementation((path: string) => {
      if (path === '/products') return Promise.resolve(PRODUCTS_RESPONSE);
      if (path === '/boxes') return Promise.resolve(BOXES_RESPONSE);
      return Promise.reject(new Error(`unexpected apiGet path: ${path}`));
    });
    // Mirrors the real /boxes/validate contract closely enough for this
    // test: valid exactly when every submitted item's quantity sums to the
    // requested box size's capacity (both fixtures use requireFull: true).
    vi.mocked(apiPost).mockImplementation((path: string, body: unknown) => {
      if (path !== '/boxes/validate') return Promise.reject(new Error(`unexpected apiPost path: ${path}`));
      const { boxSizeId, items } = body as { boxSizeId: string; items: { quantity: number }[] };
      const box = BOXES_RESPONSE.items.find((b) => b.id === boxSizeId)!;
      const total = items.reduce((sum, item) => sum + item.quantity, 0);
      const valid = total === box.capacity;
      return Promise.resolve({
        valid,
        errors: valid ? [] : [{ code: 'CAPACITY_NOT_FULL' }],
        capacity: box.capacity,
        priceMinor: valid ? box.basePriceMinor : null,
      });
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('replaces the existing cart line in place when the box size is changed, instead of adding a new one', async () => {
    seedCartWithBoxOf6();
    const user = userEvent.setup();
    renderEditPage();

    // Pre-filled from the line being edited: Box of 6 selected, 3+3 already
    // chosen for its two flavors.
    const box6Card = await screen.findByRole('button', { name: /Box of 6/ });
    const box12Card = await screen.findByRole('button', { name: /Box of 12/ });
    expect(box6Card).toHaveAttribute('aria-pressed', 'true');
    expect(box12Card).toHaveAttribute('aria-pressed', 'false');

    // Switch to Box of 12 — the 3+3 carries over (it fits; 2026-11-28), and the
    // steppers stop at the new capacity, so the taps below fill it to 12.
    await user.click(box12Card);
    expect(box12Card).toHaveAttribute('aria-pressed', 'true');
    expect(box6Card).toHaveAttribute('aria-pressed', 'false');

    const increasePlain = await screen.findByRole('button', { name: 'Increase Croissant Plain' });
    const increaseChocolate = await screen.findByRole('button', { name: 'Increase Croissant Chocolate' });
    for (let i = 0; i < 3; i += 1) {
      await user.click(increasePlain);
      await user.click(increaseChocolate);
    }

    const updateButton = await screen.findByRole('button', { name: 'Update cart' });
    await user.click(updateButton);

    // Submitting an edit navigates back to /cart.
    await screen.findByTestId('cart-page');

    const lines = JSON.parse(screen.getByTestId('lines-probe').textContent ?? '[]');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      localId: EXISTING_LINE_ID,
      boxSizeId: BOX_12_ID,
      quantity: 1,
    });
    const totalItems = lines[0].items.reduce((sum: number, item: { quantity: number }) => sum + item.quantity, 0);
    expect(totalItems).toBe(12);
  });
});
