import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { CartProvider } from '../../../stores/cart';
import { CustomerAuthProvider } from '../../../stores/customerAuth';
import { TeamProvider } from '../../../stores/team';
import CheckoutPage from '../../../features/checkout/CheckoutPage';
import PinMiniMap from '../PinMiniMap';
import { MapProviderContext } from '../provider';
import { fakeMapProvider } from './fakeMapProvider';

// Giza's box as the owner entered it (2026-12-08); a box comes only from a zone now, never built in.
const GIZA_AREA = { west: 30.55, south: 29.55, east: 31.55, north: 30.4 };

// MAPS STAGE 1 (owner, 2026-11-28). The pin is ADDITIVE and OPTIONAL: an address with no pin never blocks checkout; with
// no Mapbox token the customer sees their address and "Map unavailable", never a broken map; the pin is offered for Giza
// only; and nothing in the web app calls a geocoding service.

const VARIANT = '11111111-1111-4111-8111-111111111111';
const PRODUCT = {
  id: 'p1', nameEn: 'Ya Sater', nameAr: 'يا ساتر', slug: 'ya-sater', imageUrl: null, isBoxEligible: false, boxSurchargeMinor: 0,
  sauceArt: null, category: null,
  variants: [{ id: VARIANT, nameEn: '60g', nameAr: '٦٠', slug: '60g', priceMinor: 8000, status: 'AVAILABLE', includedSauceCups: 0 }],
};
const ZONE = { id: 'z', nameEn: 'Cairo & Giza', nameAr: 'القاهرة والجيزة', governorates: ['Cairo', 'Giza'], feeMinor: 3000, freeShippingThresholdMinor: null, etaDaysMin: 1, etaDaysMax: 2, pinAreas: { Giza: GIZA_AREA } };

function mockApi(posted: unknown[], zone: Record<string, unknown> = ZONE) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const ok = (body: unknown, status = 200) => ({ ok: true, status, json: async () => body });
    if (url.includes('/account/me')) return { ok: false, status: 401, json: async () => ({ error: { code: 'UNAUTHENTICATED' } }) };
    if (url.includes('/shipping-zones')) return ok({ items: [zone] });
    if (url.includes('/settings/public')) return ok({ storeOpen: true, instapayAvailable: false });
    if (url.includes('/products')) return ok({ items: [PRODUCT] });
    if (url.includes('/checkout/quote')) {
      return ok({
        valid: true,
        lines: [{ kind: 'PRODUCT', flavorVariantId: VARIANT, nameEn: '60g', nameAr: '٦٠', productNameEn: 'Ya Sater', productNameAr: 'يا ساتر', quantity: 1, unitPriceMinor: 8000, lineTotalMinor: 8000 }],
        lineErrors: [], subtotalMinor: 8000, shippingFeeMinor: 3000, shippingZone: { id: 'z', nameEn: 'Cairo & Giza', nameAr: 'x', freeShippingThresholdMinor: null },
        minOrderMinor: null, totalMinor: 11000,
      });
    }
    if (url.endsWith('/orders') && init?.method === 'POST') {
      posted.push(JSON.parse(String(init.body)));
      return ok({ id: 'o1', orderNumber: 'FOKAK-000099', lookupToken: 'a'.repeat(22), status: 'CONFIRMED' }, 201);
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
  vi.stubEnv('VITE_MAPBOX_TOKEN', '');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the delivery pin without a Mapbox token', () => {
  it('shows the typed address and "Map unavailable" — no map, nothing to click into', () => {
    render(
      <LanguageProvider>
        <PinMiniMap area={GIZA_AREA} pin={{ latitude: 30.01, longitude: 31.2 }} addressText="Behind the mosque" onSave={() => {}} />
      </LanguageProvider>,
    );
    expect(screen.getByText('Map unavailable')).toBeTruthy();
    expect(screen.getByText('Behind the mosque')).toBeTruthy();
    expect(document.querySelector('[data-location-map]')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the delivery pin in checkout', () => {
  it('is offered where the zone has a box (Giza here, not Cairo), and a Giza order with NO pin is placed exactly as before', async () => {
    const posted: unknown[] = [];
    vi.stubGlobal('fetch', mockApi(posted));
    renderCheckout();
    const governorate = (await screen.findByLabelText('Governorate')) as HTMLSelectElement;
    await waitFor(() => expect(governorate.querySelectorAll('option').length).toBe(3));

    fireEvent.change(governorate, { target: { value: 'Cairo' } });
    expect(document.querySelector('[data-checkout-pin]'), 'no pin outside Giza').toBeNull();
    fireEvent.change(governorate, { target: { value: 'Giza' } });
    expect(document.querySelector('[data-checkout-pin]')).not.toBeNull();
    expect(screen.getByText('Map unavailable')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Pin Test' } });
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '01012345678' } });
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'Behind the mosque, 3rd floor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    const body = posted[0] as { shippingAddress: Record<string, unknown> };
    expect(body.shippingAddress).toEqual({ addressLine: 'Behind the mosque, 3rd floor', governorate: 'Giza' });
  });
});

