import { useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartDrawer } from '../../../components/cart/CartDrawer';
import { ProductCard } from '../../../components/product/ProductCard';
import { QuickOrderModal } from '../../../components/product/QuickOrderModal';
import i18n from '../../../lib/i18n';
import type { Order, PublicProduct, User } from '../../../services/types';
import { useAuthStore } from '../../../store/authStore';
import { useCartStore } from '../../../store/cartStore';
import { useCheckoutStore } from '../../../store/checkoutStore';
import { useCompareStore } from '../../../store/compareStore';
import { useUiStore } from '../../../store/uiStore';
import { OrdersPage } from '../account/OrdersPage';
import { CheckoutPage } from '../CheckoutPage';
import { ProductPage } from '../ProductPage';
import { api } from '../../../services/apiClient';
import { useRecentlyViewedStore } from '../../../store/recentlyViewedStore';

/**
 * Storefront/cart/checkout/account UX over the HTTP facade. The catalog,
 * settings and order reads are mocked at the api facade so the focus, form
 * and tab behavior runs without a server — the business data itself belongs
 * to the backend suite.
 */

const PRODUCT: PublicProduct = {
  id: 'prod-ux-1',
  slug: 'ux-test-drill',
  name: { hy: 'UX գործիք', ru: 'UX-товар' },
  description: { hy: '', ru: '' },
  price: 20000,
  categoryId: 'cat-1',
  brandId: 'brand-1',
  images: [],
  specs: [],
  stock: 10,
  sku: 'UX-TEST-1',
  active: true,
  availabilityType: 'in_stock',
  createdAt: '2026-01-01T00:00:00',
};

const USER: User = {
  id: 'user-1',
  name: 'Customer One',
  email: 'customer1@lumex.am',
  phone: '+37491000000',
  role: 'customer',
  createdAt: '2026-01-01T00:00:00',
};

const ORDER: Order = {
  id: 'ORD-10001',
  userId: USER.id,
  items: [
    {
      productId: PRODUCT.id,
      name: PRODUCT.name,
      price: PRODUCT.price,
      qty: 1,
    },
  ],
  customer: { name: USER.name, phone: USER.phone, email: USER.email },
  shipping: {
    region: 'yerevan',
    city: 'Yerevan',
    address: 'Test street 1',
    method: 'yerevan_courier',
    cost: 0,
  },
  payment: 'cash_on_delivery',
  paymentStatus: 'unpaid',
  subtotal: PRODUCT.price,
  discount: 0,
  total: PRODUCT.price,
  status: 'new',
  statusHistory: [
    { status: 'new', changedAt: '2026-01-02T00:00:00', changedBy: USER.id },
  ],
  createdAt: '2026-01-02T00:00:00',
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

vi.mock('../../../services/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/apiClient')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getProductsByIds: async () => [PRODUCT],
      getProducts: async () => ({
        items: [PRODUCT],
        page: 1,
        pageSize: 24,
        total: 1,
        totalPages: 1,
      }),
      validateCartLines: async () => ({ issues: [], products: [PRODUCT] }),
      getBrands: async () => [],
      adminGetSettings: async () => SETTINGS,
      getCustomerPricingGroup: async () => null,
      getMyOrders: async () => [ORDER],
    },
  };
});

