import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { createBrowserRouter, Outlet, RouterProvider } from 'react-router-dom';
import Layout from './components/layout/Layout';
import RootLayout from './components/layout/RootLayout';
import BoxBuilderPage from './features/box-builder/BoxBuilderPage';
import CartPage from './features/cart/CartPage';
import AboutPage from './features/static/AboutPage';
import CatalogPage from './features/catalog/CatalogPage';
import ContactPage from './features/static/ContactPage';
import LinksPage from './features/links/LinksPage';
import CheckoutPage from './features/checkout/CheckoutPage';
import NotFoundPage from './features/misc/NotFoundPage';
import OrderConfirmationPage from './features/order-status/OrderConfirmationPage';
import OrderLookupPage from './features/order-status/OrderLookupPage';
import ReceiptPage from './features/order-status/ReceiptPage';
import AccountPage from './features/account/AccountPage';
import SignInPage from './features/account/SignInPage';
import { ButtonRevealContext } from './components/ui/Button';

// THE ADMIN PANEL AND THE POS ARE SEPARATE CHUNKS (2026-09-28). Every storefront visitor used to download both —
// about a quarter of the source, none of it ever shown to a customer. Each area loads through its own chunk entry
// (features/admin/chunk.ts, features/pos/chunk.ts) the first time one of its routes renders; the route tree
// itself stays static, so every path, index route and auth redirect is exactly what it was.
type AdminChunk = typeof import('./features/admin/chunk');
type PosChunk = typeof import('./features/pos/chunk');
const adminChunk = () => import('./features/admin/chunk');
const posChunk = () => import('./features/pos/chunk');
function fromAdmin<K extends keyof AdminChunk>(name: K) {
  return lazy(() => adminChunk().then((m) => ({ default: m[name] as ComponentType<{ children?: ReactNode }> })));
}
function fromPos<K extends keyof PosChunk>(name: K) {
  return lazy(() => posChunk().then((m) => ({ default: m[name] as ComponentType<{ children?: ReactNode }> })));
}

const AdminAuthProvider = fromAdmin('AdminAuthProvider');
const RequireAdminAuth = fromAdmin('RequireAdminAuth');
const AdminLayout = fromAdmin('AdminLayout');
const AdminLoginPage = fromAdmin('AdminLoginPage');
const AdminDashboardPage = fromAdmin('AdminDashboardPage');
const OrdersListPage = fromAdmin('OrdersListPage');
const OrderDetailPage = fromAdmin('OrderDetailPage');
const SalesNewPage = fromAdmin('SalesNewPage');
const ProductsListPage = fromAdmin('ProductsListPage');
const ProductDetailAdminPage = fromAdmin('ProductDetailAdminPage');
const BoxSizesPage = fromAdmin('BoxSizesPage');
const ShippingZonesPage = fromAdmin('ShippingZonesPage');
const FinanceDashboardPage = fromAdmin('FinanceDashboardPage');
const FundingPage = fromAdmin('FundingPage');
const ExpensesPage = fromAdmin('ExpensesPage');
const PartnersPage = fromAdmin('PartnersPage');
const ReconciliationPage = fromAdmin('ReconciliationPage');
const IngredientsPage = fromAdmin('IngredientsPage');
const SuppliersPage = fromAdmin('SuppliersPage');
const RecipesPage = fromAdmin('RecipesPage');
const RecipeDetailPage = fromAdmin('RecipeDetailPage');
const ReportsPage = fromAdmin('ReportsPage');
const PricingCalculatorPage = fromAdmin('PricingCalculatorPage');
const BreakEvenCalculatorPage = fromAdmin('BreakEvenCalculatorPage');
const StaffPage = fromAdmin('StaffPage');
const InventoryPage = fromAdmin('InventoryPage');
const SettingsPage = fromAdmin('SettingsPage');
const UsersPage = fromAdmin('UsersPage');

const StaffAuthProvider = fromPos('StaffAuthProvider');
const PosSessionProvider = fromPos('PosSessionProvider');
const PosIndexRedirect = fromPos('PosIndexRedirect');
const PosLoginPage = fromPos('PosLoginPage');
const PosGate = fromPos('PosGate');
const PosLayout = fromPos('PosLayout');
const PosSessionPage = fromPos('PosSessionPage');
const PosSalePage = fromPos('PosSalePage');
const PosCloseSessionPage = fromPos('PosCloseSessionPage');
const PosRefusedSalesPage = fromPos('PosRefusedSalesPage');

