import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { CartProvider } from '../../../stores/cart';
import { CustomerAuthProvider } from '../../../stores/customerAuth';
import { TeamProvider } from '../../../stores/team';
import { validateGovernorate } from '../../../lib/checkoutValidation';
import CartPage from '../../cart/CartPage';
import CheckoutPage from '../CheckoutPage';

// NO ORDER WITHOUT A GOVERNORATE WE DELIVER TO (owner, 2026-12-08). Found by testing in a real browser: checkout
// remembers the governorate (shared with the cart page, kept across visits). When the remembered value was no longer
// in the list — a zone switched off, renamed or deleted since — the <select> SHOWED "Select your governorate" while the
// form still HELD the old value, so validation passed and the order went to the server (which refused it, 409).
// Now the remembered value is checked against the live list: an exact match in another case takes the list's spelling,
// anything else is cleared, and validation accepts only a governorate on the list.

const VARIANT = '11111111-1111-4111-8111-111111111111';
const PRODUCT = {
  id: 'p1', nameEn: 'Ya Sater', nameAr: 'يا ساتر', slug: 'ya-sater', imageUrl: null, isBoxEligible: false, boxSurchargeMinor: 0,
  sauceArt: null, category: null,
  variants: [{ id: VARIANT, nameEn: '60g', nameAr: '٦٠', slug: '60g', priceMinor: 8000, status: 'AVAILABLE', includedSauceCups: 0 }],
};
const ZONE = { id: 'z', nameEn: 'Cairo & Giza', nameAr: 'القاهرة والجيزة', governorates: ['Cairo', 'Giza'], feeMinor: 3000, freeShippingThresholdMinor: null, etaDaysMin: 1, etaDaysMax: 2, pinAreas: null };
const STORED = 'fokak-shipping-governorate';

function mockApi(posted: unknown[]) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const ok = (body: unknown, status = 200) => ({ ok: true, status, json: async () => body });
    if (url.includes('/account/me')) return { ok: false, status: 401, json: async () => ({ error: { code: 'UNAUTHENTICATED' } }) };
    if (url.includes('/shipping-zones')) return ok({ items: [ZONE] });
    if (url.includes('/settings/public')) return ok({ storeOpen: true, instapayAvailable: false });
    if (url.includes('/products')) return ok({ items: [PRODUCT] });
    if (url.includes('/boxes')) return ok({ items: [] });
    if (url.includes('/checkout/quote')) {
      return ok({
        valid: true,
        lines: [{ kind: 'PRODUCT', flavorVariantId: VARIANT, nameEn: '60g', nameAr: '٦٠', productNameEn: 'Ya Sater', productNameAr: 'يا ساتر', quantity: 1, unitPriceMinor: 8000, lineTotalMinor: 8000 }],
        lineErrors: [], subtotalMinor: 8000, shippingFeeMinor: 0, shippingZone: null, minOrderMinor: null, totalMinor: 8000,
      });
    }
    if (url.endsWith('/orders') && init?.method === 'POST') {
      posted.push(JSON.parse(String(init.body)));
      return ok({ id: 'o1', orderNumber: 'FOKAK-000099', lookupToken: 'a'.repeat(22), status: 'CONFIRMED' }, 201);
    }
    return ok({ items: [] });
  });
}

const renderAt = (path: '/checkout' | '/cart') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <LanguageProvider>
        <CartProvider>
          <TeamProvider>
            <CustomerAuthProvider>{path === '/checkout' ? <CheckoutPage /> : <CartPage />}</CustomerAuthProvider>
          </TeamProvider>
        </CartProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );

async function governorateSelect() {
  const select = (await screen.findByLabelText('Governorate')) as HTMLSelectElement;
  await waitFor(() => expect(select.querySelectorAll('option').length).toBe(3));
  return select;
}