function installMatchMedia(desktop = true) {
  window.matchMedia = ((query: string) => ({
    matches:
      query === '(prefers-reduced-motion: reduce)'
        ? false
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

function renderWithProviders(ui: React.ReactElement, initialEntries = ['/']) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

function QuickOrderHarness({ product }: { product: PublicProduct }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <div>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
      >
        {i18n.t('product.quickOrder')}
      </button>
      <QuickOrderModal
        product={product}
        isOpen={open}
        onClose={() => setOpen(false)}
        finalFocus={triggerRef}
      />
    </div>
  );
}

describe('BUG-015 staff product preview', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().logout();
    useRecentlyViewedStore.getState().clear();
  });

  it.each([false, true])('only requests public auxiliary data for active=%s products', async (active) => {
    installMatchMedia(true);
    useRecentlyViewedStore.getState().clear();
    useAuthStore.getState().setAuth({ ...USER, role: 'admin' }, null, ['products']);
    const productRead = vi.spyOn(api, 'getProduct').mockResolvedValue({ ...PRODUCT, active });
    vi.spyOn(api, 'getCategories').mockResolvedValue([]);
    vi.spyOn(api, 'getWishlist').mockResolvedValue([]);
    vi.spyOn(api, 'getPublicSettings').mockResolvedValue(SETTINGS);
    const related = vi.spyOn(api, 'getRelatedProducts').mockResolvedValue([]);
    const coPurchase = vi.spyOn(api, 'getFrequentlyBoughtTogether').mockResolvedValue({ products: [], basis: 'category', signalOrders: 0 });
    const reviews = vi.spyOn(api, 'getProductReviews').mockResolvedValue([]);
    const pricing = vi.spyOn(api.pricingApi, 'getPriceCard').mockResolvedValue(null);
    const view = renderWithProviders(<Routes><Route path="/product/:slug" element={<ProductPage />} /></Routes>, [`/product/${PRODUCT.slug}?preview=1`]);
    await screen.findByRole('heading', { level: 1, name: PRODUCT.name.hy });
    expect(productRead).toHaveBeenCalledWith(PRODUCT.slug, { allowInactivePreview: true });
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex,nofollow');
    if (active) {
      await waitFor(() => expect(pricing).toHaveBeenCalledWith('product', PRODUCT.id, undefined));
      expect(related).toHaveBeenCalledWith(PRODUCT.id, 4);
      expect(coPurchase).toHaveBeenCalledWith(PRODUCT.id, 3);
      expect(reviews).toHaveBeenCalledWith(PRODUCT.id);
      expect(useRecentlyViewedStore.getState().ids).toContain(PRODUCT.id);
    } else {
      expect(related).not.toHaveBeenCalled();
      expect(coPurchase).not.toHaveBeenCalled();
      expect(reviews).not.toHaveBeenCalled();
      expect(pricing).not.toHaveBeenCalled();
      expect(useRecentlyViewedStore.getState().ids).not.toContain(PRODUCT.id);
      expect(screen.getByTestId('product-add-to-cart').hasAttribute('disabled')).toBe(true);
    }
    view.unmount();
  });
});

