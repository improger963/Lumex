import type { ComponentType } from 'react';
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  useParams,
  useSearchParams,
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

/**
 * Phase 04 §5 — legacy marketing routes fold into the single workspace,
 * carrying every query param through so deep links (e.g. the CMS editor's
 * `?product=` pre-filter) keep working.
 */
function MarketingWorkspaceRedirect({ view }: { view: 'promotions' | 'coupons' }) {
  const [searchParams] = useSearchParams();
  const next = new URLSearchParams(searchParams);
  next.set('view', view);
  return <Navigate to={{ pathname: '/admin/marketing', search: `?${next.toString()}` }} replace />;
}

/**
 * Phase 04 §7 — legacy communication routes fold into the single workspace.
 * Every query param is carried through and the `tab` param only defaults when
 * absent, so deep links like `/admin/moderation?tab=callbacks&pending=1` keep
 * landing on the exact same surface.
 */
function CommunicationWorkspaceRedirect({ defaultTab }: { defaultTab: string }) {
  const [searchParams] = useSearchParams();
  const next = new URLSearchParams(searchParams);
  if (!next.get('tab')) next.set('tab', defaultTab);
  return <Navigate to={{ pathname: '/admin/communication', search: `?${next.toString()}` }} replace />;
}

/**
 * Phase 05 §1 — the fragmented CMS screens are one Website Management workspace.
 * Every old URL still resolves: the segment decides the tab (and that tab's own
 * view), and all other query params are carried through, so a bookmark or a link
 * written before the consolidation lands on the same editor instead of a 404.
 * The daily offer is the exception — Phase 04 made Marketing its authoritative
 * editor, so that legacy segment keeps pointing there.
 */
const LEGACY_CMS_SEGMENTS: Record<
  string,
  { pathname: string; tab?: string; view?: string; section?: string }
> = {
  'site-info': { pathname: '/admin/website', tab: 'branding' },
  navigation: { pathname: '/admin/website', tab: 'navigation' },
  home: { pathname: '/admin/website', tab: 'home', section: 'blocks' },
  banners: { pathname: '/admin/website', tab: 'sliders', view: 'banners' },
  slider: { pathname: '/admin/website', tab: 'sliders', view: 'hero' },
  'daily-offer': { pathname: '/admin/marketing', view: 'daily-offer' },
  announcement: { pathname: '/admin/website', tab: 'home', section: 'announcement' },
  benefits: { pathname: '/admin/website', tab: 'home', section: 'benefits' },
  cta: { pathname: '/admin/website', tab: 'home', section: 'cta' },
  faq: { pathname: '/admin/website', tab: 'faq' },
  seo: { pathname: '/admin/website', tab: 'seo' },
  legal: { pathname: '/admin/website', tab: 'pages', view: 'legal' },
};

function LegacyContentRedirect() {
  const { kind } = useParams<{ kind: string }>();
  const [searchParams] = useSearchParams();
  const target = kind ? LEGACY_CMS_SEGMENTS[kind] : undefined;
  const next = new URLSearchParams(searchParams);
  if (!target) {
    return <Navigate to={{ pathname: '/admin/website', search: `?${next.toString()}` }} replace />;
  }
  if (target.tab) next.set('tab', target.tab);
  if (target.view) next.set('view', target.view);
  if (target.section) next.set('section', target.section);
  return <Navigate to={{ pathname: target.pathname, search: `?${next.toString()}` }} replace />;
}

