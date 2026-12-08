import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { CustomerAuthProvider } from '../../../stores/customerAuth';
import { TeamProvider } from '../../../stores/team';
import AccountPage from '../AccountPage';
import SignInPage, { sendFailureKey } from '../SignInPage';
import { AccountApiError } from '../../../lib/accountApiClient';
import { resetAccountsAvailableCache } from '../../../lib/useAccountsAvailable';
import en from '../../../i18n/en.json';
import ar from '../../../i18n/ar.json';

// The two properties of customer accounts that must never regress, whatever else changes.
//
//   1. THERE IS NO ACCOUNT WALL. Decision #7 (revised) says guest checkout is permanent and is
//      never gated, nudged aside or made the slower path. A redirect added "for convenience" is
//      exactly how that gets broken, and it would break quietly.
//   2. THERE IS NO PASSWORD, ANYWHERE. Sign-in is a phone number and a one-time code.
//
// Both are cheap to assert and expensive to notice by hand.

const fetchMock = vi.fn();

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LanguageProvider>
        <TeamProvider>
        <CustomerAuthProvider>
          <Routes>
            <Route path="/account" element={<AccountPage />} />
            <Route path="/account/sign-in" element={<SignInPage />} />
            <Route path="/" element={<p>the catalog</p>} />
          </Routes>
        </CustomerAuthProvider>
        </TeamProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}

// GET /settings/public's `accountsAvailable` decides whether sign-in is offered at all
// (lib/useAccountsAvailable.ts). Every case below is about the shape of sign-in WHEN IT IS OFFERED,
// so they all run with delivery configured; the opposite state has its own describe at the bottom.
function settingsWith(accountsAvailable: boolean) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      storeOpen: true,
      storeClosedMessageEn: '',
      storeClosedMessageAr: '',
      storeHoursEn: null,
      storeHoursAr: null,
      whatsappNumber: null,
      minOrderMinor: null,
      instapayAvailable: true,
      accountsAvailable,
    }),
  };
}

// EVERY REQUEST IS ANSWERED BY ITS ADDRESS, NEVER BY ITS PLACE IN A QUEUE (owner, 2026-12-08). This file used
// `mockResolvedValueOnce`, which answers the NEXT request whatever it is for: a background request that lands between
// queueing a reply and the click it was meant for (a lazily loaded component asking /settings/public) took the code
// request's 202, the code request got the default 401, and the test failed under load. Now a test says which address
// answers what (`answer`); anything without an answer is the ordinary signed-out 401.
type Reply = { ok: boolean; status: number; json: () => Promise<unknown> };
const reply = (status: number, body: unknown): Reply => ({ ok: status >= 200 && status < 300, status, json: async () => body });
let replies = new Map<string, Reply>();
function answer(path: string, response: Reply) {
  replies.set(path, response);
}

function mockFetch(accountsAvailable: boolean) {
  replies = new Map([['/settings/public', settingsWith(accountsAvailable)]]);
  fetchMock.mockImplementation(async (url: string) => {
    const path = String(url).split('?')[0]!;
    for (const [suffix, response] of replies) if (path.endsWith(suffix)) return response;
    // The ordinary signed-out case: no cookie, so /account/me is a 401.
    return reply(401, { error: { code: 'UNAUTHENTICATED' } });
  });
}

beforeEach(() => {
  // jsdom has no scrollIntoView; the sign-in page scrolls a refused field into view after a failed step.
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.clear();
  fetchMock.mockReset();
  resetAccountsAvailableCache();
  mockFetch(true);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('an account is optional', () => {
  it('does NOT redirect a signed-out visitor away from /account — it offers the way in', async () => {
    renderAt('/account');
    await waitFor(() => expect(screen.getByRole('link', { name: 'Sign in' })).toBeTruthy());
    // Still on /account. A redirect would have rendered the catalog stub instead.
    expect(screen.queryByText('the catalog')).toBeNull();
  });

  it('says plainly that ordering never needs an account', async () => {
    renderAt('/account/sign-in');
    await waitFor(() =>
      expect(
        screen.getByText('You can always order without an account. Nothing here is required to buy anything.'),
      ).toBeTruthy(),
    );
  });
});

describe('a background request cannot take another request\'s reply (the 2026-12-08 flake)', () => {
  it('the code screen still appears when other requests land between the answer being set and the click', async () => {
    const user = userEvent.setup();
    renderAt('/account/sign-in');
    await waitFor(() => expect(screen.getByLabelText('Mobile number')).toBeTruthy());
    answer('/account/otp/request', reply(202, { status: 'sent' }));
    // What a lazily loaded component (or any future background fetch) does at an unpredictable moment.
    await fetch('http://api.test/settings/public');
    await fetch('http://api.test/account/me');
    await user.type(screen.getByLabelText('Mobile number'), '01012345678');
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));
    await waitFor(() => expect(screen.getByLabelText('6-digit code')).toBeTruthy());
  });

  it('nothing in this file queues a reply by order', () => {
    const source = readFileSync(fileURLToPath(import.meta.url), 'utf-8');
    const queued = ['mockResolvedValue', 'mockReturnValue', 'mockImplementation'].map((name) => `${name}Once(`);
    for (const call of queued) expect(source.split(call).length - 1, call).toBe(0);
  });
});

