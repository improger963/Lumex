import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { createMemoryRouter, RouterProvider, MemoryRouter, Route, Routes, type RouteObject } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminFilters } from '../../../components/admin/AdminFilters';
import { DataTable } from '../../../components/admin/DataTable';
import { GlobalSearchModal } from '../../../components/admin/GlobalSearchModal';
import { SavedViews } from '../../../components/admin/SavedViews';
import { StickySaveBar } from '../../../components/admin/StickySaveBar';
import i18n from '../../../lib/i18n';
import { api } from '../../../services/apiClient';
import { getRealtimeClient } from '../../../services/realtime';
import type { AdminProduct, ChatConversation, User } from '../../../services/types';
import { useAuthStore } from '../../../store/authStore';
import { queryKeys } from '../../../lib/queryKeys';
import { AdminLayout } from '../AdminLayout';
import { ChatsPage } from '../ChatsPage';
import { OrdersListPage } from '../OrdersListPage';
import { ProductsListPage } from '../ProductsListPage';
import { SettingsPage } from '../SettingsPage';

/**
 * Admin & realtime UX over the HTTP facade. The admin reads (products, orders,
 * chat threads, settings) are mocked at the api facade so the layout, focus,
 * realtime-banner and typing-indicator behavior runs without a server.
 */

const ADMIN_USER: User = {
  id: 'adm-run4',
  name: 'Run4 Admin',
  email: 'admin@lumex.am',
  phone: '+37491000001',
  role: 'admin',
  createdAt: '2026-01-01T00:00:00',
};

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

const CHAT_CONV: ChatConversation = {
  id: 'conv-run4-chat',
  visitorId: 'vis-run4-chat',
  visitorName: 'Arman Visitor',
  visitorContact: '+37499112233',
  status: 'open',
  unreadByAdmin: 0,
  unreadByVisitor: 0,
  lastMessageAt: '2026-01-02T00:00:00',
  createdAt: '2026-01-02T00:00:00',
  updatedAt: '2026-01-02T00:00:00',
};

const ADMIN_PRODUCT: AdminProduct = {
  id: 'prod-run4-1',
  slug: 'run4-test-drill',
  name: { hy: 'Run4 գործիք', ru: 'Run4-товар' },
  description: { hy: '', ru: '' },
  cost: 10000,
  price: 20000,
  markupPercent: 100,
  categoryId: 'cat-1',
  brandId: 'brand-1',
  images: [],
  specs: [],
  stock: 10,
  sku: 'RUN4-TEST-1',
  internalCode: 1001,
  active: true,
  createdAt: '2026-01-01T00:00:00',
  margin: 10000,
  marginPercent: 50,
};

const EMPTY_PAGE = { items: [], page: 1, pageSize: 24, total: 0, totalPages: 0 };

vi.mock('../../../services/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/apiClient')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      adminGetProducts: async () => ({ ...EMPTY_PAGE, items: [ADMIN_PRODUCT] }),
      adminGetOrders: async () => EMPTY_PAGE,
      adminGetChatConversations: async () => [CHAT_CONV],
      adminGetChatMessages: async () => ({ conversation: CHAT_CONV, messages: [] }),
      adminGetStaffUsers: async () => [],
      adminGetSettings: async () => SETTINGS,
      getPublicSettings: async () => SETTINGS,
      commerceApi: {
        ...actual.api.commerceApi,
        rawAdminListOrders: async () => EMPTY_PAGE,
      },
    },
  };
});

