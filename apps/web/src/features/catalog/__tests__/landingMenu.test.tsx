import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ProductDetail, ProductSummary } from '@fokak/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet } from '../../../lib/apiClient';
import { categoryHref, menuCategories, MORE_SLUG, selectedCategory } from '../../../lib/menuCategories';
import { cartActionFor } from '../../../lib/productActions';
import { resetBoxSizesCache } from '../../../lib/useBoxEntry';
import { CartProvider } from '../../../stores/cart';
import { TeamProvider } from '../../../stores/team';
import CatalogCard from '../CatalogCard';
import CatalogPage from '../CatalogPage';
import LandingHero from '../LandingHero';
import ProductGrid from '../ProductGrid';

vi.mock('../../../lib/apiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/apiClient')>('../../../lib/apiClient');
  return { ...actual, apiGet: vi.fn() };
});

// THE LANDING PAGE AS THE MENU (owner, 2026-11-27 — Helmy's restructure): hero, an image-led category SELECTOR that
// filters the page through the URL, a game-style CAROUSEL of highlights, the GRID of the selected category, the
// Build-a-Box band, the marquee. Fixture data only — no real product copy.
const here = dirname(fileURLToPath(import.meta.url));
const source = (path: string) => readFileSync(resolve(here, path), 'utf-8');

let n = 0;
type Variant = ProductDetail['variants'][number];
const size = (over: Partial<Variant> = {}): Variant =>
  ({ id: `v-${++n}`, nameEn: '60g', nameAr: '٦٠ جم', slug: `s-${n}`, priceMinor: 4500, status: 'AVAILABLE', includedSauceCups: 0, ...over }) as Variant;
function product(slug: string | null, over: Partial<ProductDetail> = {}): ProductDetail {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    nameEn: `Name ${n}`,
    nameAr: `اسم ${n}`,
    slug: `p-${n}`,
    subtitleEn: 'Sub',
    subtitleAr: 'فرعي',
    descriptionEn: null,
    descriptionAr: null,
    detailsEn: null,
    detailsAr: null,
    imageUrl: '/products/cookie.webp',
    labelEn: null,
    labelAr: null,
    imageIsCutout: false,
    isBoxEligible: false,
    boxSurchargeMinor: 0,
    sauceArt: null,
    team: null,
    defaultSauceRank: null,
    category: slug ? ({ id: slug, slug, nameEn: `Cat ${slug}`, nameAr: `قسم ${slug}` } as ProductDetail['category']) : null,
    variants: [size()],
    ...over,
  } as ProductDetail;
}

const PRICED_BOX = { items: [{ id: 'b4', capacity: 4, basePriceMinor: 21000, pricingMode: 'FIXED', minPerVariant: 0, maxPerVariant: 4, requireFull: true, nameEn: 'Box of 4', nameAr: 'علبة ٤', slug: 'box-4', isActive: true }] };
function mockApi(products: ProductSummary[], { boxes = PRICED_BOX }: { boxes?: unknown } = {}) {
  vi.mocked(apiGet).mockImplementation((path: string) => {
    if (path === '/products') return Promise.resolve({ items: products }) as never;
    if (path === '/boxes') return Promise.resolve(boxes) as never;
    return Promise.reject(new Error(`unmocked ${path}`)) as never;
  });
}

function wrap(node: React.ReactNode, { path = '/', language = 'en' }: { path?: string; language?: 'en' | 'ar' } = {}) {
  window.localStorage.setItem('fokak.language', language);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LanguageProvider>
        <CartProvider>
          <TeamProvider>
            <Routes>
              <Route path="/" element={node} />
              <Route path="/products/:slug" element={node} />
              <Route path="/build-a-box" element={<p>BUILDER</p>} />
            </Routes>
          </TeamProvider>
        </CartProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}

/** waitFor that retries until the element EXISTS (a bare querySelector returns null without throwing). */
async function found(container: HTMLElement, selector: string): Promise<HTMLElement> {
  return waitFor(() => {
    const el = container.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`no ${selector} yet`);
    return el;
  });
}

beforeEach(() => {
  window.localStorage.clear();
  resetBoxSizesCache();
  // jsdom has no element scrolling; the carousel scrolls its own row (a browser has both).
  HTMLElement.prototype.scrollTo = () => {};
  HTMLElement.prototype.scrollBy = () => {};
  vi.mocked(apiGet).mockReset();
  mockApi([]);
});

