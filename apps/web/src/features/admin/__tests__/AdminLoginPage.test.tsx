import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminAuthProvider } from '../../../stores/adminAuth';
import AdminLoginPage from '../AdminLoginPage';

function renderLoginPage() {
  return render(
    <MemoryRouter>
      <AdminAuthProvider>
        <AdminLoginPage />
      </AdminAuthProvider>
    </MemoryRouter>,
  );
}

async function submitLogin() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email'), 'admin@fokak.com');
  await user.type(screen.getByLabelText('Password'), 'wrong-or-irrelevant');
  await user.click(screen.getByRole('button', { name: /sign in/i }));
}

describe('AdminLoginPage — distinguishing a real rejection from a network failure', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    // The initial GET /admin/me from AdminAuthProvider's mount — always
    // unauthenticated so the login form actually renders.
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED' } }), { status: 401 }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows "Invalid email or password" for an actual 401 rejection', async () => {
    renderLoginPage();
    await waitFor(() => expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument());

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'INVALID_CREDENTIALS' } }), { status: 401 }),
    );
    await submitLogin();

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Invalid email or password.'));
  });

  it('shows a connection error — NOT "Invalid email or password" — when the request never reaches the server', async () => {
    renderLoginPage();
    await waitFor(() => expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument());

    // fetch() itself throws — no response at all (offline, DNS failure).
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await submitLogin();

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Could not connect. Please check your connection and try again.'),
    );
    expect(screen.queryByText('Invalid email or password.')).not.toBeInTheDocument();
  });

  it('shows a rate-limit message for a 429', async () => {
    renderLoginPage();
    await waitFor(() => expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument());

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'RATE_LIMITED' } }), { status: 429 }),
    );
    await submitLogin();

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Too many attempts. Please wait and try again.'),
    );
  });
});
