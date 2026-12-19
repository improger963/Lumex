import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../lib/i18n';
import { useUiStore } from '../../../store/uiStore';
import { Header } from '../Header';

/**
 * Header mobile navigation & responsive transitions over the HTTP facade.
 * The category tree is mocked at the api facade so the drill-down sheet runs
 * without a server; the sticky/search assertions are pure DOM behavior.
 */

const CATEGORIES = [
  {
    id: 'cat-1',
    slug: 'power-tools',
    name: { hy: 'Հզորությամբ գործիքներ', ru: 'Электроинструменты' },
    parentId: null,
  },
  {
    id: 'cat-test-sub',
    slug: 'cordless-drills-sub',
    name: { hy: 'Անլար գայլիկոնիչներ', ru: 'Аккумуляторные дрели' },
    parentId: 'cat-1',
  },
  {
    id: 'cat-2',
    slug: 'hand-tools',
    name: { hy: 'Ա ձեռքի գործիքներ', ru: 'Ручные инструменты' },
    parentId: null,
  },
];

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
      getCategories: async () => CATEGORIES,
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

function renderHeader() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/']}>
            <Header />
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    ),
  };
}

describe('Header mobile navigation & responsive transitions', () => {
  beforeEach(() => {
    useUiStore.getState().setMobileMenuOpen(false);
  });

  it('keeps sticky header above bottom nav layer with stable mobile height', () => {
    const { container, unmount, queryClient } = renderHeader();
    const header = container.querySelector('header');
    expect(header?.className).toContain('sticky');
    expect(header?.className).toContain('top-0');
    expect(header?.className).toContain('z-[45]');

    const bar = container.querySelector('.lumex-header-bar');
    expect(bar?.className).toContain('h-14');
    unmount();
    queryClient.clear();
  });

  it('opens and dismisses mobile search panel via trigger, custom event, and backdrop', async () => {
    const { container, unmount, queryClient } = renderHeader();

    const searchBtn = container.querySelector<HTMLButtonElement>(
      `button[aria-expanded][aria-label="${i18n.t('nav.searchButton')}"]`,
    );
    expect(searchBtn).toBeTruthy();
    fireEvent.click(searchBtn!);

    await waitFor(() => {
      expect(container.querySelector('#mobile-search-panel')).toBeTruthy();
    });

    const backdrop = container.querySelector('[aria-hidden="true"].h-dvh');
    expect(backdrop).toBeTruthy();
    fireEvent.click(backdrop!);

    await waitFor(() => {
      expect(container.querySelector('#mobile-search-panel')).toBeNull();
    });

    act(() => {
      window.dispatchEvent(new CustomEvent('lumex:open-search'));
    });

    await waitFor(() => {
      expect(container.querySelector('#mobile-search-panel')).toBeTruthy();
    });

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(container.querySelector('#mobile-search-panel')).toBeNull();
    });
    unmount();
    queryClient.clear();
  });

  it('drills into category subcategories and returns to root inside mobile menu sheet', async () => {
    const { unmount, queryClient } = renderHeader();

    const menuTrigger = screen.getByRole('button', {
      name: i18n.t('common.openMenu'),
    });
    fireEvent.click(menuTrigger);

    await waitFor(() => {
      expect(screen.getByText(i18n.t('nav.allProducts'))).toBeTruthy();
    });

    const sheetContent = document.querySelector('[data-slot="sheet-content"]');
    expect(sheetContent?.className).toContain('fixed');
    expect(sheetContent?.className).toContain('z-(--lumex-z-drawer)');
    expect(sheetContent?.className).toContain('transition-[translate,transform,opacity]');
    expect(sheetContent?.getAttribute('data-side')).toBe('right');

    const closeBtn = screen.getByRole('button', { name: i18n.t('common.close') });
    await waitFor(() => {
      expect(document.activeElement).toBe(closeBtn);
    });

    const drillBtn = await waitFor(
      () => {
        const btn = document.querySelector<HTMLButtonElement>(
          '[data-slot="sheet-content"] button[aria-expanded="false"]',
        );
        if (!btn) throw new Error('Category drill-down button not rendered yet');
        return btn;
      },
      { timeout: 5000 },
    );

    fireEvent.click(drillBtn);

    await waitFor(() => {
      expect(
        document.querySelector('[id^="mobile-category-"]'),
      ).toBeTruthy();
    });

    const backBtn = screen.getByRole('button', { name: i18n.t('common.back') });
    fireEvent.click(backBtn);

    await waitFor(() => {
      expect(document.querySelector('[id^="mobile-category-"]')).toBeNull();
      expect(screen.getByText(i18n.t('nav.allProducts'))).toBeTruthy();
    });

    unmount();
    queryClient.clear();
  });
});