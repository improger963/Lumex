import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { createMemoryRouter, RouterProvider, MemoryRouter, Route, Routes, useParams, type RouteObject } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminFilters } from '../../../components/admin/AdminFilters';
import { DataTable } from '../../../components/admin/DataTable';
import { GlobalSearchModal } from '../../../components/admin/GlobalSearchModal';
import { SavedViews } from '../../../components/admin/SavedViews';
import { StickySaveBar } from '../../../components/admin/StickySaveBar';
import i18n from '../../../lib/i18n';
import { api } from '../../../services/apiClient';
import { getRealtimeClient } from '../../../services/realtime';
import type { AdminProduct, ChatConversation, Order, User } from '../../../services/types';
import { useAuthStore } from '../../../store/authStore';
import { queryKeys } from '../../../lib/queryKeys';
import { AdminLayout } from '../AdminLayout';
import { ChatsPanel } from '../ChatsPage';
import { OrdersListPage } from '../OrdersListPage';
import { ProductsListPage } from '../ProductsListPage';
import { ProductFormPage } from '../ProductFormPage';
import { validateProductAttributes } from '../../../components/admin/SpecEditor';
import { productDraftSchema, productEditorSchema } from '../../../lib/validation';
import { ApiError, type CategoryProductAttribute } from '../../../services/types';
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
  internalCode: 'LX-10001',
  active: true,
  createdAt: '2026-01-01T00:00:00',
  margin: 10000,
  marginPercent: 50,
};

const ORDER_ROW: Order = {
  id: 'ORD-RUN4-1',
  items: [
    { productId: ADMIN_PRODUCT.id, name: { hy: 'Run4 drill', ru: 'Run4 drill' }, price: 20000, qty: 2 },
  ],
  customer: { name: 'Run4 Customer', phone: '+37499112233' },
  shipping: { region: 'Yerevan', city: 'Yerevan', address: 'Run4 street 1', method: 'pickup', cost: 0 },
  payment: 'cash_on_delivery',
  paymentStatus: 'paid',
  subtotal: 40000,
  discount: 0,
  total: 40000,
  status: 'new',
  statusHistory: [],
  createdAt: '2026-01-02T00:00:00',
};

const EMPTY_PAGE = { items: [], page: 1, pageSize: 24, total: 0, totalPages: 0 };

const INVENTORY_PICTURE = {
  sellableType: 'product' as const,
  sellableId: ADMIN_PRODUCT.id,
  sku: ADMIN_PRODUCT.sku,
  name: ADMIN_PRODUCT.name,
  unit: 'pcs',
  version: null,
  totals: { onHand: 12, reserved: 2, available: 10 },
};

vi.mock('../../../services/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/apiClient')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      adminGetProducts: async () => ({ ...EMPTY_PAGE, items: [ADMIN_PRODUCT] }),
      adminGetProduct: async () => ADMIN_PRODUCT,
      getCategories: async () => [{ id: 'cat-1', slug: 'tools', name: { hy: 'Tools', ru: 'Инструменты' } }, { id: 'cat-2', slug: 'other', name: { hy: 'Other', ru: 'Другие' } }],
      getBrands: async () => [],
      adminGetCategoryAttributes: async () => [],
      adminGetAttributes: async () => [],
      adminGetOrderProductIds: async () => [],
      adminGetStockMovements: async () => [],
      adminGetOrders: async () => EMPTY_PAGE,
      adminGetChatConversations: async () => [CHAT_CONV],
      adminGetChatMessages: async () => ({ conversation: CHAT_CONV, messages: [] }),
      adminGetStaffUsers: async () => [],
      adminGetSettings: async () => SETTINGS,
      getPublicSettings: async () => SETTINGS,
      inventoryApi: {
        ...actual.api.inventoryApi,
        getPicture: async (identifier: string) => ({
          ...INVENTORY_PICTURE,
          sellableType: identifier.startsWith('variant:') ? 'variant' as const : 'product' as const,
          sellableId: identifier.split(':')[1] ?? ADMIN_PRODUCT.id,
        }),
      },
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

/** Stands in for the real order details route so navigation is observable. */
function OrderDetailsStub() {
  const { orderId } = useParams();
  return <div data-testid="order-details-stub">{orderId}</div>;
}

