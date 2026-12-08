import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const BOX_4_ID = 'box-4';
const VARIANT_A = 'variant-a';
const VARIANT_B = 'variant-b';

const PRODUCTS_RESPONSE = {
  items: [
    {
      id: 'product-1',
      nameEn: 'Ya Sater',
      nameAr: 'يا ساتر',
      slug: 'ya-sater',
      subtitleEn: 'Dark Chocolate',
      subtitleAr: 'دارك شوكليت',
      imageUrl: '/products/cookie.webp',
      imageIsCutout: false,
      isBoxEligible: true,
      category: null,
      variants: [{ id: VARIANT_A, nameEn: '60g', nameAr: '٦٠', slug: '60g', priceMinor: 4500, status: 'AVAILABLE' }],
    },
    {
      id: 'product-2',
      nameEn: 'Lakhbata',
      nameAr: 'لخبطة',
      slug: 'lakhbata',
      imageUrl: null,
      isBoxEligible: true,
      category: null,
      variants: [{ id: VARIANT_B, nameEn: '6x6cm', nameAr: '٦x٦', slug: '6x6cm', priceMinor: 4800, status: 'AVAILABLE' }],
    },
  ],
};

const BOXES_RESPONSE = {
  items: [
    {
      id: BOX_4_ID,
      nameEn: 'Box of 4',
      nameAr: 'علبة ٤',
      slug: 'box-4',
      capacity: 4,
      basePriceMinor: 10000,
      minPerVariant: 1,
      maxPerVariant: null,
      requireFull: true,
    },
  ],
};

function LinesProbe() {
  const { lines } = useCart();
  return <div data-testid="lines-probe">{JSON.stringify(lines)}</div>;
}

