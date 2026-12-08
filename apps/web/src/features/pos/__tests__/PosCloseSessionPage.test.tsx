import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { PosSessionProvider } from '../../../stores/posSession';
import PosCloseSessionPage from '../PosCloseSessionPage';

const OPEN_SESSION = {
  id: 'session-1',
  locationId: 'loc-1',
  status: 'OPEN' as const,
  openingFloatMinor: 5000,
  closingCountedMinor: null,
  expectedCashMinor: null,
  varianceMinor: null,
  note: null,
  openedAt: '2026-08-27T08:00:00.000Z',
  closedAt: null,
};

function renderPage() {
  return render(
    <LanguageProvider>
      <MemoryRouter>
        <PosSessionProvider>
          <PosCloseSessionPage />
        </PosSessionProvider>
      </MemoryRouter>
    </LanguageProvider>,
  );
}

describe('PosCloseSessionPage — a failed close must never be silent', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.localStorage.setItem('fokak_pos_location_id', 'loc-1');
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    // GET /pos/cash-sessions/current — the open session PosSessionProvider
    // loads on mount, needed before the close form itself renders.
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ session: OPEN_SESSION }), { status: 200 }));
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('shows a visible error and stays on the form — not the "till closed" screen — when the close request fails', async () => {
    const user = userEvent.setup();
    renderPage();

    const countedInput = await screen.findByLabelText(/counted cash/i);

    // The close itself fails (network drop, a 409, a 500 — any failure).
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await user.type(countedInput, '50');
    await user.click(screen.getByRole('button', { name: /close till/i }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/couldn't close the till/i));
    // Must NOT show the success screen — that would falsely imply the
    // close saved.
    expect(screen.queryByText(/till closed/i)).not.toBeInTheDocument();
    // The form is still usable — the button re-enabled.
    expect(screen.getByRole('button', { name: /close till/i })).not.toBeDisabled();
  });

  it('shows the success screen when the close actually succeeds', async () => {
    const user = userEvent.setup();
    renderPage();

    const countedInput = await screen.findByLabelText(/counted cash/i);

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ ...OPEN_SESSION, status: 'CLOSED', closingCountedMinor: 5000, expectedCashMinor: 5000, varianceMinor: 0 }),
        { status: 200 },
      ),
    );

    await user.type(countedInput, '50');
    await user.click(screen.getByRole('button', { name: /close till/i }));

    await waitFor(() => expect(screen.getByText(/till closed/i)).toBeInTheDocument());
  });
});