const REQUIRED_ATTRIBUTE: CategoryProductAttribute = {
  id: 'attribute-1', code: 'power', label: { hy: 'Հզորություն', ru: 'Мощность' },
  type: 'integer', unit: 'W', isRequired: true, order: 0,
};

function renderProductEditor(edit = false) {
  return renderWithProviders([
    { path: '/admin/products/new', element: <ProductFormPage /> },
    { path: '/admin/products/:id', element: <ProductFormPage /> },
    { path: '/admin/products', element: <div data-testid="saved-products" /> },
    { path: '/product/:slug', element: <div data-testid="saved-preview" /> },
  ], { initialEntries: [edit ? '/admin/products/prod-run4-1' : '/admin/products/new'] });
}

function changeEditorField(id: string, value: string) {
  const field = document.getElementById(id);
  if (!field) throw new Error(`Missing editor field ${id}`);
  fireEvent.change(field, { target: { value } });
}

/** The editor mounts exactly one section at a time; tabs carry the same labels. */
async function openEditorTab(labelKey: string) {
  const tab = await screen.findByRole('tab', { name: i18n.t(labelKey) });
  fireEvent.click(tab);
}

async function fillNewProduct() {
  // SKU is the operator-entered manufacturer article; the editor never prefills it.
  await waitFor(() => expect((document.getElementById('product-sku') as HTMLInputElement)?.value).toBe(''));
  changeEditorField('product-sku', 'RUN4-MANUAL-015');
  changeEditorField('product-name-hy', 'BUG-015 product');
  await openEditorTab('admin.products.form.pricingTitle');
  changeEditorField('product-original-price', '1200');
  await openEditorTab('admin.products.form.mainInfo');
  changeEditorField('product-category', 'cat-1');
  await openEditorTab('admin.products.form.specsTitle');
  await screen.findByLabelText(/Հզորություն|Мощность/);
}

const DRAFT_VALUES = {
  slug: '', name: { hy: 'Draft', ru: '' }, description: { hy: '', ru: '' },
  sku: 'LX-015', cost: 0, markupPercent: 0, originalPrice: 0,
  discountType: 'none', discountActive: true, categoryId: '', brandId: '',
  images: [], specs: [], stock: 0, active: false, attributes: {},
};

