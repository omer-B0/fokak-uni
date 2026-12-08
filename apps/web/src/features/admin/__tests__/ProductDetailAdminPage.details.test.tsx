import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApiGet, adminApiPatch } from '../../../lib/adminApiClient';
import { AdminConfirmProvider } from '../../../components/admin/ConfirmDialog';
import { AdminToastProvider } from '../../../components/admin/Toast';
import ProductDetailAdminPage from '../ProductDetailAdminPage';

vi.mock('../../../lib/adminApiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/adminApiClient')>('../../../lib/adminApiClient');
  return { ...actual, adminApiGet: vi.fn(), adminApiPatch: vi.fn() };
});

const PRODUCT = {
  id: 'p1',
  nameEn: 'Fixture',
  nameAr: 'تجريبي',
  slug: 'fixture',
  subtitleEn: null,
  subtitleAr: null,
  descriptionEn: null,
  descriptionAr: null,
  detailsEn: null as string | null,
  detailsAr: null,
  status: 'DRAFT',
  isBoxEligible: false,
};

async function renderPage(overrides: Partial<typeof PRODUCT> = {}) {
  const product = { ...PRODUCT, ...overrides };
  vi.mocked(adminApiGet).mockResolvedValue({ product, variants: [] });
  vi.mocked(adminApiPatch).mockResolvedValue({ ...product });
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
  await waitFor(() => expect(screen.getByLabelText('Details (EN)')).toBeTruthy());
}

beforeEach(() => {
  vi.mocked(adminApiGet).mockReset();
  vi.mocked(adminApiPatch).mockReset();
});

describe('admin: editing tagline and details', () => {
  it('shows the approved reminder next to the details fields', async () => {
    await renderPage();
    expect(screen.getByRole('note').textContent).toBe('Only verified information: no ingredients, allergens or chef specs until verified.');
  });

  it('labels the two fields apart, so "description" is never ambiguous', async () => {
    await renderPage();
    for (const label of ['Tagline (EN)', 'Tagline (AR)', 'Details (EN)', 'Details (AR)']) expect(screen.getByLabelText(label)).toBeTruthy();
  });

  it('the Arabic fields are right-to-left', async () => {
    await renderPage();
    expect(screen.getByLabelText('Details (AR)').getAttribute('dir')).toBe('rtl');
    expect(screen.getByLabelText('Tagline (AR)').getAttribute('dir')).toBe('rtl');
    expect(screen.getByLabelText('Details (EN)').getAttribute('dir')).toBeNull();
  });

  it('saves details on blur, trimmed', async () => {
    await renderPage();
    await userEvent.type(screen.getByLabelText('Details (EN)'), '  FIXTURE  ');
    await userEvent.tab();
    await waitFor(() => expect(adminApiPatch).toHaveBeenCalledWith('/admin/products/p1', { detailsEn: 'FIXTURE' }));
  });

  it('clearing the field sends null — which hides the block on the storefront', async () => {
    await renderPage({ detailsEn: 'FIXTURE' });
    await userEvent.clear(screen.getByLabelText('Details (EN)'));
    await userEvent.tab();
    await waitFor(() => expect(adminApiPatch).toHaveBeenCalledWith('/admin/products/p1', { detailsEn: null }));
  });

  it('whitespace-only counts as cleared', async () => {
    await renderPage({ detailsEn: 'FIXTURE' });
    const field = screen.getByLabelText('Details (EN)');
    await userEvent.clear(field);
    await userEvent.type(field, '   ');
    await userEvent.tab();
    await waitFor(() => expect(adminApiPatch).toHaveBeenCalledWith('/admin/products/p1', { detailsEn: null }));
  });

  it('sends nothing when the field is unchanged (no request, no "Saved." toast)', async () => {
    await renderPage({ detailsEn: 'FIXTURE' });
    await userEvent.click(screen.getByLabelText('Details (EN)'));
    await userEvent.tab();
    expect(adminApiPatch).not.toHaveBeenCalled();
  });

  it('starts empty for a product with no details', async () => {
    await renderPage();
    expect((screen.getByLabelText('Details (EN)') as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText('Details (AR)') as HTMLTextAreaElement).value).toBe('');
  });
});
