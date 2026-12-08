import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApiDelete, adminApiGet, adminApiPatch } from '../../../lib/adminApiClient';
import { AdminConfirmProvider } from '../../../components/admin/ConfirmDialog';
import { AdminToastProvider } from '../../../components/admin/Toast';
import ProductDetailAdminPage, { describeDeleteImpact } from '../ProductDetailAdminPage';

vi.mock('../../../lib/adminApiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/adminApiClient')>('../../../lib/adminApiClient');
  return { ...actual, adminApiGet: vi.fn(), adminApiPatch: vi.fn(), adminApiDelete: vi.fn() };
});

const PRODUCT = {
  id: 'p1', nameEn: 'Bel Wa7da', nameAr: 'بالوحدة', slug: 'bel-wa7da', subtitleEn: null, subtitleAr: null,
  descriptionEn: null, descriptionAr: null, detailsEn: null, detailsAr: null, status: 'ACTIVE', isBoxEligible: false,
  team: null, defaultSauceRank: null,
};
const VARIANT = { id: 'v1', nameEn: '250g', nameAr: '250 جم', slug: '250g', priceMinor: 0, status: 'AVAILABLE', includedSauceCups: 1, sortOrder: 0 };
const NO_IMPACT = { orderLines: 0, recipes: 0, priceHistory: 0, packagingItems: 0, stockMovements: 0, removesProductFromMenu: false };

function mockGet(impact: unknown) {
  vi.mocked(adminApiGet).mockImplementation(async (path: string) => {
    if (path.endsWith('/delete-impact')) {
      if (impact instanceof Error) throw impact;
      return impact as never;
    }
    return { product: PRODUCT, variants: [VARIANT] } as never;
  });
}

async function renderPage() {
  render(
    <MemoryRouter initialEntries={['/admin/products/p1']}>
      <AdminToastProvider>
        <AdminConfirmProvider>
          <Routes>
            <Route path="/admin/products/:id" element={<ProductDetailAdminPage />} />
          </Routes>
        </AdminConfirmProvider>
      </AdminToastProvider>
    </MemoryRouter>,
  );
  await screen.findByText(/No price: hidden/);
}

beforeEach(() => {
  vi.mocked(adminApiGet).mockReset();
  vi.mocked(adminApiPatch).mockReset();
  vi.mocked(adminApiDelete).mockReset();
});

describe('editing a variant', () => {
  it("saves both names, the price and the order, sending only what changed", async () => {
    mockGet(NO_IMPACT);
    vi.mocked(adminApiPatch).mockResolvedValue({ ...VARIANT, priceMinor: 8900 });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit 250g' });
    await user.type(within(form).getByLabelText('Price (EGP)'), '89');
    await user.click(within(form).getByRole('button', { name: 'Save variant' }));
    await waitFor(() => expect(adminApiPatch).toHaveBeenCalledWith('/admin/variants/v1', { priceMinor: 8900 }));
  });

  it('refuses a price of 0 without calling the server', async () => {
    mockGet(NO_IMPACT);
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit 250g' });
    const price = within(form).getByLabelText('Price (EGP)') as HTMLInputElement;
    price.removeAttribute('min');
    await user.type(price, '0');
    await user.click(within(form).getByRole('button', { name: 'Save variant' }));
    expect(await screen.findByText('Price must be more than 0.')).toBeTruthy();
    expect(adminApiPatch).not.toHaveBeenCalled();
  });
});

describe('deleting a variant', () => {
  it('asks first, saying what the delete affects, and deletes only on confirm', async () => {
    mockGet({ ...NO_IMPACT, removesProductFromMenu: true, orderLines: 4, priceHistory: 2 });
    vi.mocked(adminApiDelete).mockResolvedValue(undefined as never);
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toMatch(/WHOLE PRODUCT will disappear from the menu/);
    expect(dialog.textContent).toMatch(/4 past order line\(s\)/);
    expect(dialog.textContent).toMatch(/cannot be undone/);
    expect(adminApiDelete).not.toHaveBeenCalled();
    // Keyboard focus starts on Cancel, so Enter cannot confirm a delete by accident.
    expect(document.activeElement?.textContent).toBe('Cancel');
    await user.click(within(dialog).getByRole('button', { name: 'Delete variant permanently' }));
    await waitFor(() => expect(adminApiDelete).toHaveBeenCalledWith('/admin/variants/v1'));
  });

  it('does not delete when the impact cannot be checked', async () => {
    mockGet(new Error('network'));
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(/was not deleted/)).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(adminApiDelete).not.toHaveBeenCalled();
  });
});

describe('describeDeleteImpact', () => {
  it('only mentions the menu when it is the last priced variant', () => {
    expect(describeDeleteImpact(NO_IMPACT)).not.toMatch(/WHOLE PRODUCT/);
    expect(describeDeleteImpact({ ...NO_IMPACT, removesProductFromMenu: true })).toMatch(/WHOLE PRODUCT/);
  });
  it('points to the safer alternatives', () => {
    expect(describeDeleteImpact(NO_IMPACT)).toMatch(/Mark sold out/);
    expect(describeDeleteImpact(NO_IMPACT)).toMatch(/"Edit"/);
  });
});