/** `/admin/content/pages/<slug>` → the pages tab with that page selected. */
function LegacyContentPageRedirect() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const next = new URLSearchParams(searchParams);
  next.set('tab', 'pages');
  if (slug) next.set('page', slug);
  return <Navigate to={{ pathname: '/admin/website', search: `?${next.toString()}` }} replace />;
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
          // Audit F34: dev-only consoles. `import.meta.env.DEV` is statically
          // replaced at build time, so production bundles drop these routes —
          // and their page chunks — entirely.
          ...(import.meta.env.DEV
            ? [
                {
                  path: 'dev/styleguide',
                  lazy: async () => ({
                    Component: (await import('./app/public/StyleguidePage'))
                      .StyleguidePage,
                  }),
                },
                {
                  // Dev console for the backend integration slice; it exercises
                  // the bearer path by hand against the real backend.
                  path: 'dev/backend-sync',
                  lazy: async () => ({
                    Component: (await import('./app/public/BackendSyncPage'))
                      .BackendSyncPage,
                  }),
                },
              ]
            : []),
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
            path: 'price-labels',
            lazy: async () => {
              const { PriceLabelsPage } = await import(
                './app/admin/PriceLabelsPage'
              );
              return { Component: PriceLabelsPage };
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
            path: 'customers',
            lazy: async () => {
              const { CustomersPage } = await import('./app/admin/CustomersPage');
              return { Component: CustomersPage };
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
            path: 'marketing',
            lazy: async () => {
              const { MarketingWorkspacePage } = await import(
                './app/admin/MarketingWorkspacePage'
              );
              return { Component: MarketingWorkspacePage };
            },
          },
          {
            // Phase 04 §5 — one marketing workspace; the old destinations are
            // tabs of it now.
            path: 'promotions',
            element: <MarketingWorkspaceRedirect view="promotions" />,
          },
          {
            // The old product-discount table is now one view of the workspace.
            path: 'discounts',
            element: (
              <Navigate to="/admin/marketing?view=promotions&tab=active" replace />
            ),
          },
          {
            path: 'coupons',
            element: <MarketingWorkspaceRedirect view="coupons" />,
          },
          {
            // Category/brand rules moved into the central promotion editor.
            path: 'promo-rules',
            element: (
              <Navigate to="/admin/marketing?view=promotions&kind=category" replace />
            ),
          },
          {
            path: 'communication',
            lazy: async () => {
              const { CommunicationWorkspacePage } = await import(
                './app/admin/CommunicationWorkspacePage'
              );
              return { Component: CommunicationWorkspacePage };
            },
          },
          {
            // Phase 04 §7 — one communication workspace; the old moderation,
            // chat and outbox destinations are tabs of it now.
            path: 'moderation',
            element: <CommunicationWorkspaceRedirect defaultTab="reviews" />,
          },
          {
            path: 'chats',
            element: <CommunicationWorkspaceRedirect defaultTab="chat" />,
          },
          {
            path: 'outbox',
            element: <CommunicationWorkspaceRedirect defaultTab="history" />,
          },
          {
            // Phase 05 §1 — one Website Management workspace for every CMS surface.
            path: 'website',
            lazy: async () => {
              const { WebsiteWorkspacePage } = await import(
                './app/admin/WebsiteWorkspacePage'
              );
              return { Component: WebsiteWorkspacePage };
            },
          },
          {
            path: 'content',
            element: <Navigate to="/admin/website?tab=home" replace />,
          },
          {
            path: 'content/pages',
            element: <Navigate to="/admin/website?tab=pages" replace />,
          },
          {
            path: 'content/pages/:slug',
            element: <LegacyContentPageRedirect />,
          },
          {
            path: 'content/media',
            element: <Navigate to="/admin/website?tab=media" replace />,
          },
          {
            path: 'content/:kind',
            element: <LegacyContentRedirect />,
          },
          {
            // Phase 03 §8 — the single sales report replaces the retired
            // finance/treasury/payments/refunds consoles. Phase 05 leaves it
            // untouched: it is not part of the website or settings workspaces.
            path: 'reports/sales',
            lazy: async () => {
              const { SalesReportPage } = await import('./app/admin/SalesReportPage');
              return { Component: SalesReportPage };
            },
          },
          {
            // Phase 05 §8 — staff management is a tab of the settings workspace.
            path: 'users',
            element: <Navigate to="/admin/settings?tab=staff" replace />,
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
            // Telegram Business Notification Center §5. No role guard here on
            // purpose: the screen degrades per capability — admins manage the
            // installation, managers link and manage their own chat.
            path: 'settings/telegram',
            lazy: async () => {
              const { TelegramSettingsPage } = await import(
                './app/admin/TelegramSettingsPage'
              );
              return { Component: TelegramSettingsPage };
            },
          },
          {
            // Phase 05 §8 — the activity log is a tab of the settings workspace.
            path: 'audit',
            element: <Navigate to="/admin/settings?tab=history" replace />,
          },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
