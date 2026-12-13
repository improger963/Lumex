import { useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CartDrawer } from '../../../components/cart/CartDrawer';
import { ProductCard } from '../../../components/product/ProductCard';
import { QuickOrderModal } from '../../../components/product/QuickOrderModal';
import i18n from '../../../lib/i18n';
import { resetDbInstance } from '../../../services/db';
import * as mockApi from '../../../services/mockApi';
import { ensureSeeded } from '../../../services/seed';
import type { PublicProduct } from '../../../services/types';
import { useAuthStore } from '../../../store/authStore';
import { useCartStore } from '../../../store/cartStore';
import { useCheckoutStore } from '../../../store/checkoutStore';
import { useCompareStore } from '../../../store/compareStore';
import { useUiStore } from '../../../store/uiStore';
import { OrdersPage } from '../account/OrdersPage';
import { CheckoutPage } from '../CheckoutPage';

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

describe('Run 3 Storefront, Cart, Checkout & Account UX', () => {
  const originalMatchMedia = window.matchMedia;
  let sampleProduct: PublicProduct;

  beforeAll(async () => {
    await resetDbInstance();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('lumex_db');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
    await ensureSeeded();
    const res = await mockApi.getProducts({ page: 1, pageSize: 24, inStock: true });
    sampleProduct = res.items.find((p) => p.active && p.stock >= 3)!;
    expect(sampleProduct).toBeDefined();
  });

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
    renderWithProviders(<ProductCard product={sampleProduct} />);
    const addBtn = screen.getByRole('button', {
      name: new RegExp(i18n.t('product.addToCart'), 'i'),
    });
    expect(addBtn.className).not.toContain('opacity-0');
    fireEvent.click(addBtn);
    expect(useCartStore.getState().items).toHaveLength(1);
    expect(useCartStore.getState().items[0]?.productId).toBe(sampleProduct.id);
  });

  it('restores focus to the QuickOrderModal trigger when closed', async () => {
    renderWithProviders(<QuickOrderHarness product={sampleProduct} />);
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
    useCartStore.getState().add(sampleProduct.id, 1);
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
    useCartStore.getState().add(sampleProduct.id, 1);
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
    const loggedIn = await mockApi.login('customer1@lumex.am', 'customer123');
    useAuthStore.getState().setAuth(loggedIn.user, loggedIn.token);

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
