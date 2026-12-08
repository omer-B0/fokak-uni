import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Layout from '../../../components/layout/Layout';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet, apiPost } from '../../../lib/apiClient';
import { resetBoxSizesCache } from '../../../lib/useBoxEntry';
import { resetTeamScoreCache } from '../../../lib/useTeamScore';
import { CartProvider } from '../../../stores/cart';
import { CustomerAuthProvider } from '../../../stores/customerAuth';
import { TeamProvider } from '../../../stores/team';
import BoxBuilderPage from '../BoxBuilderPage';

// Every way into Build a Box asks ONE question — is a box size priced? (packages/shared/src/lib/boxes.ts)
// On 2026-09-28 all three production sizes were priced 0: the catalog band hid itself, and the header
// link, the mobile nav and the page itself went on offering "Box of 4 — EGP 0.00".

vi.mock('../../../lib/apiClient', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));
vi.mock('../../../lib/accountApiClient', () => ({
  accountApiGet: vi.fn(() => Promise.reject(new Error('signed out'))),
  accountApiPost: vi.fn(),
  setAccountUnauthorizedHandler: vi.fn(),
}));

const box = (id: string, capacity: number, basePriceMinor: number) => ({
  id,
  nameEn: `Box of ${capacity}`,
  nameAr: `علبة ${capacity}`,
  slug: id,
  capacity,
  basePriceMinor,
  minPerVariant: 1,
  maxPerVariant: null,
  requireFull: true,
});

const PRODUCTS = {
  items: [
    {
      id: 'p1',
      nameEn: 'Ya Sater',
      nameAr: 'يا ساتر',
      slug: 'ya-sater',
      imageUrl: null,
      isBoxEligible: true,
      category: null,
      variants: [{ id: 'v1', nameEn: '60g', nameAr: '٦٠', slug: '60g', priceMinor: 4500, status: 'AVAILABLE' }],
    },
  ],
};

function serve(boxes: unknown[]) {
  vi.mocked(apiGet).mockImplementation((path: string) => {
    if (path === '/boxes') return Promise.resolve({ items: boxes }) as never;
    if (path === '/products') return Promise.resolve(PRODUCTS) as never;
    if (path === '/orders/team-score') {
      return Promise.resolve({ cookieUnits: 1, brownieUnits: 1, hasEnoughData: false, leadingTeam: null }) as never;
    }
    return Promise.reject(new Error(`unmocked ${path}`)) as never;
  });
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LanguageProvider>
        <CustomerAuthProvider>
          <CartProvider>
            <TeamProvider>
              <Routes>
                <Route path="/" element={<Layout>home</Layout>} />
                <Route path="/build-a-box" element={<BoxBuilderPage />} />
                <Route path="/products/:slug" element={<Layout>product</Layout>} />
                <Route path="/about" element={<Layout>about</Layout>} />
                <Route path="/cart" element={<Layout>cart</Layout>} />
              </Routes>
            </TeamProvider>
          </CartProvider>
        </CustomerAuthProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}

const boxesFetched = () =>
  waitFor(() => expect(vi.mocked(apiGet).mock.calls.some(([p]) => p === '/boxes')).toBe(true));

beforeEach(() => {
  window.localStorage.clear();
  // The first-visit greeting would cover the buddy; it is not what this file is about.
  window.localStorage.setItem('fokak.welcomed', '1');
  resetBoxSizesCache();
  resetTeamScoreCache();
});
afterEach(() => {
  vi.mocked(apiGet).mockReset();
  vi.mocked(apiPost).mockReset();
});

describe('the header and the mobile nav', () => {
  it('offer Build a Box while a box size is priced', async () => {
    serve([box('b4', 4, 20000)]);
    renderAt('/');
    const header = screen.getByRole('banner');
    expect(await within(header).findByRole('link', { name: 'Build a Box' })).toHaveAttribute('href', '/build-a-box');
  });

  it('do not, while every box size is priced 0 — the desktop links or the phone menu', async () => {
    serve([box('b4', 4, 0), box('b8', 8, 0), box('b12', 12, 0)]);
    const user = userEvent.setup();
    renderAt('/');
    await boxesFetched();
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('link', { name: 'Track Order' })).toBeInTheDocument();
    expect(within(header).queryByRole('link', { name: 'Build a Box' })).not.toBeInTheDocument();

    await user.click(within(header).getByRole('button', { name: 'Open menu' }));
    const drawer = await waitFor(() => {
      const el = document.getElementById('mobile-nav');
      if (!el) throw new Error('mobile nav not open');
      return el;
    });
    expect(within(drawer).getByRole('link', { name: 'Track Order' })).toBeInTheDocument();
    expect(within(drawer).queryByRole('link', { name: 'Build a Box' })).not.toBeInTheDocument();
  });
});