describe('the delivery pin in checkout when the map never loads (2026-12-01)', () => {
  it('times out to "Map unavailable" with a retry, and the order is placed from the typed address, no pin', async () => {
    const posted: unknown[] = [];
    vi.stubGlobal('fetch', mockApi(posted));
    // A map that is created but NEVER draws (the stalled handshake), given up on after 60 ms here (12 s on the site).
    const fake = fakeMapProvider({ loadTimeoutMs: 60 });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <MemoryRouter initialEntries={['/checkout']}>
        <LanguageProvider>
          <CartProvider>
            <TeamProvider>
              <CustomerAuthProvider>
                <MapProviderContext.Provider value={fake.provider}>
                  <CheckoutPage />
                </MapProviderContext.Provider>
              </CustomerAuthProvider>
            </TeamProvider>
          </CartProvider>
        </LanguageProvider>
      </MemoryRouter>,
    );
    const governorate = (await screen.findByLabelText('Governorate')) as HTMLSelectElement;
    await waitFor(() => expect(governorate.querySelectorAll('option').length).toBe(3));
    fireEvent.change(governorate, { target: { value: 'Giza' } });
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Pin Test' } });
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '01012345678' } });
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'Behind the mosque, 3rd floor' } });

    fireEvent.click(screen.getByRole('button', { name: 'Add a pin' }));
    await screen.findByRole('dialog');
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByText(/The map didn't load, so there's no pin to save/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // The typed fields survived the whole detour, and the order goes through on them.
    expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('Behind the mosque, 3rd floor');
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    const body = posted[0] as { shippingAddress: Record<string, unknown> };
    expect(body.shippingAddress).toEqual({ addressLine: 'Behind the mosque, 3rd floor', governorate: 'Giza' });
  });
});

describe('a pin wherever we deliver and the zone has a box (migration 0021)', () => {
  const CAIRO_BOX = { west: 31.15, south: 29.8, east: 31.85, north: 30.2 };
  const pick = async (value: string) => {
    const governorate = (await screen.findByLabelText('Governorate')) as HTMLSelectElement;
    await waitFor(() => expect(governorate.querySelectorAll('option').length).toBe(3));
    fireEvent.change(governorate, { target: { value } });
  };

  it('offers the pin for Cairo once its zone has a Cairo box, and for Giza while it has its own', async () => {
    vi.stubGlobal('fetch', mockApi([], { ...ZONE, pinAreas: { Cairo: CAIRO_BOX, Giza: GIZA_AREA } }));
    renderCheckout();
    await pick('Cairo');
    expect(document.querySelector('[data-checkout-pin]')).not.toBeNull();
    await pick('Giza');
    expect(document.querySelector('[data-checkout-pin]')).not.toBeNull();
  });

  it('offers no pin for Cairo while its zone has no Cairo box', async () => {
    vi.stubGlobal('fetch', mockApi([], { ...ZONE, pinAreas: null }));
    renderCheckout();
    await pick('Cairo');
    expect(document.querySelector('[data-checkout-pin]')).toBeNull();
  });

  it('offers no pin for Giza either while its zone has no Giza box — nothing is built in (owner, 2026-12-08)', async () => {
    vi.stubGlobal('fetch', mockApi([], { ...ZONE, pinAreas: { Cairo: CAIRO_BOX } }));
    renderCheckout();
    await pick('Giza');
    expect(document.querySelector('[data-checkout-pin]')).toBeNull();
    await pick('Cairo');
    expect(document.querySelector('[data-checkout-pin]')).not.toBeNull();
  });
});

describe('no geocoding', () => {
  it('no source file in the web app names a geocoding or search endpoint', () => {
    const root = resolve(__dirname, '../../..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(name) && !path.includes('__tests__')) files.push(path);
      }
    };
    walk(root);
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) {
      const text = readFileSync(file, 'utf-8');
      expect(text, file).not.toMatch(/geocod(e|ing)\/v|search\/(geocode|searchbox)|mapbox-gl-geocoder|@mapbox\/search-js|maps\.googleapis\.com/i);
    }
  });
});
