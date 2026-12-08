import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { OrderSummary } from '@fokak/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { whatsappLink } from '@fokak/shared';
import ar from '../../../i18n/ar.json';
import en from '../../../i18n/en.json';
import { LanguageProvider } from '../../../i18n/provider';
import { TeamProvider } from '../../../stores/team';
import { orderNumberFromInput, parseTrackingInput } from '../../../lib/trackingLink';
import OrderConfirmationPage from '../OrderConfirmationPage';
import OrderLookupPage from '../OrderLookupPage';

// Owner, 2026-10-25: a guest's key to their order is its LOOKUP TOKEN — given once on the confirmation page as a
// tracking link (/orders/track#<token>), never the counting order number + phone (anyone with a phone number could step
// through every order number). The token rides after '#', which no browser sends to a server.
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv';

function order(): OrderSummary {
  return {
    id: '00000000-0000-0000-0000-000000000010',
    orderNumber: 'FOKAK-000100',
    status: 'CONFIRMED',
    paymentProvider: 'COD',
    paymentStatus: 'UNPAID',
    customerPhone: '01012345678',
    paymentInstructions: null,
    paymentRejectionReason: null,
    subtotalMinor: 4500,
    shippingFeeMinor: 0,
    totalMinor: 4500,
    createdAt: new Date().toISOString(),
    lines: [],
    teamBacked: null,
  } as unknown as OrderSummary;
}

const fetchMock = vi.fn();
beforeEach(() => {
  window.localStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) =>
    Promise.resolve(
      String(url).endsWith('/orders/track') && JSON.parse(String(init?.body ?? '{}')).token === TOKEN
        ? { ok: true, status: 200, json: async () => order() }
        : String(url).includes('/orders/team-score')
          ? { ok: true, status: 200, json: async () => ({ cookieUnits: 0, brownieUnits: 0, leadingTeam: null, hasEnoughData: false }) }
          : { ok: false, status: 404, json: async () => ({ error: { code: 'ORDER_NOT_FOUND' } }) },
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const at = (entry: { pathname: string; hash?: string; state?: unknown }) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <LanguageProvider>
        <TeamProvider>
          <Routes>
            <Route path="/orders/confirmation" element={<OrderConfirmationPage />} />
            <Route path="/orders/track" element={<OrderLookupPage />} />
            <Route path="/orders/lookup" element={<OrderLookupPage />} />
          </Routes>
        </TeamProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );

describe('reading a tracking link or code', () => {
  it('takes the whole link, "#token" or the bare code, and refuses anything else', () => {
    expect(parseTrackingInput(`https://fokak.net/orders/track#${TOKEN}`)).toBe(TOKEN);
    expect(parseTrackingInput(`  #${TOKEN} `)).toBe(TOKEN);
    expect(parseTrackingInput(TOKEN)).toBe(TOKEN);
    expect(parseTrackingInput('FOKAK-000100')).toBeNull();
    expect(parseTrackingInput('01012345678')).toBeNull();
    expect(parseTrackingInput(`${TOKEN}x`)).toBeNull();
  });
});

describe('the confirmation page gives the tracking link', () => {
  it('shows the link with the token after "#", and copies it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    at({ pathname: '/orders/confirmation', state: { ...order(), lookupToken: TOKEN } });
    const link = await screen.findByRole('link', { name: `${window.location.origin}/orders/track#${TOKEN}` });
    expect(link).toHaveAttribute('href', `${window.location.origin}/orders/track#${TOKEN}`);
    expect(screen.getByText(en['orderStatus.track.linkHint'])).toBeInTheDocument();
    await act(async () => screen.getByRole('button', { name: en['orderStatus.track.copy'] }).click());
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/orders/track#${TOKEN}`);
  });
});

