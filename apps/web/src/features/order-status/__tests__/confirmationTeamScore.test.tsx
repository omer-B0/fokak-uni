import { render, screen, waitFor, within } from '@testing-library/react';
import type { OrderSummary, OrderTeam } from '@fokak/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../i18n/en.json';
import { LanguageProvider } from '../../../i18n/provider';
import { TeamProvider } from '../../../stores/team';
import OrderConfirmationPage from '../OrderConfirmationPage';

// Owner, 2026-10-06: "The animation goes entirely … Keep the score and show it in the order-confirmation animation that
// already exists on that page." No pop-up, no thrown cookie; the score sits inside the celebration hero.

const SCORE = { cookieUnits: 12, brownieUnits: 7, leadingTeam: 'cookie', hasEnoughData: true };

function order(teamBacked: OrderTeam | null): OrderSummary {
  return {
    id: '00000000-0000-0000-0000-000000000009',
    orderNumber: 'FOKAK-000099',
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
    teamBacked,
  } as unknown as OrderSummary;
}

const fetchMock = vi.fn();
beforeEach(() => {
  window.localStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) =>
    Promise.resolve(
      String(url).includes('/orders/team-score')
        ? { ok: true, status: 200, json: async () => SCORE }
        : { ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND' } }) },
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const renderFor = (teamBacked: OrderTeam | null) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: '/orders/confirmation', state: order(teamBacked) }]}>
      <LanguageProvider>
        <TeamProvider>
          <Routes>
            <Route path="/orders/confirmation" element={<OrderConfirmationPage />} />
          </Routes>
        </TeamProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );

describe('the team score on the order confirmation', () => {
  it('sits INSIDE the celebration hero, with no pop-up anywhere', async () => {
    renderFor('cookie');
    const heading = await screen.findByRole('heading', { level: 1, name: en['orderStatus.confirmationTitle'] });
    const hero = heading.closest('section')!;
    await waitFor(() => expect(within(hero).getByText(en['orderStatus.teamScore.title'])).toBeInTheDocument());
    expect(within(hero).getByText(en['orderStatus.teamBacked.cookie'])).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    // Shown once — not again further down the page.
    expect(screen.getAllByText(en['orderStatus.teamScore.title'])).toHaveLength(1);
  });

  it('says "You stayed out of it" ONLY for an order that backed neither side', async () => {
    renderFor(null);
    expect(await screen.findByText(en['orderStatus.teamBacked.none'])).toBeInTheDocument();
  });

  it('a mixed "both" order gets its own line, not the abstain one', async () => {
    renderFor('both');
    expect(await screen.findByText(en['orderStatus.teamBacked.both'])).toBeInTheDocument();
    expect(screen.queryByText(en['orderStatus.teamBacked.none'])).toBeNull();
  });
});
