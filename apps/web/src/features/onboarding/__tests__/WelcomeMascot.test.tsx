import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { resetAccountsAvailableCache } from '../../../lib/useAccountsAvailable';
import { CustomerAuthProvider } from '../../../stores/customerAuth';
import WelcomeMascot from '../WelcomeMascot';

// A greeting is allowed to exist only because it is never a wall. These pin the parts that make
// that true — the ones that would be easy to "improve" into a modal.

const fetchMock = vi.fn();

// The greeting's one action is "sign in", so it only comes up while the API can actually deliver a
// one-time code (lib/useAccountsAvailable.ts, GET /settings/public's `accountsAvailable`). Every case
// here is about the greeting WHEN IT IS OFFERED; the hidden state has its own case at the bottom.
const PUBLIC_SETTINGS = {
  storeOpen: true,
  storeClosedMessageEn: '',
  storeClosedMessageAr: '',
  storeHoursEn: null,
  storeHoursAr: null,
  whatsappNumber: null,
  minOrderMinor: null,
  instapayAvailable: true,
  accountsAvailable: true,
};

/** Answers /settings/public from PUBLIC_SETTINGS (overridden by `settings`) and everything else with `rest`. */
function serve(rest: unknown, settings: Partial<typeof PUBLIC_SETTINGS> = {}) {
  fetchMock.mockImplementation((url: string) =>
    Promise.resolve(
      String(url).includes('/settings/public')
        ? { ok: true, status: 200, json: async () => ({ ...PUBLIC_SETTINGS, ...settings }) }
        : rest,
    ),
  );
}

const SIGNED_OUT = { ok: false, status: 401, json: async () => ({ error: { code: 'UNAUTHENTICATED' } }) };

function renderGreeting() {
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <CustomerAuthProvider>
          <WelcomeMascot />
        </CustomerAuthProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  fetchMock.mockReset();
  resetAccountsAvailableCache();
  serve(SIGNED_OUT);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the first-visit greeting', () => {
  it('greets a signed-out first-time visitor', async () => {
    renderGreeting();
    await waitFor(() => expect(screen.getByText('Hey! First time here?')).toBeTruthy(), { timeout: 3000 });
  });

  it('is NOT a dialog and does NOT block the page', async () => {
    const { container } = renderGreeting();
    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy(), { timeout: 3000 });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // The wrapper lets every click and scroll through to the page behind it.
    expect(container.querySelector('[data-welcome]')?.className).toContain('pointer-events-none');
  });

  it('says plainly that an account is never needed to order', async () => {
    renderGreeting();
    await waitFor(() => expect(screen.getByText(/never need one to order/i)).toBeTruthy(), { timeout: 3000 });
  });

  it('is shown ONCE per visitor — dismissing it is permanent', async () => {
    const user = userEvent.setup();
    const first = renderGreeting();
    await waitFor(() => expect(screen.getByText('Hey! First time here?')).toBeTruthy(), { timeout: 3000 });
    await user.click(screen.getByRole('button', { name: 'Maybe later' }));
    // It shrinks back into its corner (a short animation) and is then gone.
    await waitFor(() => expect(screen.queryByText('Hey! First time here?')).toBeNull());
    first.unmount();

    renderGreeting();
    await new Promise((resolve) => setTimeout(resolve, 1600));
    expect(screen.queryByText('Hey! First time here?')).toBeNull();
  });

  it('marks the visitor as greeted when SHOWN, not when dismissed', async () => {
    renderGreeting();
    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy(), { timeout: 3000 });
    // Someone who wanders off without touching it has still been greeted; greeting them again on
    // the next page would be worse than not greeting them at all.
    expect(window.localStorage.getItem('fokak.welcomed')).toBe('1');
  });

  it('never greets someone who is already signed in', async () => {
    serve({
      ok: true,
      status: 200,
      json: async () => ({ accountId: 'a', phone: '01012345678', displayName: null, locale: 'en', defaultAddress: null, addressCount: 0 }),
    });
    renderGreeting();
    await new Promise((resolve) => setTimeout(resolve, 1600));
    expect(screen.queryByText('Hey! First time here?')).toBeNull();
  });

  it('has a small interaction: poking the character swaps it for the other team\'s mascot', async () => {
    const user = userEvent.setup();
    renderGreeting();
    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy(), { timeout: 3000 });
    // The button is named for the team it will switch TO.
    const first = screen.getByRole('button', { name: /Team (Cookie|Brownie)/ });
    const before = first.getAttribute('aria-label');
    await user.click(first);
    const after = screen.getByRole('button', { name: /Team (Cookie|Brownie)/ }).getAttribute('aria-label');
    expect(after).not.toBe(before);
    // Still a greeting, not a wall: poking does not dismiss it or open anything.
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is skippable with Escape as well as its buttons', async () => {
    const user = userEvent.setup();
    renderGreeting();
    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy(), { timeout: 3000 });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('tells the corner buddy to step aside while it is up, and to come back after', async () => {
    const user = userEvent.setup();
    const seen: boolean[] = [];
    const listener = (event: Event) => seen.push(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener('fokak-greeting', listener);
    renderGreeting();
    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy(), { timeout: 3000 });
    await user.click(screen.getByRole('button', { name: 'Maybe later' }));
    await waitFor(() => expect(seen).toEqual([true, false]));
    window.removeEventListener('fokak-greeting', listener);
  });

  // The greeting must not spend a visitor's one welcome on an offer that cannot be taken: while the
  // API has no way to deliver a one-time code, sign-in is hidden everywhere, so the greeting that
  // exists to offer it does not come up at all — and the visitor is NOT marked as welcomed.
  it('does not come up at all while sign-in cannot deliver a code, and keeps the welcome unspent', async () => {
    resetAccountsAvailableCache();
    serve(SIGNED_OUT, { accountsAvailable: false });
    renderGreeting();
    await new Promise((resolve) => setTimeout(resolve, 1600));
    expect(screen.queryByText('Hey! First time here?')).toBeNull();
    expect(window.localStorage.getItem('fokak.welcomed')).toBeNull();
  });
});
