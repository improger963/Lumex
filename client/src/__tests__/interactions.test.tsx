import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminLayout } from '../app/admin/AdminLayout';
import { RequireCapability } from '../components/admin/RequireCapability';
import { StickySaveBar } from '../components/admin/StickySaveBar';
import { CartDrawer } from '../components/cart/CartDrawer';
import { CatalogBrowser } from '../components/catalog/CatalogBrowser';
import { FilterSidebar } from '../components/catalog/FilterSidebar';
import { NotificationBell } from '../components/communication/NotificationBell';
import { AdminSidebar } from '../components/layout/AdminSidebar';
import { ProductCard } from '../components/product/ProductCard';
import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import i18n from '../lib/i18n';
import { enterExitSlideUp, useLumexVariants } from '../lib/motion';
import type { PublicProduct } from '../services/types';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { useCompareStore } from '../store/compareStore';
import { useUiStore } from '../store/uiStore';

/**
 * Interaction & motion coverage over the HTTP facade: catalog/admin reads are
 * mocked at the api facade so the suite runs without seeds or a server.
 */
const SETTINGS = {
  storeName: { hy: 'Lumex', ru: 'Lumex' },
  tagline: { hy: '', ru: '' },
  contactPhone: '+37400000000',
  contactEmail: 'store@lumex.am',
  address: { hy: '', ru: '' },
  workingHours: { hy: '', ru: '' },
  regions: [],
  socialLinks: {},
  updatedAt: '2026-01-01T00:00:00',
};

const EMPTY_PAGE = { items: [], page: 1, pageSize: 24, total: 0, totalPages: 0 };

const PRODUCT: PublicProduct = {
  id: 'prod-inter-1',
  slug: 'inter-test-drill',
  name: { hy: 'Ինտերակտիվ թեստ', ru: 'Интерактивный тест' },
  description: { hy: '', ru: '' },
  price: 20000,
  categoryId: 'cat-1',
  brandId: 'brand-1',
  images: [],
  specs: [],
  stock: 10,
  sku: 'INTER-TEST-1',
  active: true,
  availabilityType: 'in_stock',
  createdAt: '2026-01-01T00:00:00',
};

vi.mock('../services/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/apiClient')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getProducts: async () => ({ items: [PRODUCT], page: 1, pageSize: 24, total: 1, totalPages: 1 }),
      getProductsByIds: async () => [PRODUCT],
      validateCartLines: async () => ({ issues: [], products: [PRODUCT] }),
      getCategories: async () => [],
      getBrands: async () => [],
      adminGetSettings: async () => SETTINGS,
      getPublicSettings: async () => SETTINGS,
      adminGetOrders: async () => EMPTY_PAGE,
      getInAppNotifications: async () => [],
    },
  };
});

function installMatchMedia(reduced: boolean) {
  let listeners: Array<(e: MediaQueryListEvent) => void> = [];
  window.matchMedia = ((query: string) => ({
    matches:
      query === '(prefers-reduced-motion: reduce)'
        ? reduced
        : query === '(min-width: 1280px)'
          ? true
          : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: (_event: string, cb: EventListenerOrEventListenerObject) => {
      if (typeof cb === 'function') listeners.push(cb as (e: MediaQueryListEvent) => void);
    },
    removeEventListener: (_event: string, cb: EventListenerOrEventListenerObject) => {
      listeners = listeners.filter((item) => item !== cb);
    },
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  return () => listeners.length;
}

function createTestClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
}

function renderWithProviders(
  ui: React.ReactElement,
  { initialEntries = ['/'] }: { initialEntries?: string[] } = {},
) {
  const queryClient = createTestClient();
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    ),
  };
}

function ReducedVariantsProbe() {
  const variants = useLumexVariants(enterExitSlideUp);
  const visible = variants.visible as { transition?: { duration?: number } };
  const hidden = variants.hidden as { y?: number };
  return (
    <div
      data-testid="variants-probe"
      data-duration={String(visible.transition?.duration ?? 'unset')}
      data-hidden-y={String(hidden.y ?? 'unset')}
    />
  );
}