describe('the tracking page', () => {
  it('opened by the link, it looks the order up with the token in a POST body', async () => {
    at({ pathname: '/orders/track', hash: `#${TOKEN}` });
    await waitFor(() => expect(screen.getByText(en['orderStatus.status'])).toBeInTheDocument());
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/orders/track'))!;
    expect(call[1].method).toBe('POST');
    expect(JSON.parse(call[1].body)).toEqual({ token: TOKEN });
    expect(String(call[0])).not.toContain(TOKEN); // never in the URL
  });

  it('asks for the tracking link — no order number or phone field — and sends older orders to WhatsApp', () => {
    at({ pathname: '/orders/lookup' });
    expect(screen.getByLabelText(en['orderStatus.track.fieldLabel'])).toHaveAttribute('placeholder', en['orderStatus.track.fieldPlaceholder']);
    expect(screen.queryByLabelText('Order number')).toBeNull();
    expect(screen.queryByLabelText('Phone number')).toBeNull();
    expect(screen.getByText(en['orderStatus.track.oldOrders'], { exact: false })).toBeInTheDocument();
    expect(screen.getByText(en['orderStatus.track.oldOrdersAction'], { exact: false })).toBeInTheDocument();
  });

  // Owner, 2026-10-25: the way back for a lost link is an actual WhatsApp link to the shop — but never a dead one, so
  // while the number is unset (or still the placeholder, which /settings/public withholds) it stays plain words.
  it("makes WhatsApp a link to the shop's number when there is one", async () => {
    const shopNumber = '01011010197';
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      String(url).endsWith('/settings/public')
        ? Promise.resolve({ ok: true, status: 200, json: async () => ({ whatsappNumber: shopNumber }) })
        : base(url, init),
    );
    at({ pathname: '/orders/track' });
    const link = await screen.findByRole('link', { name: en['orderStatus.track.oldOrdersAction'] });
    expect(link).toHaveAttribute('href', whatsappLink(shopNumber));
  });

  it('leaves it as plain words, never a dead link, when no number is configured', async () => {
    at({ pathname: '/orders/track' });
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/settings/public'))).toBe(true));
    expect(screen.getByText(en['orderStatus.track.oldOrdersAction'], { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: en['orderStatus.track.oldOrdersAction'] })).toBeNull();
  });

  it("says the ORDER could not be reached when the network fails — not the menu's message", async () => {
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      String(url).endsWith('/orders/track') ? Promise.reject(new TypeError('Failed to fetch')) : base(url, init),
    );
    at({ pathname: '/orders/track', hash: `#${TOKEN}` });
    expect(await screen.findByText(en['orderStatus.track.loadError'])).toBeInTheDocument();
    expect(screen.queryByText(en['catalog.error'])).toBeNull();
  });
});

// Owner, 2026-10-25: copy carries no calendar date (it goes stale and nobody updates it), and the confirmation card does
// not call the link the ONLY way back while the tracking page offers WhatsApp as one.
describe('the tracking copy', () => {
  const trackingKeys = (strings: Record<string, string>) =>
    Object.entries(strings).filter(([key]) => key.startsWith('orderStatus.track.') || key === 'orderStatus.notFound');

  it('holds no date, in either language', () => {
    const date = /\b(19|20)\d\d\b|[٠-٩]{4}|January|February|March|April|May|June|July|August|September|October|November|December|يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر/;
    for (const strings of [en, ar] as Record<string, string>[]) {
      for (const [key, value] of trackingKeys(strings)) expect(`${key}: ${value}`).not.toMatch(date);
    }
  });

  // LINK ONLY (owner, 2026-12-08): the field said "link or code" while a pasted order code was refused. What the field
  // asks for — its label, placeholder, hint and the empty-field error — names the tracking link and nothing else.
  it('the field asks for the tracking LINK only: never a code, never an order number — in both languages', () => {
    const keys = ['orderStatus.track.fieldLabel', 'orderStatus.track.fieldPlaceholder', 'orderStatus.track.fieldHint', 'orderStatus.errors.trackingRequired'];
    for (const key of keys) {
      expect(en[key as keyof typeof en], key).toBeTruthy();
      expect(en[key as keyof typeof en], key).not.toMatch(/\bcodes?\b|order number|FOKAK/i);
      expect(ar[key as keyof typeof ar], key).toBeTruthy();
      expect(ar[key as keyof typeof ar], key).not.toMatch(/كود|رقم الطلب|رقم طلب|FOKAK/);
    }
    expect(en['orderStatus.track.fieldLabel']).toMatch(/tracking link/i);
    expect(ar['orderStatus.track.fieldLabel']).toContain('رابط المتابعة');
  });

  it('never calls the link the only way back', () => {
    expect(en['orderStatus.track.linkHint']).not.toMatch(/\bonly\b/i);
    expect(ar['orderStatus.track.linkHint']).not.toContain('الوحيدة');
  });
});

