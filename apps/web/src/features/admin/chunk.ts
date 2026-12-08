// THE ADMIN PANEL'S CHUNK ENTRY (2026-09-28). router.tsx loads every admin page and provider through this one
// module with React.lazy, so the whole panel is a separate chunk that a storefront visitor never downloads.
// Add a new admin page here AND reference it lazily in router.tsx — a static import from the storefront side
// would pull the page (and everything it imports) back into the main bundle.
export { default as AdminLoginPage } from './AdminLoginPage';
export { default as AdminDashboardPage } from './AdminDashboardPage';
export { default as AdminLayout, RequireAdminAuth } from './AdminLayout';
export { default as OrdersListPage } from './OrdersListPage';
export { default as OrderDetailPage } from './OrderDetailPage';
export { default as ProductsListPage } from './ProductsListPage';
export { default as ProductDetailAdminPage } from './ProductDetailAdminPage';
export { default as BoxSizesPage } from './BoxSizesPage';
export { default as ShippingZonesPage } from './ShippingZonesPage';
export { default as SettingsPage } from './SettingsPage';
export { default as UsersPage } from './UsersPage';
export { default as FinanceDashboardPage } from './FinanceDashboardPage';
export { default as FundingPage } from './FundingPage';
export { default as ExpensesPage } from './ExpensesPage';
export { default as PartnersPage } from './PartnersPage';
export { default as ReconciliationPage } from './ReconciliationPage';
export { default as SalesNewPage } from './SalesNewPage';
export { default as IngredientsPage } from './IngredientsPage';
export { default as SuppliersPage } from './SuppliersPage';
export { default as RecipesPage } from './RecipesPage';
export { default as RecipeDetailPage } from './RecipeDetailPage';
export { default as ReportsPage } from './ReportsPage';
export { default as StaffPage } from './StaffPage';
export { default as InventoryPage } from './InventoryPage';
export { default as PricingCalculatorPage } from './PricingCalculatorPage';
export { default as BreakEvenCalculatorPage } from './BreakEvenCalculatorPage';
export { AdminAuthProvider } from '../../stores/adminAuth';