function renderBuilder() {
  return render(
    <LanguageProvider>
      <CartProvider>
        <TeamProvider>
          <LinesProbe />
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

const lines = () => JSON.parse(screen.getByTestId('lines-probe').textContent ?? '[]');
const tabs = () => screen.queryAllByRole('tab');

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(apiGet).mockImplementation((path: string) => {
    if (path === '/products') return Promise.resolve(PRODUCTS_RESPONSE);
    if (path === '/boxes') return Promise.resolve(BOXES_RESPONSE);
    return Promise.reject(new Error(`unexpected apiGet path: ${path}`));
  });
  // Mirrors /boxes/validate closely enough here: valid exactly when the
  // submitted quantities fill the box (the fixture is requireFull).
  vi.mocked(apiPost).mockImplementation((path: string, body: unknown) => {
    if (path !== '/boxes/validate') return Promise.reject(new Error(`unexpected apiPost path: ${path}`));
    const { items } = body as { items: { quantity: number }[] };
    const total = items.reduce((sum, item) => sum + item.quantity, 0);
    const valid = total === 4;
    return Promise.resolve({
      valid,
      errors: valid ? [] : [{ code: 'CAPACITY_NOT_FULL' }],
      capacity: 4,
      priceMinor: valid ? 10000 : null,
    });
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

async function addBoxes(user: ReturnType<typeof userEvent.setup>, extra: number) {
  const plus = await screen.findByRole('button', { name: 'Increase How many boxes?' });
  for (let i = 0; i < extra; i += 1) await user.click(plus);
}

describe('BoxBuilderPage — several boxes, filled separately', () => {
  it('shows no strip for a single box, and one card per box once there is more than one', async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByRole('button', { name: /Box of 4/ });

    expect(tabs()).toHaveLength(0);

    await addBoxes(user, 2);
    await waitFor(() => expect(tabs()).toHaveLength(3));
    expect(tabs()[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('adds one box per tap even when the taps land inside a single render', async () => {
    renderBuilder();
    const plus = await screen.findByRole('button', { name: 'Increase How many boxes?' });

    // fireEvent, NOT userEvent: userEvent awaits a re-render between clicks,
    // which hands the second one a fresh closure and hides the bug entirely.
    // Dispatched together they are batched, which is what a real double-tap
    // does — and what resizing from a render-time `boxes.length` gets wrong,
    // adding one box for two taps. Verified against that regression.
    act(() => {
      fireEvent.click(plus);
      fireEvent.click(plus);
    });

    await waitFor(() => expect(tabs()).toHaveLength(3));
  });

  it('adds one cart line per box, each with its OWN contents and quantity 1', async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByRole('button', { name: /Box of 4/ });
    await addBoxes(user, 1);
    await waitFor(() => expect(tabs()).toHaveLength(2));

    // Box 1: four of Ya Sater.
    const plusA = screen.getByRole('button', { name: 'Increase Ya Sater 60g' });
    for (let i = 0; i < 4; i += 1) await user.click(plusA);

    // Box 2: four of Lakhbata — a genuinely different box.
    await user.click(tabs()[1]!);
    const plusB = screen.getByRole('button', { name: 'Increase Lakhbata 6x6cm' });
    for (let i = 0; i < 4; i += 1) await user.click(plusB);

    const submit = await screen.findByRole('button', { name: 'Add 2 boxes to cart' });
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);

    await waitFor(() => expect(lines()).toHaveLength(2));
    expect(lines()[0]).toMatchObject({ kind: 'BOX', boxSizeId: BOX_4_ID, quantity: 1, items: [{ flavorVariantId: VARIANT_A, quantity: 4 }] });
    expect(lines()[1]).toMatchObject({ kind: 'BOX', boxSizeId: BOX_4_ID, quantity: 1, items: [{ flavorVariantId: VARIANT_B, quantity: 4 }] });
  });

  it('will not add the batch until EVERY box is full, not just the one on screen', async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByRole('button', { name: /Box of 4/ });
    await addBoxes(user, 1);
    await waitFor(() => expect(tabs()).toHaveLength(2));

    const plusA = screen.getByRole('button', { name: 'Increase Ya Sater 60g' });
    for (let i = 0; i < 4; i += 1) await user.click(plusA);

    // Box 1 is full and is the box on screen, so the page looks finished —
    // but box 2 is still empty and the batch must not be addable.
    const submit = await screen.findByRole('button', { name: 'Add 2 boxes to cart' });
    await waitFor(() => expect(screen.getByText('1 of 2 boxes full')).toBeInTheDocument());
    expect(submit).toBeDisabled();

    await user.click(submit);
    expect(lines()).toHaveLength(0);
  });

  it('copies a finished box into another one and makes that copy the box you are filling', async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByRole('button', { name: /Box of 4/ });
    await addBoxes(user, 1);
    await waitFor(() => expect(tabs()).toHaveLength(2));

    const plusA = screen.getByRole('button', { name: 'Increase Ya Sater 60g' });
    for (let i = 0; i < 4; i += 1) await user.click(plusA);

    // Box 1 has nothing before it to copy; box 2 offers to copy box 1.
    await waitFor(() => expect(within(tabs()[1]!).getByRole('button', { name: 'Copy Box 1' })).toBeInTheDocument());
    expect(within(tabs()[0]!).queryByRole('button', { name: /Copy Box/ })).not.toBeInTheDocument();

    await user.click(within(tabs()[1]!).getByRole('button', { name: 'Copy Box 1' }));

    await waitFor(() => expect(tabs()[1]).toHaveAttribute('aria-selected', 'true'));
    const submit = await screen.findByRole('button', { name: 'Add 2 boxes to cart' });
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);

    await waitFor(() => expect(lines()).toHaveLength(2));
    expect(lines()[1].items).toEqual(lines()[0].items);
  });

  it('keeps how many boxes you asked for when the size is picked again, and keeps contents that still fit (2026-11-28)', async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByRole('button', { name: /Box of 4/ });
    await addBoxes(user, 2);
    await waitFor(() => expect(tabs()).toHaveLength(3));

    const plusA = screen.getByRole('button', { name: 'Increase Ya Sater 60g' });
    for (let i = 0; i < 4; i += 1) await user.click(plusA);
    await waitFor(() => expect(within(tabs()[0]!).getByText('Full')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /Box of 4/ }));

    expect(tabs()).toHaveLength(3);
    // Four pieces still fit a 4-piece box: nothing is thrown away (it used to empty every box on any size click).
    await waitFor(() => expect(within(tabs()[0]!).getByText('Full')).toBeInTheDocument());
  });
});

