import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../lib/i18n';
import { useAuthStore } from '../../../store/authStore';
import { api } from '../../../services/apiClient';
import type { BackendOrder } from '../../../services/http/orders';
import type { Order } from '../../../services/types';
import { OrderReturnsPanel, rmaAffordances } from '../order-detail/OrderReturnsPanel';

/**
 * V8.3.4 §01 / Phase 03 §4 — the order-linked returns workflow is server-driven.
 *
 * Two invariants are pinned here, and both were violated before the original
 * tranche:
 *
 * 1. The panel reads the server. OrderReturnsPanel (the console retired in
 *    Phase 03) draws its rows from ReturnEngine; nothing local stands between
 *    the UI and the ledger.
 *
 * 2. No dead-end controls. `rmaAffordances` is the single source for which pipeline
 *    verbs a state accepts, and it mirrors the guards inside ReturnEngine exactly —
 *    including the two places where the schema's state list and the engine disagree
 *    (`partially_approved` accepts no receipt, `received`/`under_inspection` cannot be
 *    cancelled). If the engine's guard moves and this map does not, the console offers
 *    a button that can only fail.
 */

let view: ReturnType<typeof render> | null = null;

function renderPage(ui: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  view = render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/admin/orders/7']}>{ui}</MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
  return { ...view, container: view.container };
}

describe('V8.3.4 RMA pipeline affordances mirror ReturnEngine', () => {
  it('offers review verbs only while the request is pending', () => {
    expect(rmaAffordances('pending_review')).toMatchObject({
      authorize: true,
      reject: true,
      receipt: false,
      cancel: true,
    });
  });

  it('accepts a receipt for awaiting_receipt and the legacy approved state only', () => {
    // ReturnEngine::recordReceipt() lists ['awaiting_receipt','approved']; the two
    // other legacy approvals in the schema are deliberately NOT accepted.
    expect(rmaAffordances('awaiting_receipt').receipt).toBe(true);
    expect(rmaAffordances('approved').receipt).toBe(true);
    expect(rmaAffordances('partially_approved').receipt).toBe(false);
  });

  it('refuses cancellation once the goods are in the building', () => {
    // ReturnEngine::cancel() throws for received / under_inspection / completed.
    expect(rmaAffordances('received').cancel).toBe(false);
    expect(rmaAffordances('under_inspection').cancel).toBe(false);
    expect(rmaAffordances('completed').cancel).toBe(false);
    expect(rmaAffordances('pending_review').cancel).toBe(true);
    expect(rmaAffordances('awaiting_receipt').cancel).toBe(true);
    expect(rmaAffordances('refund_pending').cancel).toBe(true);
  });

  it('orders the inspection and disposition verbs strictly after receipt', () => {
    expect(rmaAffordances('received')).toMatchObject({ inspection: true, dispositions: false });
    expect(rmaAffordances('under_inspection')).toMatchObject({
      inspection: false,
      dispositions: true,
      complete: true,
    });
    expect(rmaAffordances('refund_pending')).toMatchObject({ complete: true, dispositions: false });
  });

  it('keeps restock available only for resellable rows and only once inspected', () => {
    // RestockReturnItems accepts under_inspection|completed and skips stamped rows.
    expect(rmaAffordances('under_inspection', true).restock).toBe(true);
    expect(rmaAffordances('completed', true).restock).toBe(true);
    expect(rmaAffordances('under_inspection', false).restock).toBe(false);
    expect(rmaAffordances('received', true).restock).toBe(false);
    expect(rmaAffordances('awaiting_receipt', true).restock).toBe(false);
  });

  it('leaves terminal states with nothing to do', () => {
    for (const status of ['rejected', 'cancelled']) {
      const acts = rmaAffordances(status, true);
      expect(Object.values(acts).some(Boolean), status).toBe(false);
    }
    // A closed RMA whose resellable rows never moved is still a warehouse correction.
    expect(rmaAffordances('completed', true).restock).toBe(true);
    expect(Object.values(rmaAffordances('completed', false)).some(Boolean)).toBe(false);
  });
});

describe('Phase 03 §4 the returns panel reads the server', () => {
  afterEach(() => {
    view?.unmount();
    view = null;
    vi.restoreAllMocks();
  });

  it('refuses a free-form payment status write against the backend', async () => {
    // There is no such endpoint: payment_status derives from payment operations, which
    // is why the order screen records transactions instead of setting a flag.
    await expect(api.adminUpdateOrderPaymentStatus('7', 'paid')).rejects.toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
    });
  });

  it('mounts the RMA list from the server projection', async () => {
    useAuthStore.setState({ role: 'admin' });
    const backendOrder: BackendOrder = {
      id: '7',
      orderNumber: 'ORD-7',
      status: 'delivered',
      paymentStatus: 'paid',
      fulfillmentStatus: 'fulfilled',
      deliveryStatus: 'delivered',
      source: 'storefront',
      currency: 'AMD',
      subtotal: 0,
      discount: 0,
      tax: 0,
      deliveryFee: 0,
      total: 0,
      couponCode: null,
      customerNote: null,
      placedAt: null,
      version: 1,
      createdAt: null,
      items: [],
    };
    const listReturns = vi.spyOn(api.commerceV7Api, 'adminListReturns').mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 25,
      total: 0,
      totalPages: 0,
    });
    vi.spyOn(api.commerceApi, 'rawAdminOrder').mockResolvedValue(backendOrder);
    vi.spyOn(api.commerceV7Api, 'getReturnEligibility').mockResolvedValue({
      eligible: false,
      reason: 'order_terminal',
      returnWindowDays: 14,
      refundableMinor: 0,
    });

    const { container } = renderPage(
      <OrderReturnsPanel routeId="7" order={{ id: 'ORD-7' } as Order} />,
    );

    await waitFor(() => {
      expect(container.textContent).toContain(i18n.t('adminV84.rma.orderTitle'));
    });
    // The RMA list enables only after the raw order resolves, so the call is
    // asserted asynchronously instead of racing the query chain.
    await waitFor(() => {
      expect(listReturns).toHaveBeenCalledWith(
        expect.objectContaining({ orderId: backendOrder.id }),
      );
    });
  });
});
