import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApiGet, adminApiPatch, adminApiPost } from '../../../lib/adminApiClient';
import { AdminConfirmProvider } from '../../../components/admin/ConfirmDialog';
import { AdminToastProvider } from '../../../components/admin/Toast';
import { useAdminAuth } from '../../../stores/adminAuth';
import AdminLayout from '../AdminLayout';
import UsersPage from '../UsersPage';

// ADMIN → USERS (owner, 2026-11-06): the page and its sidebar link are for an OWNER only (the API is the real guard).

vi.mock('../../../lib/adminApiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/adminApiClient')>('../../../lib/adminApiClient');
  return { ...actual, adminApiGet: vi.fn(), adminApiPost: vi.fn(), adminApiPatch: vi.fn() };
});
vi.mock('../../../stores/adminAuth', () => ({ useAdminAuth: vi.fn() }));

const OWNER = { id: '00000000-0000-4000-8000-000000000001', name: 'Omar', email: 'omar@fokak.com', role: 'OWNER' as const };
const STAFF_ADMIN = { id: '00000000-0000-4000-8000-000000000002', name: 'Sara', email: 'sara@fokak.com', role: 'STAFF' as const };

function signedInAs(admin: typeof OWNER | typeof STAFF_ADMIN) {
  vi.mocked(useAdminAuth).mockReturnValue({
    state: { status: 'authenticated', admin },
    refresh: vi.fn(),
    logout: vi.fn(),
  } as never);
}

function renderPage() {
  return render(
    <MemoryRouter>
      <AdminToastProvider>
        <AdminConfirmProvider>
          <UsersPage />
        </AdminConfirmProvider>
      </AdminToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(adminApiGet).mockReset();
  vi.mocked(adminApiPost).mockReset();
  vi.mocked(adminApiPatch).mockReset();
  vi.mocked(adminApiGet).mockResolvedValue({
    items: [
      { ...OWNER, isActive: true, createdAt: '2026-09-01T10:00:00.000Z' },
      { ...STAFF_ADMIN, isActive: true, createdAt: '2026-11-06T10:00:00.000Z' },
    ],
  } as never);
});

describe('Admin → Users', () => {
  it('the sidebar shows Users under Settings to an OWNER, and not to a STAFF admin', () => {
    signedInAs(OWNER);
    const { unmount } = render(
      <MemoryRouter>
        <AdminLayout>
          <div />
        </AdminLayout>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Users' }).getAttribute('href')).toBe('/admin/users');
    unmount();

    signedInAs(STAFF_ADMIN);
    render(
      <MemoryRouter>
        <AdminLayout>
          <div />
        </AdminLayout>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link', { name: 'Users' })).toBeNull();
  });

  it('a STAFF admin opening the URL sees a refusal and the page asks the API for nothing', () => {
    signedInAs(STAFF_ADMIN);
    renderPage();
    expect(screen.getByText('Only an owner can manage admin users.')).toBeTruthy();
    expect(adminApiGet).not.toHaveBeenCalled();
  });

  it('lists admins; the owner cannot deactivate their own row; deactivating another asks first', async () => {
    signedInAs(OWNER);
    vi.mocked(adminApiPatch).mockResolvedValue({} as never);
    renderPage();
    const ownRow = (await screen.findByText('omar@fokak.com')).closest('tr')!;
    expect(within(ownRow).getByText("Can't deactivate yourself")).toBeTruthy();
    expect(within(ownRow).queryByRole('button')).toBeNull();

    const staffRow = screen.getByText('sara@fokak.com').closest('tr')!;
    await userEvent.click(within(staffRow).getByRole('button', { name: 'Deactivate' }));
    expect(adminApiPatch).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(adminApiPatch).toHaveBeenCalledWith(`/admin/users/${STAFF_ADMIN.id}`, { isActive: false }));
  });

  it('creates an admin with name, email, password and role', async () => {
    signedInAs(OWNER);
    vi.mocked(adminApiPost).mockResolvedValue({} as never);
    renderPage();
    await screen.findByText('omar@fokak.com');
    await userEvent.type(screen.getByLabelText('Name'), 'New Person');
    await userEvent.type(screen.getByLabelText('Email'), 'new@fokak.com');
    await userEvent.type(screen.getByLabelText(/Password/), 'a-long-enough-password');
    await userEvent.selectOptions(screen.getByLabelText('Role'), 'OWNER');
    await userEvent.click(screen.getByRole('button', { name: 'Add admin' }));
    await waitFor(() =>
      expect(adminApiPost).toHaveBeenCalledWith('/admin/users', {
        name: 'New Person',
        email: 'new@fokak.com',
        password: 'a-long-enough-password',
        role: 'OWNER',
      }),
    );
  });
});