// MENU IS NOT ON THE MENU (owner, 2026-12-02): hidden on the landing page and on a product's URL (the same menu with a
// product open), in the bar and the phone drawer; every other page keeps it first.
describe('the MENU nav item', () => {
  async function menuLinks(path: string) {
    serve([box('b4', 4, 20000)]);
    const user = userEvent.setup();
    renderAt(path);
    await boxesFetched();
    const header = screen.getByRole('banner');
    const barLinks = within(header).queryAllByRole('link', { name: 'Menu' });
    const inBar = barLinks.length;
    // jsdom has no layout: "hidden from lg" is read off the class (the browser audit sees the real widths).
    const barHiddenFromLg = barLinks.length > 0 && barLinks.every((link) => /(^|\s)lg:hidden(\s|$)/.test(link.className));
    await user.click(within(header).getByRole('button', { name: 'Open menu' }));
    const drawer = await waitFor(() => {
      const el = document.getElementById('mobile-nav');
      if (!el) throw new Error('mobile nav not open');
      return el;
    });
    return { inBar, barHiddenFromLg, inDrawer: within(drawer).queryAllByRole('link', { name: 'Menu' }).length };
  }

  // Owner, 2026-12-04: hidden on the menu page FROM lg ONLY, where the coins lead to the menu; below lg there are no coins,
  // so the phone drawer always has it and the 768–1023 bar keeps it.
  it.each(['/', '/products/cookie'])('on %s: hidden in the bar from lg only, always in the phone drawer', async (path) => {
    expect(await menuLinks(path)).toEqual({ inBar: 1, barHiddenFromLg: true, inDrawer: 1 });
  });

  it.each(['/about', '/cart'])('is shown at every width on %s', async (path) => {
    const links = await menuLinks(path);
    expect(links.inBar).toBeGreaterThan(0);
    expect(links.barHiddenFromLg).toBe(false);
    expect(links.inDrawer).toBe(1);
  });
});

// ONE score display (2026-09-28): the header chip and the mascot buddy both showed "34 · 12" on desktop.
describe('the team score', () => {
  it('is shown once — by the mascot buddy, not in the header', async () => {
    serve([box('b4', 4, 20000)]);
    renderAt('/');
    const header = screen.getByRole('banner');
    await waitFor(() => expect(document.querySelectorAll('[data-buddy]')).toHaveLength(1));
    expect(within(header).queryByRole('button', { name: 'The score so far' })).not.toBeInTheDocument();
    expect(within(header).queryByText('1 · 1')).not.toBeInTheDocument();
  });
});

