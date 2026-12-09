import { lazy } from 'react';
import { createBrowserRouter, Navigate, Outlet, useParams } from 'react-router-dom';
import { RequireAdminRole } from './components/admin/RequireAdminRole';
import { RequireAuth } from './components/auth/RequireAuth';
import { PageLoader } from './components/common/PageLoader';
import { RouteErrorFallback } from './components/common/RouteErrorFallback';
import { RouteScrollManager } from './components/common/RouteScrollManager';
import { PublicLayout } from './app/public/PublicLayout';

function RootLayout() {
  return (
    <>
      <RouteScrollManager />
      <Outlet />
    </>
  );
}

function BrandsSlugRedirect() {
  const { slug } = useParams();
  return <Navigate to={slug ? `/brand/${slug}` : '/brands'} replace />;
}

const HomePage = lazy(() =>
  import('./app/public/HomePage').then((m) => ({ default: m.HomePage })),
);
const CatalogPage = lazy(() =>
  import('./app/public/CatalogPage').then((m) => ({ default: m.CatalogPage })),
);
const CategoryPage = lazy(() =>
  import('./app/public/CategoryPage').then((m) => ({ default: m.CategoryPage })),
);
const BrandPage = lazy(() =>
  import('./app/public/BrandPage').then((m) => ({ default: m.BrandPage })),
);
const ProductPage = lazy(() =>
  import('./app/public/ProductPage').then((m) => ({ default: m.ProductPage })),
);
const SearchPage = lazy(() =>
  import('./app/public/SearchPage').then((m) => ({ default: m.SearchPage })),
);
const WishlistPage = lazy(() =>
  import('./app/public/WishlistPage').then((m) => ({ default: m.WishlistPage })),
);
const ComparePage = lazy(() =>
  import('./app/public/ComparePage').then((m) => ({ default: m.ComparePage })),
);
const FaqPage = lazy(() =>
  import('./app/public/FaqPage').then((m) => ({ default: m.FaqPage })),
);
const CartPage = lazy(() =>
  import('./app/public/CartPage').then((m) => ({ default: m.CartPage })),
);
const CheckoutPage = lazy(() =>
  import('./app/public/CheckoutPage').then((m) => ({ default: m.CheckoutPage })),
);
const OrderConfirmationPage = lazy(() =>
  import('./app/public/OrderConfirmationPage').then((m) => ({
    default: m.OrderConfirmationPage,
  })),
);
const PaymentSimulatorPage = lazy(() =>
  import('./app/public/PaymentSimulatorPage').then((m) => ({
    default: m.PaymentSimulatorPage,
  })),
);
const InvoicePage = lazy(() =>
  import('./app/public/InvoicePage').then((m) => ({
    default: m.InvoicePage,
  })),
);
const TrackOrderPage = lazy(() =>
  import('./app/public/TrackOrderPage').then((m) => ({
    default: m.TrackOrderPage,
  })),
);
const AccountLayout = lazy(() =>
  import('./app/public/account/AccountLayout').then((m) => ({
    default: m.AccountLayout,
  })),
);
const ProfilePage = lazy(() =>
  import('./app/public/account/ProfilePage').then((m) => ({
    default: m.ProfilePage,
  })),
);
const AccountOrdersPage = lazy(() =>
  import('./app/public/account/OrdersPage').then((m) => ({
    default: m.OrdersPage,
  })),
);
const AccountOrderDetailPage = lazy(() =>
  import('./app/public/account/OrderDetailPage').then((m) => ({
    default: m.OrderDetailPage,
  })),
);
const AddressesPage = lazy(() =>
  import('./app/public/account/AddressesPage').then((m) => ({
    default: m.AddressesPage,
  })),
);
const NotificationsPage = lazy(() =>
  import('./app/public/account/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
);
const PasswordPage = lazy(() =>
  import('./app/public/account/PasswordPage').then((m) => ({
    default: m.PasswordPage,
  })),
);
const LoginPage = lazy(() =>
  import('./app/public/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('./app/public/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('./app/public/ForgotPasswordPage').then((m) => ({
    default: m.ForgotPasswordPage,
  })),
);
const ContactPage = lazy(() =>
  import('./app/public/ContactPage').then((m) => ({ default: m.ContactPage })),
);
const DeliveryPage = lazy(() =>
  import('./app/public/legal/DeliveryPage').then((m) => ({
    default: m.DeliveryPage,
  })),
);
const ReturnsPage = lazy(() =>
  import('./app/public/legal/ReturnsPage').then((m) => ({
    default: m.ReturnsPage,
  })),
);
const PrivacyPage = lazy(() =>
  import('./app/public/legal/PrivacyPage').then((m) => ({
    default: m.PrivacyPage,
  })),
);
const TermsPage = lazy(() =>
  import('./app/public/legal/TermsPage').then((m) => ({ default: m.TermsPage })),
);
const CmsPage = lazy(() =>
  import('./app/public/CmsPage').then((m) => ({ default: m.CmsPage })),
);
const NotFoundPage = lazy(() =>
  import('./app/public/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
);
const ForbiddenPage = lazy(() =>
  import('./app/public/ForbiddenPage').then((m) => ({ default: m.ForbiddenPage })),
);
const StyleguidePage = lazy(() =>
  import('./app/public/StyleguidePage').then((m) => ({ default: m.StyleguidePage })),
);

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <RouteErrorFallback />,
    children: [
      {
        path: '/',
        element: <PublicLayout />,
        errorElement: <RouteErrorFallback />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'catalog', element: <CatalogPage /> },
          { path: 'category/:slug', element: <CategoryPage /> },
          { path: 'brands', element: <BrandPage /> },
          { path: 'brands/:slug', element: <BrandsSlugRedirect /> },
          { path: 'brand/:slug', element: <BrandPage /> },
          { path: 'product/:slug', element: <ProductPage /> },
          { path: 'search', element: <SearchPage /> },
          { path: 'wishlist', element: <WishlistPage /> },
          { path: 'compare', element: <ComparePage /> },
          { path: 'faq', element: <FaqPage /> },
          { path: 'cart', element: <CartPage /> },
          { path: 'checkout', element: <CheckoutPage /> },
          { path: 'payment-simulator/:orderId', element: <PaymentSimulatorPage /> },
          { path: 'invoice/:orderId', element: <InvoicePage /> },
          { path: 'order-confirmation', element: <OrderConfirmationPage /> },
          { path: 'order-confirmation/:orderId', element: <OrderConfirmationPage /> },
          { path: 'track-order', element: <TrackOrderPage /> },
          {
            path: 'account',
            element: (
              <RequireAuth>
                <AccountLayout />
              </RequireAuth>
            ),
            children: [
              { index: true, element: <ProfilePage /> },
              { path: 'orders', element: <AccountOrdersPage /> },
              { path: 'orders/:id', element: <AccountOrderDetailPage /> },
              { path: 'addresses', element: <AddressesPage /> },
              { path: 'notifications', element: <NotificationsPage /> },
              { path: 'password', element: <PasswordPage /> },
            ],
          },
          { path: 'login', element: <LoginPage /> },
          { path: 'register', element: <RegisterPage /> },
          { path: 'forgot-password', element: <ForgotPasswordPage /> },
          { path: 'contact', element: <ContactPage /> },
          { path: 'legal/delivery', element: <DeliveryPage /> },
          { path: 'legal/returns', element: <ReturnsPage /> },
          { path: 'legal/privacy', element: <PrivacyPage /> },
          { path: 'legal/terms', element: <TermsPage /> },
          { path: 'legal/:slug', element: <CmsPage /> },
          { path: 'page/:slug', element: <CmsPage /> },
          { path: 'dev/styleguide', element: <StyleguidePage /> },
          { path: '403', element: <ForbiddenPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      {
        path: '/admin/login',
        HydrateFallback: PageLoader,
        errorElement: <RouteErrorFallback />,
        lazy: async () => {
          const { AdminLoginPage } = await import('./app/admin/AdminLoginPage');
          return { Component: AdminLoginPage };
        },
      },
      {
        path: '/admin',
        HydrateFallback: PageLoader,
        errorElement: <RouteErrorFallback />,
        lazy: async () => {
          const { AdminLayout } = await import('./app/admin/AdminLayout');
          return { Component: AdminLayout };
        },
        children: [
          {
            index: true,
            lazy: async () => {
              const { DashboardPage } = await import('./app/admin/DashboardPage');
              return { Component: DashboardPage };
            },
          },
          {
            path: 'products',
            lazy: async () => {
              const { ProductsListPage } = await import(
                './app/admin/ProductsListPage'
              );
              return { Component: ProductsListPage };
            },
          },
          {
            path: 'products/new',
            lazy: async () => {
              const { ProductFormPage } = await import(
                './app/admin/ProductFormPage'
              );
              return { Component: ProductFormPage };
            },
          },
          {
            path: 'products/:id',
            lazy: async () => {
              const { ProductFormPage } = await import(
                './app/admin/ProductFormPage'
              );
              return { Component: ProductFormPage };
            },
          },
          {
            path: 'products/:id/edit',
            lazy: async () => {
              const { ProductFormPage } = await import(
                './app/admin/ProductFormPage'
              );
              return { Component: ProductFormPage };
            },
          },
          {
            path: 'categories',
            lazy: async () => {
              const { CategoriesPage } = await import('./app/admin/CategoriesPage');
              return { Component: CategoriesPage };
            },
          },
          {
            path: 'brands',
            lazy: async () => {
              const { BrandsPage } = await import('./app/admin/BrandsPage');
              return { Component: BrandsPage };
            },
          },
          {
            path: 'orders',
            lazy: async () => {
              const { OrdersListPage } = await import('./app/admin/OrdersListPage');
              return { Component: OrdersListPage };
            },
          },
          {
            path: 'orders/new',
            lazy: async () => {
              const { ManualOrderPage } = await import('./app/admin/ManualOrderPage');
              return { Component: ManualOrderPage };
            },
          },
          {
            path: 'orders/:id',
            lazy: async () => {
              const { OrderDetailPage } = await import(
                './app/admin/OrderDetailPage'
              );
              return { Component: OrderDetailPage };
            },
          },
          {
            path: 'returns',
            lazy: async () => {
              const { ReturnsPage } = await import('./app/admin/ReturnsPage');
              return { Component: ReturnsPage };
            },
          },
          {
            path: 'returns/:id',
            lazy: async () => {
              const { ReturnDetailPage } = await import('./app/admin/ReturnDetailPage');
              return { Component: ReturnDetailPage };
            },
          },
          {
            path: 'customers',
            lazy: async () => {
              const { CustomersPage } = await import('./app/admin/CustomersPage');
              return { Component: CustomersPage };
            },
          },
          {
            path: 'customers/new',
            lazy: async () => {
              const { CustomerDetailPage } = await import('./app/admin/CustomerDetailPage');
              return { Component: CustomerDetailPage };
            },
          },
          {
            path: 'customers/:id',
            lazy: async () => {
              const { CustomerDetailPage } = await import('./app/admin/CustomerDetailPage');
              return { Component: CustomerDetailPage };
            },
          },
          {
            path: 'promotions',
            lazy: async () => {
              const { PromotionsPage } = await import('./app/admin/PromotionsPage');
              return { Component: PromotionsPage };
            },
          },
          {
            // The old product-discount table is now one view of the central page.
            path: 'discounts',
            element: <Navigate to="/admin/promotions?tab=active" replace />,
          },
          {
            path: 'coupons',
            lazy: async () => {
              const { CouponsPage } = await import('./app/admin/CouponsPage');
              return { Component: CouponsPage };
            },
          },
          {
            path: 'suppliers',
            lazy: async () => ({ Component: (await import('./app/admin/SuppliersPage')).SuppliersPage }),
          },
          {
            path: 'purchases',
            lazy: async () => ({ Component: (await import('./app/admin/PurchasesPage')).PurchasesPage }),
          },
          {
            path: 'purchases/:id',
            lazy: async () => ({ Component: (await import('./app/admin/PurchaseDetailPage')).PurchaseDetailPage }),
          },
          {
            path: 'inventory',
            lazy: async () => {
              const { InventoryPage } = await import('./app/admin/InventoryPage');
              return { Component: InventoryPage };
            },
          },
          {
            // Category/brand rules moved into the central promotion editor.
            path: 'promo-rules',
            element: <Navigate to="/admin/promotions?kind=category" replace />,
          },
          {
            path: 'moderation',
            lazy: async () => {
              const { ModerationPage } = await import('./app/admin/ModerationPage');
              return { Component: ModerationPage };
            },
          },
          {
            path: 'chats',
            lazy: async () => {
              const { ChatsPage } = await import('./app/admin/ChatsPage');
              return { Component: ChatsPage };
            },
          },
          {
            path: 'outbox',
            lazy: async () => {
              const { OutboxPage } = await import('./app/admin/OutboxPage');
              return { Component: OutboxPage };
            },
          },
          {
            path: 'content',
            lazy: async () => {
              const { ContentHubPage } = await import('./app/admin/ContentHubPage');
              return { Component: ContentHubPage };
            },
          },
          {
            path: 'content/pages',
            lazy: async () => {
              const { ContentPagesPage } = await import(
                './app/admin/ContentPagesPage'
              );
              return { Component: ContentPagesPage };
            },
          },
          {
            path: 'content/pages/:slug',
            lazy: async () => {
              const { ContentPagesPage } = await import(
                './app/admin/ContentPagesPage'
              );
              return { Component: ContentPagesPage };
            },
          },
          {
            path: 'content/media',
            lazy: async () => {
              const { MediaLibraryPage } = await import(
                './app/admin/MediaLibraryPage'
              );
              return { Component: MediaLibraryPage };
            },
          },
          {
            path: 'content/:kind',
            lazy: async () => {
              const { ContentEditorPage } = await import(
                './app/admin/ContentEditorPage'
              );
              return { Component: ContentEditorPage };
            },
          },
          {
            path: 'finance',
            lazy: async () => {
              const { FinancePage } = await import('./app/admin/FinancePage');
              return { Component: FinancePage };
            },
          },
          {
            path: 'users',
            lazy: async () => {
              const { UsersPage } = await import('./app/admin/UsersPage');
              const GuardedUsers = () => (
                <RequireAdminRole allowed={['admin']}>
                  <UsersPage />
                </RequireAdminRole>
              );
              return { Component: GuardedUsers };
            },
          },
          {
            path: 'settings',
            lazy: async () => {
              const { SettingsPage } = await import('./app/admin/SettingsPage');
              const GuardedSettings = () => (
                <RequireAdminRole allowed={['admin']}>
                  <SettingsPage />
                </RequireAdminRole>
              );
              return { Component: GuardedSettings };
            },
          },
          {
            path: 'audit',
            lazy: async () => {
              const { AuditLogPage } = await import('./app/admin/AuditLogPage');
              const GuardedAudit = () => (
                <RequireAdminRole allowed={['admin']}>
                  <AuditLogPage />
                </RequireAdminRole>
              );
              return { Component: GuardedAudit };
            },
          },
          {
            path: 'backup',
            lazy: async () => {
              const { BackupPage } = await import('./app/admin/BackupPage');
              const GuardedBackup = () => (
                <RequireAdminRole allowed={['admin']}>
                  <BackupPage />
                </RequireAdminRole>
              );
              return { Component: GuardedBackup };
            },
          },
        ],
      },
    ],
  },
]);