describe('sign-in has no password', () => {
  it('asks for a phone number and offers no password field at any step', async () => {
    const user = userEvent.setup();
    renderAt('/account/sign-in');
    await waitFor(() => expect(screen.getByLabelText('Mobile number')).toBeTruthy());
    expect(document.querySelector('input[type="password"]')).toBeNull();

    // Step two: the code screen. /account/otp/request answers 202 with a contentless body.
    answer('/account/otp/request', reply(202, { status: 'sent' }));
    await user.type(screen.getByLabelText('Mobile number'), '01012345678');
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));

    await waitFor(() => expect(screen.getByLabelText('6-digit code')).toBeTruthy());
    expect(document.querySelector('input[type="password"]')).toBeNull();
    // The number is echoed back inside a <bdi> so Arabic cannot absorb its digits into the
    // surrounding run — the same bidi trap the box-builder pill hit.
    expect(document.querySelector('bdi')?.textContent).toBe('01012345678');
  });

  it('never sends the code in the sign-in request, and never stores a token', async () => {
    const user = userEvent.setup();
    renderAt('/account/sign-in');
    await waitFor(() => expect(screen.getByLabelText('Mobile number')).toBeTruthy());

    answer('/account/otp/request', reply(202, { status: 'sent' }));
    await user.type(screen.getByLabelText('Mobile number'), '01012345678');
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));
    await waitFor(() => expect(screen.getByLabelText('6-digit code')).toBeTruthy());

    answer('/account/otp/verify', reply(200, { accountId: 'a', phone: '01012345678', displayName: null, locale: 'en' }));
    answer('/account/me', reply(200, { accountId: 'a', phone: '01012345678', displayName: null, locale: 'en', defaultAddress: null, addressCount: 0 }));
    await user.type(screen.getByLabelText('6-digit code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/account/otp/verify'))).toBe(true));
    // Every account call carries the cookie and nothing else. A browser must never hold the token
    // in JavaScript — that is the whole reason the cookie is HttpOnly.
    const accountCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes('/account/'));
    expect(accountCalls.length).toBeGreaterThan(0);
    for (const [, init] of accountCalls) {
      expect((init as RequestInit | undefined)?.credentials).toBe('include');
      const headers = ((init as RequestInit | undefined)?.headers ?? {}) as Record<string, string>;
      expect(headers.authorization ?? headers.Authorization).toBeUndefined();
    }
    // Nothing session-shaped is written to browser storage. Other stores (the cart, the language,
    // the cosmetic team pick, the abuse-limiting device id) legitimately use it; none of them is a
    // credential, and this asserts the property rather than an exact key list that would rot.
    for (const key of Object.keys(window.localStorage)) {
      expect(key, `${key} looks like a credential in localStorage`).not.toMatch(/token|session|auth/i);
      expect(window.localStorage.getItem(key) ?? '').not.toMatch(/token|session/i);
    }
  });
});

// Sign-in is HIDDEN ENTIRELY while the API has no way to deliver a one-time code. Before this, the
// page took a phone number, the API answered 202, and the code went to a server log — the customer
// was left waiting for a message nobody sent, with no error to act on.
//
// The guest must be untouched by it: these two pages are the ONLY thing that hides.
describe('sign-in is hidden while a code cannot be delivered', () => {
  beforeEach(() => {
    resetAccountsAvailableCache();
    mockFetch(false);
  });

  it('offers no phone form on /account/sign-in — a 404, not a dead end', async () => {
    renderAt('/account/sign-in');
    await waitFor(() => expect(screen.getByText('Page not found')).toBeTruthy());
    expect(screen.queryByLabelText('Mobile number')).toBeNull();
  });

  it('offers no way in from /account either, and still never redirects', async () => {
    renderAt('/account');
    await waitFor(() => expect(screen.getByText('Page not found')).toBeTruthy());
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
    // Still no wall: nothing bounced the visitor to the catalog or anywhere else.
    expect(screen.queryByText('the catalog')).toBeNull();
  });
});

