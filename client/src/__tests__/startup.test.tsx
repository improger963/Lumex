import { StrictMode, useEffect, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { fireEvent } from '@testing-library/react';
import i18n from '../lib/i18n';
import { useContentTranslator, useHeroContent, useSiteBrand } from '../hooks/useContent';
import { CmsBannerSlot } from '../components/common/CmsBannerSlot';
import { HomeBelowFold } from '../components/home/HomeBelowFold';
import { ContentKindForm } from '../components/admin/content/ContentKindForm';
import { WebsiteWorkspacePage } from '../app/admin/WebsiteWorkspacePage';
import { WEBSITE_TABS } from '../lib/contentRules';
import { BrandProvider } from '../lib/brandContext';
import { usePageSeo } from '../lib/seo';
import type { ContentDataByKind, ContentKind, PublicSiteContent } from '../services/types';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../providers';
import { useAdminStoreSettings, useStoreSettings } from '../hooks/useStoreSettings';
import { useWishlist } from '../hooks/useCommerce';
import { useLogin, useLogout } from '../hooks/useAuth';
import { queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import { restoreSession } from '../services/authApi';
import { apiErrorReference, parseRetryAfter, queryRetryDelay, request, shouldRetryQuery } from '../services/http/client';
import { ErrorState } from '../components/common/ErrorState';
import { ApiError, type User } from '../services/types';
import { useAuthStore } from '../store/authStore';
import { getGuestWishlistOwnerKey, useWishlistStore } from '../store/wishlistStore';

const realtime = vi.hoisted(() => ({
  attachQueryClient: vi.fn(), setSessionResolver: vi.fn(), start: vi.fn(),
  stop: vi.fn(), syncSubscriptions: vi.fn(),
}));
vi.mock('../services/realtime', () => ({ getRealtimeClient: () => realtime }));

const user: User = {
  id: 'startup-user', name: 'Customer', email: 'customer@example.test',
  phone: '', role: 'customer', createdAt: '2026-01-01T00:00:00Z',
};
const wireUser = { ...user, roles: ['customer'], blocked: false, emailVerified: true, lastLoginAt: null };
const settings = { storeName: { hy: 'LUMEX', ru: 'LUMEX' } };
let capturedClient: QueryClient | undefined;
let mounts = 0;

function Probe({ wishlist = false }: { wishlist?: boolean }) {
  capturedClient = useQueryClient();
  useEffect(() => { mounts += 1; }, []);
  return <div>Storefront ready{wishlist && <WishlistProbe />}</div>;
}
function WishlistProbe() {
  const { hydrated } = useWishlist();
  return <span>{hydrated ? 'Wishlist settled' : 'Wishlist pending'}</span>;
}
function response(body: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(body), { status, headers });
}
function installFetch(authStatus = 401) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/auth/me')) return authStatus === 200
      ? response({ user: wireUser, permissions: [] })
      : response({ code: 'UNAUTHENTICATED' }, authStatus);
    if (path.endsWith('/wishlist')) return response({ items: [] });
    if (path.endsWith('/settings')) return response(settings);
    return response({});
  });
}
function requestsTo(spy: ReturnType<typeof installFetch>, suffix: string) {
  return spy.mock.calls.filter(([url]) => new URL(String(url)).pathname.endsWith(suffix));
}

