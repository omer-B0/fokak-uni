import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PAID_SAUCE_CUPS, type ProductSummary } from '@fokak/shared';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet } from '../../../lib/apiClient';
import { CartProvider } from '../../../stores/cart';
import CatalogCard from '../CatalogCard';
import SizeChooser from '../SizeChooser';

vi.mock('../../../lib/apiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/apiClient')>('../../../lib/apiClient');
  return { ...actual, apiGet: vi.fn() };
});

// "CHOOSE SIZE" / "CHOOSE SAUCE" OPEN THE QUICK VIEW, AND THE QUICK VIEW FINISHES THE PURCHASE (owner, 2026-12-01):
// SizeChooser is the product page's size list, free-sauce pickers and paid extra sauces, shared by both views.
const here = dirname(fileURLToPath(import.meta.url));
type Variant = ProductSummary['variants'][number];
let n = 0;
const size = (over: Partial<Variant> = {}): Variant =>
  ({ id: `v-${++n}`, nameEn: '250g', nameAr: '٢٥٠ جم', slug: `s-${n}`, priceMinor: 11000, status: 'AVAILABLE', includedSauceCups: 0, ...over }) as Variant;
const product = (slug: string, variants: Variant[], over: Partial<ProductSummary> = {}): ProductSummary =>
  ({
    id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    nameEn: `Name ${n}`,
    nameAr: `اسم ${n}`,
    slug: `p-${n}`,
    subtitleEn: null,
    subtitleAr: null,
    descriptionEn: null,
    descriptionAr: null,
    imageUrl: null,
    labelEn: null,
    labelAr: null,
    imageIsCutout: false,
    isBoxEligible: false,
    boxSurchargeMinor: 0,
    sauceArt: null,
    team: null,
    defaultSauceRank: null,
    category: { id: slug, slug, nameEn: slug, nameAr: slug },
    variants,
    ...over,
  }) as ProductSummary;

// The four live sauces and their prices (production, 2026-12-01).
const SAUCES = [
  product('sauces', [size({ id: 'sauce-hady', nameEn: '1 cup', priceMinor: 2500 })], { nameEn: '3ala Hady' }),
  product('sauces', [size({ id: 'sauce-ghara2ha', nameEn: '1 cup', priceMinor: 3000 })], { nameEn: 'Ghara2ha', defaultSauceRank: 1 }),
  product('sauces', [size({ id: 'sauce-ghamma2ha', nameEn: '1 cup', priceMinor: 2000 })], { nameEn: 'Ghamma2ha', defaultSauceRank: 2 }),
  product('sauces', [size({ id: 'sauce-nawarha', nameEn: '1 cup', priceMinor: 2000 })], { nameEn: 'Nawarha', defaultSauceRank: 3 }),
];
const BITES = product('bites', [
  size({ id: 'b-250', nameEn: '250g', priceMinor: 11000, includedSauceCups: 1 }),
  size({ id: 'b-500', nameEn: '500g', priceMinor: 21000, includedSauceCups: 2 }),
  size({ id: 'b-1kg', nameEn: '1kg', priceMinor: 41000, includedSauceCups: 3 }),
]);
const COOKIE = product('cookies', [size({ id: 'c-60', nameEn: '60g', priceMinor: 4500 })]);

