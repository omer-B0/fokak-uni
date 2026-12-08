import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { staffApiGet } from '../../lib/staffApiClient';
import { StaffAuthProvider, useStaffAuth } from '../staffAuth';

function StatusProbe() {
  const { state } = useStaffAuth();
  return <div>status:{state.status}</div>;
}

describe('StaffAuthProvider — a session expiring mid-shift', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('flips shared state to unauthenticated the moment ANY staff API call gets a 401 — not just the initial GET /staff/me', async () => {
    // Initial mount: a valid session (e.g. hour 1 of a 16-hour shift).
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'staff-1', name: 'Test Staff', role: 'BOOTH_STAFF' }), { status: 200 }),
    );

    render(
      <StaffAuthProvider>
        <StatusProbe />
      </StaffAuthProvider>,
    );

    await waitFor(() => expect(screen.getByText('status:authenticated')).toBeInTheDocument());

    // Hour 16: the session has since expired server-side. Some unrelated
    // staff API call (ringing a sale, checking stock, closing the till —
    // anything) is what actually discovers this, not a fresh /staff/me
    // call — the whole point is nothing polls /staff/me on its own.
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED' } }), { status: 401 }),
    );
    await expect(staffApiGet('/pos/stock?locationId=some-booth')).rejects.toThrow();

    // The shared auth state must flip on its own — PosGate (elsewhere in
    // the tree) reacts to this and redirects to /pos/login without any
    // page-specific error handling.
    await waitFor(() => expect(screen.getByText('status:unauthenticated')).toBeInTheDocument());
  });

  it('a successful (non-401) staff API call never flips an authenticated session to unauthenticated', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'staff-1', name: 'Test Staff', role: 'BOOTH_STAFF' }), { status: 200 }),
    );

    render(
      <StaffAuthProvider>
        <StatusProbe />
      </StaffAuthProvider>,
    );
    await waitFor(() => expect(screen.getByText('status:authenticated')).toBeInTheDocument());

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    await staffApiGet('/pos/stock?locationId=some-booth');

    expect(screen.getByText('status:authenticated')).toBeInTheDocument();
  });
});
