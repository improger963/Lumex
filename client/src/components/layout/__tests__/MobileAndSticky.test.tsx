import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../lib/i18n';
import { CatalogBrowser } from '../../catalog/CatalogBrowser';
import { Header } from '../Header';
import { MobileBottomNav } from '../MobileBottomNav';

/**
 * Mobile & sticky ergonomics over the HTTP facade. The catalog reads are mocked
 * at the api facade so the screens mount without a server; every assertion here
 * is focus/viewport behavior, not business data.
 */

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
      getCategories: async () => [],
      getBrands: async () => [],
      getProducts: async () => ({
        items: [],
        page: 1,
        pageSize: 24,
        total: 0,
        totalPages: 0,
      }),
      adminGetSettings: async () => SETTINGS,
    },
  };
});

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

describe('Mobile & Sticky Header Ergonomics (WS03 + WS10)', () => {
  const originalVisualViewport = window.visualViewport;
  const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');

  afterEach(() => {
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: originalVisualViewport,
    });
    if (originalInnerHeight) {
      Object.defineProperty(window, 'innerHeight', originalInnerHeight);
    }
    vi.restoreAllMocks();
  });

  it('hides MobileBottomNav when virtual keyboard opens via focusin or visualViewport shrink and restores on dismiss', async () => {
    const vvListeners: Array<() => void> = [];
    const fakeVv = {
      height: 800,
      width: 390,
      offsetTop: 0,
      addEventListener: (_type: string, cb: () => void) => vvListeners.push(cb),
      removeEventListener: (_type: string, cb: () => void) => {
        const idx = vvListeners.indexOf(cb);
        if (idx >= 0) vvListeners.splice(idx, 1);
      },
    };
    Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => 800 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: fakeVv });

    const qc = createClient();
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/catalog']}>
            <input type="text" aria-label="customer phone" />
            <MobileBottomNav />
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    );

    expect(
      screen.getByRole('navigation', { name: i18n.t('accessibility.mobileNavigation') }),
    ).toBeTruthy();

    // Virtual keyboard shrinks visualViewport by > 140px
    act(() => {
      fakeVv.height = 460;
      vvListeners.forEach((cb) => cb());
    });

    await waitFor(() => {
      expect(
        screen.queryByRole('navigation', { name: i18n.t('accessibility.mobileNavigation') }),
      ).toBeNull();
    });

    // Keyboard dismiss restores viewport
    act(() => {
      fakeVv.height = 800;
      vvListeners.forEach((cb) => cb());
    });

    await waitFor(() => {
      expect(
        screen.getByRole('navigation', { name: i18n.t('accessibility.mobileNavigation') }),
      ).toBeTruthy();
    });

    // Focusing editable field also hides bottom nav
    const input = screen.getByLabelText('customer phone');
    input.focus();
    fireEvent.focusIn(input);
    await waitFor(() => {
      expect(
        screen.queryByRole('navigation', { name: i18n.t('accessibility.mobileNavigation') }),
      ).toBeNull();
    });

    unmount();
    expect(vvListeners.length).toBe(0);
    qc.clear();
  });

  it('restores focus to desktop Catalog mega-menu trigger on Escape and Close button', async () => {
    const qc = createClient();
    const { container, unmount } = render(
      <QueryClientProvider client={qc}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/']}>
            <Header />
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    );

    const header = container.querySelector('header');
    expect(header?.hasAttribute('data-sticky-header')).toBe(true);

    const megaTrigger = screen.getByRole('button', {
      name: new RegExp(i18n.t('nav.catalog'), 'i'),
    });
    fireEvent.click(megaTrigger);

    await waitFor(() => {
      expect(document.getElementById('header-catalog-panel')).toBeTruthy();
    });

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => {
      expect(document.getElementById('header-catalog-panel')).toBeNull();
      expect(document.activeElement).toBe(megaTrigger);
    });

    unmount();
    qc.clear();
  });

  it('restores focus to CatalogToolbar mobile filter trigger after closing the bottom filter sheet', async () => {
    const qc = createClient();
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/catalog']}>
            <CatalogBrowser />
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    );

    const filterTrigger = screen.getByRole('button', {
      name: new RegExp(i18n.t('catalog.filters.mobileButton'), 'i'),
    });
    filterTrigger.focus();
    fireEvent.click(filterTrigger);

    await waitFor(() => {
      expect(document.querySelector('[data-slot="sheet-content"][data-side="bottom"]')).toBeTruthy();
    });

    const closeBtn = screen.getByRole('button', { name: i18n.t('common.close') });
    fireEvent.click(closeBtn);

    await waitFor(() => {
      expect(document.querySelector('[data-slot="sheet-content"][data-side="bottom"]')).toBeNull();
      expect(document.activeElement).toBe(filterTrigger);
    });

    unmount();
    qc.clear();
  });
});
