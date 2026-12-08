import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductDetail } from '@fokak/shared';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet } from '../../../lib/apiClient';
import { CartProvider } from '../../../stores/cart';
import ProductQuickView from '../ProductQuickView';

vi.mock('../../../lib/apiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/apiClient')>('../../../lib/apiClient');
  return { ...actual, apiGet: vi.fn() };
});

// The "What is it?" block — in the QUICK VIEW, the only product view since the product page went (2026-12-02). It ships EMPTY, and an empty, whitespace-only or missing value must render
// NOTHING — not a heading over a blank. Fixture strings only: no real product copy anywhere.
function product(overrides: Partial<ProductDetail> = {}): ProductDetail {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    nameEn: 'Fixture Product',
    nameAr: 'منتج تجريبي',
    slug: 'fixture-product',
    subtitleEn: null,
    subtitleAr: null,
    descriptionEn: null,
    descriptionAr: null,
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
    ...overrides,
  };
}

async function renderPage(detail: ProductDetail, language: 'en' | 'ar' = 'en') {
  window.localStorage.setItem('fokak.language', language);
  vi.mocked(apiGet).mockImplementation((path: string) => (path === `/products/${detail.slug}` ? Promise.resolve(detail) : Promise.resolve({ items: [] })) as never);
  render(
    <MemoryRouter initialEntries={['/products/fixture-product']}>
      <LanguageProvider>
        <CartProvider>
          <ProductQuickView product={detail} />
        </CartProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByRole('heading', { name: language === 'ar' ? detail.nameAr : detail.nameEn })).toBeTruthy());
  // The details arrive with the product's own request: let it settle before asserting they are (or are not) shown.
  await waitFor(() => expect(apiGet).toHaveBeenCalledWith(`/products/${detail.slug}`));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const heading = (name: string) => screen.queryByRole('heading', { name });

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(apiGet).mockReset();
});

describe('the quick view\'s "What is it?" block', () => {
  it('is hidden when details is null — the state every product ships in', async () => {
    await renderPage(product());
    expect(heading('What is it?')).toBeNull();
  });

  it('is hidden when details is empty or only whitespace (no heading over a blank)', async () => {
    for (const blank of ['', '   ', '\n\t  ']) {
      await renderPage(product({ detailsEn: blank }));
      expect(heading('What is it?'), JSON.stringify(blank)).toBeNull();
      cleanup();
    }
  });

  it('shows the heading and the text when details is set', async () => {
    await renderPage(product({ detailsEn: 'FIXTURE DETAILS' }));
    expect(heading('What is it?')).not.toBeNull();
    expect(screen.getByText('FIXTURE DETAILS')).toBeTruthy();
  });

  it('keeps the line breaks an admin typed', async () => {
    await renderPage(product({ detailsEn: 'line one\nline two' }));
    const paragraph = screen.getByText(/line one/);
    expect(paragraph.className).toContain('whitespace-pre-line');
  });

  it('uses the Arabic heading and the Arabic text in Arabic', async () => {
    await renderPage(product({ detailsEn: 'FIXTURE EN', detailsAr: 'FIXTURE AR' }), 'ar');
    expect(heading('إيه ده؟')).not.toBeNull();
    expect(screen.getByText('FIXTURE AR')).toBeTruthy();
    expect(screen.queryByText('FIXTURE EN')).toBeNull();
  });

  it('never falls back to the other language: English-only details are hidden in Arabic', async () => {
    await renderPage(product({ detailsEn: 'FIXTURE EN', detailsAr: null }), 'ar');
    expect(screen.queryByText('FIXTURE EN')).toBeNull();
    expect(heading('إيه ده؟')).toBeNull();
    expect(heading('What is it?')).toBeNull();
  });

  it('leaves the tagline and subtitle exactly where they were', async () => {
    await renderPage(product({ subtitleEn: 'FIXTURE SUBTITLE', descriptionEn: 'FIXTURE TAGLINE', detailsEn: 'FIXTURE DETAILS' }));
    expect(screen.getByText('FIXTURE SUBTITLE')).toBeTruthy();
    expect(screen.getByText('FIXTURE TAGLINE')).toBeTruthy();
    expect(screen.getByText('FIXTURE DETAILS')).toBeTruthy();
  });
});
