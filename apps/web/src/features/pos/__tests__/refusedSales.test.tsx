import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreatePosSaleRequest } from '@fokak/shared';
import { LanguageProvider } from '../../../i18n/provider';
import { enqueueSale, listRefusedSales, syncQueuedSales } from '../../../lib/posQueue';
import { PosSessionProvider } from '../../../stores/posSession';
import { StaffAuthProvider } from '../../../stores/staffAuth';
import PosCloseSessionPage from '../PosCloseSessionPage';
import PosLayout from '../PosLayout';
import PosRefusedSalesPage from '../PosRefusedSalesPage';

// A sale the server refuses on sync used to be dropped from the device with no record and no warning
// (2026-09-29). These pin what booth staff see instead: a banner on every POS screen, a page that says what
// was refused, why, and what it means for the money, and a till that can't be closed over its own queued sales.

const CLOSED_TILL = '11111111-1111-1111-1111-111111111111';
const OPEN_TILL = { id: 'session-open', locationId: 'loc-1', status: 'OPEN' as const, openingFloatMinor: 5000, closingCountedMinor: null, expectedCashMinor: null, varianceMinor: null, note: null, openedAt: '2026-09-29T08:00:00.000Z', closedAt: null };
const VARIANT = '22222222-2222-2222-2222-222222222222';

function sale(idempotencyKey: string, cashSessionId = CLOSED_TILL): CreatePosSaleRequest {
  return {
    idempotencyKey,
    cashSessionId,
    locale: 'en',
    paymentMethod: 'CASH',
    items: [{ flavorVariantId: VARIANT, quantity: 2, unitPriceMinor: 4500 }],
    localReceiptNumber: 'LR-TEST',
    soldAt: '2026-09-29T12:00:00.000Z',
  };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('refused booth sales — kept, shown, recoverable', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let salesResponse: () => Response;
  let salesPosted: CreatePosSaleRequest[];

  beforeEach(() => {
    window.localStorage.setItem('fokak_pos_location_id', 'loc-1');
    salesPosted = [];
    salesResponse = () => json({ error: { code: 'CASH_SESSION_CLOSED', message: 'closed' } }, 409);
    fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/staff/me')) return json({ id: 'staff-1', name: 'Mona' });
      if (url.includes('/pos/cash-sessions/current')) return json({ session: OPEN_TILL });
      if (url.endsWith('/pos/sales')) {
        salesPosted.push(JSON.parse(init!.body as string));
        return salesResponse();
      }
      return json({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  async function refuseOne(key: string) {
    enqueueSale(sale(key), { [VARIANT]: { nameEn: 'Ya Sater — 60g', nameAr: 'يا ساتر — 60g' } });
    await syncQueuedSales();
    expect(listRefusedSales()).toHaveLength(1);
  }

  function renderPos(path: string) {
    return render(
      <LanguageProvider>
        <MemoryRouter initialEntries={[path]}>
          <StaffAuthProvider>
            <PosSessionProvider>
              <Routes>
                <Route path="/pos" element={<PosLayout />}>
                  <Route path="sale" element={<p>sale screen</p>} />
                  <Route path="refused" element={<PosRefusedSalesPage />} />
                  <Route path="close-session" element={<PosCloseSessionPage />} />
                </Route>
              </Routes>
            </PosSessionProvider>
          </StaffAuthProvider>
        </MemoryRouter>
      </LanguageProvider>,
    );
  }

  it('every POS screen shows a banner for a refused sale, linking to the review page', async () => {
    await refuseOne('sale-a');
    renderPos('/pos/sale');

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(/1 sale\(s\) NOT recorded/);
    expect(banner).toHaveAttribute('href', '/pos/refused');
  });

  it('the review page says what was sold, why it was refused and what it means for the cash', async () => {
    await refuseOne('sale-b');
    renderPos('/pos/refused');

    const card = await screen.findByText(/2 × Ya Sater — 60g/);
    const entry = card.closest('[data-refused-sale]') as HTMLElement;
    expect(within(entry).getByText(/closed before the sale reached the server/)).toBeInTheDocument();
    expect(within(entry).getByText(/money should be in the drawer/)).toBeInTheDocument();
    expect(within(entry).getByText(/LR-TEST/)).toBeInTheDocument();
  });

  it('"Record it in the open till" re-sends the same sale on the open till and it leaves the list once accepted', async () => {
    const user = userEvent.setup();
    await refuseOne('sale-c');
    renderPos('/pos/refused');

    salesResponse = () => json({ order: { id: 'o1' }, stockWarning: false }, 201);
    await user.click(await screen.findByRole('button', { name: /record it in the open till/i }));

    await waitFor(() => expect(screen.getByText(/no refused sales waiting/i)).toBeInTheDocument());
    expect(salesPosted.at(-1)).toEqual({ ...sale('sale-c'), cashSessionId: OPEN_TILL.id });
    expect(listRefusedSales()).toEqual([]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('"Mark handled" needs a note, keeps the sale on the page, and clears the banner', async () => {
    const user = userEvent.setup();
    await refuseOne('sale-d');
    renderPos('/pos/refused');

    await user.click(await screen.findByRole('button', { name: /mark handled/i }));
    const save = screen.getByRole('button', { name: /^save$/i });
    expect(save).toBeDisabled();
    await user.type(screen.getByLabelText(/what happened to it/i), 'Entered by hand in the admin');
    await user.click(save);

    expect(await screen.findByText(/Handled: Entered by hand in the admin/)).toBeInTheDocument();
    expect(screen.getByText(/2 × Ya Sater — 60g/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(listRefusedSales()).toHaveLength(1);
  });

  it('a till cannot be closed while its own sales are still queued on this device', async () => {
    const user = userEvent.setup();
    // Offline: every sale POST fails before reaching the server.
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/staff/me')) return json({ id: 'staff-1', name: 'Mona' });
      if (url.includes('/pos/cash-sessions/current')) return json({ session: OPEN_TILL });
      throw new TypeError('Failed to fetch');
    });
    enqueueSale(sale('sale-e', OPEN_TILL.id));
    renderPos('/pos/close-session');

    const blocked = await screen.findByText(/haven't reached the server yet/);
    await user.type(screen.getByLabelText(/counted cash/i), '50');
    expect(screen.getByRole('button', { name: /close till/i })).toBeDisabled();

    // Back online: "Sync now" pushes it through and the till can close.
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/staff/me')) return json({ id: 'staff-1', name: 'Mona' });
      if (url.includes('/pos/cash-sessions/current')) return json({ session: OPEN_TILL });
      return json({ order: { id: 'o2' }, stockWarning: false }, 201);
    });
    await user.click(within(blocked.closest('[data-close-blocked]') as HTMLElement).getByRole('button', { name: /sync now/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /close till/i })).not.toBeDisabled());
  });
});
