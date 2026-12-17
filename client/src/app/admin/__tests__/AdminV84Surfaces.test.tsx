import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../lib/i18n';
import { api } from '../../../services/apiClient';
import { rmaAffordances } from '../RmaConsole';
import { ReturnsPage } from '../ReturnsPage';

/**
 * V8.3.4 §01 — the returns, payments and refund consoles must be server-driven.
 *
 * Two invariants are pinned here, and both were violated before this tranche:
 *
 * 1. No silent mock fallback. In demo transport every V7 read rejects loudly instead
 *    of returning IndexedDB rows, and in backend transport the order screen's "mark
 *    paid / mark refunded" verb rejects rather than writing a demo status.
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
        <MemoryRouter initialEntries={['/admin/returns']}>{ui}</MemoryRouter>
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

describe('V8.3.4 §01 transports never fall back to mock', () => {
  afterEach(() => {
    view?.unmount();
    view = null;
    vi.restoreAllMocks();
  });

  it('rejects payment, refund and RMA reads in demo transport', async () => {
    expect(api.commerceV7Api.isBackend()).toBe(false);

    await expect(api.commerceV7Api.adminListReturns()).rejects.toThrow(/VITE_API_TRANSPORT=http/);
    await expect(api.commerceV7Api.adminListPaymentIntents()).rejects.toThrow(/VITE_API_TRANSPORT=http/);
    await expect(api.commerceV7Api.adminListRefunds()).rejects.toThrow(/VITE_API_TRANSPORT=http/);
    await expect(api.commerceV7Api.createReturn('1', {
      returnType: 'commercial',
      reasonCode: 'changed_mind',
      items: [{ orderItemId: 1, requestedQty: 1 }],
    })).rejects.toThrow(/VITE_API_TRANSPORT=http/);
    await expect(api.commerceApi.rawAdminOrder('1')).rejects.toThrow(/VITE_API_TRANSPORT=http/);
  });

  it('refuses a free-form payment status write against the backend', async () => {
    // There is no such endpoint: payment_status derives from payment operations, which
    // is why the order screen links to the consoles instead of setting a flag.
    vi.spyOn(api.commerceApi, 'isBackend').mockReturnValue(true);

    await expect(api.adminUpdateOrderPaymentStatus('7', 'paid')).rejects.toMatchObject({
      status: 501,
      code: 'NOT_IMPLEMENTED',
    });
  });

  it('reads the RMA list from the server and never touches the demo collection', async () => {
    vi.spyOn(api.commerceV7Api, 'isBackend').mockReturnValue(true);
    vi.spyOn(api.commerceV7Api, 'adminListReturns').mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 25,
      total: 0,
      totalPages: 0,
    });
    const demoList = vi.spyOn(api, 'adminListReturns');

    const { container } = renderPage(<ReturnsPage />);

    // The console is a server read, so it mounts in its skeleton state first.
    await waitFor(() => {
      expect(container.textContent).toContain(i18n.t('adminV84.rma.subtitle'));
    });
    expect(api.commerceV7Api.adminListReturns).toHaveBeenCalled();
    expect(demoList).not.toHaveBeenCalled();
  });

  it('keeps the offline console intact in demo transport', async () => {
    expect(api.commerceV7Api.isBackend()).toBe(false);
    const demoList = vi.spyOn(api, 'adminListReturns').mockResolvedValue([]);
    const serverList = vi.spyOn(api.commerceV7Api, 'adminListReturns');

    const { container } = renderPage(<ReturnsPage />);

    await waitFor(() => {
      expect(demoList).toHaveBeenCalled();
    });
    // Dispatch is one-way: the server console is not mounted, so it issues no V7 read
    // and the demo list never sees a backend-only query key.
    expect(serverList).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain(i18n.t('adminV84.rma.subtitle'));
  });
});
