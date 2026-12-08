import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { CartProvider } from '../../../stores/cart';
import { CustomerAuthProvider } from '../../../stores/customerAuth';
import { TeamProvider } from '../../../stores/team';
import CheckoutPage from '../CheckoutPage';

// NOT CALCULATED IS NOT ZERO (2026-09-28). Before a governorate is chosen the quote has no delivery zone and
// its fee is 0 only because nothing was charged; "Shipping EGP 0.00" read as free delivery and the total then
// jumped. A GENUINE zero — a zone whose free-shipping threshold the order clears — still shows as an amount.

const VARIANT = '11111111-1111-4111-8111-111111111111';
const PRODUCT = {
  id: 'p1',
  nameEn: 'Ya Sater',
  nameAr: 'يا ساتر',
  slug: 'ya-sater',
  imageUrl: null,
  isBoxEligible: false,
  boxSurchargeMinor: 0,
  sauceArt: null,
  category: null,
  variants: [{ id: VARIANT, nameEn: '60g', nameAr: '٦٠', slug: '60g', priceMinor: 8000, status: 'AVAILABLE', includedSauceCups: 0 }],
};
const ZONE = { id: 'z', nameEn: 'Cairo', nameAr: 'القاهرة', freeShippingThresholdMinor: 5000 };

function mockApi(zone: typeof ZONE | null, feeMinor: number, instapayAvailable = false) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
    if (url.includes('/account/me')) return { ok: false, status: 401, json: async () => ({ error: { code: 'UNAUTHENTICATED' } }) };
    if (url.includes('/shipping-zones')) return ok({ items: [] });
    if (url.includes('/settings/public')) return ok({ storeOpen: true, instapayAvailable });
    if (url.includes('/products')) return ok({ items: [PRODUCT] });
    if (url.includes('/checkout/quote')) {
      return ok({
        valid: true,
        lines: [{ kind: 'PRODUCT', flavorVariantId: VARIANT, nameEn: '60g', nameAr: '٦٠', productNameEn: 'Ya Sater', productNameAr: 'يا ساتر', quantity: 1, unitPriceMinor: 8000, lineTotalMinor: 8000 }],
        lineErrors: [],
        subtotalMinor: 8000,
        shippingFeeMinor: feeMinor,
        shippingZone: zone,
        minOrderMinor: null,
        totalMinor: 8000 + feeMinor,
      });
    }
    return ok({ items: [] });
  });
}

const renderCheckout = () =>
  render(
    <MemoryRouter initialEntries={['/checkout']}>
      <LanguageProvider>
        <CartProvider>
          <TeamProvider>
            <CustomerAuthProvider>
              <CheckoutPage />
            </CustomerAuthProvider>
          </TeamProvider>
        </CartProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('fokak.cart', JSON.stringify([{ localId: 'l1', kind: 'PRODUCT', flavorVariantId: VARIANT, quantity: 1 }]));
});
afterEach(() => vi.unstubAllGlobals());

describe('the checkout shipping line', () => {
  it('says "Not calculated yet" — not "EGP 0.00" — before there is a delivery zone, and labels the total', async () => {
    vi.stubGlobal('fetch', mockApi(null, 0));
    renderCheckout();
    const line = (await screen.findByText('Shipping')).parentElement!;
    await waitFor(() => expect(within(line).getByText('Not calculated yet')).toBeTruthy());
    expect(within(line).queryByText('EGP 0.00')).toBeNull();
    expect(screen.getByText('Total before shipping')).toBeTruthy();
  });

  it('shows a GENUINE zero as an amount, and the plain total, once a zone is known', async () => {
    vi.stubGlobal('fetch', mockApi(ZONE, 0));
    renderCheckout();
    const line = (await screen.findByText('Shipping')).parentElement!;
    await waitFor(() => expect(within(line).getByText('EGP 0.00')).toBeTruthy());
    expect(within(line).queryByText('Not calculated yet')).toBeNull();
    expect(screen.getByText('Total')).toBeTruthy();
    expect(screen.queryByText('Total before shipping')).toBeNull();
  });
});

// InstaPay is OFFERED only while a real handle exists (2026-09-28): never while it is a placeholder.
describe('the InstaPay option', () => {
  it('is not offered while the handle is a placeholder — cash on delivery only', async () => {
    vi.stubGlobal('fetch', mockApi(ZONE, 3000, false));
    renderCheckout();
    await screen.findByText('Shipping');
    expect(screen.getByLabelText('Cash on delivery')).toBeTruthy();
    expect(screen.queryByLabelText('InstaPay (manual)')).toBeNull();
  });

  it('is offered as soon as the settings say a real handle exists', async () => {
    vi.stubGlobal('fetch', mockApi(ZONE, 3000, true));
    renderCheckout();
    expect(await screen.findByLabelText('InstaPay (manual)')).toBeTruthy();
  });
});