beforeEach(() => {
  mounts = 0;
  capturedClient = undefined;
  useAuthStore.setState({ user: null, role: null, token: null, permissions: null, sessionStatus: 'pending' });
  useWishlistStore.setState({ ownerKey: getGuestWishlistOwnerKey(), hydrated: false, items: [] });
});
afterEach(() => {
  cleanup();
  capturedClient?.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('startup and request-loop regressions (F31)', () => {
  it('renders guests through StrictMode with one auth request and no admin settings requests', async () => {
    const fetch = installFetch();
    const view = render(<StrictMode><Providers><Probe wishlist /></Providers></StrictMode>);
    expect(screen.getByText('Storefront ready')).toBeTruthy();
    await screen.findByText('Wishlist settled');
    expect(useAuthStore.getState().sessionStatus).toBe('anonymous');
    expect(requestsTo(fetch, '/auth/me')).toHaveLength(1);
    expect(requestsTo(fetch, '/admin/settings')).toHaveLength(0);
    expect(requestsTo(fetch, '/settings')).toHaveLength(1);
    expect(requestsTo(fetch, '/wishlist')).toHaveLength(1);
    view.rerender(<StrictMode><Providers><Probe wishlist /></Providers></StrictMode>);
    await act(async () => {});
    expect(requestsTo(fetch, '/auth/me')).toHaveLength(1);
    expect(requestsTo(fetch, '/wishlist')).toHaveLength(1);
  });

  it('never gates or remounts routes when optional startup data hangs or refetches', async () => {
    installFetch();
    vi.spyOn(api, 'getPublicSiteContent').mockImplementation(() => new Promise(() => {}));
    const read = vi.spyOn(api, 'getPublicSettings').mockResolvedValue(settings as Awaited<ReturnType<typeof api.getPublicSettings>>);
    render(<Providers><Probe /></Providers>);
    expect(screen.getByText('Storefront ready')).toBeTruthy();
    await waitFor(() => expect(useAuthStore.getState().sessionStatus).toBe('anonymous'));
    read.mockImplementation(() => new Promise(() => {}));
    act(() => { void capturedClient!.invalidateQueries({ queryKey: queryKeys.storeSettings }); });
    expect(screen.getByText('Storefront ready')).toBeTruthy();
    expect(mounts).toBe(1);
  });

  it('opens for authenticated customers using only the public settings projection', async () => {
    const fetch = installFetch(200);
    render(<Providers><Probe wishlist /></Providers>);
    await screen.findByText('Wishlist settled');
    expect(useAuthStore.getState().user?.id).toBe(user.id);
    expect(useAuthStore.getState().permissions).toEqual([]);
    expect(requestsTo(fetch, '/admin/settings')).toHaveLength(0);
    expect(requestsTo(fetch, '/auth/me')).toHaveLength(1);
  });

  it.each([401, 403])('settles startup after auth %s without retries', async (status) => {
    const fetch = installFetch(status);
    render(<Providers><Probe /></Providers>);
    await waitFor(() => expect(useAuthStore.getState().sessionStatus).toBe('anonymous'));
    expect(requestsTo(fetch, '/auth/me')).toHaveLength(1);
    expect(screen.getByText('Storefront ready')).toBeTruthy();
  });

  it('settles rate-limited authentication without an automatic retry', async () => {
    installFetch();
    const restore = vi.spyOn(api, 'restoreSession').mockRejectedValue(new ApiError(429, 'RATE_LIMIT', 'Wait', undefined, 5000));
    render(<Providers><Probe /></Providers>);
    await waitFor(() => expect(useAuthStore.getState().sessionStatus).toBe('anonymous'));
    expect(restore).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Storefront ready')).toBeTruthy();
  });

  it('deduplicates concurrent session restoration including facade me', async () => {
    const fetch = installFetch();
    expect(await Promise.all([restoreSession(), restoreSession(), api.me()])).toEqual([null, null, null]);
    expect(requestsTo(fetch, '/auth/me')).toHaveLength(1);
  });

  it('does not let a late anonymous boot response undo a newer login', async () => {
    let finish!: (value: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const boot = restoreSession();
    useAuthStore.getState().setAuth(user, '', []);
    finish(response({}, 401));
    expect(await boot).toEqual({ user, permissions: [] });
    expect(useAuthStore.getState().user).toEqual(user);
  });

  it('does not restore a logged-out identity from an in-flight session response', async () => {
    let finish!: (value: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    useAuthStore.getState().setAuth(user, '', []);
    const boot = restoreSession();
    useAuthStore.getState().logout();
    finish(response({ user: wireUser, permissions: [] }));
    expect(await boot).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('persists identity without persisting credentials or trusting permissions on the next boot', async () => {
    useAuthStore.getState().setAuth({ ...user, role: 'admin' }, 'test-memory-token', ['settings']);
    const saved = JSON.parse(localStorage.getItem('lumex_auth')!);
    expect(saved.state.token).toBeNull();
    await useAuthStore.persist.rehydrate();
    expect(useAuthStore.getState().user?.id).toBe(user.id);
    expect(useAuthStore.getState().permissions).toBeNull();
    expect(useAuthStore.getState().sessionStatus).toBe('pending');
  });

  it('seeds verified login permissions and settles logout without re-fetching authentication', async () => {
    installFetch();
    vi.spyOn(api, 'login').mockResolvedValue({ user, token: '', permissions: [] });
    vi.spyOn(api.commerceApi, 'mergeGuestCart').mockResolvedValue({} as Awaited<ReturnType<typeof api.commerceApi.mergeGuestCart>>);
    vi.spyOn(useWishlistStore.getState(), 'mergeOnLogin').mockResolvedValue();
    const restore = vi.spyOn(api, 'restoreSession');
    const client = new QueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const login = renderHook(() => useLogin(), { wrapper });
    await act(async () => { await login.result.current.mutateAsync({ email: user.email, password: 'test-password' }); });
    expect(useAuthStore.getState().sessionStatus).toBe('authenticated');
    expect(client.getQueryData(queryKeys.me())).toEqual({ user, permissions: [] });
    client.setQueryData(['protected-test'], { private: true });
    const logout = renderHook(() => useLogout(), { wrapper });
    await act(async () => { await logout.result.current.mutateAsync(); });
    expect(useAuthStore.getState().sessionStatus).toBe('anonymous');
    expect(client.getQueryData(queryKeys.me())).toBeNull();
    expect(client.getQueryData(['protected-test'])).toBeUndefined();
    expect(restore).not.toHaveBeenCalled();
    login.unmount(); logout.unmount(); client.clear();
  });

  it('uses distinct public/admin caches and waits for verified server permissions', async () => {
    const publicRead = vi.spyOn(api, 'getPublicSettings').mockResolvedValue(settings as Awaited<ReturnType<typeof api.getPublicSettings>>);
    const adminRead = vi.spyOn(api, 'adminGetSettings').mockResolvedValue({ ...settings, finance: { private: true } } as unknown as Awaited<ReturnType<typeof api.adminGetSettings>>);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const publicHook = renderHook(() => useStoreSettings(), { wrapper });
    const adminHook = renderHook(() => useAdminStoreSettings(), { wrapper });
    await waitFor(() => expect(publicHook.result.current.isSuccess).toBe(true));
    expect(adminRead).not.toHaveBeenCalled();
    act(() => { useAuthStore.setState({ user: { ...user, role: 'admin' }, role: 'admin', permissions: ['settings'], sessionStatus: 'pending' }); });
    expect(adminRead).not.toHaveBeenCalled();
    act(() => { useAuthStore.getState().setAuth({ ...user, role: 'admin' }, '', ['settings']); });
    await waitFor(() => expect(adminHook.result.current.isSuccess).toBe(true));
    expect(publicRead).toHaveBeenCalledTimes(1);
    expect(adminRead).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(queryKeys.storeSettings)).toEqual(settings);
    expect(client.getQueryData(queryKeys.adminStoreSettings)).toHaveProperty('finance');
    publicHook.unmount(); adminHook.unmount(); client.clear();
  });
});

describe('CMS consolidation regressions', () => {
  const empty = { hy: '', ru: '' };
  const copy = (text: string) => ({ hy: text, ru: text });
  const content = (patch: Partial<PublicSiteContent> = {}): PublicSiteContent => ({
    siteInfo: { brandName: copy('CMS Brand'), tagline: copy('CMS Tagline'), description: empty, copyright: empty },
    navigation: { header: [], megaMenuFeatured: [], footerColumns: [], bottomNav: [] },
    home: { blocks: [] }, banners: [], announcement: null, benefits: { items: [] }, cta: null,
    faq: { categories: [], items: [] }, consent: { cookieBanner: { title: empty, text: empty, acceptLabel: empty, rejectLabel: empty } },
    seo: { titleTemplate: '%s — LUMEX', defaultDescription: empty, hreflang: { hy: 'hy', ru: 'ru' }, overrides: [] },
    pages: {}, mediaUrls: {}, ...patch,
  });
  function setup(data: PublicSiteContent, route = '/catalog') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    capturedClient = client;
    client.setQueryData(queryKeys.content.public, data);
    client.setQueryData(queryKeys.storeSettings, { storeName: copy('Legacy Brand'), tagline: copy('Legacy Tagline') });
    client.setQueryData(queryKeys.categories, [{ id: 'category', slug: 'drills', name: copy('Visible category'), active: true }]);
    client.setQueryData(queryKeys.brands, []);
    client.setQueryData(queryKeys.catalogFacetsList({}), { categoryCounts: {}, brandCounts: {}, total: 0 });
    client.setQueryData(queryKeys.media.all, []);
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}><I18nextProvider i18n={i18n}><MemoryRouter initialEntries={[route]}><BrandProvider value={{ brandName: 'CMS Brand', legalName: '', taxId: '', titleTemplate: '%s — LUMEX' }}>{children}</BrandProvider></MemoryRouter></I18nextProvider></QueryClientProvider>;
    return { client, wrapper };
  }
  function Editor({ kind, initial }: { kind: ContentKind; initial: ContentDataByKind[ContentKind] }) {
    const [value, setValue] = useState(initial);
    return <><ContentKindForm kind={kind} value={value} onChange={setValue} /><output data-testid="cms-draft">{JSON.stringify(value)}</output></>;
  }
  it('preserves legacy identity until explicit adoption and keeps adopted empty values empty', async () => {
    const original = content();
    const { client, wrapper } = setup(original);
    const hook = renderHook(() => useSiteBrand(), { wrapper });
    expect(hook.result.current.brandName).toBe('CMS Brand');
    expect(hook.result.current.tagline).toBe('Legacy Tagline');
    act(() => client.setQueryData(queryKeys.content.public, content({ siteInfo: { ...original.siteInfo, brandName: empty, brandNameSource: 'cms', tagline: empty, taglineSource: 'cms' } })));
    await waitFor(() => expect(hook.result.current.brandName).toBe(''));
    expect(hook.result.current.tagline).toBe('');
  });
  it('does not restore seed translations or disabled/unordered fallback heroes', () => {
    const { wrapper } = setup(content({ home: { blocks: [
      { id: 'later', kind: 'hero', enabled: true, order: 9, headline: empty, subtext: empty, primaryCta: { label: empty, url: '' } },
      { id: 'disabled', kind: 'hero', enabled: false, order: 0, headline: empty, subtext: empty, primaryCta: { label: empty, url: '' } },
      { id: 'first', kind: 'hero', enabled: true, order: 1, headline: empty, subtext: empty, primaryCta: { label: empty, url: '' } },
    ] } }));
    const hook = renderHook(() => ({ hero: useHeroContent().hero, tr: useContentTranslator() }), { wrapper });
    expect(hook.result.current.hero?.id).toBe('first');
    expect(hook.result.current.tr(empty, 'Demo copy')).toBe('');
    expect(hook.result.current.tr(undefined, 'Technical fallback')).toBe('Technical fallback');
  });
  it.each(['catalog', 'category', 'cart', 'checkout'] as const)('renders only %s banners; checkout is compact', (placement) => {
    const { wrapper } = setup(content({ banners: ['home', 'catalog', 'category', 'cart', 'checkout'].map((slot) => ({ id: slot, placement: slot as 'home', priority: 0, enabled: true, title: copy(`Banner ${slot}`), link: '/catalog' })) }));
    const view = render(<CmsBannerSlot placement={placement} />, { wrapper });
    expect(screen.getByText(`Banner ${placement}`)).toBeTruthy();
    expect(screen.queryByText('Banner home')).toBeNull();
    expect(view.container.querySelector('[data-cms-banner-placement]')?.getAttribute('data-cms-banner-placement')).toBe(placement);
    expect(Boolean(view.container.querySelector('.min-h-64'))).toBe(placement !== 'checkout');
  });
  it.each(['empty-home', 'disabled-strip', 'empty-selection'] as const)('does not resurrect automatic home banners for %s', (mode) => {
    const blocks: PublicSiteContent['home']['blocks'] = mode === 'empty-home' ? [] : [{ id: 'strip', kind: 'bannerStrip', order: 0, enabled: mode !== 'disabled-strip', bannerIds: [] }];
    const { wrapper } = setup(content({ home: { blocks }, banners: [{ id: 'home', placement: 'home', priority: 0, enabled: true, title: copy('Home banner') }] }));
    render(<HomeBelowFold />, { wrapper });
    expect(screen.queryByText('Home banner')).toBeNull();
  });
  it('renders an explicitly selected home banner and no explicitly empty category selection', () => {
    const { wrapper } = setup(content({ home: { blocks: [
      { id: 'strip', kind: 'bannerStrip', order: 0, enabled: true, bannerIds: ['home'] },
      { id: 'tiles', kind: 'categoryTiles', order: 1, enabled: true, categoryIds: [] },
    ] }, banners: [{ id: 'home', placement: 'home', priority: 0, enabled: true, title: copy('Home banner') }] }));
    render(<HomeBelowFold />, { wrapper });
    expect(screen.getByText('Home banner')).toBeTruthy();
    expect(screen.queryByText('Visible category')).toBeNull();
  });
  it('adopts dedicated CTA/benefits without changing legacy home records or reviving empty content', () => {
    const original = content({ home: { blocks: [
      { id: 'cta', kind: 'darkCta', order: 0, enabled: true, title: copy('Legacy CTA') },
      { id: 'benefits', kind: 'benefits', order: 1, enabled: true, items: [{ id: 'benefit', enabled: true, icon: 'Truck', title: copy('Legacy Benefit'), text: empty }] },
    ] }, cta: { contentSource: 'standalone', enabled: true, title: empty, text: empty, button: { label: empty, url: '' } }, benefits: { contentSource: 'standalone', title: empty, items: [] } });
    const { client, wrapper } = setup(original);
    render(<HomeBelowFold />, { wrapper });
    expect(screen.queryByText('Legacy CTA')).toBeNull();
    expect(screen.queryByText('Legacy Benefit')).toBeNull();
    expect(client.getQueryData(queryKeys.content.public)).toEqual(original);
  });
  it('requires explicit CTA source choice before editing shadowed content', () => {
    const original = content({ home: { blocks: [{ id: 'cta', kind: 'darkCta', enabled: true, order: 0, title: copy('Legacy CTA') }] } });
    const { wrapper } = setup(original);
    render(<Editor kind="cta" initial={{ enabled: true, title: copy('Editor CTA'), text: empty, button: { label: empty, url: '' } }} />, { wrapper });
    const title = document.getElementById('cta-title-hy') as HTMLInputElement;
    expect(title.closest('fieldset')?.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: i18n.t('admin.cms.home.adoptInline') }));
    expect(title.value).toBe('Legacy CTA');
    expect(title.closest('fieldset')?.disabled).toBe(false);
    expect(JSON.parse(screen.getByTestId('cms-draft').textContent!)).toHaveProperty('contentSource', 'standalone');
  });
  it('replaces the CMS hub with one eight-tab workspace that mounts only the active tab', () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 404 }));
    useAuthStore.setState({ role: 'admin' });
    const { client, wrapper } = setup(content(), '/admin/website');
    client.setQueryData(queryKeys.content.list(), []);
    client.setQueryData(queryKeys.content.completeness, []);
    render(<WebsiteWorkspacePage />, { wrapper });
    for (const tab of WEBSITE_TABS) {
      expect(screen.getByRole('tab', { name: i18n.t(`admin.website.tabs.${tab}`) })).toBeTruthy();
    }
    // The homepage tab is the default surface; no retired /admin/content link survives.
    expect(screen.getByRole('heading', { name: i18n.t('admin.website.layout.title') })).toBeTruthy();
    expect(document.querySelector('a[href^="/admin/content/"]')).toBeNull();
    // Only the active tab mounts: the media library search input is absent.
    const mediaSearch = `input[placeholder="${i18n.t('admin.cms.mediaPicker.search')}"]`;
    expect(document.querySelector(mediaSearch)).toBeNull();
    fetch.mockRestore();
  });
  it('mounts the requested workspace tab instead of every editor', () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 404 }));
    useAuthStore.setState({ role: 'admin' });
    const { client, wrapper } = setup(content(), '/admin/website?tab=media');
    client.setQueryData(queryKeys.content.list(), []);
    client.setQueryData(queryKeys.content.completeness, []);
    client.setQueryData(queryKeys.media.all, []);
    render(<WebsiteWorkspacePage />, { wrapper });
    expect(document.querySelector(`input[placeholder="${i18n.t('admin.cms.mediaPicker.search')}"]`)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: i18n.t('admin.website.layout.title') })).toBeNull();
    fetch.mockRestore();
  });
  it('keeps one identity editing location and uses media pickers', () => {
    const { wrapper } = setup(content());
    render(<Editor kind="siteInfo" initial={content().siteInfo} />, { wrapper });
    expect(document.getElementById('site-logo-pick')?.tagName).toBe('BUTTON');
    expect(document.getElementById('site-favicon-pick')?.tagName).toBe('BUTTON');
    expect(screen.getByRole('link', { name: i18n.t('admin.cms.kinds.seo') }).getAttribute('href')).toBe('/admin/website?tab=seo');
    fireEvent.change(document.getElementById('site-tagline-hy')!, { target: { value: 'New tagline' } });
    const draft = JSON.parse(screen.getByTestId('cms-draft').textContent!);
    expect(draft.taglineSource).toBe('cms');
    expect(draft.tagline.hy).toBe('New tagline');
  });
  it('removes hero and inline merchandising fields from the homepage builder', () => {
    const home: PublicSiteContent['home'] = { blocks: [
      { id: 'hero', kind: 'hero', enabled: true, order: 0, headline: copy('Hero'), subtext: empty, primaryCta: { label: empty, url: '' } },
      { id: 'benefits', kind: 'benefits', enabled: true, order: 1, title: copy('Inline benefits'), items: [] },
      { id: 'cta', kind: 'darkCta', enabled: true, order: 2, title: copy('Inline CTA') },
    ] };
    const { wrapper } = setup(content({ home }));
    render(<Editor kind="home" initial={home} />, { wrapper });
    expect(document.querySelector('[id^="hero-head"]')).toBeNull();
    expect(screen.queryByDisplayValue('Inline benefits')).toBeNull();
    expect(screen.queryByDisplayValue('Inline CTA')).toBeNull();
    expect(document.querySelector('a[href="/admin/website?tab=sliders&view=hero"]')).toBeTruthy();
    expect(document.querySelector('a[href="/admin/website?tab=home&section=benefits"]')).toBeTruthy();
    expect(document.querySelector('a[href="/admin/website?tab=home&section=cta"]')).toBeTruthy();
    fireEvent.click(document.getElementById('blk-en-benefits')!);
    const draft = JSON.parse(screen.getByTestId('cms-draft').textContent!);
    expect(draft.blocks[0]).toEqual(home.blocks[0]);
    expect(draft.blocks[1].enabled).toBe(false);
  });
  it('suggests existing SEO routes and flags invalid paths', () => {
    const { wrapper } = setup(content());
    render(<Editor kind="seo" initial={content().seo} />, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: i18n.t('admin.cms.addRow') }));
    expect(document.querySelector('datalist option[value="/catalog"]')).toBeTruthy();
    expect(document.querySelector('datalist option[value="/category/drills"]')).toBeTruthy();
    const path = document.querySelector('input[list="seo-storefront-paths"]')!;
    fireEvent.change(path, { target: { value: '/catalog?sort=price' } });
    expect(path.getAttribute('aria-invalid')).toBe('true');
  });
  it('applies exact SEO overrides and removes explicitly cleared metadata', async () => {
    const original = content({ seo: { titleTemplate: '%s — LUMEX', defaultDescription: copy('CMS description'), ogImageMediaId: '', hreflang: { hy: '', ru: '' }, overrides: [{ path: '/catalog', title: copy('Override title'), description: empty }] } });
    const { client, wrapper } = setup(original);
    renderHook(() => usePageSeo({ title: 'Catalog', description: 'Page description' }), { wrapper });
    expect(document.title).toBe('Override title');
    expect(document.head.querySelector('meta[name="description"]')).toBeNull();
    expect(document.head.querySelector('meta[property="og:image"]')).toBeNull();
    act(() => client.setQueryData(queryKeys.content.public, content({ seo: { ...original.seo, overrides: [] } })));
    await waitFor(() => expect(document.title).toBe('Catalog — CMS Brand'));
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('Page description');
  });
});