// TYPING THE ORDER NUMBER (owner, 2026-12-02): customers type the number they can see — say plainly that it is their
// order number and that tracking needs the private link, offer WhatsApp with the number pre-filled, and STILL OPEN
// NOTHING: no order is ever looked up by its number (anti-enumeration, 2026-10-25).
describe('Track Order: an order number typed into the field', () => {
  // Submitting the form scrolls the first error into view (lib/focusFirstInvalid.ts); jsdom has no scrollIntoView.
  beforeEach(() => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
  });
  const SHOP = '01011010197';
  const withShopNumber = () => {
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      String(url).endsWith('/settings/public') ? Promise.resolve({ ok: true, status: 200, json: async () => ({ whatsappNumber: SHOP }) }) : base(url, init),
    );
  };
  const submit = (value: string) => {
    const input = screen.getByLabelText(en['orderStatus.track.fieldLabel']) as HTMLInputElement;
    fireEvent.change(input, { target: { value } });
    fireEvent.submit(input.closest('form')!);
  };
  const trackCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('/orders/')).length;

  it('recognises bare digits, #41, FOKAK-000041 and fokak 41 — and nothing that is not an order number', () => {
    for (const typed of ['41', ' 41 ', '#41', 'FOKAK-000041', 'fokak-000041', 'fokak 41', 'FOKAK41', '000041']) {
      expect(orderNumberFromInput(typed), typed).toBe('FOKAK-000041');
    }
    for (const typed of ['', 'abc', TOKEN, '0', 'FOKAK-', '1234567', '41 street']) expect(orderNumberFromInput(typed), typed).toBeNull();
  });

  // 2026-12-08: the owner pasted an order number and got the generic "not a tracking link" error. What people actually
  // paste: the number with words around it, a typographic dash, a full stop, Arabic-Indic digits, extra zeros.
  it('recognises the number as it is really pasted — and still nothing that is not one', () => {
    for (const typed of [
      'Order FOKAK-000041', 'FOKAK-000041.', 'FOKAK\u2011000041', 'FOKAK \u2014 000041', 'FOKAK-\u0660\u0660\u0660\u0660\u0664\u0661',
      'رقم الطلب: FOKAK-000041', 'طلب FOKAK-000041', 'FOKAK-0000041', '#FOKAK-000041', 'fokak #41', '41.',
    ]) {
      expect(orderNumberFromInput(typed), typed).toBe('FOKAK-000041');
    }
    for (const typed of [`https://fokak.net/orders/track#${TOKEN}`, 'https://fokak.net/orders/track#short', 'FOKAK-1234567', 'myfokak41', 'call 0100 000 0041']) {
      expect(orderNumberFromInput(typed), typed).toBeNull();
    }
  });

  it('a pasted order number gets the SPECIFIC message — its order number, and where the tracking link is — never the generic one, and no lookup', async () => {
    at({ pathname: '/orders/track' });
    submit('Order FOKAK-000041.');
    const message = en['orderStatus.errors.orderNumberEntered'].replace('{order}', 'FOKAK-000041');
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(message).toMatch(/your order number/i);
    expect(message).toMatch(/tracking link is in your order confirmation/i);
    expect(ar['orderStatus.errors.orderNumberEntered']).toContain('رقم طلبك');
    expect(ar['orderStatus.errors.orderNumberEntered']).toContain('تأكيد طلبك');
    expect(screen.queryByText(en['orderStatus.errors.trackingInvalid'])).toBeNull();
    expect(trackCalls()).toBe(0);
  });

  it('says it is their order number, offers WhatsApp with the number pre-filled, and sends NOTHING to the server', async () => {
    withShopNumber();
    at({ pathname: '/orders/track' });
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/settings/public'))).toBe(true));
    submit('41');
    expect(await screen.findByText(en['orderStatus.errors.orderNumberEntered'].replace('{order}', 'FOKAK-000041'))).toBeInTheDocument();
    const link = screen.getByRole('link', { name: en['orderStatus.errors.orderNumberAction'] });
    expect(link).toHaveAttribute('href', whatsappLink(SHOP, en['orderStatus.track.whatsappMessage'].replace('{order}', 'FOKAK-000041')));
    expect(link.getAttribute('href')).toContain(encodeURIComponent('FOKAK-000041'));
    expect(trackCalls()).toBe(0);
  });

  it('in Arabic too', async () => {
    window.localStorage.setItem('fokak.language', 'ar');
    withShopNumber();
    at({ pathname: '/orders/track' });
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/settings/public'))).toBe(true));
    fireEvent.change(screen.getByLabelText(ar['orderStatus.track.fieldLabel']), { target: { value: 'FOKAK-000041' } });
    fireEvent.submit(screen.getByLabelText(ar['orderStatus.track.fieldLabel']).closest('form')!);
    expect(await screen.findByText(ar['orderStatus.errors.orderNumberEntered'].replace('{order}', 'FOKAK-000041'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: ar['orderStatus.errors.orderNumberAction'] })).toHaveAttribute(
      'href',
      whatsappLink(SHOP, ar['orderStatus.track.whatsappMessage'].replace('{order}', 'FOKAK-000041')),
    );
    expect(trackCalls()).toBe(0);
  });

  it('without a shop number configured, plain words — never a dead link', async () => {
    at({ pathname: '/orders/track' });
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/settings/public'))).toBe(true));
    submit('41');
    expect(await screen.findByText(en['orderStatus.errors.orderNumberActionNoLink'])).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: en['orderStatus.errors.orderNumberAction'] })).toBeNull();
  });

  it('anything else keeps the "does not look like a tracking link" message', async () => {
    at({ pathname: '/orders/track' });
    submit('hello there');
    expect(await screen.findByText(en['orderStatus.errors.trackingInvalid'])).toBeInTheDocument();
    expect(screen.queryByText(/That.s your order number/i)).toBeNull();
  });
});