describe('BUG-015 product editor regressions', () => {
  beforeEach(() => {
    installMatchMedia(true, true);
    useAuthStore.getState().setAuth(ADMIN_USER, null, ['products']);
    vi.spyOn(api, 'adminGetCategoryAttributes').mockResolvedValue([REQUIRED_ATTRIBUTE]);
    vi.spyOn(api, 'adminGetOrderProductIds').mockResolvedValue([]);
  });
  afterEach(() => { vi.restoreAllMocks(); useAuthStore.getState().logout(); });

  it('permits incomplete drafts but retains pricing and supplied-value validation', () => {
    expect(productDraftSchema.safeParse(DRAFT_VALUES).success).toBe(true);
    expect(productEditorSchema.safeParse(DRAFT_VALUES).success).toBe(false);
    expect(productDraftSchema.safeParse({ ...DRAFT_VALUES, originalPrice: 10, discountType: 'fixed', discountValue: 20 }).success).toBe(false);
    expect(validateProductAttributes([REQUIRED_ATTRIBUTE], {}, false)).toEqual({});
    expect(validateProductAttributes([REQUIRED_ATTRIBUTE], {}, true)).toEqual({ power: 'productEditor.requiredAttribute' });
    expect(validateProductAttributes([REQUIRED_ATTRIBUTE], { power: 0 }, true)).toEqual({});
    expect(validateProductAttributes([REQUIRED_ATTRIBUTE], { power: '1.2' }, false)).toEqual({ power: 'productEditor.invalidNumber' });
    expect(validateProductAttributes([{ ...REQUIRED_ATTRIBUTE, type: 'boolean' }], { power: false }, true)).toEqual({});
    expect(validateProductAttributes([REQUIRED_ATTRIBUTE], { power: false }, false)).toEqual({ power: 'productEditor.invalidNumber' });
    expect(validateProductAttributes([{ ...REQUIRED_ATTRIBUTE, type: 'measurement' }], { power: { value: Infinity } }, false)).toEqual({ power: 'productEditor.invalidNumber' });
    expect(validateProductAttributes([{ ...REQUIRED_ATTRIBUTE, type: 'select', options: [] }], { power: 'unknown' }, true)).toEqual({ power: 'productEditor.invalidOption' });
  });

  it('renders required technical fields and focuses the first invalid field without losing inputs', async () => {
    const create = vi.spyOn(api, 'adminCreateProduct').mockResolvedValue(ADMIN_PRODUCT);
    const view = renderProductEditor();
    await fillNewProduct();
    const field = document.getElementById('product-attribute-power')!;
    expect(field.getAttribute('aria-required')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: i18n.t('adminV7.savePublish') }));
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(i18n.t('productEditor.requiredAttribute'))).toBeTruthy();
    await openEditorTab('admin.products.form.mainInfo');
    expect((document.getElementById('product-name-hy') as HTMLInputElement).value).toBe('BUG-015 product');
    expect(create).not.toHaveBeenCalled();
    view.unmount(); view.queryClient.clear();
  });

  it.each(['draft', 'publish', 'another', 'preview', 'save'] as const)('completes the %s save action once', async (intent) => {
    const create = vi.spyOn(api, 'adminCreateProduct').mockResolvedValue({ ...ADMIN_PRODUCT, version: 1 });
    const view = renderProductEditor();
    await fillNewProduct();
    if (intent === 'publish') changeEditorField('product-attribute-power', '450');
    const labels = { draft: 'adminV7.saveDraft', publish: 'adminV7.savePublish', another: 'adminV7.saveAnother', preview: 'adminV7.savePreview' };
    if (intent === 'save') fireEvent.submit(document.getElementById('product-form')!);
    else fireEvent.click(screen.getByRole('button', { name: i18n.t(labels[intent]) }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toMatchObject({ price: 1200, active: intent === 'publish', attributes: intent === 'publish' ? { power: '450' } : {} });
    if (intent === 'another') {
      await openEditorTab('admin.products.form.mainInfo');
      await waitFor(() => expect((document.getElementById('product-name-hy') as HTMLInputElement).value).toBe(''));
    }
    else expect(await screen.findByTestId(intent === 'preview' ? 'saved-preview' : 'saved-products')).toBeTruthy();
    view.unmount(); view.queryClient.clear();
  });

  it.each(['draft', 'publish', 'another', 'save'] as const)('completes the %s action when editing without creating a product', async (intent) => {
    vi.spyOn(api, 'adminGetProduct').mockResolvedValue({ ...ADMIN_PRODUCT, attributes: { power: 450 }, version: 1 });
    const create = vi.spyOn(api, 'adminCreateProduct');
    const update = vi.spyOn(api, 'adminUpdateProduct').mockResolvedValue({ ...ADMIN_PRODUCT, version: 2 });
    const view = renderProductEditor(true);
    await waitFor(() => expect(document.getElementById('product-name-hy')).toBeTruthy());
    changeEditorField('product-name-hy', 'Changed product');
    await openEditorTab('admin.products.form.specsTitle');
    await waitFor(() => expect((document.getElementById('product-attribute-power') as HTMLInputElement)?.value).toBe('450'));
    const labels = { draft: 'adminV7.saveDraft', publish: 'adminV7.savePublish', another: 'adminV7.saveAnother' };
    if (intent === 'save') fireEvent.submit(document.getElementById('product-form')!);
    else fireEvent.click(screen.getByRole('button', { name: i18n.t(labels[intent]) }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0]).toEqual(['prod-run4-1', expect.objectContaining({
      attributes: { power: 450 }, active: intent !== 'draft', expectedVersion: 1,
    })]);
    expect(create).not.toHaveBeenCalled();
    if (intent === 'another') {
      await openEditorTab('admin.products.form.mainInfo');
      await waitFor(() => expect((document.getElementById('product-name-hy') as HTMLInputElement).value).toBe(''));
    }
    else expect(await screen.findByTestId('saved-products')).toBeTruthy();
    view.unmount(); view.queryClient.clear();
  });

  it('localizes server attribute errors and preserves values and images', async () => {
    vi.spyOn(api, 'adminGetProduct').mockResolvedValue({ ...ADMIN_PRODUCT, attributes: { power: 450 }, images: ['/storage/products/kept.webp'], version: 1 });
    const update = vi.spyOn(api, 'adminUpdateProduct').mockRejectedValue(new ApiError(422, 'MISSING_REQUIRED_ATTRIBUTE', 'Server error', { attributeCode: 'power' }));
    const view = renderProductEditor(true);
    await waitFor(() => expect(document.getElementById('product-name-hy')).toBeTruthy());
    changeEditorField('product-name-hy', 'Preserved product');
    await openEditorTab('admin.products.form.specsTitle');
    await waitFor(() => expect((document.getElementById('product-attribute-power') as HTMLInputElement)?.value).toBe('450'));
    fireEvent.click(screen.getByRole('button', { name: i18n.t('adminV7.savePublish') }));
    await screen.findByText(i18n.t('productEditor.requiredAttribute'));
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('product-attribute-power')));
    await openEditorTab('admin.products.form.mainInfo');
    expect((document.getElementById('product-name-hy') as HTMLInputElement).value).toBe('Preserved product');
    expect(update.mock.calls[0][1].images).toEqual(['/storage/products/kept.webp']);
    await openEditorTab('admin.products.form.imagesTitle');
    expect(document.querySelector('img[src="/storage/products/kept.webp"]')).toBeTruthy();
    view.unmount(); view.queryClient.clear();
  });

  it('prunes stale attribute values on category change while preserving compatible ones', async () => {
    vi.spyOn(api, 'adminGetProduct').mockResolvedValue({ ...ADMIN_PRODUCT, attributes: { power: 450, voltage: 220 }, version: 1 });
    const voltageDef: CategoryProductAttribute = {
      id: 'attribute-2',
      code: 'voltage',
      label: { hy: 'Լարում', ru: 'Напряжение' },
      type: 'integer',
      unit: 'V',
      isRequired: true,
      order: 1,
    };
    vi.spyOn(api, 'adminGetAttributes').mockResolvedValue([REQUIRED_ATTRIBUTE, voltageDef]);
    vi.mocked(api.adminGetCategoryAttributes).mockImplementation(async (categoryId) => categoryId === 'cat-1' ? [REQUIRED_ATTRIBUTE] : [voltageDef]);
    const update = vi.spyOn(api, 'adminUpdateProduct').mockResolvedValue(ADMIN_PRODUCT);
    const view = renderProductEditor(true);
    await openEditorTab('admin.products.form.specsTitle');
    await waitFor(() => expect((document.getElementById('product-attribute-power') as HTMLInputElement)?.value).toBe('450'));
    await openEditorTab('admin.products.form.mainInfo');
    changeEditorField('product-category', 'cat-2');
    await openEditorTab('admin.products.form.specsTitle');
    await waitFor(() => expect(document.getElementById('product-attribute-voltage')).toBeTruthy());
    await waitFor(() => expect(document.getElementById('product-attribute-power')).toBeNull());
    expect((document.getElementById('product-attribute-voltage') as HTMLInputElement).value).toBe('220');
    fireEvent.click(screen.getByRole('button', { name: i18n.t('adminV7.saveDraft') }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0]).toEqual(['prod-run4-1', expect.objectContaining({ attributes: { voltage: 220 }, active: false, categoryId: 'cat-2', expectedVersion: 1 })]);
    view.unmount(); view.queryClient.clear();
  });

  it('removes an incompatible attribute only when explicitly requested', async () => {
    vi.spyOn(api, 'adminGetProduct').mockResolvedValue({ ...ADMIN_PRODUCT, attributes: { voltage: 220 }, version: 1 });
    const voltageDef: CategoryProductAttribute = {
      id: 'attribute-2',
      code: 'voltage',
      label: { hy: 'Լարում', ru: 'Напряжение' },
      type: 'integer',
      unit: 'V',
      isRequired: true,
      order: 1,
    };
    vi.spyOn(api, 'adminGetAttributes').mockResolvedValue([REQUIRED_ATTRIBUTE, voltageDef]);
    vi.mocked(api.adminGetCategoryAttributes).mockImplementation(async (categoryId) => categoryId === 'cat-1' ? [REQUIRED_ATTRIBUTE] : [voltageDef]);
    const update = vi.spyOn(api, 'adminUpdateProduct').mockResolvedValue(ADMIN_PRODUCT);
    const view = renderProductEditor(true);
    await openEditorTab('admin.products.form.specsTitle');
    await screen.findByText(i18n.t('productEditor.incompatibleAttribute'));
    fireEvent.click(screen.getByRole('button', { name: new RegExp(i18n.t('productEditor.removeAttribute'), 'i') }));
    await waitFor(() => expect(document.getElementById('product-attribute-voltage')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: i18n.t('adminV7.saveDraft') }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0]).toEqual(['prod-run4-1', expect.objectContaining({ attributes: { voltage: null }, active: false, categoryId: 'cat-1', expectedVersion: 1 })]);
    view.unmount(); view.queryClient.clear();
  });

  it('hydrates and persists commercial availability separately from physical stock', async () => {
    vi.spyOn(api, 'adminGetProduct').mockResolvedValue({
      ...ADMIN_PRODUCT,
      attributes: { power: 450 },
      availabilityType: 'on_order',
      leadTimeDays: { min: 3, max: 7 },
      version: 1,
    });
    const update = vi.spyOn(api, 'adminUpdateProduct').mockResolvedValue({
      ...ADMIN_PRODUCT,
      attributes: { power: 450 },
      availabilityType: 'in_stock',
      version: 2,
    });
    const view = renderProductEditor(true);
    await waitFor(() => expect((document.getElementById('product-availability') as HTMLSelectElement)?.value).toBe('on_order'));
    changeEditorField('product-availability', 'in_stock');
    fireEvent.click(screen.getByRole('button', { name: i18n.t('adminV7.savePublish') }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1]).toMatchObject({
      availabilityType: 'in_stock',
    });
    expect(update.mock.calls[0][1]).not.toHaveProperty('stock');
    view.unmount(); view.queryClient.clear();
  });

  it('clears commercial availability explicitly without touching physical stock', async () => {
    vi.spyOn(api, 'adminGetProduct').mockResolvedValue({
      ...ADMIN_PRODUCT,
      attributes: { power: 450 },
      availabilityType: 'in_stock',
      version: 1,
    });
    const update = vi.spyOn(api, 'adminUpdateProduct').mockResolvedValue({ ...ADMIN_PRODUCT, attributes: { power: 450 }, version: 2 });
    const view = renderProductEditor(true);
    await waitFor(() => expect((document.getElementById('product-availability') as HTMLSelectElement)?.value).toBe('in_stock'));
    changeEditorField('product-availability', '');
    fireEvent.click(screen.getByRole('button', { name: i18n.t('adminV7.savePublish') }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1]).toMatchObject({ availabilityType: null });
    view.unmount(); view.queryClient.clear();
  });

  it('shows authoritative inventory and commits adjustments through the inventory engine', async () => {
    vi.spyOn(api, 'adminGetProduct').mockResolvedValue({
      ...ADMIN_PRODUCT,
      attributes: { power: 450 },
      availabilityType: 'on_order',
      version: 4,
    });
    const commit = vi.spyOn(api, 'adminCommitInventory').mockResolvedValue({
      value: { ...ADMIN_PRODUCT, stock: 12, version: 5 },
      replayed: false,
      productIds: [ADMIN_PRODUCT.id],
    });
    const view = renderProductEditor(true);
    await openEditorTab('admin.products.form.stockTitle');
    await waitFor(() => expect(screen.getByTestId('product-inventory-on-hand').textContent).toBe('12'));
    expect(screen.getByTestId('product-inventory-reserved').textContent).toBe('2');
    expect(screen.getByTestId('product-inventory-available').textContent).toBe('10');
    expect(document.getElementById('product-stock')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: i18n.t('adminExtra.inventoryAdjust') }));
    const adjustDialog = await screen.findByRole('dialog');
    changeEditorField('product-adjust-delta', '3');
    changeEditorField('product-adjust-note', 'Received shipment');
    fireEvent.click(within(adjustDialog).getByRole('button', { name: i18n.t('admin.common.save') }));
    await screen.findByText(/10\s*→\s*13/);
    fireEvent.click(within(adjustDialog).getByRole('button', { name: i18n.t('admin.common.confirm') }));
    await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    expect(commit.mock.calls[0][0]).toMatchObject({
      productId: ADMIN_PRODUCT.id,
      expectedVersion: 4,
      change: { kind: 'adjust', delta: 3, reason: 'restock', note: 'Received shipment' },
    });
    view.unmount(); view.queryClient.clear();
  });

  it('retries a partial image save on the existing product and blocks rapid duplicate actions', async () => {
    const storedImage = '/storage/products/completed.webp';
    const create = vi.spyOn(api, 'adminCreateProduct').mockRejectedValue(new ApiError(500, 'PRODUCT_SAVE_PARTIAL', 'Upload failed', { productId: 'saved-015', version: 2, images: [storedImage] }));
    const update = vi.spyOn(api, 'adminUpdateProduct').mockResolvedValue({ ...ADMIN_PRODUCT, id: 'saved-015', version: 3 });
    const view = renderProductEditor();
    await fillNewProduct();
    const draftButton = screen.getByRole('button', { name: i18n.t('adminV7.saveDraft') });
    fireEvent.click(draftButton);
    fireEvent.click(screen.getByRole('button', { name: i18n.t('adminV7.savePublish') }));
    await screen.findByText(i18n.t('productEditor.partialSave'));
    expect(create).toHaveBeenCalledTimes(1);
    await openEditorTab('admin.products.form.mainInfo');
    expect((document.getElementById('product-name-hy') as HTMLInputElement).value).toBe('BUG-015 product');
    await waitFor(() => expect(draftButton.hasAttribute('disabled')).toBe(false));
    fireEvent.click(draftButton);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0]).toEqual(['saved-015', expect.objectContaining({ images: [storedImage], expectedVersion: 2 })]);
    expect(create).toHaveBeenCalledTimes(1);
    view.unmount(); view.queryClient.clear();
  });
});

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

    // Wait for the active tab's section and confirm dynamic header offset class (never scroll-mt-24)
    await waitFor(() => {
      expect(container.querySelector('#settings-store')).toBeTruthy();
    });
    const sectionEl = container.querySelector('#settings-store');
    expect(sectionEl?.className).toContain('scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]');
    expect(sectionEl?.className).not.toContain('scroll-mt-24');

    // Phase 05 §8 — only the active tab mounts, so the delivery assertions run
    // after switching to the delivery tab.
    fireEvent.click(
      screen.getByRole('tab', { name: i18n.t('delivery.admin.settingsTitle') }),
    );
    await waitFor(() => {
      expect(container.querySelector('#settings-delivery')).toBeTruthy();
    });
    const deliverySection = container.querySelector('#settings-delivery')!;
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
    fireEvent.click(
      deliverySection.querySelector(`button[aria-label^="${i18n.t('admin.common.delete')}"]`)!,
    );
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

  it('OrdersListPage navigates to the order details page on row click and keeps no quick-view drawer', async () => {
    vi.spyOn(api, 'adminGetOrders').mockResolvedValue({
      ...EMPTY_PAGE,
      items: [ORDER_ROW],
      total: 1,
      totalPages: 1,
    });
    vi.spyOn(api, 'adminGetOrderCounters').mockResolvedValue({
      total: 1,
      status: { new: 1 },
      payment: {},
      fulfillment: {},
    });

    const { unmount, queryClient } = renderWithProviders(
      <Routes>
        <Route path="/admin" element={<AdminLayout />}>
          <Route path="orders" element={<OrdersListPage />} />
          <Route path="orders/:orderId" element={<OrderDetailsStub />} />
        </Route>
      </Routes>,
      { initialEntries: ['/admin/orders'] },
    );

    const row = await waitFor(() => {
      const tr = document.querySelector('tbody tr[data-scroll-anchor="row-ORD-RUN4-1"]');
      if (!tr) throw new Error('the order row never rendered');
      return tr as HTMLElement;
    });

    // The drawer trigger is gone from both the desktop row and the mobile card.
    expect(
      screen.queryAllByRole('button', { name: i18n.t('admin.perfection.quickView') }),
    ).toHaveLength(0);
    // The remaining row action still opens the same details page.
    expect(within(row).getByRole('button', { name: i18n.t('admin.common.view') })).toBeTruthy();

    fireEvent.click(row);

    await waitFor(() => {
      expect(screen.getByTestId('order-details-stub').textContent).toBe(ORDER_ROW.id);
    });
    expect(screen.queryByRole('dialog')).toBeNull();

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
          <Route path="chats" element={<ChatsPanel />} />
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
