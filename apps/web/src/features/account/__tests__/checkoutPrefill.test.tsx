import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { CartProvider } from '../../../stores/cart';
import { TeamProvider } from '../../../stores/team';
import { CustomerAuthProvider } from '../../../stores/customerAuth';
import CheckoutPage from '../../checkout/CheckoutPage';

// The checkout prefill, and the two ways it could go wrong.
//
// GUEST CHECKOUT IS UNCHANGED (decision #7, revised). A guest must see exactly the page they saw
// before: no extra field, no wall, no different behaviour. And a signed-in customer's prefill must
// never overwrite something they typed — a form that fills itself in over your edit is worse than
// one that never fills itself in at all.

const ACCOUNT = {
  accountId: 'acc-1',
  phone: '01012345678',
  displayName: 'Saved Name',
  locale: 'en' as const,
  defaultAddress: {
    id: 'addr-1',
    label: 'Home',
    addressLine: '5 Saved Street',
    governorate: 'Cairo',
    city: 'Nasr City',
    isDefault: true,
  },
  addressCount: 1,
};

const CART_KEY = 'fokak.cart';

function mockApi({ signedIn }: { signedIn: boolean }) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
    if (url.includes('/account/me')) {
      return signedIn ? ok(ACCOUNT) : { ok: false, status: 401, json: async () => ({ error: { code: 'UNAUTHENTICATED' } }) };
    }
    if (url.includes('/shipping-zones')) return ok({ items: [{ id: 'z', nameEn: 'Cairo', nameAr: 'القاهرة', governorates: ['Cairo', 'Giza'], feeMinor: 3000, freeShippingThresholdMinor: null, etaMinDays: 1, etaMaxDays: 2 }] });
    if (url.includes('/settings/public')) return ok({});
    if (url.includes('/products')) return ok({ items: [] });
    if (url.includes('/boxes')) return ok({ items: [] });
    if (url.includes('/checkout/quote')) {
      return ok({ lines: [], lineErrors: [], subtotalMinor: 0, shippingFeeMinor: 0, totalMinor: 0, currency: 'EGP' });
    }
    // Anything not named above answers with an empty list rather than {}, so a page that maps over
    // a response cannot fail on the mock instead of on the thing under test.
    return ok({ items: [] });
  });
}

function renderCheckout() {
  return render(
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
}

beforeEach(() => {
  window.localStorage.clear();
  // One line in the cart, so checkout renders its form rather than the empty state.
  window.localStorage.setItem(
    CART_KEY,
    JSON.stringify([{ localId: 'line-1', kind: 'PRODUCT', flavorVariantId: '11111111-1111-4111-8111-111111111111', quantity: 1 }]),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('checkout prefill', () => {
  it('a GUEST sees an empty form — no prefill, no note, no extra field', async () => {
    vi.stubGlobal('fetch', mockApi({ signedIn: false }));
    renderCheckout();
    await waitFor(() => expect(screen.getByLabelText('Full name')).toBeTruthy());
    expect((screen.getByLabelText('Full name') as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('Filled in from your saved details. You can change anything here.')).toBeNull();
  });

  it('a SIGNED-IN customer gets the saved details filled in, and is told so', async () => {
    vi.stubGlobal('fetch', mockApi({ signedIn: true }));
    renderCheckout();
    await waitFor(() =>
      expect(screen.getByText('Filled in from your saved details. You can change anything here.')).toBeTruthy(),
    );
    expect((screen.getByLabelText('Full name') as HTMLInputElement).value).toBe('Saved Name');
    expect((screen.getByLabelText('Phone number') as HTMLInputElement).value).toBe('01012345678');
    expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('5 Saved Street');
  });

  it('NEVER overwrites a value that is already there — the governorate carried from the cart survives', async () => {
    // The cart page shares the governorate with checkout (useSharedGovernorate). Someone who picked
    // "Giza" for a shipping estimate must not find it silently changed to their saved "Cairo".
    window.localStorage.setItem('fokak-shipping-governorate', 'Giza');
    vi.stubGlobal('fetch', mockApi({ signedIn: true }));
    renderCheckout();
    await waitFor(() => expect((screen.getByLabelText('Full name') as HTMLInputElement).value).toBe('Saved Name'));
    expect((screen.getByLabelText('Governorate') as HTMLSelectElement).value).toBe('Giza');
  });
});
