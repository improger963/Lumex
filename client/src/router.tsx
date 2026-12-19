import type { ComponentType } from 'react';
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  useParams,
  type RouteObject,
} from 'react-router-dom';
import { RequireAdminRole } from './components/admin/RequireAdminRole';
import { RequireAuth } from './components/auth/RequireAuth';
import { PageLoader } from './components/common/PageLoader';
import { LanguageUrlSync } from './components/common/LanguageUrlSync';
import { RouteErrorFallback } from './components/common/RouteErrorFallback';
import { RouteProgressBar } from './components/common/RouteProgressBar';
import { RouteScrollManager } from './components/common/RouteScrollManager';
import { PublicLayout } from './app/public/PublicLayout';

function RootLayout() {
  return (
    <>
      <LanguageUrlSync />
      <RouteProgressBar />
      <RouteScrollManager />
      <Outlet />
    </>
  );
}

function BrandsSlugRedirect() {
  const { slug } = useParams();
  return <Navigate to={slug ? `/brand/${slug}` : '/brands'} replace />;
}

let cachedGuardedAccountLayout: ComponentType | null = null;

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    HydrateFallback: PageLoader,
    errorElement: <RouteErrorFallback />,
    children: [
      {
        path: '/',
        element: <PublicLayout />,
        HydrateFallback: PageLoader,
        errorElement: <RouteErrorFallback />,
        children: [
          {
            index: true,
            lazy: async () => ({
              Component: (await import('./app/public/HomePage')).HomePage,
            }),
          },
          {
            path: 'catalog',
            lazy: async () => ({
              Component: (await import('./app/public/CatalogPage')).CatalogPage,
            }),
          },
          {
            path: 'category/:slug',
            lazy: async () => ({
              Component: (await import('./app/public/CategoryPage')).CategoryPage,
            }),
          },
          {
            path: 'brands',
            lazy: async () => ({
              Component: (await import('./app/public/BrandPage')).BrandPage,
            }),
          },
          { path: 'brands/:slug', element: <BrandsSlugRedirect /> },
          {
            path: 'brand/:slug',
            lazy: async () => ({
              Component: (await import('./app/public/BrandPage')).BrandPage,
            }),
          },
          {
            path: 'product/:slug',
            lazy: async () => ({
              Component: (await import('./app/public/ProductPage')).ProductPage,
            }),
          },
          {
            path: 'search',
            lazy: async () => ({
              Component: (await import('./app/public/SearchPage')).SearchPage,
            }),
          },
          {
            path: 'wishlist',
            lazy: async () => ({
              Component: (await import('./app/public/WishlistPage')).WishlistPage,
            }),
          },
          {
            path: 'compare',
            lazy: async () => ({
              Component: (await import('./app/public/ComparePage')).ComparePage,
            }),
          },
          {
            path: 'faq',
            lazy: async () => ({
              Component: (await import('./app/public/FaqPage')).FaqPage,
            }),
          },
          {
            path: 'cart',
            lazy: async () => ({
              Component: (await import('./app/public/CartPage')).CartPage,
            }),
          },
          {
            path: 'checkout',
            lazy: async () => ({
              Component: (await import('./app/public/CheckoutPage')).CheckoutPage,
            }),
          },
          {
            path: 'payment-simulator/:orderId',
            lazy: async () => ({
              Component: (await import('./app/public/PaymentSimulatorPage'))
                .PaymentSimulatorPage,
            }),
          },
          {
            path: 'invoice/:orderId',
            lazy: async () => ({
              Component: (await import('./app/public/InvoicePage')).InvoicePage,
            }),
          },
          {
            path: 'order-confirmation',
            lazy: async () => ({
              Component: (await import('./app/public/OrderConfirmationPage'))
                .OrderConfirmationPage,
            }),
          },
          {
            path: 'order-confirmation/:orderId',
            lazy: async () => ({
              Component: (await import('./app/public/OrderConfirmationPage'))
                .OrderConfirmationPage,
            }),
          },
          {
            path: 'track-order',
            lazy: async () => ({
              Component: (await import('./app/public/TrackOrderPage'))
                .TrackOrderPage,
            }),
          },
          {
            path: 'account',
            lazy: async () => {
              if (!cachedGuardedAccountLayout) {
                const { AccountLayout } = await import(
                  './app/public/account/AccountLayout'
                );
                cachedGuardedAccountLayout = function GuardedAccountLayout() {
                  return (
                    <RequireAuth>
                      <AccountLayout />
                    </RequireAuth>
                  );
                };
              }
              return { Component: cachedGuardedAccountLayout };
            },
            children: [
              {
                index: true,
                lazy: async () => ({
                  Component: (await import('./app/public/account/ProfilePage'))
                    .ProfilePage,
                }),
              },
              {
                path: 'orders',
                lazy: async () => ({
                  Component: (await import('./app/public/account/OrdersPage'))
                    .OrdersPage,
                }),
              },
              {
                path: 'orders/:id',
                lazy: async () => ({
                  Component: (
                    await import('./app/public/account/OrderDetailPage')
                  ).OrderDetailPage,
                }),
              },
              {
                path: 'addresses',
                lazy: async () => ({
                  Component: (
                    await import('./app/public/account/AddressesPage')
                  ).AddressesPage,
                }),
              },
              {
                path: 'notifications',
                lazy: async () => ({
                  Component: (
                    await import('./app/public/account/NotificationsPage')
                  ).NotificationsPage,
                }),
              },
              {
                path: 'password',
                lazy: async () => ({
                  Component: (await import('./app/public/account/PasswordPage'))
                    .PasswordPage,
                }),
              },
              {
                path: 'sessions',
                lazy: async () => ({
                  Component: (await import('./app/public/account/SessionsPage'))
                    .SessionsPage,
                }),
              },
            ],
          },
          {
            path: 'login',
            lazy: async () => ({
              Component: (await import('./app/public/LoginPage')).LoginPage,
            }),
          },
          {
            path: 'register',
            lazy: async () => ({
              Component: (await import('./app/public/RegisterPage'))
                .RegisterPage,
            }),
          },
          {
            path: 'forgot-password',
            lazy: async () => ({
              Component: (await import('./app/public/ForgotPasswordPage'))
                .ForgotPasswordPage,
            }),
          },
          {
            // Auth-email landing pages. They must stay public (outside the
            // /account guard) and match the URLs generated by Laravel's
            // ResetPasswordNotification / VerifyEmailNotification.
            path: 'reset-password',
            lazy: async () => ({
              Component: (await import('./app/public/ResetPasswordPage'))
                .ResetPasswordPage,
            }),
          },
          {
            path: 'verify-email',
            lazy: async () => ({
              Component: (await import('./app/public/VerifyEmailPage'))
                .VerifyEmailPage,
            }),
          },
          {
            path: 'contact',
            lazy: async () => ({
              Component: (await import('./app/public/ContactPage')).ContactPage,
            }),
          },
          {
            path: 'legal/delivery',
            lazy: async () => ({
              Component: (await import('./app/public/legal/DeliveryPage'))
                .DeliveryPage,
            }),
          },
          {
            path: 'legal/returns',
            lazy: async () => ({
              Component: (await import('./app/public/legal/ReturnsPage'))
                .ReturnsPage,
            }),
          },
          {
            path: 'legal/privacy',
            lazy: async () => ({
              Component: (await import('./app/public/legal/PrivacyPage'))
                .PrivacyPage,
            }),
          },
          {
            path: 'legal/terms',
            lazy: async () => ({
              Component: (await import('./app/public/legal/TermsPage'))
                .TermsPage,
            }),
          },
          {
            path: 'legal/:slug',
            lazy: async () => ({
              Component: (await import('./app/public/CmsPage')).CmsPage,
            }),
          },
          {
            path: 'page/:slug',
            lazy: async () => ({
              Component: (await import('./app/public/CmsPage')).CmsPage,
            }),
          },
          {
            path: 'dev/styleguide',
            lazy: async () => ({
              Component: (await import('./app/public/StyleguidePage'))
                .StyleguidePage,
            }),
          },
          {
            // Dev console for the backend integration slice; also useful with
            // transport = 'mock' because it then exercises the IndexedDB path.
            path: 'dev/backend-sync',
            lazy: async () => ({
              Component: (await import('./app/public/BackendSyncPage'))
                .BackendSyncPage,
            }),
          },
          {
            path: '403',
            lazy: async () => ({
              Component: (await import('./app/public/ForbiddenPage'))
                .ForbiddenPage,
            }),
          },
          {
            path: '*',
            lazy: async () => ({
              Component: (await import('./app/public/NotFoundPage'))
                .NotFoundPage,
            }),
          },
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
            path: 'action-center',
            lazy: async () => {
              const { ActionCenterPage } = await import(
                './app/admin/ActionCenterPage'
              );
              return { Component: ActionCenterPage };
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
            path: 'warehouses',
            lazy: async () => ({ Component: (await import('./app/admin/WarehousesPage')).WarehousesPage }),
          },
          {
            path: 'transfers',
            lazy: async () => ({ Component: (await import('./app/admin/TransfersPage')).TransfersPage }),
          },
          {
            path: 'counts',
            lazy: async () => ({ Component: (await import('./app/admin/CountsPage')).CountsPage }),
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
          // V8.3.3 §5 — treasury console and the §4 reporting surface.
          {
            path: 'finance/treasury',
            lazy: async () => {
              const { default: TreasuryPage } = await import('./app/admin/TreasuryPage');
              return { Component: TreasuryPage };
            },
          },
          {
            path: 'finance/reports',
            lazy: async () => {
              const { default: FinanceReportsPage } = await import('./app/admin/FinanceReportsPage');
              return { Component: FinanceReportsPage };
            },
          },
          // V8.3.4 §01 — Backend V7 money consoles. The endpoints shipped with V7;
          // these are the screens that finally consume them.
          {
            path: 'payments',
            lazy: async () => {
              const { PaymentsPage } = await import('./app/admin/PaymentsPage');
              return { Component: PaymentsPage };
            },
          },
          {
            path: 'refunds',
            lazy: async () => {
              const { RefundsPage } = await import('./app/admin/RefundsPage');
              return { Component: RefundsPage };
            },
          },
          {
            path: 'crm/followups',
            lazy: async () => {
              const { default: FollowUpsPage } = await import('./app/admin/FollowUpsPage');
              return { Component: FollowUpsPage };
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
];

export const router = createBrowserRouter(routes);