describe('the menu categories (lib/menuCategories.ts)', () => {
  it('are the known categories in menu order, then "More from FOKAK" for everything else; each with a photo if any', () => {
    const list = menuCategories([product('drinks', { imageUrl: null }), product('cookies'), product(null), product('brownies'), product('mystery')]);
    expect(list.map((c) => c.slug)).toEqual(['cookies', 'brownies', 'drinks', MORE_SLUG]);
    expect(list.find((c) => c.slug === MORE_SLUG)!.products).toHaveLength(2);
    expect(list.find((c) => c.slug === 'drinks')!.image).toBeNull();
    expect(list[0]!.image).toEqual({ src: '/products/cookie.webp', cutout: false });
  });

  it('the URL selects one; nothing, or a name not on the menu, falls back to Cookies', () => {
    const list = menuCategories([product('brownies'), product('cookies')]);
    expect(selectedCategory(list, 'brownies')!.slug).toBe('brownies');
    expect(selectedCategory(list, null)!.slug).toBe('cookies');
    expect(selectedCategory(list, 'nope')!.slug).toBe('cookies');
    expect(categoryHref('cookie-fries')).toBe('/?category=cookie-fries');
  });
});

describe('the card\'s cart button (lib/productActions.ts) — never one label doing two things', () => {
  it('ADDS only with exactly one available size and no sauce choice; CHOOSE SIZE for several sizes, CHOOSE SAUCE for one size with free sauce; nothing available: SOLD OUT', () => {
    expect(cartActionFor({ variants: [size({ id: 'only' })] })).toEqual({ kind: 'add', variantId: 'only' });
    expect(cartActionFor({ variants: [size({ id: 'a' }), size({ status: 'SOLD_OUT' })] })).toEqual({ kind: 'add', variantId: 'a' });
    expect(cartActionFor({ variants: [size(), size()] })).toEqual({ kind: 'chooseSize' });
    expect(cartActionFor({ variants: [size({ includedSauceCups: 1 }), size({ includedSauceCups: 2 })] })).toEqual({ kind: 'chooseSize' });
    // One word per situation (owner, 2026-12-01): a single size whose only choice is its free sauce is CHOOSE SAUCE.
    expect(cartActionFor({ variants: [size({ includedSauceCups: 1 })] })).toEqual({ kind: 'chooseSauce' });
    expect(cartActionFor({ variants: [size({ status: 'SOLD_OUT' })] })).toEqual({ kind: 'soldOut' });
  });

  it('"Add to cart" puts the size in the cart through the existing path; the button becomes − count + in place', async () => {
    const one = product('cookies');
    wrap(<CatalogCard product={one} />);
    const cart = () => JSON.parse(window.localStorage.getItem('fokak.cart') ?? '[]');
    fireEvent.click(screen.getByRole('button', { name: `Add to cart: ${one.nameEn}` }));
    await waitFor(() => expect(cart()).toMatchObject([{ kind: 'PRODUCT', flavorVariantId: one.variants[0]!.id, quantity: 1 }]));
    expect(screen.getByRole('group', { name: `${one.nameEn}: 1 in cart` })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add to cart/ })).toBeNull();
  });

  // "ADD TO CART MUST NOT LOCK OUT" (owner, 2026-12-02): the second press adds at once, and + / − change the quantity
  // through the cart's own calls — the card never prices anything.
  it('a second press adds another at once; − takes one away and, at zero, brings "Add to cart" back', async () => {
    const one = product('cookies');
    wrap(<CatalogCard product={one} />);
    const cart = () => JSON.parse(window.localStorage.getItem('fokak.cart') ?? '[]');
    fireEvent.click(screen.getByRole('button', { name: `Add to cart: ${one.nameEn}` }));
    fireEvent.click(screen.getByRole('button', { name: `Add one more: ${one.nameEn}` }));
    fireEvent.click(screen.getByRole('button', { name: `Add one more: ${one.nameEn}` }));
    await waitFor(() => expect(cart()).toMatchObject([{ quantity: 3 }]));
    expect(screen.getByRole('group', { name: `${one.nameEn}: 3 in cart` })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `Remove one: ${one.nameEn}` }));
    await waitFor(() => expect(cart()).toMatchObject([{ quantity: 2 }]));
    fireEvent.click(screen.getByRole('button', { name: `Remove one: ${one.nameEn}` }));
    fireEvent.click(screen.getByRole('button', { name: `Remove one: ${one.nameEn}` }));
    await waitFor(() => expect(cart()).toEqual([]));
    expect(screen.getByRole('button', { name: `Add to cart: ${one.nameEn}` })).toBeTruthy();
  });

  it('the stepper keeps the Add button\'s box (an invisible copy of its label) and the + covers its centre', () => {
    const card = source('../CatalogCard.tsx');
    expect(card).toMatch(/aria-hidden="true" className="invisible[^"]*">\s*\{addLabel\}/);
    expect(card).toContain('basis-[calc(50%+6px)]');
    const css = source('../../../styles/index.css');
    const block = css.slice(css.indexOf('.sticker.stepper,'), css.indexOf('/* A sticker that is the visible'));
    expect(block.match(/translate: none;/g)).toHaveLength(2);
  });

  it('"Choose size" and "Choose sauce" are links to the product\'s OWN URL (never #sizes), and add nothing', () => {
    const bites = product('bites', { variants: [size(), size({ nameEn: '1kg' })] });
    const fries = product('cookie-fries', { variants: [size({ nameEn: '10 pcs', includedSauceCups: 1 })] });
    wrap(
      <>
        <CatalogCard product={bites} />
        <CatalogCard product={fries} />
      </>,
    );
    const chooseSize = screen.getByRole('link', { name: `Choose size: ${bites.nameEn}` });
    expect(chooseSize.getAttribute('href')).toBe(`/products/${bites.slug}?lang=en`);
    const chooseSauce = screen.getByRole('link', { name: `Choose sauce: ${fries.nameEn}` });
    expect(chooseSauce.getAttribute('href')).toBe(`/products/${fries.slug}?lang=en`);
    expect(screen.queryByRole('link', { name: /Choose size: .*Name/ })?.getAttribute('href')).not.toMatch(/#sizes/);
    expect(screen.queryByRole('button', { name: /Add to cart/ })).toBeNull();
    expect(window.localStorage.getItem('fokak.cart') ?? '[]').toBe('[]');
  });

  it('sold out is a disabled button that says so', () => {
    wrap(<CatalogCard product={product('cookies', { variants: [size({ status: 'SOLD_OUT' })] })} />);
    expect(screen.getByRole('button', { name: 'Sold out' })).toBeDisabled();
  });

  // The owner reversed "the card must never touch the cart" (2026-11-27): it may ADD — but only through the existing
  // path. So this pins that NO NEW CART LOGIC exists on the landing page: two files call the cart — the card (a size
  // with no sauces, by id alone) and SizeChooser (shared by the quick view and the product page: a size with its free
  // sauces, and an extra sauce as its own line, by id alone) — through `addProductLine`, and nothing else.
  it('adds NO new cart logic: the existing addProductLine, from the card and SizeChooser only', () => {
    const catalog = resolve(here, '..');
    const callers = readdirSync(catalog).filter((f) => /\.tsx?$/.test(f) && /stores\/cart/.test(readFileSync(resolve(catalog, f), 'utf-8')));
    expect(callers.sort()).toEqual(['CatalogCard.tsx', 'SizeChooser.tsx']);
    const card = source('../CatalogCard.tsx').replace(/^\s*\/\/.*$/gm, '');
    // + and the first press are the same addProductLine; − is decreaseProductLine (2026-12-02) — quantities only.
    expect(card.match(/\baddProductLine\(/g)).toHaveLength(2);
    expect(card.match(/addProductLine\(action\.variantId\)/g)).toHaveLength(2);
    expect(card.match(/\bdecreaseProductLine\(/g)).toHaveLength(1);
    expect(card).not.toMatch(/addBoxLine|updateBoxLine|setLines|removeLine|fokak\.cart|localStorage|apiPost|priceMinor \*/);
    const chooser = source('../SizeChooser.tsx').replace(/^\s*\/\/.*$/gm, '');
    expect(chooser.match(/\baddProductLine\(/g)).toHaveLength(2);
    expect(chooser).toContain('addProductLine(variantId, 1, sauceSelections[variantId])');
    expect(chooser).toContain('addProductLine(option.variantId)');
    expect(chooser).not.toMatch(/addBoxLine|updateBoxLine|setLines|removeLine|fokak\.cart|localStorage|apiPost|priceMinor \*/);
    for (const file of ['../ProductGrid.tsx', '../CategorySelector.tsx', '../ProductCard.tsx', '../LandingHero.tsx', '../CatalogPage.tsx']) {
      expect(source(file), file).not.toMatch(/stores\/cart|useCart|addProductLine/);
    }
  });
});

describe('the box button and the box card', () => {
  it('a box-eligible product carries "Build your box" → the builder SEEDED with that product, while a box is priced', async () => {
    mockApi([], { boxes: PRICED_BOX });
    const one = product('cookies', { isBoxEligible: true });
    wrap(<CatalogCard product={one} withBox />);
    const box = await screen.findByRole('link', { name: 'Build your box' });
    expect(box.getAttribute('href')).toBe(`/build-a-box?add=${one.variants[0]!.id}`);
    expect(screen.queryByText(/Add to box|Start a box|of 4/)).toBeNull();
  });

  it('no box button on a product the catalogue does not mark eligible, nor while no box is priced', async () => {
    mockApi([], { boxes: PRICED_BOX });
    wrap(<CatalogCard product={product('cookie-fries')} withBox />);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(screen.queryByRole('link', { name: 'Build your box' })).toBeNull();
    resetBoxSizesCache();
    mockApi([], { boxes: { items: [{ ...PRICED_BOX.items[0], basePriceMinor: 0 }] } });
    wrap(<CatalogCard product={product('cookies', { isBoxEligible: true })} withBox />);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(screen.queryAllByRole('link', { name: 'Build your box' })).toHaveLength(0);
  });

  it('the BOX CARD is in the cookies and brownies grids only, links to Build a Box, and carries NOTHING a product has', async () => {
    mockApi([], { boxes: PRICED_BOX });
    const { container, unmount } = wrap(<ProductGrid slug="cookies" title="Cookies" products={[product('cookies')]} />);
    const card = await found(container, '[data-box-card]');
    expect(card.getAttribute('href')).toBe('/build-a-box');
    expect(card.hasAttribute('data-product-card')).toBe(false);
    expect(card.querySelector('[data-card-price], [data-card-weight], [data-card-cta]')).toBeNull();
    // A BOX, NOT A BAND (owner, 2026-12-02): held to a box's width from sm, the product cards' corner radius (never the
    // pill, never square), straight — no tilt.
    expect(card.className).toMatch(/\bsm:max-w-\[30rem\]/);
    // The 3px outline is paid for out of the phone padding (7px + 3px = the old 10px): the landing page at 390 must not
    // grow past 2,508px (owner) — measured 2,504 EN / 2,483 AR on production data with it, 2,510 EN without.
    expect(card.className).toMatch(/\bborder-\[3px\][^"]*\bp-\[7px\]/);
    expect(card.className).toMatch(/\brounded-\[20px\]/);
    expect(card.className).toMatch(/\bsm:rounded-\[24px\]/);
    expect(card.className).not.toMatch(/rounded-full|rounded-none|rotate|--tilt/);
    expect(card.getAttribute('style') ?? '').not.toMatch(/tilt/);
    expect(container.querySelectorAll('[data-product-card]')).toHaveLength(1); // the one real product, no more
    unmount();
    const bites = wrap(<ProductGrid slug="bites" title="Bites" products={[product('bites')]} />);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(bites.container.querySelector('[data-box-card]')).toBeNull();
    // And it is not data: nothing in the catalogue code paths knows it.
    expect(source('../../../lib/menuCategories.ts')).not.toMatch(/box-card|BoxCard/);
  });
});

describe('the landing page', () => {
  const catalogue = () => [
    product('cookies', { nameEn: 'Cookie A' }),
    product('cookies', { nameEn: 'Cookie B' }),
    product('brownies', { nameEn: 'Brownie A' }),
    product('bites', { nameEn: 'Bite A', variants: [size(), size({ nameEn: '1kg' })] }),
    product(null, { nameEn: 'Loose A' }),
  ];

  it('selects Cookies on arrival; the grid is cookies only, and there is no carousel', async () => {
    mockApi(catalogue());
    const { container } = wrap(<CatalogPage />);
    const grid = await found(container, '[data-product-grid]');
    expect(grid.getAttribute('data-product-grid')).toBe('cookies');
    expect(within(grid as HTMLElement).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Cookie A', 'Cookie B']);
    expect(container.querySelector('[data-category="cookies"]')!.getAttribute('aria-current')).toBe('true');
    expect(container.querySelector('[data-carousel]'), 'the carousel duplicated the grid and was deleted').toBeNull();
  });

  it('a COLD DEEP LINK lands on its category', async () => {
    mockApi(catalogue());
    const { container } = wrap(<CatalogPage />, { path: '/?category=brownies' });
    const grid = await found(container, '[data-product-grid="brownies"]');
    expect(within(grid as HTMLElement).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Brownie A']);
  });

  it('the selector entries are REAL LINKS; choosing one filters the page in place', async () => {
    HTMLElement.prototype.scrollIntoView = vi.fn(); // the click now lands on the products (jsdom has no scrolling)
    mockApi(catalogue());
    const { container } = wrap(<CatalogPage />);
    await found(container, '[data-category-selector]');
    const links = [...container.querySelectorAll('[data-category]')].map((a) => a.getAttribute('href'));
    // Each lands on the products (`#menu`, the product list — 2026-11-29), filtering in place first.
    expect(links).toEqual(['/?category=cookies#menu', '/?category=brownies#menu', '/?category=bites#menu', '/?category=more#menu']);
    expect(container.querySelector('[data-category="more"]')!.textContent).toContain('More from FOKAK');
    fireEvent.click(container.querySelector('[data-category="more"]')!);
    await waitFor(() => expect(container.querySelector('[data-product-grid="more"]')).not.toBeNull());
    expect(container.querySelector('[data-hero]')).not.toBeNull(); // the same page, still mounted
  });

  it('every category card has a picture, never a text pill; no category row hangs under the nav', async () => {
    mockApi([...catalogue(), product('sauces', { imageUrl: null }), product('drinks', { imageUrl: null })]);
    const { container } = wrap(<CatalogPage />);
    await found(container, '[data-category-selector]');
    for (const card of container.querySelectorAll('[data-category]')) {
      expect(card.querySelector('img, svg, [data-product-placeholder]'), card.getAttribute('data-category')!).not.toBeNull();
    }
    expect(source('../../../components/layout/Layout.tsx')).not.toMatch(/CategoryNavRow/);
  });

  it('keeps the order: hero, selector, grid (#menu), Build-a-Box band directly after it, marquee last', () => {
    const page = source('../CatalogPage.tsx').replace(/^\s*\/\/.*$/gm, '');
    const at = (s: string) => page.indexOf(s);
    expect(at('<LandingHero')).toBeLessThan(at('<CategorySelector'));
    expect(at('<CategorySelector')).toBeLessThan(at('<ProductGrid'));
    expect(page).not.toMatch(/<ProductCarousel/);
    expect(at('<ProductGrid')).toBeLessThan(at('<BoxEntryBand'));
    expect(at('<BoxEntryBand')).toBeLessThan(at('<MarqueeStrip'));
    expect(page).not.toMatch(/<Ribbon|CategorySection|section="cookies"/);
  });
});

describe('the landing hero', () => {
  it('keeps the page h1 and its copy, the brand line and "See the menu"', () => {
    const { container } = wrap(<LandingHero />);
    const hero = container.querySelector('[data-hero]')!;
    expect([...hero.querySelectorAll('h1')].every((h) => h.textContent === 'Big mood.Small bites.')).toBe(true);
    expect(hero.querySelector('h1')!.className).toContain('font-brand'); // the page's ONE brand moment (2026-11-29)
    expect(hero.querySelector('[data-brand-line]')!.textContent).toMatch(/^Cookies, brownies/);
    expect([...hero.querySelectorAll('a')].every((a) => a.getAttribute('href') === '#menu')).toBe(true);
  });

  it('draws its colour blocks as inline SVG, mirrored in Arabic — never a background image', () => {
    const { container } = wrap(<LandingHero />, { language: 'ar' });
    const waves = container.querySelectorAll('svg path.fill-fokak-teal'); // the second half is teal (2026-11-30)
    expect(waves.length).toBeGreaterThan(0);
    for (const path of waves) expect(path.closest('svg')!.getAttribute('class')).toContain('rtl:-scale-x-100');
    expect(source('../LandingHero.tsx')).not.toMatch(/backgroundImage|bg-\[url/);
  });

  it('centres the VECTOR brand smiley — no raster image, and no smile arc under it (the same joke twice)', () => {
    const { container } = wrap(<LandingHero />);
    const hero = container.querySelector('[data-hero]')!;
    expect(hero.querySelector('img')).toBeNull();
    expect(hero.querySelectorAll('[data-hero-smiley]').length).toBeGreaterThan(0);
    expect(source('../LandingHero.tsx')).not.toMatch(/function Smile\b|stroke-fokak-yellow/);
  });
});

describe('the hero ring of categories (from lg)', () => {
  const cats = () => menuCategories(['cookies', 'brownies', 'bites', 'cookie-fries', 'sauces', 'drinks'].map((slug) => product(slug)));

  it('puts every category in the ring as a real link that selects it and lands on the grid; the selected one is marked', () => {
    const { container } = wrap(<LandingHero categories={cats()} selected="bites" />);
    const links = [...container.querySelectorAll('[data-ring-category]')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/?category=cookies#menu', '/?category=brownies#menu', '/?category=bites#menu',
      '/?category=cookie-fries#menu', '/?category=sauces#menu', '/?category=drinks#menu',
    ]);
    expect(links.filter((a) => a.getAttribute('aria-current') === 'true').map((a) => a.getAttribute('data-ring-category'))).toEqual(['bites']);
    for (const link of links) expect(link.querySelector('img, svg, [data-product-placeholder]'), link.getAttribute('href')!).not.toBeNull();
  });

  it('nothing a visitor clicks is in motion: only the picture INSIDE each link bobs, each on its own phase', () => {
    const { container } = wrap(<LandingHero categories={cats()} selected="cookies" />);
    const links = [...container.querySelectorAll<HTMLElement>('[data-ring-category]')];
    for (const link of links) {
      expect(link.className).not.toMatch(/animate|bob/);
      expect(link.closest('li')!.className).not.toMatch(/animate|bob/);
      expect(link.querySelector('.hero-ring-bob')).not.toBeNull();
    }
    const delays = links.map((link) => (link.querySelector('.hero-ring-bob') as HTMLElement).style.animationDelay);
    expect(new Set(delays).size).toBe(links.length);
    const css = source('../../../styles/index.css');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.hero-ring-bob \{\s*animation: none;/);
    // No spin, ever: nothing rotates the ring or its names.
    expect(source('../LandingHero.tsx')).not.toMatch(/rotate\(|rotate-|animate-spin/);
  });

  // Round 7 (owner, 2026-11-29): what sells takes the four highest places, the add-ons the two lowest; mirrored in Arabic.
  it('puts cookies, brownies, bites and cookie fries above the add-ons, mirrored in Arabic', () => {
    const at = (language: 'en' | 'ar') =>
      [...wrap(<LandingHero categories={cats()} selected="cookies" />, { language }).container.querySelectorAll<HTMLElement>('[data-hero-ring] li')].map((li) => [
        parseFloat(li.style.left),
        parseFloat(li.style.top),
      ]);
    const en = at('en');
    const ar = at('ar');
    const mains = en.slice(0, 4).map(([, y]) => y!);
    const addons = en.slice(4).map(([, y]) => y!);
    expect(Math.max(...mains)).toBeLessThan(Math.min(...addons)); // the four mains all sit above both add-ons
    expect(en[0]![0]).toBeLessThan(50); // cookies (teal) on the purple start side in English (round 7)…
    en.forEach(([x, y], i) => {
      expect(ar[i]![0]).toBeCloseTo(100 - x!); // …and mirrored in Arabic
      expect(ar[i]![1]).toBeCloseTo(y!);
    });
  });

  it('below lg the category row does the job; from lg the row is hidden and the ring takes over', () => {
    expect(source('../CategorySelector.tsx')).toMatch(/className="bg-fokak-cream lg:hidden"/);
    expect(source('../LandingHero.tsx')).toMatch(/relative hidden min-h-\[[^\]]+\] lg:block/);
  });
});

describe('the Build-a-Box band', () => {
  it('advertises every PRICED size the API returns — production\'s 4, 6, 8 and 12', async () => {
    const { boxEntrySizes } = await import('../../../lib/boxSizes');
    const sized = (capacity: number, basePriceMinor: number) => ({
      id: `b${capacity}`, nameEn: `Box of ${capacity}`, nameAr: `علبة ${capacity}`, slug: `box-${capacity}`,
      capacity, basePriceMinor, minPerVariant: 1, maxPerVariant: null, requireFull: true,
    });
    expect(boxEntrySizes([sized(4, 17600), sized(6, 25800), sized(8, 33600), sized(12, 48000)], [product('cookies', { isBoxEligible: true })])).toEqual([4, 6, 8, 12]);
    expect(boxEntrySizes([sized(4, 17600), sized(6, 0)], [product('cookies', { isBoxEligible: true })])).toEqual([4]);
  });

  it('is the ONE section that carries the pattern, as a whole surface, with every word on ONE cream panel', () => {
    const band = source('../BoxEntryBand.tsx');
    expect(band).toMatch(/data-band-pattern/);
    // ONE clean cream panel, purple words, no dark shape (owner, 2026-11-28: ink panel + the artwork's ink blob read as
    // a hole punched in the pattern).
    expect(band.match(/rounded-\[28px\]/g)).toHaveLength(1);
    expect(band).toMatch(/data-box-panel[\s\S]*?bg-fokak-cream[^"]*text-fokak-purple/);
    expect(band).not.toMatch(/bg-fokak-navy|<Blob|border-fokak-navy/);
    expect(source('../CatalogPage.tsx') + source('../ProductGrid.tsx') + source('../LandingHero.tsx')).not.toMatch(/PATTERN_SRC|pattern-wash|pattern-ribbon/);
  });
});

describe('THERE IS NO PRODUCT PAGE: every /products/:slug is the menu with the quick view open (owner, 2026-12-02)', () => {
  // Arriving at a product's URL any way but from the menu — a cold load, a new tab, a bookmark, a link shared on
  // WhatsApp, an old `#sizes` link — is the menu at that product's OWN category, with its quick view already open.
  beforeEach(() => {
    window.scrollTo = vi.fn() as never;
  });

  it.each(['', '#sizes'])('a cold load of a product URL%s opens the menu at its category with the quick view over it', async (hash) => {
    const cookie = product('cookies');
    const bites = product('bites', { variants: [size(), size({ nameEn: '1kg' })] });
    mockApi([cookie, bites]);
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const { container } = wrap(<CatalogPage />, { path: `/products/${bites.slug}${hash}` });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: bites.nameEn })).toBeTruthy();
    // The full size list is in the window — nothing is left on a page of its own.
    expect(dialog.querySelectorAll('[data-size-row]')).toHaveLength(2);
    // Underneath: the menu, at the product's category (bites), not the default (cookies).
    expect(container.querySelector(`[data-product-card][data-product-id="${bites.id}"]`)).not.toBeNull();
    expect(container.querySelector(`[data-product-card][data-product-id="${cookie.id}"]`)).toBeNull();
  });

  it('a product the menu does not have says so in the window — never a blank page', async () => {
    mockApi([product('cookies')]);
    wrap(<CatalogPage />, { path: '/products/no-such-thing' });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText("We looked everywhere. This one's not on the menu.")).toBeTruthy();
  });

  it('closing it after a cold load lands on the menu at that category', async () => {
    const bites = product('bites');
    mockApi([product('cookies'), bites]);
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const { container } = wrap(<CatalogPage />, { path: `/products/${bites.slug}` });
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(container.querySelector(`[data-product-card][data-product-id="${bites.id}"]`)).not.toBeNull();
  });

  it('the product page and the components only it used are gone', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const files = readdirSync(resolve(here, '..'));
    for (const gone of ['ProductDetailPage.tsx', 'MoreFromSection.tsx', 'AddOnScatter.tsx', 'ProductTile.tsx']) expect(files).not.toContain(gone);
  });
});