describe('bounded HTTP retry policy', () => {
  it.each([400, 401, 403, 404, 422])('does not retry HTTP %s', (status) => {
    expect(shouldRetryQuery(0, new ApiError(status, 'FAILED', 'Failed'))).toBe(false);
  });
  it('retries the transport at most once, never a server fault, and refuses unbounded Retry-After delays', () => {
    // BUG-016: a 5xx is a decisive answer from the backend. For a deterministic
    // fault (bad schema, broken serialization) an immediate retry only adds load
    // to the failing endpoint, so it surfaces as an error instead.
    expect(shouldRetryQuery(0, new ApiError(500, 'INTERNAL_ERROR', 'Failed'))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(503, 'SERVICE_UNAVAILABLE', 'Failed'))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(0, 'NETWORK_ERROR', 'Unreachable'))).toBe(true);
    expect(shouldRetryQuery(1, new ApiError(0, 'NETWORK_ERROR', 'Unreachable'))).toBe(false);
    const rateLimit = new ApiError(429, 'RATE_LIMIT', 'Wait', undefined, 5000);
    expect(shouldRetryQuery(0, rateLimit)).toBe(true);
    expect(shouldRetryQuery(1, rateLimit)).toBe(false);
    expect(queryRetryDelay(0, rateLimit)).toBe(5000);
    expect(shouldRetryQuery(0, new ApiError(429, 'RATE_LIMIT', 'Wait', undefined, 120_000))).toBe(false);
  });
  it('carries the server error code and x-request-id onto the ApiError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      response({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'boom', requestId: 'a1b2c3d4-e5' }, 500, { 'x-request-id': 'a1b2c3d4-e5' }),
    );
    const error = await request('/bug016-correlation').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 500, code: 'INTERNAL_ERROR', requestId: 'a1b2c3d4-e5' });
    expect(apiErrorReference(error)).toBe('INTERNAL_ERROR · a1b2c3d4');
  });
  it('parses both Retry-After forms and rejects invalid values', () => {
    expect(parseRetryAfter('5')).toBe(5000);
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:05 GMT', Date.parse('2026-01-01T00:00:00Z'))).toBe(5000);
    expect(parseRetryAfter('garbage')).toBeUndefined();
    expect(parseRetryAfter('-1')).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
  });
  it('retains 429 Retry-After and prevents remounts from bypassing the cooldown', async () => {
    vi.useFakeTimers();
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response({}, 429, { 'Retry-After': '5' }));
    await expect(request('/startup-rate-test')).rejects.toMatchObject({ status: 429, retryAfterMs: 5000 });
    await expect(request('/startup-rate-test')).rejects.toMatchObject({ status: 429 });
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5001);
    fetch.mockResolvedValue(response({ ok: true }));
    await expect(request('/startup-rate-test')).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('bounds a response body that stalls after headers arrive', async () => {
    vi.useFakeTimers();
    const stalled = response({});
    vi.spyOn(stalled, 'text').mockImplementation(() => new Promise(() => {}));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(stalled);
    const assertion = expect(request('/startup-body-timeout', { timeoutMs: 20 }))
      .rejects.toMatchObject({ status: 0, code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(21);
    await assertion;
  });

  it('makes at most two network attempts for repeated 429 responses, respecting Retry-After', async () => {
    vi.useFakeTimers();
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({}, 429, { 'Retry-After': '2' }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: shouldRetryQuery, retryDelay: queryRetryDelay } } });
    const assertion = expect(client.fetchQuery({ queryKey: ['retry-bound'], queryFn: () => request('/startup-retry-bound') }))
      .rejects.toMatchObject({ status: 429 });
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    await assertion;
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    client.clear();
  });

  it('keeps Sanctum credentials and the CSRF synchronizer on mutations', async () => {
    document.cookie = 'lumex_csrf=startup-csrf; path=/';
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response({ ok: true }));
    await request('/startup-csrf-test', { method: 'POST', body: { ok: true } });
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'include', headers: { 'x-csrf-token': 'startup-csrf' } });
    document.cookie = 'lumex_csrf=; max-age=0; path=/';
  });

  it('issues a single network attempt for a query that answers HTTP 500', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response({ code: 'INTERNAL_ERROR' }, 500));
    const client = new QueryClient({ defaultOptions: { queries: { retry: shouldRetryQuery, retryDelay: queryRetryDelay } } });
    await expect(client.fetchQuery({ queryKey: ['bug016-no-retry'], queryFn: () => request('/bug016-no-retry') }))
      .rejects.toMatchObject({ status: 500 });
    expect(fetch).toHaveBeenCalledTimes(1);
    client.clear();
  });
});

