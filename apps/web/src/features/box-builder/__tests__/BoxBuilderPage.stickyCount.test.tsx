import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ar from '../../../i18n/ar.json';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet, apiPost } from '../../../lib/apiClient';
import { CartProvider } from '../../../stores/cart';
import { TeamProvider } from '../../../stores/team';
import BoxBuilderPage from '../BoxBuilderPage';

// THE RUNNING COUNT RIDES IN THE STICKY WINDOW (owner, 2026-10-27). On a phone the count beside the box is off-screen
// while someone scrolls down picking; the window that stays on screen says how many are chosen, the whole time a box
// is selected — before the first pick too — in Western digits like the rest of the builder, in both languages.

vi.mock('../../../lib/apiClient', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));

const PRODUCTS = {
  items: [
    {
      id: 'product-1',
      nameEn: 'Ya Sater',
      nameAr: 'يا ساتر',
      slug: 'ya-sater',
      imageUrl: null,
      isBoxEligible: true,
      category: null,
      variants: [{ id: 'variant-a', nameEn: '60g', nameAr: '٦٠', slug: '60g', priceMinor: 4500, status: 'AVAILABLE' }],
    },
  ],
};
const BOXES = {
  items: [{ id: 'box-6', nameEn: 'Box of 6', nameAr: 'علبة 6', slug: 'box-6', capacity: 6, basePriceMinor: 25000, minPerVariant: 1, maxPerVariant: null, requireFull: true }],
};

function renderBuilder() {
  return render(
    <LanguageProvider>
      <CartProvider>
        <TeamProvider>
          <MemoryRouter initialEntries={['/build-a-box']}>
            <Routes>
              <Route path="/build-a-box" element={<BoxBuilderPage />} />
            </Routes>
          </MemoryRouter>
        </TeamProvider>
      </CartProvider>
    </LanguageProvider>,
  );
}

const stickyCount = () => document.querySelector('[data-sticky-count]');

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(apiGet).mockImplementation((path: string) => {
    if (path === '/products') return Promise.resolve(PRODUCTS);
    if (path === '/boxes') return Promise.resolve(BOXES);
    return Promise.reject(new Error(`unexpected apiGet path: ${path}`));
  });
  vi.mocked(apiPost).mockImplementation((_path: string, body: unknown) => {
    const total = (body as { items: { quantity: number }[] }).items.reduce((sum, item) => sum + item.quantity, 0);
    return Promise.resolve({ valid: total === 6, errors: total === 6 ? [] : [{ code: total > 6 ? 'CAPACITY_EXCEEDED' : 'CAPACITY_NOT_FULL' }], capacity: 6, priceMinor: null });
  });
});
afterEach(() => vi.clearAllMocks());

describe('the sticky window says how many are chosen', () => {
  it('shows the count before the first pick and follows every pick — and stops at capacity (2026-11-30)', async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByRole('button', { name: /Box of 6/ });
    await waitFor(() => expect(stickyCount()).not.toBeNull());
    expect(stickyCount()!.textContent).toContain('0 of 6 slots used');

    const plus = screen.getByRole('button', { name: 'Increase Ya Sater 60g' });
    for (let i = 0; i < 3; i += 1) await user.click(plus);
    expect(stickyCount()!.textContent).toContain('3 of 6 slots used');
    for (let i = 0; i < 4; i += 1) if (!plus.hasAttribute('disabled')) await user.click(plus);
    // A box never exceeds its capacity: it stops at 6 of 6 and the + is disabled.
    expect(stickyCount()!.textContent).toContain('6 of 6 slots used');
    expect(plus).toBeDisabled();
  });

  it('reads in Arabic with "من", in Western digits like the rest of the builder', async () => {
    window.localStorage.setItem('fokak.language', 'ar');
    const user = userEvent.setup();
    renderBuilder();
    await waitFor(() => expect(stickyCount()).not.toBeNull());
    const plus = await screen.findByRole('button', { name: `${ar['common.increase']} يا ساتر ٦٠` });
    await user.click(plus);
    await user.click(plus);
    const text = stickyCount()!.textContent!;
    expect(text).toContain(ar['boxBuilder.slotsUsedOf'].replace('{used}', '2').replace('{capacity}', '6'));
    expect(text).not.toMatch(/[٠-٩]/); // no Arabic-Indic digit
    // No verb (owner, 2026-10-27): "تم استخدامها" is formal written Arabic; the site speaks Egyptian.
    expect(ar['boxBuilder.slotsUsedOf']).toBe('{used} من {capacity}');
    // The count up with the box says the same, the same way (owner, 2026-10-27): one page, one register.
    expect(document.querySelector('[data-top-count]')!.textContent).toContain('2 من 6');
    expect(text).toContain('2 من 6');
  });

  // ONE WORDING (owner, 2026-11-28): the count beside the box read "0 / 4 slots used" and the sticky one "0 of 4 slots
  // used". Both stay; they now say exactly the same thing.
  it('the count beside the box and the sticky count read identically', async () => {
    const user = userEvent.setup();
    renderBuilder();
    await waitFor(() => expect(stickyCount()).not.toBeNull());
    await user.click(screen.getByRole('button', { name: 'Increase Ya Sater 60g' }));
    const top = document.querySelector('[data-top-count]')!.textContent!;
    expect(top).toContain('1 of 6 slots used');
    expect(stickyCount()!.textContent).toContain('1 of 6 slots used');
    expect(document.body.textContent).not.toMatch(/\d+ \/ \d+ slots used/);
  });

  // NEVER BOTH ON SCREEN (owner, 2026-11-28): while the count beside the box is in view the sticky one is hidden, and it
  // comes back the moment that one scrolls away.
  it('hides the sticky count while the count beside the box is in view', async () => {
    let callback: IntersectionObserverCallback = () => {};
    const observed: Element[] = [];
    class FakeObserver {
      constructor(cb: IntersectionObserverCallback) {
        callback = cb;
      }
      observe(node: Element) {
        observed.push(node);
      }
      disconnect() {}
      unobserve() {}
      takeRecords() {
        return [];
      }
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    try {
      renderBuilder();
      await waitFor(() => expect(stickyCount()).not.toBeNull());
      await waitFor(() => expect(observed.some((node) => node.hasAttribute('data-top-count'))).toBe(true));
      const fire = (isIntersecting: boolean) =>
        act(() => callback([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver));
      fire(true);
      expect(stickyCount()!.className).toContain('invisible');
      expect(stickyCount()!.getAttribute('aria-hidden')).toBe('true');
      fire(false);
      expect(stickyCount()!.className).not.toContain('invisible');
      expect(stickyCount()!.hasAttribute('aria-hidden')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('carries no price, value or saving language', () => {
    for (const key of ['boxBuilder.slotsUsedOf'] as const) {
      expect(ar[key]).not.toMatch(/ج\.م|جنيه|وفر|توفير/);
    }
  });
});
