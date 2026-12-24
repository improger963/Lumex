import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../lib/i18n';
import { api } from '../../../services/apiClient';
import type { BackendCustomerNote } from '../../../services/http/crm';
import { CustomerNotesCard } from '../crm/CustomerCrmPanels';

/**
 * Phase 04 §2 — the CRM surface is server-only.
 *
 * The advanced CRM (tags, follow-ups, classification) retired with the
 * simplified customer record; what remains is internal notes, rendered
 * exclusively from the Laravel API projection fed by a mocked transport.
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

function noteRow(): BackendCustomerNote {
  return {
    id: 51,
    uuid: 'note-51',
    user_id: 7,
    author_id: 2,
    author_name: 'Admin',
    kind: 'call',
    body: 'Follow-up call about the wholesale tier',
    is_pinned: false,
    pinned_at: null,
    created_at: '2026-12-15T09:00:00',
  };
}

describe('Phase 04 backend-only admin surfaces', () => {
  afterEach(() => {
    view?.unmount();
    view = null;
    vi.restoreAllMocks();
  });

  it('renders internal notes from the server payload', async () => {
    const listNotes = vi.spyOn(api.crmApi, 'listNotes').mockResolvedValue({
      items: [noteRow()],
      page: 1,
      pageSize: 25,
      total: 1,
      totalPages: 1,
    });

    const { container } = renderPage(<CustomerNotesCard customerId={7} lang="ru" />);

    await waitFor(() => expect(listNotes).toHaveBeenCalledWith(7, {}));
    await waitFor(() =>
      expect(container.textContent).toContain('Follow-up call about the wholesale tier'),
    );
  });
});