import { useMemo } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ColumnDef } from '@tanstack/react-table';
import { I18nextProvider } from 'react-i18next';
import {
  createMemoryRouter,
  Link,
  Outlet,
  RouterProvider,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../lib/i18n';
import { DataTable } from '../../admin/DataTable';
import { RouteScrollManager, resetRouteScrollCache } from '../RouteScrollManager';

function installMatchMedia(reduced = false) {
  window.matchMedia = ((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' ? reduced : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

describe('RouteScrollManager (WS03)', () => {
  const originalMatchMedia = window.matchMedia;
  const originalScrollTo = window.scrollTo;
  const originalScrollYDescriptor = Object.getOwnPropertyDescriptor(window, 'scrollY');
  const originalInnerHeightDescriptor = Object.getOwnPropertyDescriptor(
    window,
    'innerHeight',
  );
  const originalDocScrollHeightDescriptor = Object.getOwnPropertyDescriptor(
    document.documentElement,
    'scrollHeight',
  );

  let currentScrollY = 0;
  let currentDocScrollHeight = 4000;
  let scrollToCalls: Array<ScrollToOptions | [number, number]> = [];

  beforeEach(() => {
    resetRouteScrollCache();
    installMatchMedia(false);
    currentScrollY = 0;
    currentDocScrollHeight = 4000;
    scrollToCalls = [];

    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => currentScrollY,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      get: () => 800,
    });
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      get: () => currentDocScrollHeight,
    });

    window.scrollTo = ((arg1: number | ScrollToOptions, arg2?: number) => {
      if (typeof arg1 === 'object' && arg1 !== null) {
        scrollToCalls.push(arg1);
        if (typeof arg1.top === 'number') {
          currentScrollY = arg1.top;
        }
      } else if (typeof arg1 === 'number' && typeof arg2 === 'number') {
        scrollToCalls.push([arg1, arg2]);
        currentScrollY = arg2;
      }
    }) as typeof window.scrollTo;
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    window.scrollTo = originalScrollTo;
    if (originalScrollYDescriptor) {
      Object.defineProperty(window, 'scrollY', originalScrollYDescriptor);
    }
    if (originalInnerHeightDescriptor) {
      Object.defineProperty(window, 'innerHeight', originalInnerHeightDescriptor);
    }
    if (originalDocScrollHeightDescriptor) {
      Object.defineProperty(
        document.documentElement,
        'scrollHeight',
        originalDocScrollHeightDescriptor,
      );
    }
    vi.restoreAllMocks();
  });

  it('registers at most 1 global scroll listener for route logic and cleans up all listeners after 50 navigations', async () => {
    let activeWindowScrollListeners = 0;
    let activeDocClickListeners = 0;
    const origWinAdd = window.addEventListener.bind(window);
    const origWinRem = window.removeEventListener.bind(window);
    const origDocAdd = document.addEventListener.bind(document);
    const origDocRem = document.removeEventListener.bind(document);

    let scrollAddCount = 0;
    let scrollRemCount = 0;
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, opts) => {
      if (type === 'scroll') {
        activeWindowScrollListeners += 1;
        scrollAddCount += 1;
      }
      return origWinAdd(type, listener, opts);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener, opts) => {
      if (type === 'scroll') {
        activeWindowScrollListeners -= 1;
        scrollRemCount += 1;
      }
      return origWinRem(type, listener, opts);
    });
    vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, opts) => {
      if (type === 'click') activeDocClickListeners += 1;
      return origDocAdd(type, listener, opts);
    });
    vi.spyOn(document, 'removeEventListener').mockImplementation((type, listener, opts) => {
      if (type === 'click') activeDocClickListeners -= 1;
      return origDocRem(type, listener, opts);
    });

    function Shell() {
      const navigate = useNavigate();
      const loc = useLocation();
      return (
        <div>
          <RouteScrollManager />
          <div data-testid="path">{loc.pathname}</div>
          <button type="button" onClick={() => void navigate(`/step-${Math.random()}`)}>
            Step
          </button>
          <Outlet />
        </div>
      );
    }

    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <Shell />,
          children: [
            { index: true, element: <div>Home</div> },
            { path: '*', element: <div>Page</div> },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );

    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    );

    expect(activeWindowScrollListeners).toBe(1);
    expect(activeDocClickListeners).toBe(1);

    for (let i = 1; i <= 50; i += 1) {
      await act(async () => {
        await router.navigate(`/route-${i}`);
      });
      expect(activeWindowScrollListeners).toBeLessThanOrEqual(1);
    }

    expect(activeWindowScrollListeners).toBe(1);
    unmount();
    expect(activeWindowScrollListeners).toBe(0);
    expect(activeDocClickListeners).toBe(0);
    expect(scrollAddCount).toBe(1);
    expect(scrollRemCount).toBe(1);
  });

  it('restores Catalog -> Product -> Back filters, sort, page, and item anchor / scroll position within 8px', async () => {
    function CatalogSim() {
      const [params] = useSearchParams();
      return (
        <div>
          <div data-testid="catalog-state">
            {`sort=${params.get('sort')}|page=${params.get('page')}|inStock=${params.get('inStock')}`}
          </div>
          <article data-scroll-anchor="product-p-42">
            <Link to="/product/hammer-pro">Hammer Pro</Link>
          </article>
        </div>
      );
    }

    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: (
            <div>
              <RouteScrollManager />
              <Outlet />
            </div>
          ),
          children: [
            { path: 'catalog', element: <CatalogSim /> },
            { path: 'product/:slug', element: <div data-testid="product-detail">Detail</div> },
          ],
        },
      ],
      { initialEntries: ['/catalog?sort=price_asc&page=2&inStock=true'] },
    );

    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    );

    expect(screen.getByTestId('catalog-state').textContent).toBe(
      'sort=price_asc|page=2|inStock=true',
    );

    const anchorEl = document.querySelector('[data-scroll-anchor="product-p-42"]') as HTMLElement;
    vi.spyOn(anchorEl, 'getBoundingClientRect').mockReturnValue({
      top: 180,
      bottom: 320,
      left: 0,
      right: 200,
      width: 200,
      height: 140,
      x: 0,
      y: 180,
      toJSON: () => {},
    });

    act(() => {
      currentScrollY = 920;
      window.dispatchEvent(new Event('scroll'));
    });

    const productLink = screen.getByRole('link', { name: 'Hammer Pro' });
    productLink.focus();
    fireEvent.click(productLink, { detail: 0 });

    await waitFor(() => {
      expect(screen.getByTestId('product-detail')).toBeTruthy();
    });
    expect(currentScrollY).toBe(0);

    await act(async () => {
      await router.navigate(-1);
    });

    await waitFor(() => {
      expect(screen.getByTestId('catalog-state').textContent).toBe(
        'sort=price_asc|page=2|inStock=true',
      );
      expect(Math.abs(currentScrollY - 920)).toBeLessThanOrEqual(8);
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Hammer Pro' }));
    });

    unmount();
  });

  it('restores Admin list -> editor -> back URL state and container scroll across 1,000+ virtualized rows', async () => {
    type RowItem = { id: string; sku: string; name: string };
    const largeDataset: RowItem[] = Array.from({ length: 1050 }, (_, idx) => ({
      id: `item-${idx}`,
      sku: `SKU-${idx}`,
      name: `Tool ${idx}`,
    }));

    const origGetBCR = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.getAttribute('data-scroll-restore-id') === 'admin-products-virtual') {
        return {
          top: 0,
          bottom: 600,
          left: 0,
          right: 1024,
          width: 1024,
          height: 600,
          x: 0,
          y: 0,
          toJSON: () => {},
        };
      }
      return origGetBCR.call(this);
    });

    const scrollTopStore = new WeakMap<Element, number>();
    const origScrollTopDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
    const origClientHeightDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
    const origScrollHeightDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight');

    Object.defineProperty(Element.prototype, 'clientHeight', {
      configurable: true,
      get(this: Element) {
        if (this.getAttribute('data-scroll-restore-id') === 'admin-products-virtual') return 600;
        return origClientHeightDesc?.get ? origClientHeightDesc.get.call(this) : 0;
      },
    });
    Object.defineProperty(Element.prototype, 'scrollHeight', {
      configurable: true,
      get(this: Element) {
        if (this.getAttribute('data-scroll-restore-id') === 'admin-products-virtual') return 63000;
        if (this === document.documentElement) return currentDocScrollHeight;
        return origScrollHeightDesc?.get ? origScrollHeightDesc.get.call(this) : 0;
      },
    });
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      get(this: Element) {
        if (this.getAttribute('data-scroll-restore-id') === 'admin-products-virtual') {
          return scrollTopStore.get(this) ?? 0;
        }
        return origScrollTopDesc?.get ? origScrollTopDesc.get.call(this) : 0;
      },
      set(this: Element, val: number) {
        if (this.getAttribute('data-scroll-restore-id') === 'admin-products-virtual') {
          scrollTopStore.set(this, val);
          return;
        }
        origScrollTopDesc?.set?.call(this, val);
      },
    });

    try {
      function AdminListSim() {
        const navigate = useNavigate();
        const [params] = useSearchParams();
        const columns = useMemo<ColumnDef<RowItem, unknown>[]>(
          () => [
            { accessorKey: 'sku', header: 'SKU' },
            { accessorKey: 'name', header: 'Name' },
          ],
          [],
        );
        return (
          <div>
            <div data-testid="admin-filter-state">
              {`sort=${params.get('sort')}|page=${params.get('page')}|status=${params.get('status')}`}
            </div>
            <DataTable
              scrollRestoreId="admin-products-virtual"
              data={largeDataset}
              columns={columns}
              getRowId={(r) => r.id}
              virtualize
              estimateRowHeight={60}
              onRowClick={(row) => void navigate(`/admin/products/${row.id}/edit`)}
            />
          </div>
        );
      }

      const router = createMemoryRouter(
        [
          {
            path: '/',
            element: (
              <div>
                <RouteScrollManager />
                <Outlet />
              </div>
            ),
            children: [
              { path: 'admin/products', element: <AdminListSim /> },
              {
                path: 'admin/products/:id/edit',
                element: <div data-testid="admin-editor">Product Editor</div>,
              },
            ],
          },
        ],
        { initialEntries: ['/admin/products?sort=price_desc&page=3&status=active'] },
      );

      const { unmount } = render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>,
      );

      const scrollRegion = document.querySelector(
        '[data-scroll-restore-id="admin-products-virtual"]',
      ) as HTMLDivElement;
      expect(scrollRegion).toBeTruthy();

      // Scroll to row ~500 (30,000px out of 63,000px across 1,050 virtualized rows)
      act(() => {
        scrollRegion.scrollTop = 30000;
        scrollRegion.dispatchEvent(new Event('scroll'));
      });

      const targetRowCell = await waitFor(() => within(scrollRegion).getByText('Tool 500'));
      const rowEl = targetRowCell.closest('tr[data-scroll-anchor]') as HTMLElement;
      expect(rowEl).toBeTruthy();
      fireEvent.click(rowEl);

      await waitFor(() => {
        expect(screen.getByTestId('admin-editor')).toBeTruthy();
      });

      // Navigate back (POP) -> restores filters, sort, page, container scrollTop within 8px, and row 500
      await act(async () => {
        await router.navigate(-1);
      });

      await waitFor(() => {
        const restored = document.querySelector(
          '[data-scroll-restore-id="admin-products-virtual"]',
        ) as HTMLDivElement | null;
        expect(restored).toBeTruthy();
        expect(Math.abs((restored?.scrollTop ?? 0) - 30000)).toBeLessThanOrEqual(8);
        expect(within(restored!).getByText('Tool 500')).toBeTruthy();
      });
      expect(screen.getByTestId('admin-filter-state').textContent).toBe(
        'sort=price_desc|page=3|status=active',
      );

      unmount();
    } finally {
      if (origScrollTopDesc) Object.defineProperty(Element.prototype, 'scrollTop', origScrollTopDesc);
      if (origClientHeightDesc) Object.defineProperty(Element.prototype, 'clientHeight', origClientHeightDesc);
      if (origScrollHeightDesc) Object.defineProperty(Element.prototype, 'scrollHeight', origScrollHeightDesc);
    }
  });

  it('offsets hash anchor scrolling below the sticky header and supports BackToTop reduced motion & focus cleanup', async () => {
    installMatchMedia(true);

    function HashAndTopPage() {
      return (
        <div>
          <header data-sticky-header style={{ height: '80px' }} />
          <RouteScrollManager />
          <section id="shipping-policy">Shipping Target</section>
          <input aria-label="search field" type="text" />
        </div>
      );
    }

    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <HashAndTopPage />,
        },
      ],
      { initialEntries: ['/'] },
    );

    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    );

    const stickyHeader = document.querySelector('[data-sticky-header]') as HTMLElement;
    vi.spyOn(stickyHeader, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 80,
      left: 0,
      right: 1200,
      width: 1200,
      height: 80,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    const sectionEl = document.getElementById('shipping-policy') as HTMLElement;
    vi.spyOn(sectionEl, 'getBoundingClientRect').mockReturnValue({
      top: 1200,
      bottom: 1400,
      left: 0,
      right: 1000,
      width: 1000,
      height: 200,
      x: 0,
      y: 1200,
      toJSON: () => {},
    });

    await act(async () => {
      await router.navigate('/#shipping-policy');
    });

    // 1200 (rect.top + scrollY=0) - (80 header + 12 padding) = 1108
    expect(currentScrollY).toBe(1108);

    // Trigger scroll past one viewport to reveal BackToTop button
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });

    const backBtn = await waitFor(() => {
      const btn = screen.getByRole('button', { name: i18n.t('accessibility.backToTop') });
      expect(btn.getAttribute('aria-hidden')).toBe('false');
      return btn;
    });

    // Virtual keyboard open (focusing input) hides BackToTop cleanly
    const input = screen.getByLabelText('search field');
    fireEvent.focusIn(input);
    await waitFor(() => {
      expect(backBtn.getAttribute('aria-hidden')).toBe('true');
    });
    fireEvent.focusOut(input);
    await waitFor(() => {
      expect(backBtn.getAttribute('aria-hidden')).toBe('false');
    });

    // Click BackToTop: reduced motion scrolls with 'auto' and clears focus before hiding
    backBtn.focus();
    fireEvent.click(backBtn);
    expect(currentScrollY).toBe(0);
    const lastCall = scrollToCalls[scrollToCalls.length - 1] as ScrollToOptions;
    expect(lastCall.behavior).toBe('auto');
    expect(document.activeElement).not.toBe(backBtn);

    unmount();
  });
});