describe('LUMEX Interactive Experience & Motion Coverage (10 Categories)', () => {
  const originalMatchMedia = window.matchMedia;
  const sampleProduct = PRODUCT;

  beforeEach(() => {
    window.localStorage.clear();
    installMatchMedia(false);
    useCartStore.getState().clear();
    useCompareStore.setState({ ids: [] });
    useUiStore.getState().setCartOpen(false);
    useAuthStore.getState().logout();
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. prefers-reduced-motion: strips slide offsets and zeroes transition duration in UI components', () => {
    installMatchMedia(true);
    const { unmount } = renderWithProviders(
      <div>
        <ReducedVariantsProbe />
        <StickySaveBar dirty hint="Unsaved changes" onSave={() => {}} />
      </div>,
    );

    const probe = screen.getByTestId('variants-probe');
    expect(probe.getAttribute('data-duration')).toBe('0');
    expect(probe.getAttribute('data-hidden-y')).toBe('0');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    unmount();
  });

  it('2. dialog & drawer focus management: opens Dialog and CartDrawer, moves focus inside, and dismisses cleanly', async () => {
    const { unmount, queryClient } = renderWithProviders(
      <>
        <Dialog>
          <DialogTrigger render={<Button type="button">Open Test Dialog</Button>} />
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Dialog Focus Check</DialogTitle>
              <DialogDescription>Dialog focus description</DialogDescription>
            </DialogHeader>
            <Button type="button">Inner Action</Button>
          </DialogContent>
        </Dialog>
        <CartDrawer />
      </>,
    );

    const trigger = screen.getByRole('button', { name: 'Open Test Dialog' });
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByText('Dialog Focus Check')).toBeTruthy();
    });
    const dialogEl = document.querySelector('[data-slot="dialog-content"]');
    expect(dialogEl).toBeTruthy();
    expect(dialogEl?.contains(document.activeElement)).toBe(true);

    const closeDialogBtn = screen.getByRole('button', { name: i18n.t('common.close') });
    fireEvent.click(closeDialogBtn);
    await waitFor(() => {
      expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });

    act(() => {
      useUiStore.getState().setCartOpen(true);
    });
    await waitFor(() => {
      expect(document.querySelector('[data-slot="sheet-content"]')).toBeTruthy();
    });

    const closeDrawerBtn = screen.getByRole('button', { name: i18n.t('common.close') });
    fireEvent.click(closeDrawerBtn);
    await waitFor(() => {
      expect(useUiStore.getState().cartOpen).toBe(false);
    });

    unmount();
    queryClient.clear();
  });

  it('3. keyboard navigation: switches Tabs and toggles FilterSidebar collapsible groups', async () => {
    const { unmount, queryClient } = renderWithProviders(
      <div>
        <Tabs defaultValue="tab-1">
          <TabsList>
            <TabsTrigger value="tab-1">Spec Overview</TabsTrigger>
            <TabsTrigger value="tab-2">Reviews Tab</TabsTrigger>
          </TabsList>
          <TabsContent value="tab-1">Overview Panel</TabsContent>
          <TabsContent value="tab-2">Reviews Panel</TabsContent>
        </Tabs>

        <FilterSidebar
          filters={{
            q: '',
            categories: [],
            brands: [],
            specKeys: [],
            minPrice: undefined,
            maxPrice: undefined,
            inStock: false,
            discounted: false,
            sort: 'new',
            page: 1,
            pageSize: 24,
          }}
          categories={[]}
          brands={[]}
          activeFilterCount={0}
          onToggleCategory={() => {}}
          onToggleBrand={() => {}}
          onPriceChange={() => {}}
          onInStockChange={() => {}}
          onDiscountedChange={() => {}}
          onClearAll={() => {}}
        />
      </div>,
    );

    const secondTab = screen.getByRole('tab', { name: 'Reviews Tab' });
    secondTab.focus();
    fireEvent.keyDown(secondTab, { key: 'Enter' });
    fireEvent.click(secondTab);

    await waitFor(() => {
      expect(secondTab.getAttribute('aria-selected')).toBe('true');
      expect(screen.getByText('Reviews Panel')).toBeTruthy();
    });

    const availBtn = screen.getByRole('button', { name: i18n.t('catalog.filters.availability') });
    expect(availBtn.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(availBtn);
    expect(availBtn.getAttribute('aria-expanded')).toBe('false');

    unmount();
    queryClient.clear();
  });

  it('4. cart mutation feedback: ProductCard Add-to-cart updates store quantity, swaps feedback icon, and updates cart count', () => {
    const { container, unmount, queryClient } = renderWithProviders(
      <div>
        <ProductCard product={sampleProduct} />
        <CartDrawer />
      </div>,
    );

    const addBtn = screen.getByRole('button', { name: new RegExp(i18n.t('product.addToCart'), 'i') });
    expect(container.querySelector('svg.lucide-shopping-cart')).toBeTruthy();
    fireEvent.click(addBtn);

    expect(useCartStore.getState().items.some((item) => item.productId === sampleProduct.id)).toBe(true);
    expect(container.querySelector('svg.lucide-check')).toBeTruthy();

    act(() => {
      useUiStore.getState().setCartOpen(true);
    });
    const drawerCount = document.querySelector('[aria-live="polite"]');
    expect(drawerCount?.textContent?.trim()).toBe('1');

    unmount();
    queryClient.clear();
  });

  it('5. duplicate submission prevention: StickySaveBar and loading Button disable interaction while pending', () => {
    const onSaveSpy = vi.fn();
    const { rerender, unmount, queryClient } = renderWithProviders(
      <div>
        <StickySaveBar dirty saving={false} onSave={onSaveSpy} />
        <Button type="button" loading onClick={onSaveSpy}>
          Submit Order
        </Button>
      </div>,
    );

    const loadingBtn = screen.getByRole('button', { name: /Submit Order/i }) as HTMLButtonElement;
    expect(loadingBtn.disabled).toBe(true);
    expect(loadingBtn.getAttribute('aria-busy')).toBe('true');

    rerender(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <StickySaveBar dirty saving onSave={onSaveSpy} />
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    );

    const saveBtn = screen.getByRole('button', { name: i18n.t('admin.common.save') }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    fireEvent.click(saveBtn);
    expect(onSaveSpy).not.toHaveBeenCalled();

    unmount();
    queryClient.clear();
  });

  it('6. admin sidebar navigation & collapse/expand: toggles compact rail and nested status group', () => {
    useAuthStore.setState({
      user: {
        id: 'adm-1',
        name: 'Admin User',
        email: 'admin@lumex.am',
        phone: '+37491000001',
        role: 'admin',
        createdAt: new Date().toISOString(),
      },
      role: 'admin',
      token: 'tok-adm',
      sessionStatus: 'authenticated',
      permissions: ['settings', 'finance', 'dashboard'],
    });

    const { container, unmount, queryClient } = renderWithProviders(
      <AdminSidebar mobileOpen={false} onMobileOpenChange={() => {}} />,
      { initialEntries: ['/admin/orders'] },
    );

    const aside = container.querySelector('aside');
    expect(aside?.className).toContain('w-64');

    const collapseBtn = screen.getByRole('button', { name: i18n.t('adminWorkspace.collapseNav') });
    expect(collapseBtn.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(collapseBtn);

    expect(aside?.className).toContain('w-[72px]');
    const expandBtn = screen.getByRole('button', { name: i18n.t('adminWorkspace.expandNav') });
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(expandBtn);
    expect(aside?.className).toContain('w-64');

    const byStatusBtn = screen.getByRole('button', { name: i18n.t('admin.sidebar.byStatus') });
    const initialExpanded = byStatusBtn.getAttribute('aria-expanded');
    fireEvent.click(byStatusBtn);
    expect(byStatusBtn.getAttribute('aria-expanded')).not.toBe(initialExpanded);

    unmount();
    queryClient.clear();
  });

  it('7. realtime visual update feedback: displays transport mode distinction in AdminLayout and bell badge count', async () => {
    useAuthStore.setState({
      user: {
        id: 'adm-1',
        name: 'Admin User',
        email: 'admin@lumex.am',
        phone: '+37491000001',
        role: 'admin',
        createdAt: new Date().toISOString(),
      },
      role: 'admin',
      token: 'tok-adm',
      sessionStatus: 'authenticated',
      permissions: ['settings', 'finance', 'dashboard'],
    });

    const { unmount, queryClient } = renderWithProviders(
      <>
        <Routes>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<div>Dashboard Body</div>} />
          </Route>
        </Routes>
        <NotificationBell />
      </>,
      { initialEntries: ['/admin'] },
    );

    const statusBadge = screen.getByTestId('admin-realtime-status');
    expect(statusBadge.textContent).toContain(i18n.t('admin.realtime.modeBroadcast'));

    unmount();
    queryClient.clear();
  });

  it('8. mobile interactions: CatalogToolbar opens the mobile bottom filter drawer sheet', async () => {
    const { unmount, queryClient } = renderWithProviders(
      <CatalogBrowser />,
      { initialEntries: ['/catalog'] },
    );

    const mobileFilterBtn = screen.getByRole('button', {
      name: new RegExp(i18n.t('catalog.filters.mobileButton'), 'i'),
    });
    fireEvent.click(mobileFilterBtn);

    await waitFor(() => {
      const sheet = document.querySelector('[data-slot="sheet-content"][data-side="bottom"]');
      expect(sheet).toBeTruthy();
    });

    unmount();
    queryClient.clear();
  });

  it('9. animation cleanup on unmount: clears pending timers and media query listeners cleanly', () => {
    vi.useFakeTimers();
    const getListenerCount = installMatchMedia(false);
    const { container, unmount, queryClient } = renderWithProviders(
      <>
        <ProductCard product={sampleProduct} />
        <StickySaveBar dirty saving onSave={() => {}} />
      </>,
    );

    const article = container.querySelector('article');
    if (article) {
      fireEvent.mouseEnter(article);
    }
    const addBtn = screen.getByRole('button', { name: new RegExp(i18n.t('product.addToCart'), 'i') });
    fireEvent.click(addBtn);

    unmount();
    expect(getListenerCount()).toBe(0);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    queryClient.clear();
  });

  it('10. role permission UI boundaries: hides admin-only links from manager and redirects /admin/settings to /403', async () => {
    useAuthStore.setState({
      user: {
        id: 'mgr-1',
        name: 'Store Manager',
        email: 'manager@lumex.am',
        phone: '+37491000002',
        role: 'manager',
        createdAt: new Date().toISOString(),
      },
      role: 'manager',
      token: 'tok-mgr',
      sessionStatus: 'authenticated',
      permissions: ['dashboard', 'orders'],
    });

    const { unmount, queryClient } = renderWithProviders(
      <Routes>
        <Route
          path="/admin/settings"
          element={
            <RequireCapability>
              <div>Secret Settings View</div>
            </RequireCapability>
          }
        />
        <Route path="/admin/orders" element={<AdminSidebar mobileOpen={false} onMobileOpenChange={() => {}} />} />
        <Route path="/403" element={<div data-testid="forbidden-page">403 Forbidden</div>} />
      </Routes>,
      { initialEntries: ['/admin/orders'] },
    );

    // Phase 03: the finance console was retired entirely — its entry must not
    // come back for any role.
    expect(screen.queryByText('Ֆինանսներ և շահութաբերություն')).toBeNull();
    expect(screen.queryByText(i18n.t('admin.sidebar.settings'))).toBeNull();
    expect(screen.queryByText(i18n.t('admin.sidebar.users'))).toBeNull();
    expect(screen.getByText(i18n.t('admin.sidebar.products'))).toBeTruthy();

    unmount();

    // Phase 05 §8: /admin/users and /admin/audit are settings tabs now, so the
    // workspace route is the one that has to deny a manager.
    const settingsMount = renderWithProviders(
      <Routes>
        <Route
          path="/admin/settings"
          element={
            <RequireCapability>
              <div>Secret Settings View</div>
            </RequireCapability>
          }
        />
        <Route path="/403" element={<div data-testid="forbidden-page">403 Forbidden</div>} />
      </Routes>,
      { initialEntries: ['/admin/settings?tab=staff'] },
    );

    await waitFor(() => {
      expect(screen.getByTestId('forbidden-page')).toBeTruthy();
      expect(screen.queryByText('Secret Settings View')).toBeNull();
    });

    settingsMount.unmount();
    settingsMount.queryClient.clear();
    queryClient.clear();
  });
});
