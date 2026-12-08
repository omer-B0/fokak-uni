import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet } from '../../../lib/apiClient';
import { buddyCast, primaryCast } from '../../../lib/mascotCast';
import { resetTeamScoreCache } from '../../../lib/useTeamScore';
import { resetBoxSizesCache } from '../../../lib/useBoxEntry';
import { resetAccountsAvailableCache } from '../../../lib/useAccountsAvailable';
import { CustomerAuthProvider } from '../../../stores/customerAuth';
import { TeamProvider } from '../../../stores/team';
import MascotBuddy from '../MascotBuddy';

vi.mock('../../../lib/apiClient', () => ({ apiGet: vi.fn() }));
vi.mock('../../../lib/accountApiClient', () => ({
  accountApiGet: vi.fn(() => Promise.reject(new Error('signed out'))),
  accountApiPost: vi.fn(),
  setAccountUnauthorizedHandler: vi.fn(),
}));

function renderBuddy(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LanguageProvider>
        <CustomerAuthProvider>
          <TeamProvider>
            <MascotBuddy />
          </TeamProvider>
        </CustomerAuthProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}

const SCORE = { cookieUnits: 30, brownieUnits: 12, hasEnoughData: true, leadingTeam: 'cookie' };
const PRICED_BOXES = { items: [{ id: 'b4', basePriceMinor: 20000, capacity: 4 }] };
// Sign-in is only in the menu while the API can actually deliver a one-time code
// (lib/useAccountsAvailable.ts, GET /settings/public's `accountsAvailable`).
const SETTINGS = { accountsAvailable: true };

// The buddy asks three things: the score, whether a box is for sale (its Build a Box item), and
// whether sign-in may be offered at all.
function serve(score: unknown, boxes: unknown = PRICED_BOXES, settings: unknown = SETTINGS) {
  vi.mocked(apiGet).mockImplementation((path: string) =>
    Promise.resolve(path === '/boxes' ? boxes : path === '/settings/public' ? settings : score) as never,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  resetTeamScoreCache();
  resetBoxSizesCache();
  resetAccountsAvailableCache();
});
afterEach(() => vi.mocked(apiGet).mockReset());

describe('the score is visible before you open anything', () => {
  // The ONE score display (2026-09-28): the header chip was removed, so the buddy is it at every width.
  it('the buddy carries the live counts, closed', async () => {
    serve(SCORE);
    renderBuddy();
    const buddy = await screen.findByRole('button', { name: /Open menu/ });
    await waitFor(() => {
      expect(buddy).toHaveTextContent('30');
      expect(buddy).toHaveTextContent('12');
      expect(buddy).toHaveAttribute('aria-expanded', 'false');
    });
  });

  it('shows an em dash rather than a zero while the score has not arrived', async () => {
    vi.mocked(apiGet).mockReturnValue(new Promise(() => {}));
    renderBuddy();
    const buddy = await screen.findByRole('button', { name: /Open menu/ });
    expect(buddy).toHaveTextContent('—');
    expect(buddy).not.toHaveTextContent('0');
  });

  it('fetches the score ONCE for the buddy and the buddy\'s scoreboard together', async () => {
    serve(SCORE);
    const user = userEvent.setup();
    renderBuddy();
    await user.click(await screen.findByRole('button', { name: /Open menu/ }));
    await user.click(within(screen.getByRole('region')).getByRole('button', { name: /The score so far/ }));
    await screen.findByText('Team Cookie is in the lead');
    expect(vi.mocked(apiGet).mock.calls.filter(([p]) => p === '/orders/team-score')).toHaveLength(1);
  });
});

describe('the mascot buddy', () => {
  it('opens a menu when poked: the score, sign in, Build a Box, Track Order, the menu', async () => {
    serve(SCORE);
    const user = userEvent.setup();
    renderBuddy();
    const buddy = await screen.findByRole('button', { name: /Open menu/ });
    await user.click(buddy);
    expect(buddy).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('region');
    expect(within(menu).getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/account/sign-in');
    expect((await within(menu).findByRole('link', { name: 'Build a Box' })).getAttribute('href')).toBe('/build-a-box');
    expect(within(menu).getByRole('link', { name: 'Track Order' }).getAttribute('href')).toBe('/orders/lookup');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('region')).not.toBeInTheDocument());
  });

  it('offers Build a Box only while a box size is priced', async () => {
    serve(SCORE, { items: [{ id: 'b4', basePriceMinor: 0, capacity: 4 }, { id: 'b8', basePriceMinor: 0, capacity: 8 }] });
    const user = userEvent.setup();
    renderBuddy();
    await user.click(await screen.findByRole('button', { name: /Open menu/ }));
    const menu = screen.getByRole('region');
    await waitFor(() => expect(vi.mocked(apiGet).mock.calls.some(([p]) => p === '/boxes')).toBe(true));
    expect(within(menu).getByRole('link', { name: 'Track Order' })).toBeInTheDocument();
    expect(within(menu).queryByRole('link', { name: 'Build a Box' })).not.toBeInTheDocument();
  });

  it('keeps the cosmetic team pick reachable, through the buddy\'s scoreboard', async () => {
    serve({ cookieUnits: 5, brownieUnits: 2, hasEnoughData: false, leadingTeam: null });
    const user = userEvent.setup();
    renderBuddy();
    await user.click(await screen.findByRole('button', { name: /Open menu/ }));
    await user.click(within(screen.getByRole('region')).getByRole('button', { name: /The score so far/ }));
    const pick = await screen.findByRole('button', { name: 'Team Cookie' });
    await user.click(pick);
    expect(pick).toHaveAttribute('aria-pressed', 'true');
  });

  it('is the OTHER character from the page\'s own, so both live on every page', async () => {
    serve(SCORE);
    const { container } = renderBuddy('/about');
    await screen.findByRole('button', { name: /Open menu/ });
    expect(primaryCast('/about')).toBe('brownie');
    expect(container.querySelector('[data-buddy]')?.getAttribute('data-buddy')).toBe('cookie');
  });
});

describe('the cast is deterministic and alternates', () => {
  it('gives the same answer every time, and uses both characters across the site', () => {
    const pages = ['/', '/about', '/contact', '/build-a-box', '/cart', '/orders/lookup', '/account', '/products/x'];
    for (const p of pages) expect(primaryCast(p)).toBe(primaryCast(p));
    const cast = pages.map(primaryCast);
    expect(cast).toContain('cookie');
    expect(cast).toContain('brownie');
    for (const p of pages) expect(buddyCast(p)).not.toBe(primaryCast(p));
  });
});
