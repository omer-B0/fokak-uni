import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { StaffAuthProvider } from '../../../stores/staffAuth';
import PosIndexRedirect from '../PosIndexRedirect';

function renderAtPosRoot() {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={['/pos']}>
        <StaffAuthProvider>
          <Routes>
            <Route path="/pos" element={<PosIndexRedirect />} />
            <Route path="/pos/login" element={<div>LOGIN SCREEN</div>} />
            <Route path="/pos/session" element={<div>SESSION SCREEN</div>} />
          </Routes>
        </StaffAuthProvider>
      </MemoryRouter>
    </LanguageProvider>,
  );
}

describe('PosIndexRedirect — the bare /pos blank-page bug', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('redirects to the login screen — not a blank page — when GET /staff/me returns 401', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED' } }), { status: 401 }),
    );

    const { container } = renderAtPosRoot();

    await waitFor(() => expect(screen.getByText('LOGIN SCREEN')).toBeInTheDocument());
    // Not just "eventually shows the login screen" — confirms nothing else
    // (a stale blank Outlet) is left rendered alongside it.
    expect(container.textContent).toBe('LOGIN SCREEN');
  });

  it('redirects to the session screen when a valid staff session already exists', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: 'staff-1', name: 'Test Staff', role: 'BOOTH_STAFF' }), { status: 200 }),
    );

    renderAtPosRoot();

    await waitFor(() => expect(screen.getByText('SESSION SCREEN')).toBeInTheDocument());
  });
});
