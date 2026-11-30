import { lazy } from 'react';
import { createBrowserRouter } from 'react-router-dom';
import { PageLoader } from './components/common/PageLoader';
import { PublicLayout } from './app/public/PublicLayout';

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
const TrackOrderPage = lazy(() =>
  import('./app/public/TrackOrderPage').then((m) => ({
    default: m.TrackOrderPage,
  })),
);
const AccountPage = lazy(() =>
  import('./app/public/AccountPage').then((m) => ({ default: m.AccountPage })),
);
const LoginPage = lazy(() =>
  import('./app/public/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('./app/public/RegisterPage').then((m) => ({ default: m.RegisterPage })),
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
const NotFoundPage = lazy(() =>
  import('./app/public/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
);

export const router = createBrowserRouter([
  {
    path: '/',
    element: <PublicLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'catalog', element: <CatalogPage /> },
      { path: 'category/:slug', element: <CategoryPage /> },
      { path: 'brands', element: <BrandPage /> },
      { path: 'brands/:slug', element: <BrandPage /> },
      { path: 'brand/:slug', element: <BrandPage /> },
      { path: 'product/:slug', element: <ProductPage /> },
      { path: 'search', element: <SearchPage /> },
      { path: 'cart', element: <CartPage /> },
      { path: 'checkout', element: <CheckoutPage /> },
      { path: 'order-confirmation', element: <OrderConfirmationPage /> },
      { path: 'order-confirmation/:orderId', element: <OrderConfirmationPage /> },
      { path: 'order-confirmation/:id', element: <OrderConfirmationPage /> },
      { path: 'track-order', element: <TrackOrderPage /> },
      { path: 'account', element: <AccountPage /> },
      { path: 'login', element: <LoginPage /> },
      { path: 'register', element: <RegisterPage /> },
      { path: 'contact', element: <ContactPage /> },
      { path: 'legal/delivery', element: <DeliveryPage /> },
      { path: 'legal/returns', element: <ReturnsPage /> },
      { path: 'legal/privacy', element: <PrivacyPage /> },
      { path: 'legal/terms', element: <TermsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/admin/login',
    HydrateFallback: PageLoader,
    lazy: async () => {
      const { AdminLoginPage } = await import('./app/admin/AdminLoginPage');
      return { Component: AdminLoginPage };
    },
  },
  {
    path: '/admin',
    HydrateFallback: PageLoader,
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
        path: 'orders/:id',
        lazy: async () => {
          const { OrderDetailPage } = await import(
            './app/admin/OrderDetailPage'
          );
          return { Component: OrderDetailPage };
        },
      },
      {
        path: 'coupons',
        lazy: async () => {
          const { CouponsPage } = await import('./app/admin/CouponsPage');
          return { Component: CouponsPage };
        },
      },
      {
        path: 'users',
        lazy: async () => {
          const { UsersPage } = await import('./app/admin/UsersPage');
          return { Component: UsersPage };
        },
      },
      {
        path: 'settings',
        lazy: async () => {
          const { SettingsPage } = await import('./app/admin/SettingsPage');
          return { Component: SettingsPage };
        },
      },
    ],
  },
]);
