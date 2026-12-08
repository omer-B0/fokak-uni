import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { useAdminAuth } from '../../../stores/adminAuth';
import AdminLayout from '../AdminLayout';

// ANYTHING THAT CHANGES WHAT A CUSTOMER IS CHARGED IS OWNER-ONLY (owner, 2026-12-06; on main 2026-12-08). Shipping Zones
// (the delivery fee and the pin areas) is hidden from STAFF; the API refuses it too (shipping/__tests__). Operational
// pages stay with staff.
vi.mock('../../../stores/adminAuth', () => ({ useAdminAuth: vi.fn() }));

function sidebarFor(role: 'OWNER' | 'STAFF') {
  vi.mocked(useAdminAuth).mockReturnValue({
    state: { status: 'authenticated', admin: { id: 'a', name: 'A', email: 'a@fokak.com', role } },
    refresh: vi.fn(),
    logout: vi.fn(),
  } as never);
  return render(
    <MemoryRouter>
      <AdminLayout>
        <div />
      </AdminLayout>
    </MemoryRouter>,
  );
}

describe('Shipping Zones is an owner-only sidebar link', () => {
  it('an OWNER sees Shipping Zones', () => {
    sidebarFor('OWNER');
    expect(screen.getByRole('link', { name: 'Shipping Zones' }).getAttribute('href')).toBe('/admin/shipping-zones');
  });

  it('a STAFF admin does not, and keeps the operational pages', () => {
    sidebarFor('STAFF');
    expect(screen.queryByRole('link', { name: 'Shipping Zones' })).toBeNull();
    for (const name of ['Orders', 'Record Sale', 'Inventory']) expect(screen.getByRole('link', { name })).toBeTruthy();
  });
});