const cart = () => JSON.parse(window.localStorage.getItem('fokak.cart') ?? '[]') as Array<{ flavorVariantId: string; quantity: number; sauceFlavorVariantIds?: string[] }>;
function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.hash}|${(location.state as { quickView?: boolean } | null)?.quickView ? 'quick-view' : 'page'}`}</p>;
}
function wrap(node: React.ReactNode, path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LanguageProvider>
        <CartProvider>
          <Routes>
            <Route path="*" element={node} />
          </Routes>
          <Where />
        </CartProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('fokak.language', 'en');
  vi.mocked(apiGet).mockImplementation((path: string) => (path === '/products' ? Promise.resolve({ items: [...SAUCES, BITES, COOKIE] }) : Promise.reject(new Error(path))) as never);
});
afterEach(() => vi.clearAllMocks());

describe('the card: "Choose size" and "Choose sauce" open the quick view', () => {
  it('a plain click opens the product at its own URL AS the quick view (no #sizes), and adds nothing', async () => {
    wrap(<CatalogCard product={BITES} />);
    fireEvent.click(screen.getByRole('link', { name: `Choose size: ${BITES.nameEn}` }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(`/products/${BITES.slug}|quick-view`));
    expect(cart()).toEqual([]);
  });

  it('"Choose sauce" does the same for a one-size product whose only choice is its sauce', async () => {
    const fries = product('cookie-fries', [size({ nameEn: '10 pcs', priceMinor: 8000, includedSauceCups: 1 })]);
    wrap(<CatalogCard product={fries} />);
    fireEvent.click(screen.getByRole('link', { name: `Choose sauce: ${fries.nameEn}` }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(`/products/${fries.slug}|quick-view`));
  });

  it('a modified click (new tab) is left to the browser — the full product page, not the quick view', () => {
    wrap(<CatalogCard product={BITES} />);
    const link = screen.getByRole('link', { name: `Choose size: ${BITES.nameEn}` });
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    link.dispatchEvent(event);
    expect(screen.getByTestId('where').textContent).toBe('/|page');
  });
});

describe('SizeChooser: sizes, FREE cups and PAID extra sauces', () => {
  it('adds a size with its free sauces through the existing path, and says the free cups are included in the price', async () => {
    wrap(<SizeChooser product={BITES} />);
    const row = (await screen.findByRole('button', { name: 'Add to cart: 500g' })).closest('li')!;
    await waitFor(() => expect(within(row).getAllByRole('combobox')).toHaveLength(2));
    expect(within(row).getByText('Included in the price.')).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: 'Add to cart: 500g' }));
    await waitFor(() => expect(cart()).toEqual([expect.objectContaining({ flavorVariantId: 'b-500', quantity: 1, sauceFlavorVariantIds: ['sauce-ghara2ha', 'sauce-ghamma2ha'] })]));
  });

  it('offers the four PAID sauces with their own prices; one adds as its OWN line, stays on the page, and is counted', async () => {
    wrap(<SizeChooser product={BITES} />);
    const section = (await screen.findByRole('heading', { name: 'Extra sauce, paid' })).closest('section')!;
    expect(within(section).getByText(/its own line, at the price shown/)).toBeTruthy();
    const rows = within(section).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent?.replace(/\s+/g, ' '))).toEqual([
      expect.stringMatching(/3ala Hady.*EGP 25\.00/),
      expect.stringMatching(/Ghara2ha.*EGP 30\.00/),
      expect.stringMatching(/Ghamma2ha.*EGP 20\.00/),
      expect.stringMatching(/Nawarha.*EGP 20\.00/),
    ]);
    fireEvent.click(within(section).getByRole('button', { name: /Add a cup: 3ala Hady/ }));
    await waitFor(() => expect(cart()).toEqual([expect.objectContaining({ flavorVariantId: 'sauce-hady', quantity: 1 })]));
    expect(cart()[0]!.sauceFlavorVariantIds ?? []).toEqual([]);
    expect(within(section).getByText('In your cart: 1')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/|page');
  });

  it(`stops at ${MAX_PAID_SAUCE_CUPS} paid cups per order and says so`, async () => {
    window.localStorage.setItem('fokak.cart', JSON.stringify([{ localId: 'x', kind: 'PRODUCT', flavorVariantId: 'sauce-nawarha', quantity: MAX_PAID_SAUCE_CUPS - 1 }]));
    wrap(<SizeChooser product={BITES} />);
    const add = await screen.findByRole('button', { name: /Add a cup: Ghara2ha/ });
    expect(add).not.toBeDisabled();
    fireEvent.click(add);
    await waitFor(() => expect(screen.getByRole('button', { name: /Add a cup: Ghara2ha/ })).toBeDisabled());
    expect(screen.getByText(`That's the most: ${MAX_PAID_SAUCE_CUPS} extra sauce cups per order.`)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Add a cup: 3ala Hady/ }).getAttribute('aria-describedby')).toBe('extra-sauces-limit');
  });

  it('a product without free cups asks for no sauces and offers no extras', async () => {
    wrap(<SizeChooser product={COOKIE} />);
    expect(await screen.findByRole('button', { name: 'Add to cart: 60g' })).toBeTruthy();
    await act(() => Promise.resolve());
    expect(apiGet).not.toHaveBeenCalled();
    expect(screen.queryByText('Extra sauce, paid')).toBeNull();
  });
});

