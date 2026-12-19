import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../lib/i18n';
import { api } from '../../../services/apiClient';
import type { BackendCustomerFollowup } from '../../../services/http/crm';
import FollowUpsPage from '../FollowUpsPage';

/**
 * V8.3.3 §6 — the treasury, reporting and CRM surfaces are server-only.
 *
 * There is no demo counterpart anymore: the pages render rows exclusively from
 * the Laravel API projections, so the queue below is fed by a mocked transport
 * response and nothing else can reach the screen.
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

  it('renders the queue from the server payload', async () => {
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
    expect(listFollowups).toHaveBeenCalledTimes(1);
    // The picker is sourced from the server directory, never the demo list.
    await waitFor(() => expect(listCustomers).toHaveBeenCalledTimes(1));
  });
});