// While a chunk arrives: a quiet line, never a blank screen. Plain on purpose — neither area is branded, and
// this shows for a moment on the first visit only.
function MenuOrProduct() {
  // The menu, for / and for every /products/:slug — a product is its quick view over the menu, never a page of its own
  // (owner, 2026-12-02; CatalogPage, ProductQuickView).
  return (
    <Layout decor={false}>
      <CatalogPage />
    </Layout>
  );
}

function ChunkLoading() {
  return (
    <div role="status" className="flex min-h-[50vh] items-center justify-center text-sm text-gray-500">
      Loading…
    </div>
  );
}

const router = createBrowserRouter([
  {
    // Pathless root: hosts the route-transition overlay outside every page's own <Layout>.
    element: <RootLayout />,
    children: [
  // THE MENU AND EVERY PRODUCT URL SHARE ONE PARENT (2026-11-29; owner, 2026-12-02): a product opened from the menu keeps
  // the menu mounted underneath — same instance, same scroll — and ANY arrival at /products/:slug is the menu with that
  // product's quick view open. There is no separate product page. The URL survives for sharing: its link preview (name,
  // price, image) is written into the HTML by functions/products/[slug].ts on Cloudflare.
  {
    element: <MenuOrProduct />,
    children: [
      { path: '/', element: null },
      { path: '/products/:slug', element: null },
    ],
  },
  // The brand handoff's navigation spec: Home | Menu | Build Your Box |
  // About FOKAK | Contact. These two were the missing half.
  {
    path: '/about',
    element: (
      <Layout>
        <AboutPage />
      </Layout>
    ),
  },
  {
    path: '/contact',
    element: (
      <Layout>
        <ContactPage />
      </Layout>
    ),
  },
  // THE QR CODE ON THE BOXES encodes https://fokak.net/links (2026-10-19), so this path is printed on cardboard:
  // it must exist forever. No mascot buddy or first-visit greeting here: almost every visitor is new and on a phone,
  // and both sit over the bottom of a one-column stack of buttons (`score={false}`, as on checkout).
  {
    path: '/links',
    element: (
      <Layout score={false}>
        <LinksPage />
      </Layout>
    ),
  },
  {
    path: '/build-a-box',
    element: (
      <Layout>
        <BoxBuilderPage />
      </Layout>
    ),
  },
  {
    path: '/cart',
    element: (
      <Layout quietBackdrop>
        <CartPage />
      </Layout>
    ),
  },
  {
    // `decor={false}` — checkout stays clean and unambiguous while a
    // customer enters payment/address details; every other customer
    // route keeps the default ambient background (Layout.tsx).
    // `score={false}` for the same reason: the team score is the one piece
    // of pure fun on the site, and a floating pill over the payment form is
    // the last thing a customer mid-checkout needs to be offered.
    path: '/checkout',
    element: (
      <Layout decor={false} score={false}>
        <CheckoutPage />
      </Layout>
    ),
  },
  {
    path: '/orders/confirmation',
    element: (
      <Layout>
        <OrderConfirmationPage />
      </Layout>
    ),
  },
  {
    path: '/orders/lookup',
    element: (
      <Layout>
        <OrderLookupPage />
      </Layout>
    ),
  },
  // The customer's tracking link: /orders/track#<lookup token> (2026-10-25). The same page; the token after '#' is never
  // sent to a server, and the page looks the order up with it at once.
  {
    path: '/orders/track',
    element: (
      <Layout>
        <OrderLookupPage />
      </Layout>
    ),
  },
  {
    path: '/orders/receipt/:identifier',
    element: (
      <Layout>
        <ReceiptPage />
      </Layout>
    ),
  },
  // Customer accounts (decision #7, revised). Neither route is a gate and nothing on the site
  // redirects to them: /account shows a signed-out visitor the way in rather than bouncing them,
  // and every other storefront route behaves identically signed in or out.
  {
    path: '/account',
    element: (
      <Layout>
        <AccountPage />
      </Layout>
    ),
  },
  {
    path: '/account/sign-in',
    element: (
      <Layout>
        <SignInPage />
      </Layout>
    ),
  },
  // The four /legal/* routes (terms, refund, privacy, delivery) are
  // deliberately removed, not just unlinked — all four still serve
  // literal "PLACEHOLDER — not reviewed" copy (the project's design notes §9's blocking
  // item 5), and leaving the route live would mean anyone with the old
  // URL (a bookmark, a search result, a support message) still sees that
  // text. Unmatched now falls through to the catch-all `*` route below
  // (NotFoundPage) — a real 404, not a silent link removal that still
  // resolves. Re-add these routes (and LegalPage.tsx, still present and
  // unchanged) once real reviewed copy exists for all four.
  {
    // English-only admin area (the project's design notes §8 Phase 4b) — deliberately outside
    // LanguageProvider's visible effects (it still wraps the whole app, but
    // nothing here calls useLanguage()/t()). Session lives entirely in the
    // httpOnly cookie the API sets; AdminAuthProvider mounts once for the
    // whole subtree so navigating between admin pages doesn't refetch
    // GET /admin/me on every click.
    path: '/admin',
    element: (
      <Suspense fallback={<ChunkLoading />}>
        <AdminAuthProvider>
          <Outlet />
        </AdminAuthProvider>
      </Suspense>
    ),
    children: [
      { path: 'login', element: <AdminLoginPage /> },
      {
        element: (
          <RequireAdminAuth>
            <AdminLayout>
              <Outlet />
            </AdminLayout>
          </RequireAdminAuth>
        ),
        children: [
          { index: true, element: <AdminDashboardPage /> },
          { path: 'orders', element: <OrdersListPage /> },
          { path: 'orders/:id', element: <OrderDetailPage /> },
          { path: 'sales/new', element: <SalesNewPage /> },
          { path: 'products', element: <ProductsListPage /> },
          { path: 'products/:id', element: <ProductDetailAdminPage /> },
          { path: 'box-sizes', element: <BoxSizesPage /> },
          { path: 'shipping-zones', element: <ShippingZonesPage /> },
          { path: 'finance', element: <FinanceDashboardPage /> },
          { path: 'finance/funding', element: <FundingPage /> },
          { path: 'finance/expenses', element: <ExpensesPage /> },
          { path: 'finance/partners', element: <PartnersPage /> },
          { path: 'finance/reconciliation', element: <ReconciliationPage /> },
          { path: 'ingredients', element: <IngredientsPage /> },
          { path: 'suppliers', element: <SuppliersPage /> },
          { path: 'recipes', element: <RecipesPage /> },
          { path: 'recipes/:id', element: <RecipeDetailPage /> },
          { path: 'reports', element: <ReportsPage /> },
          { path: 'pricing-calculator', element: <PricingCalculatorPage /> },
          { path: 'break-even-calculator', element: <BreakEvenCalculatorPage /> },
          { path: 'staff', element: <StaffPage /> },
          { path: 'inventory', element: <InventoryPage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: 'users', element: <UsersPage /> },
        ],
      },
    ],
  },
  {
    // FOKAK OS Phase E — the booth POS. Deliberately a TOP-LEVEL route, not
    // nested under /admin: staff sessions are structurally separate from
    // admin sessions (modules/staff/hooks.ts), and unlike the admin panel
    // this IS bilingual (booth staff may prefer Arabic), so it's inside
    // LanguageProvider's visible effects rather than opting out of them.
    path: '/pos',
    element: (
      <Suspense fallback={<ChunkLoading />}>
        <StaffAuthProvider>
          <PosSessionProvider>
            {/* The till keeps its plain buttons: no pattern-reveal hover (Button.tsx). */}
            <ButtonRevealContext.Provider value={false}>
              <Outlet />
            </ButtonRevealContext.Provider>
          </PosSessionProvider>
        </StaffAuthProvider>
      </Suspense>
    ),
    children: [
      // Bare /pos — no path of its own, exists purely to redirect based on
      // auth state (see PosIndexRedirect's comment for the blank-page bug
      // this fixes).
      { index: true, element: <PosIndexRedirect /> },
      { path: 'login', element: <PosLoginPage /> },
      {
        element: (
          <PosGate>
            <PosLayout />
          </PosGate>
        ),
        children: [
          { path: 'session', element: <PosSessionPage /> },
          { path: 'sale', element: <PosSalePage /> },
          { path: 'close-session', element: <PosCloseSessionPage /> },
          { path: 'refused', element: <PosRefusedSalesPage /> },
        ],
      },
    ],
  },
  {
    // Catch-all — an unmatched path (typo, stale bookmark, unknown deep
    // link into any of the three areas above) previously fell through to
    // React Router's own generic default error page. Always last: routes
    // are matched in array order for an otherwise-ambiguous '*'.
    path: '*',
    element: (
      <Layout>
        <NotFoundPage />
      </Layout>
    ),
  },
    ],
  },
]);

export default function AppRouter() {
  return <RouterProvider router={router} />;
}