describe('Run 3 Storefront, Cart, Checkout & Account UX', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    installMatchMedia(true);
    useCartStore.getState().clear();
    useCheckoutStore.getState().clearCoupon();
    useCompareStore.setState({ ids: [] });
    useUiStore.setState({ cartOpen: false });
    useAuthStore.getState().logout();
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('keeps ProductCard add-to-cart always accessible and adds immediately', () => {
    renderWithProviders(<ProductCard product={PRODUCT} />);
    const addBtn = screen.getByRole('button', {
      name: new RegExp(i18n.t('product.addToCart'), 'i'),
    });
    expect(addBtn.className).not.toContain('opacity-0');
    fireEvent.click(addBtn);
    expect(useCartStore.getState().items).toHaveLength(1);
    expect(useCartStore.getState().items[0]?.productId).toBe(PRODUCT.id);
  });

  it('restores focus to the QuickOrderModal trigger when closed', async () => {
    renderWithProviders(<QuickOrderHarness product={PRODUCT} />);
    const trigger = screen.getByRole('button', {
      name: i18n.t('product.quickOrder'),
    });
    trigger.focus();
    fireEvent.click(trigger);

    const cancelBtn = await screen.findByRole('button', {
      name: i18n.t('common.cancel'),
    });
    expect(cancelBtn).toBeTruthy();

    fireEvent.click(cancelBtn);
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
  });

  it('keeps focus inside CartDrawer on removing the last cart row', async () => {
    useCartStore.getState().add(PRODUCT.id, 1);
    useUiStore.setState({ cartOpen: true });

    renderWithProviders(<CartDrawer />);

    const removeTrigger = await screen.findByRole('button', {
      name: new RegExp(i18n.t('cart.remove'), 'i'),
    });
    removeTrigger.focus();
    fireEvent.click(removeTrigger);

    const confirmBtn = await screen.findByRole('button', {
      name: i18n.t('common.apply'),
    });
    confirmBtn.focus();
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(useCartStore.getState().items).toHaveLength(0);
    });

    await waitFor(() => {
      const emptyCta = screen.getByRole('button', {
        name: i18n.t('home.hero.ctaCatalog'),
      });
      expect(document.activeElement).toBe(emptyCta);
    });
  });

  it('preserves entered CheckoutPage form values across 1 -> 2 -> 3 -> 1 steps and hides sticky bar when keyboard opens', async () => {
    installMatchMedia(false);
    useCartStore.getState().add(PRODUCT.id, 1);
    renderWithProviders(<CheckoutPage />, ['/checkout']);

    const nameInput = await screen.findByLabelText(i18n.t('checkout.fields.name'));
    const phoneInput = screen.getByLabelText(i18n.t('checkout.fields.phone'));
    const emailInput = screen.getByLabelText(i18n.t('checkout.fields.email'));

    fireEvent.change(nameInput, { target: { value: 'Aram Grigoryan' } });
    fireEvent.change(phoneInput, { target: { value: '+37491223344' } });
    fireEvent.change(emailInput, { target: { value: 'aram@lumex.am' } });

    // Sticky mobile checkout bar is visible before virtual keyboard focus
    expect(document.querySelector('[data-fixed-layer="purchase"]')).not.toBeNull();

    // Virtual keyboard open (focusin inside form text input hides fixed mobile purchase bar)
    act(() => {
      fireEvent.focusIn(nameInput);
    });
    await waitFor(() => {
      expect(document.querySelector('[data-fixed-layer="purchase"]')).toBeNull();
    });

    // Advance from step 1 to step 2
    const step1NextBtn = screen.getAllByRole('button', {
      name: i18n.t('common.next'),
    })[0]!;
    fireEvent.click(step1NextBtn);

    const getAccordionBtn = (labelKey: string) =>
      screen
        .getAllByRole('button', { name: new RegExp(i18n.t(labelKey), 'i') })
        .find((el) => el.hasAttribute('aria-expanded'))!;

    await waitFor(() => {
      expect(getAccordionBtn('checkout.steps.shipping').getAttribute('aria-expanded')).toBe('true');
    });

    const cityInput = screen.getByLabelText(i18n.t('checkout.fields.city'));
    fireEvent.change(cityInput, { target: { value: 'Gyumri' } });

    // Open step 3 via header and navigate back to step 1: values remain preserved
    const step3Header = getAccordionBtn('checkout.steps.payment');
    fireEvent.click(step3Header);
    expect(step3Header.getAttribute('aria-expanded')).toBe('true');

    const step1Header = getAccordionBtn('checkout.steps.contact');
    fireEvent.click(step1Header);

    expect((screen.getByLabelText(i18n.t('checkout.fields.name')) as HTMLInputElement).value).toBe('Aram Grigoryan');
    expect((screen.getByLabelText(i18n.t('checkout.fields.phone')) as HTMLInputElement).value).toBe('+37491223344');
    expect((screen.getByLabelText(i18n.t('checkout.fields.city')) as HTMLInputElement).value).toBe('Gyumri');
  });

  it('supports OrdersPage status tab switching and inline items CollapseRegion expansion', async () => {
    useAuthStore.getState().setAuth(USER, '');

    renderWithProviders(<OrdersPage />, ['/account/orders']);

    const itemsToggle = await screen.findAllByRole('button', {
      name: i18n.t('account.order.items'),
    });
    expect(itemsToggle.length).toBeGreaterThan(0);

    fireEvent.click(itemsToggle[0]!);
    expect(itemsToggle[0]!.getAttribute('aria-expanded')).toBe('true');

    const allTab = screen.getByRole('button', {
      name: new RegExp(i18n.t('account.orders.filters.all'), 'i'),
    });
    const deliveredTab = screen.getByRole('button', {
      name: new RegExp(i18n.t('account.orders.filters.delivered'), 'i'),
    });
    expect(allTab.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(deliveredTab);
    expect(deliveredTab.getAttribute('aria-pressed')).toBe('true');
  });
});