// A BOX NEVER EXCEEDS ITS CAPACITY, AND FILLING FLOWS ON (owner, 2026-11-30: with two boxes of 4, box 1 took 8 pieces
// and showed "8 of 4 slots used" while box 2 stayed empty).
describe('BoxBuilderPage — capacity', () => {
  it('a single box stops at its capacity: the + is disabled when it is full, and extra taps change nothing', async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByRole('button', { name: /Box of 4/ });
    const plusA = screen.getByRole('button', { name: 'Increase Ya Sater 60g' });
    for (let i = 0; i < 4; i += 1) await user.click(plusA);
    await waitFor(() => expect(plusA).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Increase Lakhbata 6x6cm' })).toBeDisabled();
    expect(screen.getAllByText('4 of 4 slots used').length).toBeGreaterThan(0);
    expect(screen.queryByText(/[5-9] of 4 slots used/)).toBeNull();
  });

  it('never overfills even when taps land inside a single render', async () => {
    renderBuilder();
    await screen.findByRole('button', { name: /Box of 4/ });
    const plusA = screen.getByRole('button', { name: 'Increase Ya Sater 60g' });
    act(() => {
      for (let i = 0; i < 7; i += 1) fireEvent.click(plusA);
    });
    await waitFor(() => expect(screen.getAllByText('4 of 4 slots used').length).toBeGreaterThan(0));
    expect(screen.queryByText(/[5-9] of 4 slots used/)).toBeNull();
  });

  it('with two boxes, filling box 1 flows into box 2 on its own — and says so — and both end exactly full', async () => {
    const user = userEvent.setup();
    renderBuilder();
    await screen.findByRole('button', { name: /Box of 4/ });
    await addBoxes(user, 1);
    await waitFor(() => expect(tabs()).toHaveLength(2));
    const plusA = screen.getByRole('button', { name: 'Increase Ya Sater 60g' });
    for (let i = 0; i < 4; i += 1) await user.click(plusA);
    // Box 1 filled: filling moved to box 2, which is marked and announced.
    await waitFor(() => expect(tabs()[1]).toHaveAttribute('aria-selected', 'true'));
    expect(tabs()[1]).toHaveAttribute('data-arrived');
    expect(document.querySelector('[data-filling-moved]')!.textContent).toBe('Filling Box 2 of 2');
    for (let i = 0; i < 6; i += 1) {
      if (plusA.hasAttribute('disabled')) break;
      await user.click(plusA);
    }
    await waitFor(() => expect(plusA).toBeDisabled());
    const submit = await screen.findByRole('button', { name: 'Add 2 boxes to cart' });
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    await waitFor(() => expect(lines()).toHaveLength(2));
    for (const line of lines()) expect(line.items).toEqual([{ flavorVariantId: VARIANT_A, quantity: 4 }]);
  });
});

describe('BoxBuilderPage — each choice says what it is', () => {
  it('shows the product\'s FLAVOUR under its name, from the existing field, and nothing where there is none', async () => {
    renderBuilder();
    await screen.findByRole('button', { name: /Box of 4/ });
    const yaSater = screen.getByRole('button', { name: 'Increase Ya Sater 60g' }).closest('li')!;
    // Once on the card, once in the hover preview — both from the product's own subtitle field.
    expect(within(yaSater).getAllByText('Dark Chocolate').length).toBeGreaterThan(0);
    // Lakhbata has no subtitle in this fixture: nothing is invented for it.
    const lakhbata = screen.getByRole('button', { name: 'Increase Lakhbata 6x6cm' }).closest('li')!;
    expect(lakhbata.textContent).not.toMatch(/undefined|null/);
    expect(within(lakhbata).getAllByText('Lakhbata')).toHaveLength(1);
  });

  it('has a hover preview with the photo, only where there is a photo, and it takes no clicks', async () => {
    renderBuilder();
    await screen.findByRole('button', { name: /Box of 4/ });
    const previews = document.querySelectorAll('[data-box-preview]');
    expect(previews).toHaveLength(1); // Ya Sater has a photo; Lakhbata does not
    const preview = previews[0]!;
    expect(preview.getAttribute('aria-hidden')).toBe('true');
    expect(preview.className).toContain('pointer-events-none');
    expect(preview.querySelector('img')?.getAttribute('src')).toBe('/products/cookie.webp');
  });
});