describe('"Every size and option" is gone', () => {
  it('the quick view has no link out, and the string is deleted in both languages', () => {
    expect(readFileSync(resolve(here, '../ProductQuickView.tsx'), 'utf-8')).not.toMatch(/fullPage/);
    for (const lang of ['en', 'ar']) {
      const dictionary = JSON.parse(readFileSync(resolve(here, `../../../i18n/${lang}.json`), 'utf-8')) as Record<string, string>;
      expect(dictionary['catalog.quickView.fullPage'], lang).toBeUndefined();
      expect(dictionary['catalog.chooseSauce'], lang).toBeTruthy();
    }
  });
});

// SwapLabel keeps every label in the DOM (the box is the widest); the shown one is the one not aria-hidden.
const shownLabel = (button: HTMLElement) =>
  [...button.querySelectorAll('.inline-grid > span')].find((span) => !span.hasAttribute('aria-hidden'))?.textContent;

// "ADD TO CART MUST NOT LOCK OUT" (owner, 2026-12-02): a second press adds at once, and its "Added!" is its own — the
// first press's timer used to clear it 1.5 s after the FIRST press, so a second press at 1.2 s showed "Added!" for 0.3 s.
describe('Add to cart in the quick view never locks out', () => {
  it('a second press adds again, and its confirmation lasts its own full time', async () => {
    wrap(<SizeChooser product={COOKIE} />);
    const button = await screen.findByRole('button', { name: 'Add to cart: 60g' });
    vi.useFakeTimers();
    try {
      fireEvent.click(button);
      act(() => vi.advanceTimersByTime(1200));
      fireEvent.click(button);
      expect((button as HTMLButtonElement).disabled).toBe(false);
      act(() => vi.advanceTimersByTime(400)); // 1.6 s after the first press, 0.4 s after the second
      expect(shownLabel(button)).toBe('Added!');
      act(() => vi.advanceTimersByTime(1200)); // past the second press's 1.5 s
      expect(shownLabel(button)).toBe('Add to cart');
    } finally {
      vi.useRealTimers();
    }
    expect(cart()).toMatchObject([{ flavorVariantId: 'c-60', quantity: 2 }]);
  });
});

// A BUTTON PRESSED AGAIN AND AGAIN NEVER MOVES (owner, 2026-12-02): its label changes, its size does not.
describe('the quick view\'s Add buttons keep their size', () => {
  it('"Add to cart" and "Added!" share one box; the button never lifts or sinks', async () => {
    wrap(<SizeChooser product={COOKIE} />);
    const button = await screen.findByRole('button', { name: 'Add to cart: 60g' });
    expect(button.hasAttribute('data-repeat-press')).toBe(true);
    const cells = [...button.querySelectorAll('.inline-grid > span')];
    expect(cells.map((cell) => cell.textContent)).toEqual(['Add to cart', 'Added!']);
    expect(cells.every((cell) => cell.className.includes('col-start-1 row-start-1'))).toBe(true);
    fireEvent.click(button);
    expect([...button.querySelectorAll('.inline-grid > span')].map((cell) => cell.textContent)).toEqual(['Add to cart', 'Added!']);
  });
});