describe('API failure reporting (BUG-016)', () => {
  it('labels a persistent HTTP 500 as a server fault instead of a missing connection', async () => {
    installFetch();
    const failing = vi.spyOn(api, 'getPublicSiteContent')
      .mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', 'boom', undefined, undefined, 'a1b2c3d4-e5f6'));
    render(<Providers><Probe /></Providers>);
    const banner = await screen.findByRole('alert');
    // Quotable: the machine code and the request id of the failing server call.
    expect(banner.textContent).toContain('INTERNAL_ERROR · a1b2c3d4');
    expect(screen.queryByText(i18n.t('offline.banner'))).toBeNull();
    expect(failing).toHaveBeenCalledTimes(1);
  });

  it('still reports an unreachable backend as offline', async () => {
    installFetch();
    vi.spyOn(api, 'getPublicSiteContent').mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'Unreachable'));
    vi.spyOn(api, 'getPublicSettings').mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'Unreachable'));
    render(<Providers><Probe /></Providers>);
    // A transport failure is the one class still worth a second attempt, so the
    // fault is only declared once that bounded retry has also failed (~1s backoff).
    await waitFor(() => expect(screen.getByText(i18n.t('offline.banner'))).toBeTruthy(), { timeout: 3000 });
    expect(screen.queryByRole('alert')).toBeNull();
  }, 10_000);

  it('keeps reporting a server fault while unrelated queries keep succeeding', async () => {
    installFetch();
    const failing = vi.spyOn(api, 'getPublicSiteContent')
      .mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', 'boom', undefined, undefined, 'deadbeef-0001'));
    render(<Providers><Probe /></Providers>);
    expect((await screen.findByRole('alert')).textContent).toContain('INTERNAL_ERROR · deadbeef');

    // The directory 500s on every request while brand, settings and wishlist stay
    // healthy. Retiring the report because some other endpoint answered 200 is what
    // made BUG-016 look like an empty table instead of an outage.
    await act(async () => {
      void capturedClient!.invalidateQueries({ queryKey: queryKeys.storeSettings });
    });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(failing).toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('INTERNAL_ERROR · deadbeef');

    // Recovering the failing request itself is the only thing that clears it.
    failing.mockResolvedValue({} as Awaited<ReturnType<typeof api.getPublicSiteContent>>);
    await act(async () => {
      void capturedClient!.invalidateQueries({ queryKey: queryKeys.content.public });
    });
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('names the fault on a page error state instead of only offering a retry', async () => {
    installFetch();
    render(<ErrorState error={new ApiError(500, 'INTERNAL_ERROR', 'boom', undefined, undefined, 'feedface-cafe')} onRetry={() => {}} />);
    expect(screen.getByTestId('error-reference').textContent).toBe('INTERNAL_ERROR · feedface');
  });
});
