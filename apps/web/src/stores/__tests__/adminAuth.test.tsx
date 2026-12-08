import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApiGet } from '../../lib/adminApiClient';
import { AdminAuthProvider, useAdminAuth } from '../adminAuth';

function StatusProbe() {
  const { state } = useAdminAuth();
  return <div>status:{state.status}</div>;
}

describe('AdminAuthProvider — a session expiring or being revoked mid-use', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('flips shared state to unauthenticated the moment ANY admin API call gets a 401 — not just the initial GET /admin/me', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'admin-1', name: 'Test Admin', email: 'a@fokak.com', role: 'STAFF' }), {
        status: 200,
      }),
    );

    render(
      <AdminAuthProvider>
        <StatusProbe />
      </AdminAuthProvider>,
    );

    await waitFor(() => expect(screen.getByText('status:authenticated')).toBeInTheDocument());

    // Some unrelated admin page's request discovers the session is gone —
    // not a fresh /admin/me call, since nothing polls that on its own.
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED' } }), { status: 401 }),
    );
    await expect(adminApiGet('/admin/orders')).rejects.toThrow();

    await waitFor(() => expect(screen.getByText('status:unauthenticated')).toBeInTheDocument());
  });

  it('a successful (non-401) admin API call never flips an authenticated session to unauthenticated', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'admin-1', name: 'Test Admin', email: 'a@fokak.com', role: 'STAFF' }), {
        status: 200,
      }),
    );

    render(
      <AdminAuthProvider>
        <StatusProbe />
      </AdminAuthProvider>,
    );
    await waitFor(() => expect(screen.getByText('status:authenticated')).toBeInTheDocument());

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    await adminApiGet('/admin/orders');

    expect(screen.getByText('status:authenticated')).toBeInTheDocument();
  });
});