function fillTheRestAndSubmit() {
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Gov Test' } });
  fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '01012345678' } });
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: '1 Test Street' } });
  fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('fokak.cart', JSON.stringify([{ localId: 'l1', kind: 'PRODUCT', flavorVariantId: VARIANT, quantity: 1 }]));
  vi.stubEnv('VITE_MAPBOX_TOKEN', '');
  // A refused submit scrolls to the first invalid field (focusFirstInvalid); jsdom has no scrollIntoView.
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('checkout will not continue without a governorate we deliver to', () => {
  it('"Select your governorate" left selected: the order is NOT sent and the field says so', async () => {
    const posted: unknown[] = [];
    vi.stubGlobal('fetch', mockApi(posted));
    renderAt('/checkout');
    const select = await governorateSelect();
    expect(select.value).toBe('');
    fillTheRestAndSubmit();
    expect(await screen.findByText('Please enter your governorate.')).toBeTruthy();
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(posted).toHaveLength(0);
  });

  it('a REMEMBERED governorate no longer on the list is cleared, not sent behind a placeholder (the bug)', async () => {
    window.localStorage.setItem(STORED, 'Adminland-1792930956592');
    const posted: unknown[] = [];
    vi.stubGlobal('fetch', mockApi(posted));
    renderAt('/checkout');
    const select = await governorateSelect();
    await waitFor(() => expect(window.localStorage.getItem(STORED)).toBeNull());
    expect(select.value).toBe('');
    expect(screen.queryByText(/carried over|from your cart/i), 'no "prefilled" hint over an empty field').toBeNull();
    fillTheRestAndSubmit();
    expect(await screen.findByText('Please enter your governorate.')).toBeTruthy();
    expect(posted).toHaveLength(0);
  });

  it('a remembered governorate in another case takes the list\'s spelling and the order goes with it', async () => {
    window.localStorage.setItem(STORED, '  giza ');
    const posted: unknown[] = [];
    vi.stubGlobal('fetch', mockApi(posted));
    renderAt('/checkout');
    const select = await governorateSelect();
    await waitFor(() => expect(select.value).toBe('Giza'));
    expect(window.localStorage.getItem(STORED)).toBe('Giza');
    fillTheRestAndSubmit();
    await waitFor(() => expect(posted).toHaveLength(1));
    expect((posted[0] as { shippingAddress: { governorate: string } }).shippingAddress.governorate).toBe('Giza');
  });

  it('a governorate chosen from the list goes through as chosen', async () => {
    const posted: unknown[] = [];
    vi.stubGlobal('fetch', mockApi(posted));
    renderAt('/checkout');
    fireEvent.change(await governorateSelect(), { target: { value: 'Cairo' } });
    fillTheRestAndSubmit();
    await waitFor(() => expect(posted).toHaveLength(1));
    expect((posted[0] as { shippingAddress: { governorate: string } }).shippingAddress.governorate).toBe('Cairo');
  });

  it('the cart page clears a remembered governorate that is no longer on the list too (the two share it)', async () => {
    window.localStorage.setItem(STORED, 'Adminland-1792930956592');
    vi.stubGlobal('fetch', mockApi([]));
    renderAt('/cart');
    const select = await governorateSelect();
    await waitFor(() => expect(window.localStorage.getItem(STORED)).toBeNull());
    expect(select.value).toBe('');
  });
});

describe('validateGovernorate', () => {
  it('empty or blank → required; with the list known, a value outside it → required; on it (any case) → fine', () => {
    expect(validateGovernorate('')).toBe('checkout.errors.governorateRequired');
    expect(validateGovernorate('   ')).toBe('checkout.errors.governorateRequired');
    expect(validateGovernorate('Atlantis', ['Cairo', 'Giza'])).toBe('checkout.errors.governorateRequired');
    expect(validateGovernorate('Select your governorate', ['Cairo', 'Giza'])).toBe('checkout.errors.governorateRequired');
    expect(validateGovernorate('giza', ['Cairo', 'Giza'])).toBeNull();
    expect(validateGovernorate('Giza', ['Cairo', 'Giza'])).toBeNull();
  });
});