// THE SILENT FAILURE, VISIBLE HALF (2026-10-05). When the provider refuses the message the API answers
// 502 OTP_SEND_FAILED (and reports it — apps/api accounts/__tests__/otpDelivery.test.ts). The page must
// say so and STAY on the phone step: moving to the code screen is exactly how it used to look like a
// code was on its way.
describe('a code that could not be sent', () => {
  it('shows an error and never moves to the code screen', async () => {
    const user = userEvent.setup();
    renderAt('/account/sign-in');
    await waitFor(() => expect(screen.getByLabelText('Mobile number')).toBeTruthy());

    answer('/account/otp/request', reply(502, { error: { code: 'OTP_SEND_FAILED', message: 'We could not send your code.' } }));
    await user.type(screen.getByLabelText('Mobile number'), '01012345678');
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));

    await waitFor(() => expect(screen.getByText(en['account.errors.sendUnavailable'])).toBeTruthy());
    expect(screen.queryByLabelText('6-digit code')).toBeNull();
    expect(screen.getByLabelText('Mobile number')).toBeTruthy();
  });

  // Owner, 2026-10-05: three distinct failures, bilingual — "never tell someone to check their connection when Meta
  // refused". Only a request that never reached FOKAK mentions the connection.
  const fail = (reason?: string) =>
    new AccountApiError(502, 'x', { error: { code: 'OTP_SEND_FAILED', ...(reason ? { details: { reason } } : {}) } });
  it.each([
    ['our setup', fail('MISCONFIGURED'), 'account.errors.sendMisconfigured'],
    ['Meta refused', fail('REFUSED'), 'account.errors.sendRefused'],
    ['Meta not answering', fail('UNREACHABLE'), 'account.errors.sendUnavailable'],
    ['the customer’s own connection', new TypeError('Failed to fetch'), 'account.errors.sendNetwork'],
  ] as const)('%s gets its own message', (_case, error, key) => {
    expect(sendFailureKey(error)).toBe(key);
  });

  it('only the network message mentions the connection — in both languages', () => {
    const e = en as Record<string, string>;
    const a = ar as Record<string, string>;
    for (const key of ['account.errors.sendMisconfigured', 'account.errors.sendRefused', 'account.errors.sendUnavailable']) {
      expect(e[key], key).not.toMatch(/check your (internet )?connection/i);
      expect(a[key], key).not.toMatch(/اتأكد من النت/);
    }
    expect(e['account.errors.sendNetwork']).toMatch(/connection/);
    expect(a['account.errors.sendNetwork']).toMatch(/النت/);
    expect(new Set(['sendNetwork', 'sendRefused', 'sendMisconfigured', 'sendUnavailable'].map((k) => e[`account.errors.${k}`])).size).toBe(4);
    // Owner, 2026-10-06: every failure the customer cannot fix offers ordering without an account — in both languages.
    for (const key of ['account.errors.sendRefused', 'account.errors.sendMisconfigured', 'account.errors.sendUnavailable']) {
      expect(e[key], key).toMatch(/as a guest/);
      expect(a[key], key).toMatch(/من غير (ما تعمل )?حساب/);
    }
  });
});

// The language on screen reaches the code request, which picks the WhatsApp template's language (2026-10-05).
describe('the code request carries the page’s language', () => {
  it.each(['en', 'ar'] as const)('%s', async (lang) => {
    window.localStorage.setItem('fokak.language', lang);
    const user = userEvent.setup();
    renderAt('/account/sign-in');
    const strings = (lang === 'ar' ? ar : en) as Record<string, string>;
    const input = await screen.findByLabelText(strings['account.signIn.phoneLabel']!);
    answer('/account/otp/request', reply(202, { status: 'sent' }));
    await user.type(input, '01012345678');
    await user.click(screen.getByRole('button', { name: strings['account.signIn.sendCode'] }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/account/otp/request'))).toBe(true));
    const [, init] = fetchMock.mock.calls.find(([url]) => String(url).includes('/account/otp/request'))!;
    expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({ phone: '01012345678', locale: lang });

    // And the verify step carries it too, so the account is saved in that language (review #3).
    await waitFor(() => expect(screen.getByLabelText(strings['account.code.label']!)).toBeTruthy());
    answer('/account/otp/verify', reply(401, { error: { code: 'OTP_INVALID' } }));
    await user.type(screen.getByLabelText(strings['account.code.label']!), '123456');
    await user.click(screen.getByRole('button', { name: strings['account.code.submit'] }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/account/otp/verify'))).toBe(true));
    const [, verifyInit] = fetchMock.mock.calls.find(([url]) => String(url).includes('/account/otp/verify'))!;
    expect(JSON.parse(String((verifyInit as RequestInit).body))).toMatchObject({ locale: lang });
  });
});
