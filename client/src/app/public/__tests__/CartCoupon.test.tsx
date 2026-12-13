import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../../lib/i18n';
import { resetDbInstance } from '../../../services/db';
import * as mockApi from '../../../services/mockApi';
import { ensureSeeded } from '../../../services/seed';
import { useCartStore } from '../../../store/cartStore';
import { useCheckoutStore } from '../../../store/checkoutStore';
import { CartPage } from '../CartPage';

describe('CartPage coupon recalculation & minSubtotal auto-removal', () => {
  beforeEach(async () => {
    await resetDbInstance();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('lumex_db');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
    window.localStorage.clear();
    window.sessionStorage.clear();
    useCartStore.getState().clear();
    useCheckoutStore.getState().clearCoupon();
  });

  it('auto-removes SAVE5000 coupon with warning toast when decreasing qty drops subtotal below minSubtotal (35,000)', async () => {
    await ensureSeeded();
    const res = await mockApi.getProducts({
      page: 1,
      pageSize: 300,
      inStock: true,
    });

    // Pick an in-stock active product whose price guarantees: 1 * price < 35000 and 2 * price >= 35000
    const candidate = res.items.find(
      (p) => p.price >= 18000 && p.price <= 34000 && p.stock >= 3,
    );
    expect(candidate).toBeDefined();

    useCartStore.getState().add(candidate!.id, 2);
    const couponCheck = await mockApi.validateCoupon(
      'SAVE5000',
      candidate!.price * 2,
    );
    expect(couponCheck.valid).toBe(true);
    useCheckoutStore.getState().setCoupon({
      code: 'SAVE5000',
      type: 'fixed',
      value: 5000,
      discount: couponCheck.discount!,
      minSubtotal: couponCheck.minSubtotal,
      expiresAt: couponCheck.expiresAt,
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

    // Wait for product details and applied SAVE5000 coupon chip to render.
    // Generous timeout: the page resolves catalogue data through a simulated network.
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
