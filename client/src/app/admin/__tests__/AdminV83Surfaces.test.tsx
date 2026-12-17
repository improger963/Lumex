import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../lib/i18n';
import { api } from '../../../services/apiClient';
import type { BackendCustomerFollowup } from '../../../services/http/crm';
import FinanceReportsPage from '../FinanceReportsPage';
import FollowUpsPage from '../FollowUpsPage';
import TreasuryPage from '../TreasuryPage';
import { ExecutiveSnapshot } from '../dashboard/ExecutiveSnapshot';

/**
 * V8.3.3 §6 — the treasury, reporting and CRM surfaces have no demo counterpart.
 *
 * Two rules are pinned here. In demo transport the pages must explain where the
 * data lives and render no rows at all: an invented balance would look exactly
 * like a real one. And the transports must reject rather than quietly fall
 * through to IndexedDB, so a screen can never render mock money in backend mode.
 */

let view: ReturnType<typeof render> | null = null;

function renderPage(ui: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  view = render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/admin']}>{ui}</MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
  return { ...view, container: view.container };
}

function followupRow(): BackendCustomerFollowup {
  return {
    id: 41,
    uuid: 'fu-41',
    user_id: 7,
    assigned_to: null,
    kind: 'quote',
    subject: 'Send wholesale quote',
    notes: null,
    due_at: '2026-12-20T09:00:00',
    status: 'open',
    priority: 1,
    completed_at: null,
    is_overdue: false,
    created_at: '2026-12-15T09:00:00',
    customer_name: 'Arman Harutyunyan',
  };
}

describe('V8.3.3 backend-only admin surfaces', () => {
  afterEach(() => {
    view?.unmount();
    view = null;
    vi.restoreAllMocks();
  });

  it('reports demo transport instead of rendering treasury, report or CRM rows', () => {
    expect(api.financeV83Api.isBackend()).toBe(false);
    expect(api.crmApi.isBackend()).toBe(false);

    const { container } = renderPage(
      <div>
        <TreasuryPage />
        <FinanceReportsPage />
        <FollowUpsPage />
        <ExecutiveSnapshot />
      </div>,
    );

    const notice = i18n.t('adminV83.demoNoticeTitle');
    expect(within(container).getAllByRole('heading', { level: 2, name: notice })).toHaveLength(3);
    expect(within(container).getAllByText(i18n.t('adminV83.demoNoticeBody'))).toHaveLength(3);

    // No table, no tiles, no fabricated dram anywhere in the tree.
    expect(container.querySelector('table')).toBeNull();
    expect(container.textContent).not.toContain('֏');
  });

  it('rejects treasury and CRM reads loudly rather than falling back to mock data', async () => {
    await expect(api.financeV83Api.listMovements()).rejects.toThrow(/VITE_API_TRANSPORT=http/);
    await expect(api.financeV83Api.reportProfit()).rejects.toThrow(/VITE_API_TRANSPORT=http/);
    await expect(api.crmApi.listFollowups()).rejects.toThrow(/VITE_API_TRANSPORT=http/);
    await expect(api.crmApi.listCustomers()).rejects.toThrow(/VITE_API_TRANSPORT=http/);
  });

  it('renders the queue from the server payload once the transport is backend', async () => {
    vi.spyOn(api.crmApi, 'isBackend').mockReturnValue(true);
    const listFollowups = vi.spyOn(api.crmApi, 'listFollowups').mockResolvedValue({
      items: [followupRow()],
      page: 1,
      pageSize: 25,
      total: 1,
      totalPages: 1,
    });
    const listCustomers = vi.spyOn(api.crmApi, 'listCustomers').mockResolvedValue({ items: [] });

    const { container } = renderPage(<FollowUpsPage />);

    await waitFor(() => expect(container.querySelector('tbody')).toBeTruthy());
    expect(container.textContent).toContain('Send wholesale quote');
    expect(container.textContent).toContain('Arman Harutyunyan');
    expect(container.textContent).not.toContain(i18n.t('adminV83.demoNoticeTitle'));
    expect(listFollowups).toHaveBeenCalledTimes(1);
    // The picker is sourced from the server directory, never the demo list.
    await waitFor(() => expect(listCustomers).toHaveBeenCalledTimes(1));
  });
});