describe('the Build a Box page', () => {
  it('says it is not open yet, and offers no size at EGP 0.00, when every size is priced 0', async () => {
    serve([box('b4', 4, 0), box('b8', 8, 0)]);
    renderAt('/build-a-box');
    expect(await screen.findByText("Build a Box isn't open yet. Everything on the menu is.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the menu' })).toHaveAttribute('href', '/');
    expect(screen.queryByText(/EGP\s*0\.00/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Box of/ })).not.toBeInTheDocument();
  });

  it('offers only the priced sizes when some are priced and some are not', async () => {
    serve([box('b4', 4, 0), box('b8', 8, 30000)]);
    renderAt('/build-a-box');
    expect(await screen.findByRole('button', { name: /Box of 8/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Box of 4/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Build a Box isn't open yet. Everything on the menu is.")).not.toBeInTheDocument();
  });
});

describe('what a box costs, on the page (2026-09-28)', () => {
  const SURCHARGED = {
    items: [
      { ...PRODUCTS.items[0]!, boxSurchargeMinor: 0 },
      {
        id: 'p2',
        nameEn: 'Lakhbata',
        nameAr: 'لخبطة',
        slug: 'lakhbata',
        imageUrl: null,
        isBoxEligible: true,
        boxSurchargeMinor: 1000,
        category: null,
        variants: [{ id: 'v2', nameEn: '6x6cm', nameAr: '٦x٦', slug: '6x6', priceMinor: 5000, status: 'AVAILABLE' }],
      },
    ],
  };

  function serveSurcharged() {
    vi.mocked(apiGet).mockImplementation((path: string) => {
      if (path === '/boxes') return Promise.resolve({ items: [box('b4', 4, 16000), box('b8', 8, 28000)] }) as never;
      if (path === '/products') return Promise.resolve(SURCHARGED) as never;
      return Promise.reject(new Error(`unmocked ${path}`)) as never;
    });
    vi.mocked(apiPost).mockResolvedValue({ valid: false, errors: [], capacity: 4, totalQuantity: 1, priceMinor: null } as never);
  }

  it('labels a surcharged choice "+EGP 10.00", and only that one', async () => {
    serveSurcharged();
    renderAt('/build-a-box');
    const item = (await screen.findByText('Lakhbata')).closest('li')!;
    expect(within(item).getByText('+EGP 10.00')).toBeInTheDocument();
    expect(within(item).getByText('adds EGP 10.00 to the box')).toBeInTheDocument();
    const plain = screen.getByText('Ya Sater').closest('li')!;
    expect(within(plain).queryByText(/^\+/)).not.toBeInTheDocument();
  });

  it('shows the size\'s price and the least it saves against buying the same count singly', async () => {
    serveSurcharged();
    renderAt('/build-a-box');
    // The least a piece is worth in a box is Lakhbata's 50 − 10 = 40 (Ya Sater's is 45).
    // Box of 4 at 160: 4 × 40 − 160 = 0, so NOTHING is claimed — never "save EGP 0.00".
    const four = await screen.findByRole('button', { name: /Box of 4/ });
    expect(four).toHaveTextContent('EGP 160.00');
    expect(four).not.toHaveTextContent(/Save/);
    // Box of 8 at 280: 8 × 40 − 280 = 40.
    const eight = screen.getByRole('button', { name: /Box of 8/ });
    expect(eight).toHaveTextContent('EGP 280.00');
    expect(eight).toHaveTextContent('Save at least EGP 40.00');
  });

  it('keeps a running total that moves as pieces are picked, surcharges included', async () => {
    serveSurcharged();
    const user = userEvent.setup();
    renderAt('/build-a-box');
    await user.click(await screen.findByRole('button', { name: 'Increase Ya Sater 60g' }));
    expect(await screen.findByText('So far:')).toBeInTheDocument();
    expect(screen.getByText('So far:').closest('p')).toHaveTextContent('EGP 160.00');
    await user.click(screen.getByRole('button', { name: 'Increase Lakhbata 6x6cm' }));
    await waitFor(() => expect(screen.getByText('So far:').closest('p')).toHaveTextContent('EGP 170.00'));
  });
});

describe('picking reads on a touch screen, with no hover (2026-09-28)', () => {
  it('a pressed stepper button says so from the pointer, not only from :active', async () => {
    serve([box('b4', 4, 20000)]);
    renderAt('/build-a-box');
    const plus = await screen.findByRole('button', { name: 'Increase Ya Sater 60g' });
    expect(plus).not.toHaveAttribute('data-pressed');
    fireEvent.pointerDown(plus);
    expect(plus).toHaveAttribute('data-pressed');
    fireEvent.pointerUp(plus);
    expect(plus).not.toHaveAttribute('data-pressed');
    fireEvent.pointerDown(plus);
    fireEvent.pointerCancel(plus);
    expect(plus).not.toHaveAttribute('data-pressed');
  });

  it('a picked piece is marked selected and carries its count on the photo', async () => {
    serve([box('b4', 4, 20000)]);
    vi.mocked(apiPost).mockResolvedValue({ valid: false, errors: [], capacity: 4, totalQuantity: 1, priceMinor: null } as never);
    const user = userEvent.setup();
    renderAt('/build-a-box');
    const plus = await screen.findByRole('button', { name: 'Increase Ya Sater 60g' });
    const card = plus.closest('li')!.querySelector('div[style]')!;
    expect(card).not.toHaveAttribute('data-selected');
    await user.click(plus);
    await user.click(plus);
    expect(plus.closest('li')!.querySelector('[data-selected]')).not.toBeNull();
    expect(within(plus.closest('li')!).getByText('×2')).toBeInTheDocument();
  });
});
