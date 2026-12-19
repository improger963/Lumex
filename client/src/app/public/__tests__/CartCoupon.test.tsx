import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../lib/i18n';
import { useCartStore } from '../../../store/cartStore';
import { useCheckoutStore } from '../../../store/checkoutStore';
import { CartPage } from '../CartPage';

/**
 * CartPage coupon recalculation over the HTTP facade. The catalog projection,
 * the cart validation and the coupon check are mocked at the api facade so the
 * client-side minSubtotal auto-removal logic runs without a server — the money
 * math itself is the server's (pinned by the backend suite).
 */

// One in-stock product priced so that 1 unit < 35,000 AMD and 2 units >= 35,000.
const PRODUCT = {
  id: 'prod-coupon-1',
  slug: 'coupon-test-drill',
  name: { hy: 'Փորձարկման հարմարանք', ru: 'Товар для теста купона' },
  description: { hy: '', ru: '' },
  price: 20000,
  categoryId: 'cat-1',
  brandId: 'brand-1',
  images: [],
  specs: [],
  stock: 10,
  sku: 'COUPON-TEST-1',
  active: true,
  availabilityType: 'in_stock' as const,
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

vi.mock('../../../services/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/apiClient')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getProductsByIds: async () => [PRODUCT],
      validateCartLines: async () => ({ issues: [], products: [PRODUCT] }),
      validateCoupon: async () => ({
        valid: true,
        discount: 5000,
        minSubtotal: 35000,
        expiresAt: undefined,
      }),
      getBrands: async () => [],
      adminGetSettings: async () => SETTINGS,
    },
  };
});

describe('CartPage coupon recalculation & minSubtotal auto-removal', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    useCartStore.getState().clear();
    useCheckoutStore.getState().clearCoupon();
  });

  it('auto-removes SAVE5000 coupon with warning toast when decreasing qty drops subtotal below minSubtotal (35,000)', async () => {
    useCartStore.getState().add(PRODUCT.id, 2);
    useCheckoutStore.getState().setCoupon({
      code: 'SAVE5000',
      type: 'fixed',
      value: 5000,
      discount: 5000,
      minSubtotal: 35000,
      expiresAt: undefined,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/cart']}>
            <Toaster />
            <CartPage />
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    );

    // Wait for the product line and the applied SAVE5000 coupon chip to render.
    await waitFor(
      () => {
        expect(screen.getByText(/SAVE5000/i)).toBeTruthy();
      },
      { timeout: 5000 },
    );

    // Decrease qty from 2 to 1 -> subtotal drops below 35,000 AMD
    const decreaseBtn = screen.getByRole('button', {
      name: i18n.t('product.decreaseQty'),
    });
    fireEvent.click(decreaseBtn);

    // Coupon is immediately removed from store and UI, and warning toast is displayed
    await waitFor(() => {
      expect(useCheckoutStore.getState().coupon).toBeNull();
      expect(screen.queryByText(/SAVE5000 \(/)).toBeNull();
    });

    await waitFor(() => {
      const toasts = document.body.textContent ?? '';
      expect(toasts).toContain('SAVE5000');
    });
  });
});