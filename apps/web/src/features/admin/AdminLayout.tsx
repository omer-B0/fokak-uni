import type { ReactNode } from 'react';
import { Link, NavLink, Navigate, useNavigate } from 'react-router-dom';
import { useAdminAuth } from '../../stores/adminAuth';
import { LoadingState } from '../../components/admin/AdminUI';
import { AdminConfirmProvider } from '../../components/admin/ConfirmDialog';
import { AdminToastProvider } from '../../components/admin/Toast';

// Gates every /admin/* page except /admin/login: redirects to login while
// unauthenticated, shows a plain loading state while the initial
// GET /admin/me (driven by the cookie) is in flight.
export function RequireAdminAuth({ children }: { children: ReactNode }) {
  const { state } = useAdminAuth();

  if (state.status === 'loading') {
    return (
      <div className="p-8">
        <LoadingState />
      </div>
    );
  }
  if (state.status === 'unauthenticated') {
    return <Navigate to="/admin/login" replace />;
  }
  return <>{children}</>;
}

// ownerOnly: shown only to an OWNER (the API refuses STAFF on those routes anyway).
type NavItem = { to: string; label: string; end?: boolean; ownerOnly?: boolean };
type NavGroup = { title: string; items: NavItem[] };

// Grouped so the sidebar stays scannable as the panel grows — was a single
// flat row of 19 links before this. Each group mirrors a real area of the
// business, not just a folder of routes:
const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Shop',
    items: [
      { to: '/admin/orders', label: 'Orders' },
      // Existed as a route (features/admin/SalesNewPage.tsx) with no nav
      // link at all before this reorganisation — added here rather than
      // left unreachable now that the nav is being rebuilt from scratch.
      { to: '/admin/sales/new', label: 'Record Sale' },
      { to: '/admin/products', label: 'Products' },
      { to: '/admin/box-sizes', label: 'Box Sizes' },
      { to: '/admin/shipping-zones', label: 'Shipping Zones', ownerOnly: true },
    ],
  },
  {
    title: 'Finance',
    items: [
      // `end` — /admin/finance is a literal prefix of the three routes
      // below it, and without `end` this item would stay highlighted on
      // all of them too, alongside whichever one is actually active.
      { to: '/admin/finance', label: 'Dashboard', end: true },
      { to: '/admin/finance/funding', label: 'Funding' },
      { to: '/admin/finance/expenses', label: 'Expenses' },
      { to: '/admin/finance/reconciliation', label: 'Reconciliation' },
      { to: '/admin/finance/partners', label: 'Partners', ownerOnly: true },
      { to: '/admin/reports', label: 'Reports' },
    ],
  },
  {
    title: 'Costing',
    items: [
      { to: '/admin/ingredients', label: 'Ingredients' },
      { to: '/admin/suppliers', label: 'Suppliers' },
      { to: '/admin/recipes', label: 'Recipes' },
      { to: '/admin/pricing-calculator', label: 'Pricing Calculator' },
      { to: '/admin/break-even-calculator', label: 'Break-Even Calculator' },
    ],
  },
  {
    title: 'Operations',
    items: [
      { to: '/admin/staff', label: 'Staff' },
      { to: '/admin/inventory', label: 'Inventory' },
    ],
  },
];

const linkClassName = ({ isActive }: { isActive: boolean }) =>
  `block rounded-md px-2 py-1.5 text-sm ${isActive ? 'bg-fokak-navy font-semibold text-white' : 'text-gray-700 hover:bg-gray-100'}`;

function SidebarGroup({ title, items }: NavGroup) {
  return (
    <div>
      <p className="mb-1 px-2 text-xs font-semibold uppercase tracking-wide text-gray-400">{title}</p>
      <div className="space-y-0.5">
        {items.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={linkClassName}>
            {item.label}
          </NavLink>
        ))}
      </div>
    </div>
  );
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  const { state, logout } = useAdminAuth();
  const navigate = useNavigate();
  const admin = state.status === 'authenticated' ? state.admin : null;

  async function handleLogout() {
    await logout();
    navigate('/admin/login');
  }

  return (
    <AdminToastProvider>
      <AdminConfirmProvider>
        <div className="flex min-h-screen bg-gray-50 text-fokak-navy">
          <aside className="w-56 shrink-0 space-y-6 overflow-y-auto border-r border-gray-200 bg-white p-4">
            <Link to="/admin" className="block text-base font-semibold tracking-tight text-fokak-navy">
              FOKAK Admin
            </Link>
            <div className="space-y-5">
              <NavLink to="/admin" end className={linkClassName}>
                Dashboard
              </NavLink>
              {NAV_GROUPS.map((group) => (
                <SidebarGroup
                  key={group.title}
                  title={group.title}
                  items={group.items.filter((item) => !item.ownerOnly || admin?.role === 'OWNER')}
                />
              ))}
              {admin?.role === 'OWNER' && (
                <SidebarGroup
                  title="Settings"
                  items={[
                    { to: '/admin/settings', label: 'Settings' },
                    { to: '/admin/users', label: 'Users' },
                  ]}
                />
              )}
            </div>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex items-center justify-end gap-3 border-b border-gray-200 bg-white px-6 py-3 text-sm">
              {admin && (
                <span className="text-gray-600">
                  {admin.name} <span className="text-gray-400">({admin.role})</span>
                </span>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Log out
              </button>
            </header>
            <main className="flex-1 p-6">{children}</main>
          </div>
        </div>
      </AdminConfirmProvider>
    </AdminToastProvider>
  );
}