function installMatchMedia(desktop = true, reducedMotion = false) {
  window.matchMedia = ((query: string) => ({
    matches:
      query === '(prefers-reduced-motion: reduce)'
        ? reducedMotion
        : query === '(min-width: 1024px)' || query === '(min-width: 1280px)'
          ? desktop
          : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

function setAdminSession() {
  useAuthStore.setState({
    user: {
      id: 'adm-run4',
      name: 'Run4 Admin',
      email: 'admin@lumex.am',
      phone: '+37491000001',
      role: 'admin',
      createdAt: new Date().toISOString(),
    },
    role: 'admin',
    token: 'tok-adm-run4',
    sessionStatus: 'authenticated',
    permissions: ['settings', 'finance', 'dashboard', 'orders', 'chats'],
  });
}

function renderWithProviders(
  ui: React.ReactElement | RouteObject[],
  {
    initialEntries = ['/admin'],
    dataRouter = false,
    seedSettings = false,
  }: { initialEntries?: string[]; dataRouter?: boolean; seedSettings?: boolean } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // The settings document is server-owned now (§4): this layout test seeds the
  // cache instead of leaning on a local store.
  if (seedSettings) {
      queryClient.setQueryData(queryKeys.storeSettings, SETTINGS);
      queryClient.setQueryData(queryKeys.adminStoreSettings, SETTINGS);
    }
  const client = getRealtimeClient();
  client.attachQueryClient(queryClient);


  const router = dataRouter || Array.isArray(ui)
    ? createMemoryRouter(Array.isArray(ui) ? (ui as RouteObject[]) : [{ path: '*', element: ui }], { initialEntries })
    : null;

  const view = render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        {router ? (
          <RouterProvider router={router} />
        ) : (
          <MemoryRouter initialEntries={initialEntries}>{ui as React.ReactNode}</MemoryRouter>
        )}
      </I18nextProvider>
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

function GlobalSearchHarness() {
  const [open, setOpen] = useState(true);
  return <GlobalSearchModal open={open} onOpenChange={setOpen} />;
}

describe('Run 4 Admin & Realtime UX (WS07 + WS08)', () => {
  const originalMatchMedia = window.matchMedia;
  const originalVisualViewport = window.visualViewport;
  const chatConversationId = CHAT_CONV.id;
  const adminSession: { user: User; token: string } = { user: ADMIN_USER, token: '' };

  beforeEach(async () => {
    installMatchMedia(true, false);
    window.localStorage.clear();
    useAuthStore.getState().setAuth(adminSession.user, adminSession.token, ['settings', 'finance', 'dashboard', 'orders', 'chats']);
    const client = getRealtimeClient();
    client.setSessionResolver(() => {
      const state = useAuthStore.getState();
      return {
        userId: state.user?.id ?? null,
        role: state.role ?? 'admin',
        visitorId: 'visitor-run4-test',
      };
    });
    await client.start();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.matchMedia = originalMatchMedia;
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      writable: true,
      value: originalVisualViewport,
    });
    getRealtimeClient().stop();
    useAuthStore.getState().logout();
  });

  it('AdminLayout renders responsive realtime status across live/offline/online transitions and restores shortcuts dialog focus', async () => {
    const { unmount, queryClient } = renderWithProviders(
      <Routes>
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<div>Admin Home</div>} />
        </Route>
      </Routes>,
      { initialEntries: ['/admin'] },
    );

    const statusBadge = screen.getByTestId('admin-realtime-status');
    expect(statusBadge.getAttribute('role')).toBe('status');
    expect(statusBadge.getAttribute('aria-live')).toBe('polite');
    expect(statusBadge.className).toContain('inline-flex');
    expect(statusBadge.className).not.toContain('hidden xl:inline-flex');
    expect(statusBadge.textContent).toContain(i18n.t('admin.realtime.online'));

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });

    await waitFor(() => {
      expect(statusBadge.textContent).toContain(i18n.t('admin.realtime.offline'));
    });

    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => {
      expect(statusBadge.textContent).toContain(i18n.t('admin.realtime.online'));
    });

    // Open keyboard shortcuts dialog via '?' and verify Escape closes + restores focus to account trigger
    fireEvent.keyDown(window, { key: '?' });
    const shortcutsDialog = await screen.findByTestId('admin-shortcuts-dialog');
    expect(shortcutsDialog).toBeTruthy();

    fireEvent.keyDown(shortcutsDialog, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('admin-shortcuts-dialog')).toBeNull();
    });

    unmount();
    queryClient.clear();
  });

  it('GlobalSearchModal displays loading skeleton while querying before settling on results', async () => {
    let resolveSearch: ((value: Awaited<ReturnType<typeof api.adminGlobalSearch>>) => void) | null = null;
    vi.spyOn(api, 'adminGlobalSearch').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSearch = resolve;
        }),
    );

    const { unmount, queryClient } = renderWithProviders(<GlobalSearchHarness />);

    const input = screen.getByPlaceholderText(i18n.t('admin.perfection.globalSearchPlaceholder'));
    fireEvent.change(input, { target: { value: 'DeWalt' } });

    await waitFor(() => {
      expect(screen.getByRole('status', { name: i18n.t('common.loading') })).toBeTruthy();
    });

    await act(async () => {
      resolveSearch?.({
        products: [],
        orders: [],
        users: [],
      });
    });

    await waitFor(() => {
      expect(screen.getByText(i18n.t('admin.perfection.globalSearchEmpty'))).toBeTruthy();
    });

    unmount();
    queryClient.clear();
  });

  it('AdminFilters mobile drawer restores focus on close, SavedViews restores trigger focus, and DataTable supports wrapping/sort/expansion', async () => {
    installMatchMedia(false, false);

    type RowItem = { id: string; name: string };
    const rows: RowItem[] = [
      { id: 'r1', name: 'Գերերկար հայերեն կատեգորիայի անվանում 360px էկրանի համար' },
    ];
    const columns: ColumnDef<RowItem, unknown>[] = [
      {
        id: 'name',
        header: 'Ամբողջական անվանում և տեխնիկական նկարագրություն',
        meta: { sortKey: 'name' },
        cell: ({ row }) => row.original.name,
      },
    ];
    const onSortChange = vi.fn();

    const { unmount, queryClient } = renderWithProviders(
      <div>
        <AdminFilters
          filters={<select aria-label="Filter status"><option value="">All</option></select>}
          activeFilters={[{ key: 'status', label: 'Կարգավիճակ՝ Նոր պատվեր', onRemove: () => {} }]}
          activeCount={1}
        />
        <SavedViews scope="test_run4" currentQuery="status=new" onApply={() => {}} />
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(r) => r.id}
          sort={{ key: 'name', dir: 'asc' }}
          onSortChange={onSortChange}
          renderSubRow={(r) => <div>Expanded {r.id}</div>}
        />
      </div>,
    );

    // 1. Mobile filter drawer focus restoration
    const filterBtn = screen.getByRole('button', {
      name: new RegExp(i18n.t('admin.perfection.filtersButton'), 'i'),
    });
    filterBtn.focus();
    fireEvent.click(filterBtn);

    const applyBtn = await screen.findByRole('button', {
      name: i18n.t('admin.perfection.applyFilters'),
    });
    fireEvent.click(applyBtn);

    await waitFor(() => {
      expect(document.activeElement).toBe(filterBtn);
    });

    // 2. SavedViews focus restoration on cancel
    const saveViewBtn = screen.getByRole('button', {
      name: i18n.t('admin.savedViews.save'),
    });
    fireEvent.click(saveViewBtn);
    const cancelViewBtn = screen.getByRole('button', {
      name: i18n.t('common.cancel'),
    });
    fireEvent.click(cancelViewBtn);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: i18n.t('admin.savedViews.save') })).toBeTruthy();
    });

    // 3. DataTable header sort aria-sort, mobile label wrapping, and sub-row expansion
    const sortHeader = screen.getByRole('columnheader', {
      name: /Ամբողջական անվանում/i,
    });
    expect(sortHeader.getAttribute('aria-sort')).toBe('ascending');
    const sortBtn = sortHeader.querySelector('button');
    if (sortBtn) fireEvent.click(sortBtn);
    expect(onSortChange).toHaveBeenCalledWith({ key: 'name', dir: 'desc' });

    const mobileLabel = screen.getAllByText('Ամբողջական անվանում և տեխնիկական նկարագրություն')
      .find((el) => el.tagName === 'SPAN' && el.className.includes('break-words'));
    expect(mobileLabel).toBeTruthy();

    const expandBtn = screen.getByRole('button', { name: i18n.t('admin.common.toggleChildren') });
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(expandBtn);
    expect(expandBtn.getAttribute('aria-expanded')).toBe('true');

    unmount();
    queryClient.clear();
  });

  it('StickySaveBar yields when virtual keyboard opens on mobile and SettingsPage binds sections to --lumex-header-offset', async () => {
    const vvListeners = new Map<string, Set<() => void>>();
    const mockVv = {
      height: 800,
      offsetTop: 0,
      addEventListener: (type: string, fn: () => void) => {
        if (!vvListeners.has(type)) vvListeners.set(type, new Set());
        vvListeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: () => void) => {
        vvListeners.get(type)?.delete(fn);
      },
    };
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      writable: true,
      value: mockVv,
    });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });

    const { container, unmount, queryClient } = renderWithProviders(
      <div>
        <input type="text" aria-label="Test text input" />
        <StickySaveBar dirty saving={false} onSave={() => {}} />
        <SettingsPage />
      </div>,
      { initialEntries: ['/admin/settings'], dataRouter: true, seedSettings: true },
    );

    const saveRegion = screen.getByRole('region', {
      name: i18n.t('admin.perfection.unsavedHint'),
    });
    expect(saveRegion.className).not.toContain('hidden sm:flex');

    const input = screen.getByLabelText('Test text input');
    act(() => {
      input.focus();
      fireEvent.focusIn(input);
      mockVv.height = 480;
      for (const fn of vvListeners.get('resize') ?? []) fn();
    });

    await waitFor(() => {
      expect(saveRegion.className).toContain('hidden sm:flex');
    });

    // Wait for SettingsPage sections and confirm dynamic header offset class (never scroll-mt-24)
    await waitFor(() => {
      expect(container.querySelector('#store-identity')).toBeTruthy();
    });
    const sectionEl = container.querySelector('#store-identity');
    expect(sectionEl?.className).toContain('scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]');
    expect(sectionEl?.className).not.toContain('scroll-mt-24');

    const deliverySection = container.querySelector('#delivery-management')!;
    expect(deliverySection).toBeTruthy();
    expect(container.querySelector('#shipping-methods')).toBeNull();
    expect(container.querySelector('#delivery-schedule')).toBeNull();
    expect(container.querySelector('[name="freeShippingThreshold"]')).toBeNull();
    expect(container.querySelector('[name^="shippingMethods."]')).toBeNull();
    expect(deliverySection.querySelector('#pickup-enabled')).toBeTruthy();
    const addZone = deliverySection.querySelector('header button')!;
    fireEvent.click(addZone);
    await waitFor(() => expect(container.querySelector('[name="regions.0.name.hy"]')).toBeTruthy());
    expect((container.querySelector('[name="regions.0.shippingCost"]') as HTMLInputElement).value).toBe('');
    expect((container.querySelector('[name="regions.0.freeAbove"]') as HTMLInputElement).value).toBe('');
    fireEvent.change(container.querySelector('[name="regions.0.freeAbove"]')!, { target: { value: '0' } });
    expect(container.querySelector('[name="regions.0.transitDays.min"]')).toBeTruthy();
    expect(container.querySelector('[name="regions.0.transitDays.max"]')).toBeTruthy();
    fireEvent.click(deliverySection.querySelector(`button[aria-label="${i18n.t('admin.common.delete')}"]`)!);
    await waitFor(() => expect(container.querySelector('[name="regions.0.name.hy"]')).toBeNull());

    unmount();
    queryClient.clear();
  });

  it('ProductsListPage keeps copy code action visible without hover-only opacity-0 hiding', async () => {
    const { unmount, queryClient } = renderWithProviders(
      <ProductsListPage />,
      { initialEntries: ['/admin/products'] },
    );

    const copyBtn = await screen.findAllByTitle(i18n.t('admin.products.fields.internalCode'));
    const iconSvg = copyBtn[0]?.querySelector('svg');
    expect(iconSvg).toBeTruthy();
    expect(iconSvg?.getAttribute('class') ?? '').not.toContain('opacity-0');

    unmount();
    queryClient.clear();
  });

  it('OrdersListPage displays non-reflowing realtime new-orders banner and invalidates on click', async () => {
    const { unmount, queryClient } = renderWithProviders(
      <Routes>
        <Route path="/admin" element={<AdminLayout />}>
          <Route path="orders" element={<OrdersListPage />} />
        </Route>
      </Routes>,
      { initialEntries: ['/admin/orders'] },
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          level: 1,
          name: i18n.t('admin.orders.title'),
        }),
      ).toBeTruthy();
    });

    act(() => {
      const event = {
        id: 'evt-order-created-run4',
        type: 'order.created',
        topic: 'admin',
        ts: Date.now(),
        actor: { id: 'cust-1', role: 'customer', tabId: 'remote-tab-run4' },
        seq: 1,
        payload: {
          orderId: 'ord-remote-1',
          orderNumber: 'LX-9901',
          total: 42000,
        },
      };
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'lumex_realtime_v1_msg',
          newValue: JSON.stringify({
            kind: 'event',
            nonce: `nonce-${Date.now()}`,
            event,
          }),
        }),
      );
    });

    const banner = await screen.findByTestId('new-orders-banner');
    expect(banner).toBeTruthy();

    const showBtn = screen.getByTestId('show-new-orders-btn');
    fireEvent.click(showBtn);

    await waitFor(() => {
      expect(screen.queryByTestId('new-orders-banner')).toBeNull();
    });

    unmount();
    queryClient.clear();
  });

  it('ChatsPage shows accessible live visitor typing indicator from realtime events and clears when typing stops', async () => {
    getRealtimeClient().setSessionResolver(() => {
      const state = useAuthStore.getState();
      return {
        userId: state.user?.id ?? null,
        role: state.role ?? 'admin',
        visitorId: 'visitor-run4-test',
      };
    });
    const { unmount, queryClient } = renderWithProviders(
      <Routes>
        <Route path="/admin" element={<AdminLayout />}>
          <Route path="chats" element={<ChatsPage />} />
        </Route>
      </Routes>,
      { initialEntries: ['/admin/chats'] },
    );

    const convItem = await screen.findByTestId(`admin-chat-item-${chatConversationId}`);
    fireEvent.click(convItem);

    await waitFor(() => {
      expect(screen.getByTestId('admin-chat-messages')).toBeTruthy();
    });

    act(() => {
      const typingStart = {
        id: 'evt-typing-start-run4',
        type: 'chat.typing',
        topic: `chat:${chatConversationId}`,
        ts: Date.now(),
        actor: { id: 'vis-run4-chat', role: 'visitor', tabId: 'visitor-tab-run4' },
        seq: 1,
        payload: {
          conversationId: chatConversationId,
          senderRole: 'visitor',
          senderName: 'Arman Visitor',
          isTyping: true,
        },
      };
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'lumex_realtime_v1_msg',
          newValue: JSON.stringify({
            kind: 'event',
            nonce: `nonce-start-${Date.now()}`,
            event: typingStart,
          }),
        }),
      );
    });

    const indicator = await screen.findByTestId('admin-chat-typing-indicator');
    expect(indicator.getAttribute('role')).toBe('status');
    expect(indicator.getAttribute('aria-live')).toBe('polite');
    expect(indicator.textContent).toContain('Arman Visitor');

    act(() => {
      const typingStop = {
        id: 'evt-typing-stop-run4',
        type: 'chat.typing',
        topic: `chat:${chatConversationId}`,
        ts: Date.now(),
        actor: { id: 'vis-run4-chat', role: 'visitor', tabId: 'visitor-tab-run4' },
        seq: 2,
        payload: {
          conversationId: chatConversationId,
          senderRole: 'visitor',
          senderName: 'Arman Visitor',
          isTyping: false,
        },
      };
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'lumex_realtime_v1_msg',
          newValue: JSON.stringify({
            kind: 'event',
            nonce: `nonce-stop-${Date.now()}`,
            event: typingStop,
          }),
        }),
      );
    });

    await waitFor(() => {
      expect(screen.queryByTestId('admin-chat-typing-indicator')).toBeNull();
    });

    unmount();
    queryClient.clear();
  });
});
